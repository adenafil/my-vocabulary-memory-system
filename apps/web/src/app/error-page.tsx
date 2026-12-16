import { OctagonExclamationPoint } from "lucide-react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";
import { Button } from "@/components/ui/button";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { usePageTitle } from "@/lib/use-page-title";

export function ErrorPage({ notFound = false }: { notFound?: boolean }) {
  const error = useRouteError();
  const missing = notFound || (isRouteErrorResponse(error) && error.status === 404);
  usePageTitle(missing ? "Page not found" : "Something went wrong");
  const message = missing ? "That page does not exist." : error instanceof Error ? error.message : "Something went wrong.";
  return <main className="paper-grid grid min-h-dvh place-items-center p-6"><section className="album-card relative max-w-lg rounded-2xl border-2 border-ink bg-card p-8 shadow-hard-xl"><Sticker tone="pink" className="absolute -top-3.5 left-6">Archive interruption</Sticker><IconSticker tone="purple" size="lg"><OctagonExclamationPoint size={30} strokeWidth={2.25} /></IconSticker><h1 className="mt-5 text-4xl font-black tracking-[-0.04em]">We lost the thread.</h1><p className="mt-4 leading-relaxed text-muted-foreground">{message}</p><Button asChild className="mt-8"><Link to="/inbox">Return to inbox</Link></Button></section></main>;
}
