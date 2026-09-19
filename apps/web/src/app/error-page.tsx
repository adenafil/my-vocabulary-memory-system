import { WarningDiamond } from "@phosphor-icons/react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";
import { Button } from "@/components/ui/button";

export function ErrorPage({ notFound = false }: { notFound?: boolean }) {
  const error = useRouteError();
  const message = notFound || (isRouteErrorResponse(error) && error.status === 404) ? "That page does not exist." : error instanceof Error ? error.message : "Something went wrong.";
  return <main className="paper-grid grid min-h-dvh place-items-center p-6"><section className="max-w-lg border-2 border-ink bg-card p-8 shadow-hard-xl"><WarningDiamond size={48} weight="fill" className="text-primary" /><p className="mt-8 font-mono text-xs font-bold uppercase tracking-[0.14em] text-primary">Archive interruption</p><h1 className="mt-3 text-4xl font-black tracking-[-0.04em]">We lost the thread.</h1><p className="mt-4 leading-relaxed text-muted-foreground">{message}</p><Button asChild className="mt-8"><Link to="/inbox">Return to inbox</Link></Button></section></main>;
}
