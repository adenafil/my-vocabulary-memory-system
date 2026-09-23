import { Shuffle } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CaptureSort } from "./capture-api";

export const captureSortOptions: Array<{ value: CaptureSort; label: string }> = [
  { value: "default", label: "Default order" },
  { value: "oldest", label: "Oldest first" },
  { value: "newest", label: "Newest first" },
  { value: "random", label: "Random" },
];

export function CaptureSortControl({ sort, onSortChange, onReshuffle }: { sort: CaptureSort; onSortChange: (sort: CaptureSort) => void; onReshuffle: () => void }) {
  return <div className="flex w-full items-center gap-2 sm:w-auto">
    <Select value={sort} onValueChange={value => onSortChange(value as CaptureSort)}>
      <SelectTrigger aria-label="Sort captures" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
      <SelectContent>{captureSortOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
    {sort === "random" && <Button type="button" variant="secondary" size="sm" onClick={onReshuffle} aria-label="Reshuffle random order"><Shuffle /> Reshuffle</Button>}
  </div>;
}
