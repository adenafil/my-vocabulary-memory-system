import type { SubtitleImportRepository } from "./subtitle-import.repository";

export type SubtitleImportWorkerOptions = {
  limit: number;
  paceMs: number;
  maxRuntimeMs?: number;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  onProgress?: (event: SubtitleImportWorkerProgress) => void;
};

export type SubtitleImportWorkerProgress = {
  importId: string;
  cueId: string;
  importedCues: number;
  totalCues: number;
};

export type SubtitleImportWorkerReport = {
  imported: number;
  completedImports: number;
  failedImports: number;
  stoppedByRuntime: boolean;
};

export class SubtitleImportWorker {
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number) => Promise<void>;

  constructor(
    private readonly repository: SubtitleImportRepository,
    private readonly options: SubtitleImportWorkerOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  }

  async run(): Promise<SubtitleImportWorkerReport> {
    const startedAt = this.now();
    let imported = 0;
    let completedImports = 0;
    let failedImports = 0;
    let stoppedByRuntime = false;

    while (imported < this.options.limit) {
      if (this.options.maxRuntimeMs !== undefined && this.now() - startedAt >= this.options.maxRuntimeMs) {
        stoppedByRuntime = true;
        break;
      }

      const active = await this.repository.findNextActive();
      if (!active) break;
      if (active.status === "queued") await this.repository.markProcessing(active.id);

      const result = await this.repository.importNextCue(active.id);
      if (result.status === "imported") {
        imported += 1;
        if (result.importedCues >= result.totalCues) completedImports += 1;
        this.options.onProgress?.({
          importId: active.id,
          cueId: result.cueId,
          importedCues: result.importedCues,
          totalCues: result.totalCues,
        });
      } else if (result.status === "completed") {
        completedImports += 1;
        continue;
      } else if (result.status === "failed") {
        failedImports += 1;
      } else {
        break;
      }

      if (imported >= this.options.limit) break;
      if (this.options.maxRuntimeMs !== undefined && this.now() - startedAt + this.options.paceMs >= this.options.maxRuntimeMs) {
        stoppedByRuntime = true;
        break;
      }
      if (this.options.paceMs > 0) await this.sleep(this.options.paceMs);
    }

    return { imported, completedImports, failedImports, stoppedByRuntime };
  }
}
