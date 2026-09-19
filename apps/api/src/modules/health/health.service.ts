export interface ReadinessCheck {
  check(): Promise<boolean>;
}

export class StaticReadinessCheck implements ReadinessCheck {
  async check(): Promise<boolean> {
    return true;
  }
}
