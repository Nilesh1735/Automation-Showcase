import type { Metadata } from "next";
import {
  checkFlowAction,
  createFlowAction,
  deleteFlowAction,
  deprecateFlowAction,
  publishFlowAction,
  sendFlowAction
} from "@/app/actions/flows";
import { ActionForm } from "@/components/ActionForm";
import { FlowBuilder } from "@/components/FlowBuilder";
import { Empty, Notice, Pill, ViewHead, when } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { type FlowCategory, flowCategoryNames } from "@/lib/flows";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "WhatsApp flows" };

const ghost = "anc-button anc-button-small anc-button-ghost";

export default async function Page() {
  await requireAdmin();
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const [{ data: flows, error }, { data: sessions }, { data: connection }] = await Promise.all([
    supabase
      .from("flows")
      .select("id, meta_id, name, category, status, errors, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("flow_sessions")
      .select("id, status, answers, created_at, completed_at, flows(name), contacts(external_id, name)")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("connections").select("connected").eq("kind", "whatsapp").maybeSingle()
  ]);
  mustAnswer({ error });
  const list = flows ?? [];
  const published = list.filter((flow) => flow.status === "PUBLISHED");
  const now = new Date();
  return (
    <div className="anc-social-view">
      <ViewHead
        title="WhatsApp flows"
        text="Forms customers fill in without leaving WhatsApp. Answers arrive below as flow sessions."
      />
      {!connection?.connected && (
        <Notice href="/whatsapp/setup" link="Open API setup">
          Connect WhatsApp first.
        </Notice>
      )}
      <section className="anc-table-card" aria-labelledby="flow-list">
        <h2 id="flow-list" className="visually-hidden">
          Forms
        </h2>
        {list.length === 0 ? (
          <Empty>No forms yet. Build one below.</Empty>
        ) : (
          <ul className="anc-rows">
            {list.map((flow) => (
              <li key={flow.id}>
                <span>
                  <strong>{flow.name}</strong>{" "}
                  <Pill
                    tone={
                      flow.status === "PUBLISHED"
                        ? "ink"
                        : flow.status === "BLOCKED" || flow.status === "THROTTLED"
                          ? "red"
                          : "plain"
                    }
                  >
                    {flow.status.toLowerCase()}
                  </Pill>
                  <span className="anc-table-sub">
                    {flowCategoryNames[flow.category as FlowCategory] ?? flow.category}. Made{" "}
                    {when(flow.created_at, settings.time_zone, now)}
                  </span>
                  {flow.errors && <span className="anc-check-fix">{flow.errors}</span>}
                </span>
                <span className="anc-row-actions">
                  {flow.status === "DRAFT" && (
                    <ActionForm
                      action={publishFlowAction}
                      className="anc-row-actions"
                      submit="Publish"
                      busy="Publishing..."
                      buttonClass={ghost}
                      confirm="Publish? Published forms can't be edited."
                    >
                      <input type="hidden" name="flow" value={flow.id} />
                    </ActionForm>
                  )}
                  {flow.status === "PUBLISHED" && (
                    <ActionForm
                      action={deprecateFlowAction}
                      className="anc-row-actions"
                      submit="Retire"
                      busy="Retiring..."
                      buttonClass={ghost}
                      confirm="Retire this form? It can't be sent again."
                    >
                      <input type="hidden" name="flow" value={flow.id} />
                    </ActionForm>
                  )}
                  <ActionForm
                    action={checkFlowAction}
                    className="anc-row-actions"
                    submit="Check status"
                    busy="Checking..."
                    buttonClass={ghost}
                  >
                    <input type="hidden" name="flow" value={flow.id} />
                  </ActionForm>
                  {flow.status !== "PUBLISHED" && (
                    <ActionForm
                      action={deleteFlowAction}
                      className="anc-row-actions"
                      submit="Delete"
                      busy="Deleting..."
                      buttonClass={ghost}
                      confirm={`Delete ${flow.name}?`}
                    >
                      <input type="hidden" name="flow" value={flow.id} />
                    </ActionForm>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="flow-new">
          <h2 id="flow-new">New form</h2>
          <ActionForm action={createFlowAction} submit="Create on Meta" busy="Creating..." resetOnDone>
            <FlowBuilder />
          </ActionForm>
        </section>
        <section className="anc-box" aria-labelledby="flow-send">
          <h2 id="flow-send">Send a form</h2>
          {published.length === 0 ? (
            <Empty>Publish a form to send it.</Empty>
          ) : (
            <ActionForm action={sendFlowAction} submit="Send" busy="Sending..." resetOnDone>
              <p className="anc-field-help">Only to someone who wrote to you in the last 24 hours.</p>
              <label htmlFor="send-flow">Form</label>
              <select id="send-flow" name="flow">
                {published.map((flow) => (
                  <option key={flow.id} value={flow.id}>
                    {flow.name}
                  </option>
                ))}
              </select>
              <label htmlFor="send-flow-phone">Number with country code</label>
              <input
                id="send-flow-phone"
                name="phone"
                inputMode="tel"
                placeholder="919876543210"
                required
                autoComplete="off"
              />
              <label htmlFor="send-flow-body">Message</label>
              <input id="send-flow-body" name="body" maxLength={1024} placeholder="Please fill in this short form." />
              <label htmlFor="send-flow-cta">Button</label>
              <input id="send-flow-cta" name="cta" maxLength={30} placeholder="Open form" />
            </ActionForm>
          )}
        </section>
      </div>
      <section className="anc-box" aria-labelledby="flow-sessions">
        <h2 id="flow-sessions">Flow sessions</h2>
        {(sessions ?? []).length === 0 ? (
          <Empty>No forms sent yet.</Empty>
        ) : (
          <ol className="anc-rows">
            {(sessions ?? []).map((session) => {
              const contact = session.contacts as unknown as { external_id: string; name: string } | null;
              const flow = session.flows as unknown as { name: string } | null;
              const answers = Object.entries((session.answers ?? {}) as Record<string, unknown>);
              return (
                <li key={session.id}>
                  <span>
                    <strong>{contact?.name || `+${contact?.external_id ?? ""}`}</strong> {flow?.name ?? "Deleted form"}{" "}
                    {session.status === "completed" ? <Pill tone="ink">Answered</Pill> : <Pill>Sent</Pill>}
                    <span className="anc-table-sub">
                      {when(session.completed_at ?? session.created_at, settings.time_zone, now)}
                    </span>
                    {answers.length > 0 && (
                      <dl className="anc-key-list">
                        {answers.map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{String(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
