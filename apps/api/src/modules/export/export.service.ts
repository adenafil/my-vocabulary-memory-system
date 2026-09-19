import type { ExportDump, ExportRepository } from "./export.repository";

export class ExportService {
  constructor(private readonly repository: ExportRepository) {}

  dump(): Promise<ExportDump> {
    return this.repository.dump();
  }
}
