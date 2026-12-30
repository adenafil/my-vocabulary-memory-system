import { z } from "zod";
import { recognitionValues } from "../../db/schema";

export const encounterIdSchema = z.strictObject({ encounterId: z.uuid() });

const encounterFields = {
  surfaceForm: z.string().trim().max(200).nullable().optional(),
  meaningInContext: z.string().trim().max(10_000).nullable().optional(),
  recognition: z.enum(recognitionValues).nullable().optional(),
  note: z.string().trim().max(10_000).nullable().optional(),
};

export const createEncounterSchema = z.strictObject({
  termId: z.uuid(),
  /** The merged frame the term was linked from; null means the primary frame. */
  captureMediaId: z.uuid().nullable().optional(),
  /** Paragraph inside the capture's Thread the term was linked from. */
  threadItemId: z.uuid().nullable().optional(),
  ...encounterFields,
});

export const importEncounterItemSchema = z.strictObject({
  /** An existing term chosen in the preview; null or omitted resolves by canonical form and part of speech. */
  termId: z.uuid().nullable().optional(),
  canonicalForm: z.string().trim().min(1).max(200),
  partOfSpeech: z.string().trim().max(100).nullable().optional(),
  ...encounterFields,
});

export const importEncountersSchema = z.strictObject({
  captureMediaId: z.uuid().nullable().optional(),
  threadItemId: z.uuid().nullable().optional(),
  /** Section 1 translation, saved to the paragraph when threadItemId is set, otherwise to the capture. */
  translation: z.string().trim().min(1).max(10_000).optional(),
  items: z.array(importEncounterItemSchema).max(50).default([]),
}).superRefine((input, context) => {
  if (input.items.length === 0 && input.translation === undefined) {
    context.addIssue({
      code: "custom",
      path: ["items"],
      message: "Add at least one vocabulary item or a translation.",
    });
  }
});

export type ImportEncountersInput = z.infer<typeof importEncountersSchema>;

export const updateEncounterSchema = z.strictObject({
  termId: z.uuid().optional(),
  ...encounterFields,
}).refine(
  (input) => Object.keys(input).length > 0,
  { message: "At least one field is required." },
);
