import Link from "next/link";
import { Empty, MoreLink, Pill, when } from "@/components/ui";
import { listSteps, mustAnswer } from "@/lib/answers";
import type { Channel } from "@/lib/domain";
import { getSettings } from "@/lib/settings";
import { staffClient } from "@/lib/supabase/server";

const areaNames: Record<string, string> = {
  campaign: "Campaigns",
  messaging: "Messaging",
  automation: "Automation",
  webhook: "Webhook",
  templates: "Templates",
  flows: "Flows",
  media: "Media",
  api: "API",
  system: "System",
  posting: "Posting",
  connect: "Connections",
  leads: "Leads"
};

/** The activity log, newest first, filtered by area with links (the page's `area` search param). */
export async function LogList({
  channel,
  area,
  path,
  more = ""
}: {
  channel: Channel | null;
  area: string;
  path: string;
  more?: string;
}) {
  const steps = listSteps(more, 10);
  const [settings, supabase] = await Promise.all([getSettings(), staffClient()]);
  let query = supabase
    .from("logs")
    .select("id, area, level, body, created_at")
    .order("id", { ascending: false })
    .limit(steps * 100);
  if (channel) query = query.or(`channel.eq.${channel},channel.is.null`);
  if (area in areaNames) query = query.eq("area", area);
  const { data, error } = await query;
  mustAnswer({ error });
  const now = new Date();
  const link = (value: string) => (value ? `${path}?area=${value}#logs` : `${path}#logs`);
  return (
    <section className="anc-box" aria-labelledby="logs-title" id="logs">
      <h2 id="logs-title">Logs</h2>
      <nav className="anc-filters" aria-label="Show logs for">
        <Link className="anc-chip" href={link("")} aria-current={area in areaNames ? undefined : "page"} scroll={false}>
          Everything
        </Link>
        {Object.entries(areaNames).map(([id, name]) => (
          <Link
            key={id}
            className="anc-chip"
            href={link(id)}
            aria-current={area === id ? "page" : undefined}
            scroll={false}
          >
            {name}
          </Link>
        ))}
      </nav>
      {(data ?? []).length === 0 ? (
        <Empty>Nothing logged yet.</Empty>
      ) : (
        <ol className="anc-rows anc-activity">
          {(data ?? []).map((row) => (
            <li key={row.id}>
              <time dateTime={row.created_at}>{when(row.created_at, settings.time_zone, now)}</time>
              <span>
                {row.level === "error" && <Pill tone="red">Problem</Pill>}{" "}
                <Pill>{areaNames[row.area] ?? row.area}</Pill> {row.body}
              </span>
            </li>
          ))}
        </ol>
      )}
      {(data ?? []).length >= steps * 100 && steps < 10 && (
        <MoreLink href={`${path}?${area in areaNames ? `area=${area}&` : ""}more=${steps + 1}#logs`}>
          Show older logs
        </MoreLink>
      )}
    </section>
  );
}
