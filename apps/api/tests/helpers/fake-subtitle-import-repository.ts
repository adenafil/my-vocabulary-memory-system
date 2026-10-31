import type {
  CreateSubtitleImportInput,
  ImportCueResult,
  SubtitleImportRecord,
  SubtitleImportRepository,
  SubtitleImportStatus,
  SubtitleImportView,
} from "../../src/modules/subtitle-imports/subtitle-import.repository";

type FakeCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
  status: "pending" | "imported";
};

type FakeImport = SubtitleImportView & { cues: FakeCue[] };

export class FakeSubtitleImportRepository implements SubtitleImportRepository {
  readonly imports = new Map<string, FakeImport>();

  async create(input: CreateSubtitleImportInput): Promise<SubtitleImportRecord> {
    const now = new Date("2026-10-31T10:00:00.000Z");
    const record: FakeImport = {
      id: input.id,
      captureSessionId: input.captureSessionId,
      uploadBatchId: input.uploadBatchId,
      originalFilename: input.originalFilename,
      status: "queued",
      totalCues: input.cues.length,
      importedCues: 0,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      sessionName: null,
      cues: input.cues.map((cue) => ({ ...cue, status: "pending" })),
    };
    this.imports.set(record.id, record);
    return record;
  }

  async findById(id: string): Promise<SubtitleImportView | null> {
    return this.imports.get(id) ?? null;
  }

  async listActive(input?: { captureSessionId?: string }): Promise<SubtitleImportView[]> {
    return [...this.imports.values()]
      .filter((record) => record.status === "queued" || record.status === "processing")
      .filter((record) => !input?.captureSessionId || record.captureSessionId === input.captureSessionId)
      .sort((first, second) => first.createdAt.getTime() - second.createdAt.getTime());
  }

  async cancel(id: string): Promise<SubtitleImportView | null> {
    const record = this.imports.get(id);
    if (!record) return null;
    if (record.status === "queued" || record.status === "processing") {
      record.status = "canceled";
      record.updatedAt = new Date();
    }
    return record;
  }

  async findNextActive(): Promise<SubtitleImportRecord | null> {
    const active = await this.listActive();
    return active[0] ?? null;
  }

  async markProcessing(id: string): Promise<void> {
    const record = this.imports.get(id);
    if (record?.status === "queued") {
      record.status = "processing";
      record.updatedAt = new Date();
    }
  }

  async importNextCue(id: string): Promise<ImportCueResult> {
    const record = this.imports.get(id);
    if (!record || (record.status !== "queued" && record.status !== "processing")) return { status: "inactive" };
    const cue = record.cues.find((item) => item.status === "pending");
    if (!cue) {
      if (record.importedCues >= record.totalCues) {
        record.status = "completed";
        record.completedAt ??= new Date();
        return { status: "completed" };
      }
      const message = "Subtitle import has no pending cues but is incomplete.";
      record.status = "failed";
      record.errorMessage = message;
      return { status: "failed", message };
    }

    cue.status = "imported";
    record.importedCues += 1;
    record.status = record.importedCues >= record.totalCues ? "completed" : "processing";
    if (record.status === "completed") record.completedAt = new Date();
    record.updatedAt = new Date();
    return { status: "imported", cueId: cue.id, importedCues: record.importedCues, totalCues: record.totalCues };
  }

  async markFailed(id: string, message: string): Promise<void> {
    const record = this.imports.get(id);
    if (!record) return;
    record.status = "failed";
    record.errorMessage = message;
    record.updatedAt = new Date();
  }

  cues(id: string): FakeCue[] {
    return this.imports.get(id)?.cues ?? [];
  }

  setStatus(id: string, status: SubtitleImportStatus): void {
    const record = this.imports.get(id);
    if (record) record.status = status;
  }
}
