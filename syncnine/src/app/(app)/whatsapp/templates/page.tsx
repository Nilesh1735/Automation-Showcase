import type { Metadata } from "next";
import { createTemplateAction, deleteTemplateAction, syncTemplatesAction } from "@/app/actions/templates";
import { ActionForm } from "@/components/ActionForm";
import { TemplateBuilder } from "@/components/TemplateBuilder";
import { Empty, Notice, Pill, Stats, ViewHead, when } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { type TemplateComponent, templateLanguages, templateShape } from "@/lib/templates";

export const metadata: Metadata = { title: "Templates" };

const categoryNames: Record<string, string> = {
  MARKETING: "Marketing",
  UTILITY: "Utility",
  AUTHENTICATION: "Authentication"
};

export default async function Page() {
  await requireAdmin();
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const [{ data: rows, error }, { data: connection }] = await Promise.all([
    supabase
      .from("templates")
      .select("id, name, language, category, status, reason, components, updated_at")
      .order("name"),
    supabase.from("connections").select("connected").eq("kind", "whatsapp").maybeSingle()
  ]);
  mustAnswer({ error });
  const templates = rows ?? [];
  const count = (status: string) => templates.filter((row) => row.status === status).length;
  const now = new Date();
  return (
    <div className="anc-social-view">
      <ViewHead
        title="Templates"
        text="Messages Meta has approved, for starting chats and for campaigns. New ones go to Meta for review."
        actions={
          <ActionForm
            action={syncTemplatesAction}
            className="anc-fields"
            submit="Sync from Meta"
            busy="Syncing..."
            buttonClass="anc-button anc-button-small anc-button-ghost"
          />
        }
      />
      {!connection?.connected && (
        <Notice href="/whatsapp/setup" link="Open API setup">
          Connect WhatsApp first.
        </Notice>
      )}
      <Stats
        label="Templates"
        items={[
          ["Approved", count("APPROVED")],
          ["In review", count("PENDING")],
          ["Rejected", count("REJECTED")],
          ["All", templates.length]
        ]}
      />
      <section className="anc-table-card" aria-labelledby="tpl-list">
        <h2 id="tpl-list" className="visually-hidden">
          All templates
        </h2>
        {templates.length === 0 ? (
          <Empty>No templates yet. Make one below, or press Sync from Meta to bring the ones you already have.</Empty>
        ) : (
          <div className="anc-table-wrap">
            <table className="anc-table anc-social-table">
              <thead>
                <tr>
                  <th scope="col">Template</th>
                  <th scope="col">Category</th>
                  <th scope="col">Status</th>
                  <th scope="col">Message</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {templates.map((row) => {
                  const shape = templateShape((row.components ?? []) as TemplateComponent[]);
                  return (
                    <tr key={row.id}>
                      <th scope="row">
                        {row.name}
                        <span className="anc-table-sub">
                          {row.language}. Updated {when(row.updated_at, settings.time_zone, now)}
                        </span>
                      </th>
                      <td>{categoryNames[row.category] ?? row.category}</td>
                      <td>
                        <Pill
                          tone={
                            row.status === "APPROVED"
                              ? "ink"
                              : row.status === "REJECTED" || row.status === "PAUSED" || row.status === "DISABLED"
                                ? "red"
                                : "plain"
                          }
                        >
                          {row.status.toLowerCase().replaceAll("_", " ")}
                        </Pill>
                        {row.reason && (
                          <span className="anc-table-sub">Why: {row.reason.toLowerCase().replaceAll("_", " ")}</span>
                        )}
                        {row.status === "APPROVED" && !shape.sendable && row.category !== "AUTHENTICATION" && (
                          <span className="anc-table-sub">
                            Has values SyncNine doesn&apos;t fill, so it isn&apos;t offered for sending.
                          </span>
                        )}
                      </td>
                      <td>{shape.body || "Written by Meta"}</td>
                      <td>
                        {row.status !== "DELETED" && (
                          <ActionForm
                            action={deleteTemplateAction}
                            className="anc-row-actions"
                            submit="Delete"
                            busy="Deleting..."
                            buttonClass="anc-button anc-button-small anc-button-ghost"
                            confirm={`Delete ${row.name} on Meta too? Its name can't be used again for 30 days.`}
                          >
                            <input type="hidden" name="template" value={row.id} />
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="anc-box" aria-labelledby="tpl-new">
        <h2 id="tpl-new">New template</h2>
        <ActionForm
          action={createTemplateAction}
          submit="Send to Meta for approval"
          busy="Sending to Meta..."
          resetOnDone
        >
          <TemplateBuilder languages={templateLanguages} />
        </ActionForm>
      </section>
    </div>
  );
}
