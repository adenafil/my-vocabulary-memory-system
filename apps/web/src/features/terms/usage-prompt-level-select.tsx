import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { USAGE_PROMPT_LEVELS, type UsagePromptLevel } from "./usage-prompt";

const LEVEL_LABELS: Record<UsagePromptLevel, string> = {
  b1: "B1",
  b2: "B2",
  c1: "C1",
  c2: "C2",
  mixed: "Mixed",
};

export function UsagePromptLevelSelect({
  value,
  onChange,
  className,
}: {
  value: UsagePromptLevel;
  onChange: (value: UsagePromptLevel) => void;
  className?: string;
}) {
  return <Select value={value} onValueChange={next => onChange(next as UsagePromptLevel)}>
    <SelectTrigger aria-label="Example level" className={className ?? "w-28"}><SelectValue /></SelectTrigger>
    <SelectContent>
      {USAGE_PROMPT_LEVELS.map(level => <SelectItem key={level} value={level}>{LEVEL_LABELS[level]}</SelectItem>)}
    </SelectContent>
  </Select>;
}
