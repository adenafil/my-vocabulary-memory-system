import { constants } from "node:fs";
import { access, chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/** A Netscape cookie jar is tiny; anything larger is not a YouTube export. */
export const MAX_YOUTUBE_COOKIE_BYTES = 256 * 1024;

export type YouTubeCookieStatus = {
  configured: boolean;
  writable: boolean;
  updatedAt: string | null;
  sizeBytes: number | null;
};

export type YouTubeCookieErrorCode =
  | "YOUTUBE_COOKIES_NOT_CONFIGURED"
  | "YOUTUBE_COOKIES_INVALID"
  | "YOUTUBE_COOKIES_TOO_LARGE"
  | "YOUTUBE_COOKIES_READ_ONLY"
  | "YOUTUBE_COOKIES_IO";

export class YouTubeCookieError extends Error {
  constructor(readonly code: YouTubeCookieErrorCode, message: string) {
    super(message);
    this.name = "YouTubeCookieError";
  }
}

const EMPTY_STATUS: YouTubeCookieStatus = {
  configured: false,
  writable: false,
  updatedAt: null,
  sizeBytes: null,
};

/**
 * Owns the single Netscape cookie jar that yt-dlp uses. The API and worker
 * share this file; uploads replace it atomically so a running download never
 * sees a half-written jar. Cookie values are never returned by the status API.
 */
export class YouTubeCookieStore {
  constructor(readonly path: string | null) {}

  async status(): Promise<YouTubeCookieStatus> {
    if (!this.path) return { ...EMPTY_STATUS };
    const writable = await directoryIsWritable(dirname(this.path));
    try {
      const info = await stat(this.path);
      if (!info.isFile()) {
        throw new YouTubeCookieError(
          "YOUTUBE_COOKIES_IO",
          "The YouTube cookie path is not a regular file.",
        );
      }
      return {
        configured: info.size > 0,
        writable,
        updatedAt: info.mtime.toISOString(),
        sizeBytes: info.size,
      };
    } catch (error) {
      if (isMissing(error)) {
        return { configured: false, writable, updatedAt: null, sizeBytes: null };
      }
      if (error instanceof YouTubeCookieError) throw error;
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_IO",
        "The YouTube cookie file could not be read.",
      );
    }
  }

  async save(bytes: Uint8Array): Promise<YouTubeCookieStatus> {
    if (!this.path) {
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_NOT_CONFIGURED",
        "YouTube cookies are not configured on this server.",
      );
    }

    const content = validateYouTubeCookies(bytes);
    const directory = dirname(this.path);
    let temporaryPath: string | null = null;
    try {
      await mkdir(directory, { recursive: true, mode: 0o750 });
      temporaryPath = join(directory, `.${basename(this.path)}.${crypto.randomUUID()}.tmp`);
      await writeFile(temporaryPath, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
      await rename(temporaryPath, this.path);
      temporaryPath = null;
      await chmod(this.path, 0o600);
    } catch (error) {
      if (temporaryPath) await rm(temporaryPath, { force: true }).catch(() => {});
      if (isPermission(error)) {
        throw new YouTubeCookieError(
          "YOUTUBE_COOKIES_READ_ONLY",
          "The server cannot write the YouTube cookie file. Set YOUTUBE_COOKIES_PATH to a writable location for the service user.",
        );
      }
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_IO",
        "The YouTube cookie file could not be saved.",
      );
    }

    return this.status();
  }

  async clear(): Promise<YouTubeCookieStatus> {
    if (!this.path) {
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_NOT_CONFIGURED",
        "YouTube cookies are not configured on this server.",
      );
    }
    try {
      await rm(this.path, { force: true });
    } catch (error) {
      if (isPermission(error)) {
        throw new YouTubeCookieError(
          "YOUTUBE_COOKIES_READ_ONLY",
          "The server cannot remove the YouTube cookie file. Set YOUTUBE_COOKIES_PATH to a writable location for the service user.",
        );
      }
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_IO",
        "The YouTube cookie file could not be removed.",
      );
    }
    return this.status();
  }

  async read(): Promise<Uint8Array | null> {
    if (!this.path) return null;
    try {
      return await readFile(this.path);
    } catch (error) {
      if (isMissing(error)) return null;
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_IO",
        "The YouTube cookie file could not be read.",
      );
    }
  }
}

/**
 * Accepts only the Netscape cookie format yt-dlp understands and requires at
 * least one youtube.com cookie. It deliberately ignores comments and never
 * echoes a cookie value in an error message.
 */
export function validateYouTubeCookies(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) {
    throw new YouTubeCookieError("YOUTUBE_COOKIES_INVALID", "The cookie file is empty.");
  }
  if (bytes.byteLength > MAX_YOUTUBE_COOKIE_BYTES) {
    throw new YouTubeCookieError(
      "YOUTUBE_COOKIES_TOO_LARGE",
      `The cookie file exceeds the ${MAX_YOUTUBE_COOKIE_BYTES / 1024} KB limit.`,
    );
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new YouTubeCookieError(
      "YOUTUBE_COOKIES_INVALID",
      "The cookie file is not valid UTF-8 text.",
    );
  }

  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let cookieCount = 0;
  let youtubeCount = 0;

  for (const rawLine of normalized.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (line.startsWith("#") && !line.startsWith("#HttpOnly_")) continue;

    const fields = (line.startsWith("#HttpOnly_") ? line.slice("#HttpOnly_".length) : line).split("\t");
    if (fields.length !== 7) {
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_INVALID",
        "The file is not a Netscape cookie export. Use an extension that exports cookies.txt with tab-separated fields.",
      );
    }

    const [domain, includeSubdomains, path, secure, expires, name] = fields;
    if (!domain || !path || !name) {
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_INVALID",
        "The cookie file contains an incomplete cookie row.",
      );
    }
    if (!/^(TRUE|FALSE)$/i.test(includeSubdomains ?? "")
      || !/^(TRUE|FALSE)$/i.test(secure ?? "")
      || !/^\d+$/.test(expires ?? "")) {
      throw new YouTubeCookieError(
        "YOUTUBE_COOKIES_INVALID",
        "The cookie file has invalid Netscape flags or expiry values.",
      );
    }

    cookieCount += 1;
    const host = domain.replace(/^\./, "").toLowerCase();
    if (host === "youtube.com" || host.endsWith(".youtube.com")) youtubeCount += 1;
  }

  if (cookieCount === 0) {
    throw new YouTubeCookieError(
      "YOUTUBE_COOKIES_INVALID",
      "The cookie file contains no cookies.",
    );
  }
  if (youtubeCount === 0) {
    throw new YouTubeCookieError(
      "YOUTUBE_COOKIES_INVALID",
      "The cookie file has no youtube.com cookies. Export the cookies while youtube.com is open.",
    );
  }

  return normalized.endsWith("\n") ? normalized : `${normalized}\n`;
}

async function directoryIsWritable(path: string): Promise<boolean> {
  try {
    await access(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error
    && (error as { code?: unknown }).code === "ENOENT";
}

function isPermission(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === "EACCES" || code === "EPERM" || code === "EROFS";
}
