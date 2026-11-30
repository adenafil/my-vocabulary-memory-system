import type { ReactNode } from "react";
import { EDITION_COPY } from "./edition-copy";

export type SummaryItem = { label: string; value: ReactNode };

/**
 * "Ikhtisar" — Tempo's at-a-glance box. It never invents a point: the caller
 * passes only the facts the record actually holds, and the box disappears
 * when fewer than two are available.
 */
export function ArticleSummary({ items }: { items: SummaryItem[] }) {
  const present = items.filter(item => item.value !== null && item.value !== undefined && item.value !== "");
  if (present.length < 2) return null;
  return <aside className="broadsheet-summary" aria-labelledby="ikhtisar-title">
    <div className="broadsheet-summary-head">
      <h2 id="ikhtisar-title" lang="id">{EDITION_COPY.summary.id}</h2>
      <span>{EDITION_COPY.summary.en}</span>
    </div>
    <dl>
      {present.map(item => <div key={item.label}>
        <dt>{item.label}</dt>
        <dd>{item.value}</dd>
      </div>)}
    </dl>
  </aside>;
}
