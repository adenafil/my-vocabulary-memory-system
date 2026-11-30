import { ArrowRight } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link, type To } from "react-router";
import { EDITION_COPY } from "./edition-copy";

/** A single contextual "Baca juga" line, marked with Tempo's stop-press red. */
export function AlsoRead({ to, children }: { to: To; children: ReactNode }) {
  return <p className="broadsheet-also-read">
    <span lang="id" title={EDITION_COPY.alsoRead.en}>{EDITION_COPY.alsoRead.id}</span>
    <Link to={to}>{children} <ArrowRight weight="regular" aria-hidden /></Link>
  </p>;
}
