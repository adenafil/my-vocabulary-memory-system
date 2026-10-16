import { Sticker } from "@/components/ui/sticker";
import { recognitionTone } from "@/lib/tones";
import type { Recognition } from "@/types/api";

export function RecognitionBadge({ value }: { value: Recognition | null }) {
  return <Sticker tone={recognitionTone(value)}>{value ?? "not assessed"}</Sticker>;
}
