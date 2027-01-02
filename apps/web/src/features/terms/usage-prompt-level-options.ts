import type { UsagePromptLevel } from "./usage-prompt";

export const USAGE_PROMPT_LEVEL_LABELS: Record<UsagePromptLevel, string> = {
  a1: "A1",
  a2: "A2",
  b1: "B1",
  b2: "B2",
  c1: "C1",
  c2: "C2",
  mixed: "Mixed",
};

export const USAGE_PROMPT_LEVEL_SUMMARIES: Record<UsagePromptLevel, string> = {
  a1: "Very short, everyday phrases.",
  a2: "Simple sentences about familiar topics.",
  b1: "Everyday sentences with common vocabulary.",
  b2: "Clear, standard English with some complex sentences.",
  c1: "Fluent and nuanced with less common vocabulary.",
  c2: "Precise, idiomatic, near-native phrasing.",
  mixed: "Six sentences, one at each level from A1 to C2.",
};
