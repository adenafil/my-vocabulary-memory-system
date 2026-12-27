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

export const updateEncounterSchema = z.strictObject({
  termId: z.uuid().optional(),
  ...encounterFields,
}).refine(
  (input) => Object.keys(input).length > 0,
  { message: "At least one field is required." },
);
