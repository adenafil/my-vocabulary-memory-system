import { Badge } from "@/components/ui/badge";
import type { Recognition } from "@/types/api";

export function RecognitionBadge({ value }: { value: Recognition | null }) {
  if (!value) return <Badge variant="outline">not assessed</Badge>;
  return <Badge variant={value === "known" ? "default" : "secondary"}>{value}</Badge>;
}
