import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VideoInbox, VideoInboxError } from "../../src/modules/video-imports/video-file-inbox";

const directories: string[] = [];

async function makeInbox(maximumBytes = 1_000_000): Promise<{ inbox: VideoInbox; directory: string }> {
  const directory = await mkdtemp(join(tmpdir(), "wordkeep-video-inbox-"));
  directories.push(directory);
  return { inbox: new VideoInbox(directory, maximumBytes), directory };
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("VideoInbox", () => {
  test("resolves a regular video by basename", async () => {
    const { inbox, directory } = await makeInbox();
    await writeFile(join(directory, "film.mkv"), "video");

    const resolved = await inbox.resolve("film.mkv");
    expect(resolved).toMatchObject({ filename: "film.mkv", sizeBytes: 5 });
    expect(resolved.path).toBe(join(directory, "film.mkv"));
  });

  test("rejects traversal, absolute paths, dotfiles, and unsupported types", async () => {
    const { inbox, directory } = await makeInbox();
    await writeFile(join(directory, "film.mkv"), "video");
    await writeFile(join(directory, "notes.txt"), "text");

    for (const filename of [
      "../film.mkv",
      "/etc/passwd",
      "..\\film.mkv",
      ".film.mkv",
      "notes.txt",
      "",
    ]) {
      await expect(inbox.resolve(filename)).rejects.toBeInstanceOf(VideoInboxError);
    }
  });

  test("rejects symlinks and oversized files", async () => {
    const { inbox, directory } = await makeInbox(3);
    await writeFile(join(directory, "film.mkv"), "video");
    await writeFile(join(directory, "large.mkv"), "video");
    await symlink(join(directory, "film.mkv"), join(directory, "link.mkv"));

    await expect(inbox.resolve("link.mkv")).rejects.toMatchObject({ code: "VIDEO_NOT_A_FILE" });
    await expect(inbox.resolve("large.mkv")).rejects.toMatchObject({ code: "VIDEO_TOO_LARGE" });
  });

  test("lists only regular video files, newest first", async () => {
    const { inbox, directory } = await makeInbox();
    await writeFile(join(directory, "old.mkv"), "one");
    await writeFile(join(directory, "new.mp4"), "two");
    await writeFile(join(directory, "notes.txt"), "text");
    await writeFile(join(directory, ".hidden.mkv"), "hidden");
    await symlink(join(directory, "old.mkv"), join(directory, "link.mkv"));

    const files = await inbox.list();
    expect(files.map((file) => file.filename).sort()).toEqual(["new.mp4", "old.mkv"]);
  });

  test("deletes only a validated inbox filename", async () => {
    const { inbox, directory } = await makeInbox();
    await writeFile(join(directory, "film.mkv"), "video");

    await inbox.delete("film.mkv");
    await expect(inbox.resolve("film.mkv")).rejects.toMatchObject({ code: "VIDEO_NOT_FOUND" });
    await expect(inbox.delete("../film.mkv")).rejects.toBeInstanceOf(VideoInboxError);
  });
});
