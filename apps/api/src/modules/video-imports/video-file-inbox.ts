import { lstat, readdir, rm, stat } from "node:fs/promises";
import { basename, extname, resolve, sep } from "node:path";

const VIDEO_EXTENSIONS = new Set([".mkv", ".mp4", ".m4v", ".mov", ".avi", ".webm"]);

export type VideoInboxErrorCode =
  | "INVALID_VIDEO_FILENAME"
  | "UNSUPPORTED_VIDEO_TYPE"
  | "VIDEO_NOT_FOUND"
  | "VIDEO_NOT_A_FILE"
  | "VIDEO_TOO_LARGE";

export class VideoInboxError extends Error {
  constructor(readonly code: VideoInboxErrorCode, message: string) {
    super(message);
    this.name = "VideoInboxError";
  }
}

export type VideoFileEntry = {
  filename: string;
  sizeBytes: number;
  modifiedAt: Date;
};

export type ResolvedVideoFile = {
  filename: string;
  path: string;
  sizeBytes: number;
};

export interface VideoSourceStore {
  resolve(filename: string): Promise<ResolvedVideoFile>;
  delete(filename: string): Promise<void>;
}

/**
 * The drop folder is shared with SFTP, so every filename is treated as
 * untrusted. Only a plain basename with a known video extension can resolve.
 */
export class VideoInbox implements VideoSourceStore {
  private readonly directory: string;

  constructor(directory: string, private readonly maximumBytes: number) {
    this.directory = resolve(directory);
  }

  async resolve(filename: string): Promise<ResolvedVideoFile> {
    const safe = this.validateFilename(filename);
    const path = this.pathFor(safe);
    let details;
    try {
      details = await lstat(path);
    } catch {
      throw new VideoInboxError("VIDEO_NOT_FOUND", "The video file no longer exists in the inbox.");
    }
    if (details.isSymbolicLink()) {
      throw new VideoInboxError("VIDEO_NOT_A_FILE", "Symlinks are not accepted from the video inbox.");
    }
    if (!details.isFile()) {
      throw new VideoInboxError("VIDEO_NOT_A_FILE", "The video inbox entry is not a regular file.");
    }
    if (details.size <= 0) {
      throw new VideoInboxError("VIDEO_NOT_FOUND", "The video file is empty.");
    }
    if (details.size > this.maximumBytes) {
      throw new VideoInboxError(
        "VIDEO_TOO_LARGE",
        `The video is larger than the ${Math.round(this.maximumBytes / 1024 ** 3)} GiB limit.`,
      );
    }
    return { filename: safe, path, sizeBytes: details.size };
  }

  async list(): Promise<VideoFileEntry[]> {
    let entries;
    try {
      entries = await readdir(this.directory, { withFileTypes: true });
    } catch {
      return [];
    }
    const files: VideoFileEntry[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      if (!VIDEO_EXTENSIONS.has(extname(entry.name).toLocaleLowerCase("en-US"))) continue;
      try {
        const details = await stat(resolve(this.directory, entry.name));
        if (!details.isFile() || details.size <= 0) continue;
        files.push({
          filename: entry.name,
          sizeBytes: details.size,
          modifiedAt: details.mtime,
        });
      } catch {
        // The file may be moved while the directory is listed.
      }
    }
    return files.sort((left, right) => right.modifiedAt.getTime() - left.modifiedAt.getTime());
  }

  async delete(filename: string): Promise<void> {
    const safe = this.validateFilename(filename);
    await rm(this.pathFor(safe), { force: true });
  }

  private pathFor(filename: string): string {
    const path = resolve(this.directory, filename);
    if (!path.startsWith(`${this.directory}${sep}`)) {
      throw new VideoInboxError("INVALID_VIDEO_FILENAME", "The video filename is not allowed.");
    }
    return path;
  }

  private validateFilename(filename: string): string {
    const safe = filename.trim();
    if (
      !safe ||
      safe !== basename(safe) ||
      safe.includes("/") ||
      safe.includes("\\") ||
      safe.includes("\0") ||
      safe.startsWith(".")
    ) {
      throw new VideoInboxError("INVALID_VIDEO_FILENAME", "The video filename is not allowed.");
    }
    if (!VIDEO_EXTENSIONS.has(extname(safe).toLocaleLowerCase("en-US"))) {
      throw new VideoInboxError("UNSUPPORTED_VIDEO_TYPE", "That file type is not a supported video.");
    }
    return safe;
  }
}
