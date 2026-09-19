import type {
  CaptureRecord,
  CaptureRepository,
  NewCapture,
} from "../../src/modules/captures/capture.repository";

export class FakeCaptureRepository implements CaptureRepository {
  readonly captures = new Map<string, CaptureRecord>();
  failOnCreate = false;

  async create(input: NewCapture): Promise<CaptureRecord> {
    if (this.failOnCreate) throw new Error("Simulated database failure.");
    const capture: CaptureRecord = {
      ...input,
      status: "inbox",
      uploadedAt: new Date("2026-09-19T00:00:00Z"),
    };
    this.captures.set(capture.id, capture);
    return capture;
  }
}
