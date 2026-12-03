import type { ShowcaseEntry } from "@/lib/showcase";

const columns = ["Label", "What it does", "What you can try live", "Built with"] as const;

/** Every build in a list as one table. On phones each row stacks into labelled lines (the Studio site's .cost-table). */
export function BuildsTable({ entries, caption }: { entries: ShowcaseEntry[]; caption: string }) {
  return (
    <div className="anc-table-card">
      <table className="anc-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Build</th>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.slug}>
              <th scope="row">{entry.name}</th>
              <td data-label="Label">{entry.label}</td>
              <td data-label="What it does">{entry.description}</td>
              <td data-label="What you can try live">{entry.tryLive}</td>
              <td data-label="Built with">{entry.builtWith}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
