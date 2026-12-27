import type { Metadata } from "next";
import Link from "next/link";
import { directTemplateAction, directTextAction } from "@/app/actions/inbox";
import { ActionForm } from "@/components/ActionForm";
import { TemplateFields } from "@/components/TemplateFields";
import { Empty, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { isUuid } from "@/lib/forms";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { templateOptions } from "@/lib/template-options";

export const metadata: Metadata = { title: "Direct message" };

export default async function Page(props: PageProps<"/whatsapp/direct">) {
  const staff = await requireStaff();
  const leadId = param((await props.searchParams).lead);
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const [{ data: templates }, { data: connection }, { data: recent }, { data: lead }] = await Promise.all([
    supabase
      .from("templates")
      .select("id, name, language, category, status, components")
      .eq("status", "APPROVED")
      .order("name"),
    supabase.from("connections").select("connected").eq("kind", "whatsapp").maybeSingle(),
    supabase
      .from("messages")
      .select("id, body, note, status, error, created_at, conversation_id, conversations(contacts(external_id, name))")
      .eq("direction", "out")
      .like("note", "Direct message%")
      .order("created_at", { ascending: false })
      .limit(20),
    // Opened from a lead with no chat yet: its number and name are filled in.
    isUuid(leadId)
      ? supabase.from("leads").select("name, phone").eq("id", leadId).maybeSingle()
      : Promise.resolve({ data: null })
  ]);
  const options = templateOptions(templates ?? []);
  const now = new Date();
  return (
    <div className="anc-social-view">
      <ViewHead
        title="Direct message"
        text="Message any WhatsApp number. Start with an approved template; free text works only within 24 hours of their last message."
      />
      {!connection?.connected && (
        <Notice href="/whatsapp/setup" link={staff.role !== "agent" ? "Open API setup" : undefined}>
          WhatsApp isn&apos;t connected, so messages can&apos;t go out.
        </Notice>
      )}
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="direct-template">
          <h2 id="direct-template">Send a template</h2>
          {options.length === 0 ? (
            <Notice href="/whatsapp/templates" link={staff.role !== "agent" ? "Open templates" : undefined}>
              No approved templates yet. Meta must approve a template before it can start a chat.
            </Notice>
          ) : (
            <ActionForm action={directTemplateAction} submit="Send" busy="Sending..." resetOnDone>
              <label htmlFor="direct-phone">Number with country code</label>
              <input
                id="direct-phone"
                name="phone"
                defaultValue={lead?.phone ?? ""}
                inputMode="tel"
                placeholder="919876543210"
                autoComplete="off"
                required
              />
              <label htmlFor="direct-name">Name (optional)</label>
              <input id="direct-name" name="name" maxLength={120} defaultValue={lead?.name ?? ""} autoComplete="off" />
              <TemplateFields templates={options} />
            </ActionForm>
          )}
        </section>
        <section className="anc-box" aria-labelledby="direct-text">
          <h2 id="direct-text">Send text</h2>
          <p className="anc-field-help">Only for someone who wrote to you in the last 24 hours.</p>
          <ActionForm action={directTextAction} submit="Send" busy="Sending..." resetOnDone>
            <label htmlFor="text-phone">Number with country code</label>
            <input
              id="text-phone"
              name="phone"
              inputMode="tel"
              placeholder="919876543210"
              autoComplete="off"
              required
            />
            <label htmlFor="text-body">Message</label>
            <textarea id="text-body" name="text" rows={4} maxLength={4096} required />
          </ActionForm>
        </section>
      </div>
      <section className="anc-box" aria-labelledby="direct-recent">
        <h2 id="direct-recent">Recent direct messages</h2>
        {(recent ?? []).length === 0 ? (
          <Empty>None sent yet.</Empty>
        ) : (
          <ol className="anc-rows anc-activity">
            {(recent ?? []).map((row) => {
              const contact = (
                row.conversations as unknown as { contacts: { external_id: string; name: string } } | null
              )?.contacts;
              return (
                <li key={row.id}>
                  <time dateTime={row.created_at}>{when(row.created_at, settings.time_zone, now)}</time>
                  <span>
                    <Link className="anc-inline-link" href={`/whatsapp/chat?c=${row.conversation_id}`}>
                      {contact?.name || `+${contact?.external_id ?? ""}`}
                    </Link>{" "}
                    {row.status === "failed" ? <Pill tone="red">Not sent</Pill> : <Pill>{row.status}</Pill>} {row.note}
                    {row.status === "failed" && row.error ? `. ${row.error}` : ""}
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
