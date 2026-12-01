import { ArrowLeft } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listTermReviews } from "@/features/reviews/review-api";
import { buildReviewStats, buildWeeklyReviewBuckets } from "@/features/reviews/review-stats";
import { TermReviewHistory } from "@/features/reviews/term-review-history";
import { TermReviewStatsPanel } from "@/features/reviews/term-review-stats";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate } from "@/lib/utils";

export function TermReviewsPage() {
  const { termId = "" } = useParams();
  const [params] = useSearchParams();
  const termSearch = params.toString();
  const termLink = termSearch ? `/terms/${termId}?${termSearch}` : `/terms/${termId}`;
  const reviews = useQuery({ queryKey: ["term-reviews", termId], queryFn: () => listTermReviews(termId), enabled: Boolean(termId) });
  usePageTitle(reviews.data ? `${reviews.data.term.canonicalForm} reviews` : "Review history");

  if (reviews.isPending) {
    return <main data-page="reviews" className="mx-auto w-full max-w-[1100px] px-4 py-8 md:px-8 md:py-16">
      <Skeleton className="h-11 w-36" />
      <Skeleton className="mt-8 h-24" />
      <Skeleton className="mt-8 h-40" />
      <Skeleton className="mt-6 h-96" />
    </main>;
  }

  if (reviews.isError || !reviews.data) {
    return <main data-page="reviews" className="mx-auto w-full max-w-[1100px] px-4 py-8 md:px-8 md:py-16">
      <Alert>{reviews.error?.message ?? "Review history could not be loaded."}</Alert>
      <Button asChild variant="secondary" className="mt-4"><Link to={termLink}><ArrowLeft /> Back to term</Link></Button>
    </main>;
  }

  const { term, reviews: list } = reviews.data;
  const stats = buildReviewStats(list);
  const buckets = buildWeeklyReviewBuckets(list);

  return <main data-page="reviews" className="mx-auto w-full max-w-[1100px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <div className="flex flex-wrap items-center gap-3">
      <Button asChild variant="ghost"><Link to={termLink}><ArrowLeft /> Back to term</Link></Button>
    </div>
    <header data-page-header className="mt-6 border-b-2 border-ink pb-8">
      <div className="broadsheet-page-meta">
        <p className="broadsheet-kicker">Section B · Terms</p>
        <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page B4</p>
      </div>
      <p className="broadsheet-kicker mt-1">Review History</p>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="min-w-0 break-words text-[clamp(2.5rem,9vw,5rem)] font-black leading-[0.9] tracking-[-0.045em]">{term.canonicalForm}</h1>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {term.partOfSpeech && <Badge variant="secondary">{term.partOfSpeech}</Badge>}
      </div>
      <p data-page-dek className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">Deliberate check-ins, kept apart from the encounter timeline. Every rating here came from the Review flow.</p>
    </header>

    <TermReviewStatsPanel stats={stats} buckets={buckets} />
    <TermReviewHistory reviews={list} termId={termId} termSearch={termSearch} />
    <nav className="broadsheet-more" aria-label="More in Terms">
      <p className="broadsheet-kicker">More in Terms</p>
      <div>
        <Link to={termLink}>Back to the entry <span aria-hidden>→</span></Link>
        <Link to="/terms">All terms <span aria-hidden>→</span></Link>
        <Link to="/review">The review desk <span aria-hidden>→</span></Link>
      </div>
    </nav>
  </main>;
}
