import { useQuery } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { DueForecastPanel } from "@/features/stats/due-forecast";
import { MovementPanel } from "@/features/stats/movement-panel";
import { ReviewHoursPanel, TroubleTermsPanel } from "@/features/stats/review-habits";
import { WeeklyRecap } from "@/features/stats/weekly-recap";
import { getStatsLearning } from "@/features/terms/term-api";

export function LearningSection() {
  const learning = useQuery({ queryKey: ["stats-learning"], queryFn: getStatsLearning });

  if (learning.isPending) return <section aria-label="Learning insights" className="mt-10 space-y-6">
    <Skeleton className="h-80 rounded-2xl" />
    <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-64 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>
  </section>;

  if (learning.isError) return <section aria-label="Learning insights" className="mt-10"><Alert>{learning.error.message}</Alert></section>;

  const data = learning.data;
  return <section aria-label="Learning insights" className="mt-10 space-y-6">
    <WeeklyRecap current={data.recap.current} previous={data.recap.previous} streak={data.streak} />
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <DueForecastPanel forecast={data.forecast} />
      <ReviewHoursPanel hours={data.hours} />
    </div>
    <MovementPanel movement={data.movement} />
    <TroubleTermsPanel trouble={data.trouble} />
  </section>;
}
