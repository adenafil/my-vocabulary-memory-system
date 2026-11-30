import type { ReactNode } from "react";

/**
 * The right-hand rail of a Broadsheet story: tools first, then the index of
 * related reading. It only exists when the page has room for a second column
 * (1280px and up); below that the same links sit inline.
 */
export function ArticleRail({ children }: { children: ReactNode }) {
  return <aside className="broadsheet-article-rail" aria-label="Story sidebar">
    <div className="broadsheet-rail-sticky">{children}</div>
  </aside>;
}

export function ArticleRailSection({ kicker, title, children }: { kicker: string; title?: string; children: ReactNode }) {
  return <section className="broadsheet-rail-section">
    <p className="broadsheet-kicker">{kicker}</p>
    {title && <h2>{title}</h2>}
    {children}
  </section>;
}
