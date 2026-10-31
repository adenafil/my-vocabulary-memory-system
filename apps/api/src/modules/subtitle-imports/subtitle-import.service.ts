import { AppError } from "../../http/errors";
import type { CaptureSessionRepository } from "../capture-sessions/capture-session.repository";
import type { SubtitleImportRepository, SubtitleImportView } from "./subtitle-import.repository";
import {
  decodeSubtitleFile,
  MAX_SUBTITLE_CUES,
  MAX_SUBTITLE_FILE_BYTES,
  parseSrtDocument,
} from "./subtitle-parser";

export type UploadSubtitleInput = {
  bytes: Uint8Array;
  originalFilename: string | null;
  captureSessionId?: string | null;
};

export class SubtitleImportService {
  constructor(
    private readonly repository: SubtitleImportRepository,
    private readonly sessions: CaptureSessionRepository,
  ) {}

  async upload(input: UploadSubtitleInput): Promise<SubtitleImportView> {
    if (input.bytes.byteLength === 0) {
      throw new AppError("EMPTY_SUBTITLE_FILE", "The uploaded subtitle file is empty.", 400);
    }
    if (input.bytes.byteLength > MAX_SUBTITLE_FILE_BYTES) {
      throw new AppError("SUBTITLE_FILE_TOO_LARGE", "The subtitle file exceeds the size limit.", 413);
    }

    let content: string;
    try {
      content = decodeSubtitleFile(input.bytes);
    } catch {
      throw new AppError("INVALID_SUBTITLE_ENCODING", "The subtitle file must be UTF-8 text.", 400);
    }

    const parsed = parseSrtDocument(content);
    if (parsed.truncated) {
      throw new AppError(
        "SUBTITLE_TOO_MANY_CUES",
        `The subtitle file has more than ${MAX_SUBTITLE_CUES.toLocaleString("en-US")} cues.`,
        400,
      );
    }
    if (parsed.cues.length === 0) {
      throw new AppError("SUBTITLE_NO_CUES", "No subtitle cues with text were found.", 400);
    }

    const captureSessionId = input.captureSessionId ?? null;
    if (captureSessionId && !(await this.sessions.findById(captureSessionId))) {
      throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    }

    const importId = crypto.randomUUID();
    const uploadBatchId = crypto.randomUUID();
    const originalFilename = subtitleFilename(input.originalFilename);
    await this.repository.create({
      id: importId,
      captureSessionId,
      uploadBatchId,
      originalFilename,
      cues: parsed.cues.map((cue) => ({
        id: crypto.randomUUID(),
        ...cue,
      })),
    });

    const created = await this.repository.findById(importId);
    if (!created) throw new Error("Subtitle import could not be read after creation.");
    return created;
  }

  async get(id: string): Promise<SubtitleImportView> {
    const record = await this.repository.findById(id);
    if (!record) throw new AppError("SUBTITLE_IMPORT_NOT_FOUND", "Subtitle import was not found.", 404);
    return record;
  }

  listActive(input?: { captureSessionId?: string }): Promise<SubtitleImportView[]> {
    return this.repository.listActive(input);
  }

  async cancel(id: string): Promise<SubtitleImportView> {
    const record = await this.repository.cancel(id);
    if (!record) throw new AppError("SUBTITLE_IMPORT_NOT_FOUND", "Subtitle import was not found.", 404);
    return record;
  }
}

function subtitleFilename(value: string | null): string {
  const basename = value?.split(/[\\/]/).pop()?.trim();
  return (basename || "subtitles.srt").slice(0, 500);
}
