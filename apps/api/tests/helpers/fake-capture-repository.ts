import type {
  CaptureCursor,
  CaptureRecord,
  CaptureRepository,
  CaptureWithCuration,
  ListCapturesInput,
  NewCapture,
  UpdateCapture,
} from "../../src/modules/captures/capture.repository";

export class FakeCaptureRepository implements CaptureRepository {
  readonly captures = new Map<string, CaptureWithCuration>();
  failOnCreate = false;

  async create(input: NewCapture): Promise<CaptureRecord> {
    if (this.failOnCreate) throw new Error("Simulated database failure.");
    const capture: CaptureRecord = {
      ...input,
      status: "inbox",
      uploadedAt: new Date("2026-09-19T00:00:00Z"),
      updatedAt: new Date("2026-09-19T00:00:00Z"),
    };
    this.captures.set(capture.id, withEmptyCuration(capture));
    return capture;
  }

  async list(input: ListCapturesInput): Promise<CaptureWithCuration[]> {
    return [...this.captures.values()]
      .filter((capture) => capture.status === input.status)
      .filter((capture) => !input.cursor || isAfterCursor(capture, input.cursor))
      .sort(compareCapturesDescending)
      .slice(0, input.limit);
  }

  async findById(id: string): Promise<CaptureWithCuration | null> {
    const capture = this.captures.get(id);
    return capture ?? null;
  }


  async update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null> {
    const current = this.captures.get(id);
    if (!current) return null;
    const updated = {
      ...current,
      ...input,
      curatedAt: input.status === "curated" ? new Date() : input.status ? null : current.curatedAt,
      updatedAt: new Date(),
    };
    this.captures.set(id, updated);
    return updated;
  }
}

function compareCapturesDescending(first: CaptureWithCuration, second: CaptureWithCuration): number {
  const timeDifference = second.uploadedAt.getTime() - first.uploadedAt.getTime();
  return timeDifference || second.id.localeCompare(first.id);
}

function isAfterCursor(capture: CaptureWithCuration, cursor: CaptureCursor): boolean {
  return capture.uploadedAt < cursor.uploadedAt ||
    (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id < cursor.id);
}

function withEmptyCuration(capture: CaptureRecord): CaptureWithCuration {
  return {
    ...capture,
    contextText: null,
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    encounteredAt: null,
    curatedAt: null,
  };
}
