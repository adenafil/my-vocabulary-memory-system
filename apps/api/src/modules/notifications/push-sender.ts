import * as webpush from "web-push";

export type PushTarget = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export type PushSendOptions = {
  ttlSeconds: number;
};

export type PushSendResult =
  | { ok: true; statusCode: number }
  | { ok: false; statusCode?: number; error: unknown };

export interface PushSender {
  send(target: PushTarget, payload: string, options: PushSendOptions): Promise<PushSendResult>;
}

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export class WebPushSender implements PushSender {
  constructor(config: VapidConfig) {
    webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  }

  async send(target: PushTarget, payload: string, options: PushSendOptions): Promise<PushSendResult> {
    try {
      const result = await webpush.sendNotification(
        { endpoint: target.endpoint, keys: target.keys },
        payload,
        {
          TTL: options.ttlSeconds,
          urgency: "normal",
          // The push service may collapse queued cards while the phone is
          // offline; only the newest card is worth delivering.
          topic: "review-card",
        },
      );
      return { ok: true, statusCode: result.statusCode };
    } catch (error) {
      const statusCode = error instanceof webpush.WebPushError
        ? error.statusCode
        : undefined;
      return {
        ok: false,
        ...(statusCode !== undefined ? { statusCode } : {}),
        error,
      };
    }
  }
}
