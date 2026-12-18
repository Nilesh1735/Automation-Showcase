import type { Metadata } from "next";
import Link from "next/link";
import { cancelCampaignAction, createCampaignAction } from "@/app/actions/campaigns";
import { ActionForm } from "@/components/ActionForm";
import { CampaignBuilder } from "@/components/CampaignBuilder";
import { LiveRefresh } from "@/components/LiveRefresh";
import { Empty, Notice, Pill, param, Stats, ViewHead, when } from "@/components/ui";
import { utcToZonedInput } from "@/lib/domain";
import { isUuid } from "@/lib/forms";
import { getSettings } from "@/lib/settings";
import { requireAdmin } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { templateOptions } from "@/lib/template-options";

export const metadata: Metadata = { title: "Bulk campaigns" };

const statusNames: Record<string, string> = {
  scheduled: "Scheduled",
  sending: "Sending",
  done: "Finished",
  cancelled: "Stopped"
};

export default async function Page(props: PageProps<"/whatsapp/campaigns">) {
  await requireAdmin();
  const query = await props.searchParams;
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  const [{ data: campaigns }, { data: templates }, { data: connection }] = await Promise.all([
    supabase
      .from("campaigns")
      .select("id, name, status, send_at, finished_at, created_at, templates(name)")
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("templates")
      .select("id, name, language, category, status, components")
      .eq("status", "APPROVED")
      .order("name"),
    supabase.from("connections").select("connected").eq("kind", "whatsapp").maybeSingle()
  ]);
  const list = campaigns ?? [];
  const { data: stats } = list.length
    ? await supabase.rpc("campaign_stats", { p_ids: list.map((item) => item.id) })
    : { data: [] as { campaign_id: string; status: string; total: number }[] };
  const counts = (campaignId: string) => {
    const get = (status: string) =>
      Number(
        (stats ?? []).find(
          (row: { campaign_id: string; status: string }) => row.campaign_id === campaignId && row.status === status
        )?.total ?? 0
      );
    const read = get("read");
    const delivered = get("delivered") + read;
    const sent = get("sent") + delivered;
    return { waiting: get("pending"), sent, delivered, read, failed: get("failed"), skipped: get("skipped") };
  };
  const options = templateOptions(templates ?? []);
  const selectedId = param(query.campaign);
  const selected = isUuid(selectedId) ? list.find((item) => item.id === selectedId) : undefined;
  const { data: recipients } = selected
    ? await supabase
        .from("campaign_recipients")
        .select("id, phone, name, status, error, sent_at")
        .eq("campaign_id", selected.id)
        .order("id")
        .limit(200)
    : { data: null };
  const now = new Date();
  const inAnHour = new Date(now.getTime() + 60 * 60_000);
  inAnHour.setUTCMinutes(0, 0, 0);

  return (
    <div className="anc-social-view">
      <LiveRefresh scope="quiet" />
      <ViewHead
        title="Bulk campaigns"
        text="Send an approved template to a list of people, now or later. Replies arrive in Live chat."
      />
      {!connection?.connected && (
        <Notice href="/whatsapp/setup" link="Open API setup">
          Connect WhatsApp first.
        </Notice>
      )}
      <section className="anc-table-card" aria-labelledby="campaign-list">
        <h2 id="campaign-list" className="visually-hidden">
          Campaigns
        </h2>
        {list.length === 0 ? (
          <Empty>No campaigns yet.</Empty>
        ) : (
          <div className="anc-table-wrap">
            <table className="anc-table anc-social-table">
              <thead>
                <tr>
                  <th scope="col">Campaign</th>
                  <th scope="col">Status</th>
                  <th scope="col">Sent</th>
                  <th scope="col">Delivered</th>
                  <th scope="col">Read</th>
                  <th scope="col">Not sent</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((item) => {
                  const count = counts(item.id);
                  const template = (item.templates as unknown as { name: string } | null)?.name ?? "Deleted template";
                  return (
                    <tr key={item.id}>
                      <th scope="row">
                        <Link className="anc-inline-link" href={`/whatsapp/campaigns?campaign=${item.id}#report`}>
                          {item.name}
                        </Link>
                        <span className="anc-table-sub">
                          {template}. {item.status === "scheduled" ? "Sends" : "Started"}{" "}
                          {when(item.send_at, settings.time_zone, now)}
                        </span>
                      </th>
                      <td>
                        <Pill tone={item.status === "sending" ? "ink" : "plain"}>
                          {statusNames[item.status] ?? item.status}
                        </Pill>
                        {count.waiting > 0 && item.status !== "cancelled" && (
                          <span className="anc-table-sub">{count.waiting} waiting</span>
                        )}
                      </td>
                      <td>{count.sent}</td>
                      <td>{count.delivered}</td>
                      <td>{count.read}</td>
                      <td>
                        {count.failed + count.skipped}
                        {count.skipped > 0 && (
                          <span className="anc-table-sub">{count.skipped} opted out or not opted in</span>
                        )}
                      </td>
                      <td>
                        <span className="anc-row-actions">
                          {(item.status === "scheduled" || item.status === "sending") && (
                            <ActionForm
                              action={cancelCampaignAction}
                              className="anc-row-actions"
                              submit="Stop"
                              busy="Stopping..."
                              buttonClass="anc-button anc-button-small anc-button-ghost"
                              confirm={`Stop ${item.name}? Messages not yet sent won't go.`}
                            >
                              <input type="hidden" name="campaign" value={item.id} />
                            </ActionForm>
                          )}
                          <a
                            className="anc-button anc-button-small anc-button-ghost"
                            href={`/api/export/campaign?id=${item.id}`}
                            download
                          >
                            Report
                          </a>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selected && (
        <section className="anc-box" id="report" aria-labelledby="report-title">
          <h2 id="report-title">{selected.name}</h2>
          <Stats
            label="Campaign results"
            items={[
              ["Sent", counts(selected.id).sent],
              ["Delivered", counts(selected.id).delivered],
              ["Read", counts(selected.id).read],
              ["Failed", counts(selected.id).failed]
            ]}
          />
          <ul className="anc-rows">
            {(recipients ?? []).map((row) => (
              <li key={row.id}>
                <span>
                  +{row.phone} {row.name}{" "}
                  <Pill tone={row.status === "failed" ? "red" : row.status === "read" ? "ink" : "plain"}>
                    {row.status}
                  </Pill>
                  {row.error && <span className="anc-table-sub">{row.error}</span>}
                </span>
              </li>
            ))}
          </ul>
          {(recipients ?? []).length === 200 && (
            <p className="anc-field-help">Showing the first 200. Download the report for everyone.</p>
          )}
        </section>
      )}
      <section className="anc-box" aria-labelledby="campaign-new">
        <h2 id="campaign-new">New campaign</h2>
        {options.length === 0 ? (
          <Notice href="/whatsapp/templates" link="Open templates">
            Campaigns need an approved template.
          </Notice>
        ) : (
          <ActionForm
            action={createCampaignAction}
            submit="Save the campaign"
            busy="Saving..."
            resetOnDone
            confirm="Send this campaign? Meta charges for each message delivered."
          >
            <CampaignBuilder templates={options} defaultTime={utcToZonedInput(inAnHour, settings.time_zone)} />
          </ActionForm>
        )}
      </section>
    </div>
  );
}
