import { useQuery } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { DueForecastPanel } from "@/features/stats/due-forecast";
import { MovementPanel } from "@/features/stats/movement-panel";
import { ReviewHoursPanel } from "@/features/stats/review-habits";
import { WeeklyRecap } from "@/features/stats/weekly-recap";
import { getStatsLearning } from "@/features/terms/term-api";

/** The default-view summary: this week as one sentence, a streak, and daily bars. */
export function LearningSection() {
  const learning = useQuery({ queryKey: ["stats-learning"], queryFn: getStatsLearning });

  if (learning.isPending) return <section aria-label="Learning insights" className="mt-10">
    <Skeleton className="h-80 rounded-2xl" />
  </section>;

  if (learning.isError) return <section aria-label="Learning insights" className="mt-10"><Alert>{learning.error.message}</Alert></section>;

  const data = learning.data;
  return <section aria-label="Learning insights" className="mt-10">
    <WeeklyRecap current={data.recap.current} previous={data.recap.previous} streak={data.streak} />
  </section>;
}

/** The deeper learning charts, shown inside the collapsed detail disclosure. */
export function LearningDetail() {
  const learning = useQuery({ queryKey: ["stats-learning"], queryFn: getStatsLearning });

  if (learning.isPending) return <section aria-label="Learning detail" className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-96 rounded-2xl" /><Skeleton className="h-96 rounded-2xl" /></div>
    <Skeleton className="h-96 rounded-2xl" />
  </section>;

  if (learning.isError) return <section aria-label="Learning detail"><Alert>{learning.error.message}</Alert></section>;

  const data = learning.data;
  return <section aria-label="Learning detail" className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-2">
      <DueForecastPanel forecast={data.forecast} intervalDays={data.intervalDays} />
      <ReviewHoursPanel hours={data.hours} />
    </div>
    <MovementPanel movement={data.movement} />
  </section>;
}
