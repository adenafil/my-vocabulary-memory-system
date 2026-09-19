import type { SQL } from "bun";
import type { ReadinessCheck } from "./health.service";

export class PostgresReadinessCheck implements ReadinessCheck {
  constructor(private readonly client: SQL) {}

  async check(): Promise<boolean> {
    await this.client`select 1 as ready`;
    return true;
  }
}
