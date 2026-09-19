export type CaptureStatus = "inbox" | "in_progress" | "curated" | "archived";
export type Recognition = "unknown" | "familiar" | "uncertain" | "known";

export type User = { id: string; username: string };

export type Term = {
  id: string;
  canonicalForm: string;
  normalizedForm: string;
  partOfSpeech: string | null;
  generalNote?: string | null;
};

export type Encounter = {
  id: string;
  captureId: string;
  termId: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: Recognition | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  term: Term;
};

export type Capture = {
  id: string;
  status: CaptureStatus;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  contextText: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: string | null;
  uploadedAt: string;
  curatedAt: string | null;
  updatedAt: string;
  thumbnailUrl?: string | null;
  imageUrl?: string;
  encounters?: Encounter[];
};

export type ApiErrorPayload = {
  error?: { code?: string; message?: string; requestId?: string };
};
