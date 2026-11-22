import { ArrowRight } from "@phosphor-icons/react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Sticker } from "@/components/ui/sticker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { recognitionLabel } from "@/lib/tones";
import { formatDate } from "@/lib/utils";
import type { Recognition, TermReview } from "@/types/api";
import { RECOGNITION_ORDER } from "./review-stats";

type ReviewFilter = "all" | Recognition;

function countByRecognition(reviews: TermReview[]): Record<Recognition, number> {
  return reviews.reduce<Record<Recognition, number>>((counts, review) => {
    counts[review.recognition] += 1;
    return counts;
  }, { unknown: 0, familiar: 0, uncertain: 0, known: 0 });
}

export function TermReviewHistory({ reviews, termId, termSearch }: { reviews: TermReview[]; termId: string; termSearch: string }) {
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const counts = countByRecognition(reviews);
  const ordered = [...reviews].sort((left, right) =>
    new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() || right.id.localeCompare(left.id),
  );
  const filtered = filter === "all" ? ordered : ordered.filter((review) => review.recognition === filter);
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  const groups = filtered.reduce<Array<{ label: string; reviews: TermReview[] }>>((result, review) => {
    const label = monthLabel.format(new Date(review.createdAt));
    const last = result.at(-1);
    if (last?.label === label) last.reviews.push(review);
    else result.push({ label, reviews: [review] });
    return result;
  }, []);

  return <section className="mt-10 border-t-2 border-ink pt-8">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-2xl font-black">Every check-in</h2>
        <p className="mt-1 text-sm text-muted-foreground">Deliberate reviews, newest first.</p>
      </div>
      <Sticker tone="purple">{reviews.length.toLocaleString()} total</Sticker>
    </div>

    {reviews.length > 0 && <Tabs value={filter} onValueChange={(value) => setFilter(value as ReviewFilter)} className="mt-4">
      <TabsList className="flex w-full sm:inline-flex sm:w-auto">
        <TabsTrigger value="all" className="flex-1 sm:flex-none">All <span className="ml-1.5 font-mono text-[0.6875rem] opacity-70">{reviews.length}</span></TabsTrigger>
        {RECOGNITION_ORDER.map((recognition) => <TabsTrigger key={recognition} value={recognition} className="flex-1 sm:flex-none">
          {recognitionLabel[recognition]} <span className="ml-1.5 font-mono text-[0.6875rem] opacity-70">{counts[recognition]}</span>
        </TabsTrigger>)}
      </TabsList>
    </Tabs>}

    {filtered.length === 0
      ? reviews.length === 0
        ? <div className="mt-6 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center">
          <p className="font-black">No deliberate check-ins yet.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Ratings and notes you save from the Review flow land here, separate from the encounter timeline.</p>
          <Button asChild variant="secondary" size="sm" className="mt-4"><Link to="/review">Start reviewing <ArrowRight weight="bold" /></Link></Button>
        </div>
        : <div className="mt-6 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">
          <p>No check-ins rated {filter === "all" ? "yet" : recognitionLabel[filter]}.</p>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setFilter("all")}>Show all check-ins</Button>
        </div>
      : <div className="mt-6 space-y-8">
        {groups.map((group) => <section key={group.label}>
          <h3 className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">{group.label}</h3>
          <ol className="mt-3 divide-y-2 divide-border border-y-2 border-border">
            {group.reviews.map((review) => <li key={review.id} className="py-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <RecognitionBadge value={review.recognition} />
                <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{formatDate(review.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
                {review.encounter && <Link
                  to={{ pathname: `/terms/${termId}`, search: termSearch, hash: `#encounter-${review.encounter.id}` }}
                  className="min-w-0 truncate text-sm text-muted-foreground underline decoration-2 underline-offset-4 hover:text-foreground"
                >on “{review.encounter.surfaceForm || "this moment"}”</Link>}
              </div>
              {review.note && <MarkdownText value={review.note} className="mt-2 text-sm leading-relaxed" />}
            </li>)}
          </ol>
        </section>)}
      </div>}
  </section>;
}
