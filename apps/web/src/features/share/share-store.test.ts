import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  claimPendingShareBatchId,
  claimPendingShareBatchIds,
  claimPendingShareForUpload,
  clearPendingShareDiscard,
  hasPendingShare,
  isPendingShareDiscardRequested,
  isReviewedShareOrderUnchanged,
  isShareGroupUnchanged,
  listPendingShares,
  removePendingShareForUpload,
  releasePendingShareUploadClaim,
  removePendingShare,
  removePendingShareIfIdle,
  reorderPendingShareGroup,
  reorderPendingShareGroupIfUnchanged,
  renewPendingShareUploadClaim,
  resolvePositionSlots,
  setPendingShareBatchId,
  setPendingShareStatus,
  splitPendingShareGroup,
} from "./share-store";

type Row = Record<string, unknown>;

class FakeRequest<T> {
  result: T | undefined = undefined;
  error: unknown = undefined;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
}

class FakeStore {
  constructor(private db: FakeDb, private tx: FakeTransaction) {}
  getAll() {
    const request = new FakeRequest<Row[]>();
    queueMicrotask(() => {
      request.result = [...this.db.rows.values()];
      request.onsuccess?.();
    });
    return request;
  }
  get(id: string) {
    const request = new FakeRequest<Row | undefined>();
    queueMicrotask(() => {
      request.result = this.db.rows.get(id);
      request.onsuccess?.();
    });
    return request;
  }
  put(row: Row) {
    const request = new FakeRequest<unknown>();
    queueMicrotask(() => {
      if (this.db.failPut) {
        this.tx.failed = true;
        this.tx.error = new Error("put failed");
        request.onerror?.();
        return;
      }
      this.db.rows.set(String(row.id), { ...row });
      request.result = row.id;
      request.onsuccess?.();
    });
    return request;
  }
  delete(id: string) {
    const request = new FakeRequest<unknown>();
    queueMicrotask(() => {
      if (this.db.failDelete) {
        this.tx.failed = true;
        this.tx.error = new Error("delete failed");
        request.onerror?.();
        return;
      }
      this.db.rows.delete(id);
      request.result = undefined;
      request.onsuccess?.();
    });
    return request;
  }
}

class FakeTransaction {
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  error: unknown = undefined;
  failed = false;
  constructor(private db: FakeDb) {
    // Macrotask so every operation queued as a microtask settles first,
    // mirroring IndexedDB transaction completion.
    setTimeout(() => {
      if (this.failed) this.onerror?.();
      else this.oncomplete?.();
    }, 0);
  }
  objectStore() {
    return new FakeStore(this.db, this);
  }
}

class FakeDb {
  rows = new Map<string, Row>();
  failPut = false;
  failDelete = false;
  objectStoreNames = { contains: () => true };
  createObjectStore() {}
  transaction() {
    return new FakeTransaction(this);
  }
  close() {}
}

const databases = new Map<string, FakeDb>();

function getDb(name: string): FakeDb {
  let db = databases.get(name);
  if (!db) {
    db = new FakeDb();
    databases.set(name, db);
  }
  return db;
}

const fakeIndexedDB = {
  open(name: string) {
    const request = new FakeRequest<unknown>() as FakeRequest<unknown> & {
      result: FakeDb | undefined;
      onupgradeneeded: (() => void) | null;
    };
    request.result = undefined;
    request.onupgradeneeded = null;
    queueMicrotask(() => {
      request.result = getDb(name);
      request.onupgradeneeded?.();
      queueMicrotask(() => request.onsuccess?.());
    });
    return request;
  },
};

function seed(rows: Row[]) {
  const db = getDb("wordkeep-share");
  db.rows = new Map(rows.map(row => [String(row.id), { ...row }]));
  db.failPut = false;
  db.failDelete = false;
}

function blob() {
  return new Blob(["pixels"], { type: "image/png" });
}

function legacyRow(id: string, receivedAt: string): Row {
  return { id, name: "shot.png", type: "image/png", blob: blob(), title: "", text: "", url: "", receivedAt };
}

function groupedRow(id: string, groupId: string, position: number, expectedCount: number): Row {
  return { id, groupId, position, expectedCount, batchId: null, status: "pending", name: `${id}.png`, type: "image/png", blob: blob(), title: "", text: "", url: "", receivedAt: "2026-09-25T08:00:00.000Z" };
}

beforeEach(() => {
  databases.clear();
  vi.stubGlobal("indexedDB", fakeIndexedDB);
});

describe("share-store", () => {
  test("normalizes legacy v1 entries without losing screenshots", async () => {
    seed([legacyRow("legacy-1", "2026-09-24T10:00:00.000Z")]);
    const items = await listPendingShares();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "legacy-1",
      groupId: "legacy:2026-09-24T10:00:00.000Z",
      position: 0,
      expectedCount: 1,
      batchId: null,
      status: "pending",
    });
    expect(items[0]?.blob).toBeInstanceOf(Blob);
  });

  test("makes an oversized native share uploadable, including after discarding a file", async () => {
    seed(Array.from({ length: 201 }, (_, position) => groupedRow(`shot-${String(position).padStart(3, "0")}`, "oversized", position, 201)));
    let items = await listPendingShares();
    expect([...new Set(items.map(item => item.groupId))]).toHaveLength(2);
    expect(items.filter(item => item.position === 0)).toHaveLength(2);
    expect(items.every(item => item.expectedCount <= 200 && item.position < 200)).toBe(true);
    expect((await listPendingShares()).map(item => [item.id, item.groupId, item.position])).toEqual(
      items.map(item => [item.id, item.groupId, item.position]),
    );

    // An already-stashed share can also have a gap after the user discards a
    // file; no remaining file may retain an out-of-range batch position.
    seed(Array.from({ length: 200 }, (_, index) => groupedRow(`shot-${index + 1}`, "oversized", index + 1, 201)));
    items = await listPendingShares();
    expect(items).toHaveLength(200);
    expect(new Set(items.map(item => item.groupId)).size).toBe(1);
    expect(items.map(item => item.position)).toEqual(Array.from({ length: 200 }, (_, index) => index));
    expect(items.every(item => item.expectedCount === 200)).toBe(true);
  });

  test("persists batch id and failed status across reloads, then removes confirmed rows", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    await setPendingShareBatchId("g-1", "batch-1");
    await setPendingShareStatus("a", "failed", "boom");
    let items = await listPendingShares();
    expect(items.map(item => [item.id, item.batchId, item.status, item.lastError])).toEqual([
      ["a", "batch-1", "failed", "boom"],
      ["b", "batch-1", "pending", undefined],
    ]);
    await removePendingShare("a");
    items = await listPendingShares();
    expect(items.map(item => item.id)).toEqual(["b"]);
  });

  test("rejects batch persistence failure without changing stored rows", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    getDb("wordkeep-share").failPut = true;
    await expect(setPendingShareBatchId("g-1", "batch-1")).rejects.toThrow();
    getDb("wordkeep-share").failPut = false;
    const items = await listPendingShares();
    expect(items.map(item => item.batchId)).toEqual([null, null]);
  });

  test("reorders a group and rewrites stable positions", async () => {
    seed([groupedRow("a", "g-1", 0, 3), groupedRow("b", "g-1", 1, 3), groupedRow("c", "g-1", 2, 3)]);
    await reorderPendingShareGroup("g-1", ["c", "a", "b"]);
    const items = await listPendingShares();
    expect(items.map(item => [item.id, item.position, item.expectedCount])).toEqual([
      ["c", 0, 3],
      ["a", 1, 3],
      ["b", 2, 3],
    ]);
  });

  test("reuses position slots so a removed upload never frees its position", async () => {
    // "a" uploaded at position 0 and was removed; only b (1) and c (2) remain.
    seed([groupedRow("b", "g-1", 1, 3), groupedRow("c", "g-1", 2, 3)]);
    await reorderPendingShareGroup("g-1", ["c", "b"]);
    const items = await listPendingShares();
    expect(items.map(item => [item.id, item.position, item.expectedCount])).toEqual([
      ["c", 1, 3],
      ["b", 2, 3],
    ]);
  });

  test("renumbers legacy rows that share one normalized position", async () => {
    // Old service-worker rows carry no position, so every row normalizes to 0.
    seed([legacyRow("a", "2026-09-24T10:00:00.000Z"), legacyRow("b", "2026-09-24T10:00:00.000Z")]);
    const groupId = (await listPendingShares())[0]!.groupId;
    await reorderPendingShareGroup(groupId, ["b", "a"]);
    const items = await listPendingShares();
    expect(items.map(item => [item.id, item.position])).toEqual([
      ["b", 0],
      ["a", 1],
    ]);
  });

  test("groups legacy rows whose per-file timestamps differ within one share", async () => {
    // The v1 service worker stamped receivedAt per file, so files from a
    // single share can be a millisecond apart. They must still share a group
    // so the repair can renumber and reorder them together.
    seed([
      legacyRow("a", "2026-09-24T10:00:00.001Z"),
      legacyRow("b", "2026-09-24T10:00:00.402Z"),
    ]);
    const items = await listPendingShares();
    expect(new Set(items.map(item => item.groupId)).size).toBe(1);
    const groupId = items[0]!.groupId;
    await reorderPendingShareGroup(groupId, ["b", "a"]);
    let reordered = await listPendingShares();
    // listPendingShares orders by receipt time, so compare positions by id.
    const positionById = new Map(reordered.map(item => [item.id, item.position]));
    expect([positionById.get("b"), positionById.get("a")]).toEqual([0, 1]);
    // Batch persistence must match the same legacy key, or uploads would split.
    await setPendingShareBatchId(groupId, "batch-legacy");
    reordered = await listPendingShares();
    expect(reordered.map(item => item.batchId)).toEqual(["batch-legacy", "batch-legacy"]);
  });

  test("freezes a legacy group before a late share can join it", async () => {
    seed([legacyRow("first", "2026-09-24T10:00:00.000Z")]);
    const first = await listPendingShares();
    const groupId = first[0]!.groupId;

    await expect(claimPendingShareBatchId(groupId, "batch-legacy")).resolves.toEqual({ status: "claimed" });

    // An older service worker can write this row after the first file has
    // started uploading. Its receipt time is still within the legacy grouping
    // window, but it is a new share and must not inherit the committed group.
    getDb("wordkeep-share").rows.set("late", legacyRow("late", "2026-09-24T10:00:01.000Z"));

    const afterLateShare = await listPendingShares();
    expect(afterLateShare.map(item => [item.id, item.groupId, item.batchId])).toEqual([
      ["first", groupId, "batch-legacy"],
      ["late", "legacy:2026-09-24T10:00:01.000Z", null],
    ]);
  });

  test("bulk batch claims also freeze legacy membership", async () => {
    seed([legacyRow("first", "2026-09-24T10:00:00.000Z")]);
    const groupId = (await listPendingShares())[0]!.groupId;

    await expect(claimPendingShareBatchIds([{ groupId, batchId: "batch-legacy" }])).resolves.toEqual(
      new Map([[groupId, { status: "claimed" }]]),
    );
    getDb("wordkeep-share").rows.set("late", legacyRow("late", "2026-09-24T10:00:01.000Z"));

    expect((await listPendingShares()).map(item => [item.id, item.groupId, item.batchId])).toEqual([
      ["first", groupId, "batch-legacy"],
      ["late", "legacy:2026-09-24T10:00:01.000Z", null],
    ]);
  });

  test("groups a legacy share that straddles a second boundary", async () => {
    // Per-file timestamps from one share can fall on either side of a second
    // boundary. A truncation-based key would split them into stories that
    // cannot be reordered together; proximity clustering keeps them whole.
    seed([
      legacyRow("a", "2026-09-24T10:00:00.999Z"),
      legacyRow("b", "2026-09-24T10:00:01.000Z"),
    ]);
    const items = await listPendingShares();
    expect(new Set(items.map(item => item.groupId)).size).toBe(1);
    await reorderPendingShareGroup(items[0]!.groupId, ["b", "a"]);
    const reordered = await listPendingShares();
    const positionById = new Map(reordered.map(item => [item.id, item.position]));
    expect([positionById.get("b"), positionById.get("a")]).toEqual([0, 1]);
  });

  test("keeps legacy shares sent minutes apart in separate groups", async () => {
    seed([
      legacyRow("a", "2026-09-24T10:00:00.000Z"),
      legacyRow("b", "2026-09-24T10:05:00.000Z"),
    ]);
    const items = await listPendingShares();
    expect(new Set(items.map(item => item.groupId)).size).toBe(2);
    // Each group reorders independently without touching the other.
    const groupA = items.find(item => item.id === "a")!.groupId;
    await reorderPendingShareGroup(groupA, ["a"]);
    const reordered = await listPendingShares();
    expect(reordered.map(item => [item.id, item.position])).toEqual([
      ["a", 0],
      ["b", 0],
    ]);
  });

  test("guarded reorder writes when the snapshot is current", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    const outcome = await reorderPendingShareGroupIfUnchanged("g-1", ["b", "a"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ]);
    expect(outcome).toBe("ok");
    const items = await listPendingShares();
    expect(items.map(item => [item.id, item.position])).toEqual([
      ["b", 0],
      ["a", 1],
    ]);
  });

  test("guarded reorder skips the write when another tab started the batch", async () => {
    seed([legacyRow("a", "2026-09-24T10:00:00.000Z"), legacyRow("b", "2026-09-24T10:00:00.000Z")]);
    const groupId = (await listPendingShares())[0]!.groupId;
    // Another tab persisted a batch id after our snapshot: those positions
    // may be taken on the server, so a stale repair must not overwrite them.
    await setPendingShareBatchId(groupId, "batch-1");
    const outcome = await reorderPendingShareGroupIfUnchanged(groupId, ["b", "a"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 0, batchId: null },
    ]);
    expect(outcome).toBe("changed");
    const items = await listPendingShares();
    expect(items.map(item => [item.id, item.position, item.batchId])).toEqual([
      ["a", 0, "batch-1"],
      ["b", 0, "batch-1"],
    ]);
  });

  test("guarded reorder skips the write when a row left the group", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    await removePendingShare("a");
    const outcome = await reorderPendingShareGroupIfUnchanged("g-1", ["b", "a"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ]);
    expect(outcome).toBe("changed");
    expect((await listPendingShares()).map(item => [item.id, item.position])).toEqual([["b", 1]]);
  });

  test("batch persistence reports how many rows it matched", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    expect(await setPendingShareBatchId("g-1", "batch-1")).toBe(2);
    // A group id that matches nothing (rows uploaded and removed elsewhere)
    // reports zero so callers can block the upload instead of splitting it.
    expect(await setPendingShareBatchId("g-gone", "batch-2")).toBe(0);
  });

  test("batch claim lets the first tab win without Web Locks", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    // Two tabs each created a server batch; the first claim wins and the
    // loser reuses the winner's id instead of splitting the story.
    expect(await claimPendingShareBatchId("g-1", "batch-A")).toEqual({ status: "claimed" });
    expect(await claimPendingShareBatchId("g-1", "batch-B")).toEqual({ status: "already", batchId: "batch-A" });
    const items = await listPendingShares();
    expect(items.map(item => item.batchId)).toEqual(["batch-A", "batch-A"]);
  });

  test("batch claim converges rows missing the id onto the winner", async () => {
    seed([{ ...groupedRow("a", "g-1", 0, 2), batchId: "batch-A" }, groupedRow("b", "g-1", 1, 2)]);
    expect(await claimPendingShareBatchId("g-1", "batch-B")).toEqual({ status: "already", batchId: "batch-A" });
    expect((await listPendingShares()).map(item => item.batchId)).toEqual(["batch-A", "batch-A"]);
  });

  test("batch claim reports a vanished group instead of assigning", async () => {
    seed([]);
    expect(await claimPendingShareBatchId("g-gone", "batch-1")).toEqual({ status: "missing" });
  });

  test("batch claim with a snapshot refuses a reorder across the batch await", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    // Tab A reconciled this order, then paused to create a server batch.
    const snapshot = [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ];
    // Tab B reordered meanwhile and persisted it.
    await reorderPendingShareGroup("g-1", ["b", "a"]);
    // Tab A's claim must not persist its stale order's batch: the write is
    // refused so the caller refreshes and requires another review.
    expect(await claimPendingShareBatchId("g-1", "batch-A", snapshot)).toEqual({ status: "changed" });
    expect((await listPendingShares()).map(item => item.batchId)).toEqual([null, null]);
  });

  test("batch claim with a snapshot refuses a discard across the batch await", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    const snapshot = [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ];
    await removePendingShare("a");
    expect(await claimPendingShareBatchId("g-1", "batch-A", snapshot)).toEqual({ status: "changed" });
    expect((await listPendingShares()).map(item => item.batchId)).toEqual([null]);
  });

  test("batch claim with a matching snapshot still claims", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    const snapshot = [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ];
    expect(await claimPendingShareBatchId("g-1", "batch-A", snapshot)).toEqual({ status: "claimed" });
    expect((await listPendingShares()).map(item => item.batchId)).toEqual(["batch-A", "batch-A"]);
  });

  test("batch claim snapshots include invalid files that remain stored", async () => {
    seed([groupedRow("valid", "g-1", 0, 2), groupedRow("invalid", "g-1", 1, 2)]);
    const validOnlySnapshot = [{ id: "valid", position: 0, batchId: null }];
    expect(await claimPendingShareBatchId("g-1", "batch-A", validOnlySnapshot)).toEqual({ status: "changed" });
    const completeSnapshot = [
      { id: "valid", position: 0, batchId: null },
      { id: "invalid", position: 1, batchId: null },
    ];
    expect(await claimPendingShareBatchId("g-1", "batch-A", completeSnapshot)).toEqual({ status: "claimed" });
    expect((await listPendingShares()).map(item => item.batchId)).toEqual(["batch-A", "batch-A"]);
  });

  test("bulk batch claim assigns many groups in one transaction", async () => {
    seed([
      groupedRow("a1", "g-1", 0, 2), groupedRow("a2", "g-1", 1, 2),
      groupedRow("b1", "g-2", 0, 2), groupedRow("b2", "g-2", 1, 2),
    ]);
    const outcomes = await claimPendingShareBatchIds([
      { groupId: "g-1", batchId: "batch-1", snapshot: [{ id: "a1", position: 0, batchId: null }, { id: "a2", position: 1, batchId: null }] },
      { groupId: "g-2", batchId: "batch-2", snapshot: [{ id: "b1", position: 0, batchId: null }, { id: "b2", position: 1, batchId: null }] },
      { groupId: "g-gone", batchId: "batch-3" },
    ]);
    expect(outcomes.get("g-1")).toEqual({ status: "claimed" });
    expect(outcomes.get("g-2")).toEqual({ status: "claimed" });
    expect(outcomes.get("g-gone")).toEqual({ status: "missing" });
    expect((await listPendingShares()).map(item => [item.id, item.batchId])).toEqual([
      ["a1", "batch-1"], ["a2", "batch-1"], ["b1", "batch-2"], ["b2", "batch-2"],
    ]);
  });

  test("bulk batch claim preserves per-group snapshot and winner semantics", async () => {
    seed([
      { ...groupedRow("a1", "g-1", 0, 2), batchId: "batch-winner" }, groupedRow("a2", "g-1", 1, 2),
      groupedRow("b1", "g-2", 0, 2), groupedRow("b2", "g-2", 1, 2),
    ]);
    await reorderPendingShareGroup("g-2", ["b2", "b1"]);
    const outcomes = await claimPendingShareBatchIds([
      { groupId: "g-1", batchId: "batch-loser", snapshot: [{ id: "a1", position: 0, batchId: "batch-winner" }, { id: "a2", position: 1, batchId: null }] },
      { groupId: "g-2", batchId: "batch-2", snapshot: [{ id: "b1", position: 0, batchId: null }, { id: "b2", position: 1, batchId: null }] },
    ]);
    // g-1 converges onto the winner; g-2's snapshot is stale after the reorder.
    expect(outcomes.get("g-1")).toEqual({ status: "already", batchId: "batch-winner" });
    expect(outcomes.get("g-2")).toEqual({ status: "changed" });
    const items = await listPendingShares();
    expect(items.filter(item => item.groupId === "g-1").map(item => item.batchId)).toEqual(["batch-winner", "batch-winner"]);
    expect(items.filter(item => item.groupId === "g-2").map(item => item.batchId)).toEqual([null, null]);
  });

  test("per-file upload claim serializes against a concurrent discard", async () => {
    seed([groupedRow("a", "g-1", 0, 1)]);
    // Upload claims first: a discard landing after must not delete the row,
    // or the in-flight request would upload a discarded screenshot.
    const claimed = await claimPendingShareForUpload("a");
    expect(claimed.status).toBe("claimed");
    expect(await removePendingShareIfIdle("a")).toBe("uploading");
    expect((await listPendingShares()).map(item => item.id)).toEqual(["a"]);
    // A second upload claim for the same file backs off instead of sending a
    // duplicate at the same batch position.
    expect((await claimPendingShareForUpload("a")).status).toBe("busy");
    // Failure releases the claim so the row is retryable and discardable.
    if (claimed.status !== "claimed") throw new Error("expected an upload claim");
    await releasePendingShareUploadClaim("a", claimed.claimId);
    expect(await removePendingShareIfIdle("a")).toBe("deleted");
    expect(await listPendingShares()).toHaveLength(0);
  });

  test("live upload claims block discard but expired claims can be discarded", async () => {
    seed([{ ...groupedRow("live", "g-1", 0, 2), uploading: true, uploadClaimId: "live-owner", uploadClaimExpiresAt: Date.now() + 60_000 }]);
    expect(await removePendingShareIfIdle("live")).toBe("uploading");
    seed([{ ...groupedRow("expired", "g-1", 0, 2), uploading: true, uploadClaimId: "stale-owner", uploadClaimExpiresAt: Date.now() - 1 }]);
    expect(await removePendingShareIfIdle("expired")).toBe("deleted");
    expect(await listPendingShares()).toHaveLength(0);
    expect(await isPendingShareDiscardRequested("expired")).toBe(true);
    expect(await removePendingShareForUpload("expired", "stale-owner")).toBe(false);
    expect((await claimPendingShareForUpload("expired")).status).toBe("missing");
    expect(await removePendingShareIfIdle("expired")).toBe("missing");
    // Repeating discard must not erase the tombstone before a late upload has
    // had a chance to observe it and compensate on the server.
    expect(await isPendingShareDiscardRequested("expired")).toBe(true);
  });

  test("per-file upload claim reports a discard that won the race", async () => {
    seed([groupedRow("a", "g-1", 0, 1)]);
    expect(await removePendingShareIfIdle("a")).toBe("deleted");
    expect((await claimPendingShareForUpload("a")).status).toBe("missing");
  });

  test("expired upload claims can be recovered without clearing live claims", async () => {
    seed([{ ...groupedRow("a", "g-1", 0, 1), uploading: true, uploadClaimId: "stale-owner", uploadClaimExpiresAt: Date.now() - 1 }]);
    const claimed = await claimPendingShareForUpload("a");
    expect(claimed.status).toBe("claimed");
    if (claimed.status === "claimed") {
      expect(claimed.entry.id).toBe("a");
      expect(claimed.claimId).not.toBe("stale-owner");
      expect(await renewPendingShareUploadClaim("a", claimed.claimId)).toBe(true);
      expect(await claimPendingShareForUpload("a")).toMatchObject({ status: "busy" });
      // A late release or completion from the prior owner cannot modify the
      // recovered claim or delete its row.
      await releasePendingShareUploadClaim("a", "stale-owner");
      expect(await removePendingShareForUpload("a", "stale-owner")).toBe(false);
      expect(await removePendingShareIfIdle("a")).toBe("uploading");
      expect(await removePendingShareForUpload("a", claimed.claimId)).toBe(true);
    }
  });

  test("batch claim after a partial upload uses only rows still stored", async () => {
    // One file saved and was deleted on confirmation; the other failed and
    // keeps the batch id. A retry snapshot built from the displayed list
    // would still contain the deleted id and report "changed" forever; the
    // caller must snapshot the rows still in storage instead.
    seed([
      { ...groupedRow("a", "g-1", 0, 2), batchId: "batch-A" },
      { ...groupedRow("b", "g-1", 1, 2), batchId: "batch-A" },
    ]);
    await removePendingShare("a");
    const staleSnapshot = [
      { id: "a", position: 0, batchId: "batch-A" },
      { id: "b", position: 1, batchId: "batch-A" },
    ];
    expect(await claimPendingShareBatchId("g-1", "batch-A", staleSnapshot)).toEqual({ status: "changed" });
    const storedSnapshot = [{ id: "b", position: 1, batchId: "batch-A" }];
    expect(await claimPendingShareBatchId("g-1", "batch-A", storedSnapshot)).toEqual({ status: "already", batchId: "batch-A" });
    expect((await listPendingShares()).map(item => item.id)).toEqual(["b"]);
  });

  test("per-file upload claim keeps the legacy cluster group id", async () => {
    seed([
      legacyRow("a", "2026-09-24T10:00:00.000Z"),
      legacyRow("b", "2026-09-24T10:00:01.000Z"),
    ]);
    const groupId = (await listPendingShares())[0]!.groupId;
    const claimed = await claimPendingShareForUpload("a");
    expect(claimed.status).toBe("claimed");
    if (claimed.status === "claimed") expect(claimed.entry.groupId).toBe(groupId);
  });

  test("split divides a legacy set into two numbered stories", async () => {
    seed([
      legacyRow("a", "2026-09-24T10:00:00.000Z"),
      legacyRow("b", "2026-09-24T10:00:01.000Z"),
      legacyRow("c", "2026-09-24T10:00:02.000Z"),
    ]);
    const groupId = (await listPendingShares())[0]!.groupId;
    const snapshot = [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 0, batchId: null },
      { id: "c", position: 0, batchId: null },
    ];
    expect(await splitPendingShareGroup(groupId, ["a"], snapshot)).toBe("ok");
    const items = await listPendingShares();
    const first = items.filter(item => item.id === "a");
    const rest = items.filter(item => item.id !== "a").sort((x, y) => x.position - y.position);
    expect(first).toHaveLength(1);
    expect(rest.map(item => item.id)).toEqual(["b", "c"]);
    expect(new Set(items.map(item => item.groupId)).size).toBe(2);
    // The first story keeps sorting before the second; each part is numbered
    // from zero with its own expected count.
    expect(first[0]!.groupId < rest[0]!.groupId).toBe(true);
    expect(items.map(item => [item.id, item.position, item.expectedCount])).toEqual([
      ["a", 0, 1],
      ["b", 0, 2],
      ["c", 1, 2],
    ]);
  });

  test("split numbers parts in reviewed order, not key order", async () => {
    // Rows were stored (and getAll returns them) as m2, m1, m3, but the user
    // reviewed the story as m3, m1, m2. Numbering in key order would reverse
    // the confirmed story in the first part.
    seed([
      legacyRow("m2", "2026-09-24T10:00:00.000Z"),
      legacyRow("m1", "2026-09-24T10:00:01.000Z"),
      legacyRow("m3", "2026-09-24T10:00:02.000Z"),
    ]);
    const groupId = (await listPendingShares())[0]!.groupId;
    await reorderPendingShareGroup(groupId, ["m3", "m1", "m2"]);
    const snapshot = [
      { id: "m3", position: 0, batchId: null },
      { id: "m1", position: 1, batchId: null },
      { id: "m2", position: 2, batchId: null },
    ];
    expect(await splitPendingShareGroup(groupId, ["m3", "m1"], snapshot)).toBe("ok");
    const items = await listPendingShares();
    const positionById = new Map(items.map(item => [item.id, item.position]));
    expect([positionById.get("m3"), positionById.get("m1"), positionById.get("m2")]).toEqual([0, 1, 0]);
    const firstGroup = items.find(item => item.id === "m3")!.groupId;
    expect(items.filter(item => item.groupId === firstGroup).sort((x, y) => x.position - y.position).map(item => item.id)).toEqual(["m3", "m1"]);
  });

  test("split rejects a stale boundary from another tab", async () => {
    seed([
      legacyRow("a", "2026-09-24T10:00:00.000Z"),
      legacyRow("b", "2026-09-24T10:00:01.000Z"),
      legacyRow("c", "2026-09-24T10:00:02.000Z"),
    ]);
    const groupId = (await listPendingShares())[0]!.groupId;
    // Another tab discarded "a" after our snapshot: the stored boundary no
    // longer matches what was reviewed, so the split must not apply it.
    await removePendingShare("a");
    const outcome = await splitPendingShareGroup(groupId, ["a", "b"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 0, batchId: null },
      { id: "c", position: 0, batchId: null },
    ]);
    expect(outcome).toBe("changed");
    const items = await listPendingShares();
    expect(new Set(items.map(item => item.groupId)).size).toBe(1);
    expect(items.map(item => item.id)).toEqual(["b", "c"]);
  });

  test("split refuses a set whose upload already started", async () => {
    seed([legacyRow("a", "2026-09-24T10:00:00.000Z"), legacyRow("b", "2026-09-24T10:00:01.000Z")]);
    const groupId = (await listPendingShares())[0]!.groupId;
    await setPendingShareBatchId(groupId, "batch-1");
    expect(await splitPendingShareGroup(groupId, ["a"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 0, batchId: null },
    ])).toBe("changed");
    const items = await listPendingShares();
    expect(new Set(items.map(item => item.groupId)).size).toBe(1);
    expect(items.map(item => [item.id, item.position, item.batchId])).toEqual([
      ["a", 0, "batch-1"],
      ["b", 0, "batch-1"],
    ]);
  });

  test("split refuses explicit groups and empty partitions", async () => {
    seed([groupedRow("a", "g-1", 0, 2), groupedRow("b", "g-1", 1, 2)]);
    // An explicit group id is the share's true identity: never split it.
    expect(await splitPendingShareGroup("g-1", ["a"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 1, batchId: null },
    ])).toBe("changed");
    seed([legacyRow("a", "2026-09-24T10:00:00.000Z"), legacyRow("b", "2026-09-24T10:00:01.000Z")]);
    const groupId = (await listPendingShares())[0]!.groupId;
    // A boundary that leaves one side empty matches nothing reviewable:
    // report it so the caller refreshes instead of announcing success.
    expect(await splitPendingShareGroup(groupId, ["a", "b"], [
      { id: "a", position: 0, batchId: null },
      { id: "b", position: 0, batchId: null },
    ])).toBe("changed");
    expect((await listPendingShares()).map(item => [item.id, item.position])).toEqual([
      ["a", 0],
      ["b", 0],
    ]);
  });

  test("resolvePositionSlots falls back to indices for duplicated slots", () => {
    expect(resolvePositionSlots([1, 2], 2)).toEqual([1, 2]);
    expect(resolvePositionSlots([0, 0], 2)).toEqual([0, 1]);
    expect(resolvePositionSlots([], 2)).toEqual([0, 1]);
  });

  test("reviewed order comparison detects cross-tab membership, order, and batch changes", () => {
    const reviewed = [
      { id: "a", groupId: "g-1", position: 0, batchId: null },
      { id: "b", groupId: "g-1", position: 1, batchId: null },
    ];
    expect(isReviewedShareOrderUnchanged(reviewed, [...reviewed].reverse())).toBe(true);
    expect(isReviewedShareOrderUnchanged(reviewed, [{ ...reviewed[1]!, position: 0 }, { ...reviewed[0]!, position: 1 }])).toBe(false);
    expect(isReviewedShareOrderUnchanged(reviewed, [reviewed[0]!])).toBe(false);
    expect(isReviewedShareOrderUnchanged(reviewed, [{ ...reviewed[0]!, batchId: "batch-1" }, reviewed[1]!])).toBe(false);
    expect(isReviewedShareOrderUnchanged(reviewed, [...reviewed, { id: "c", groupId: "g-2", position: 0, batchId: null }])).toBe(false);
  });

  test("rejects a reorder when another tab started the batch after our snapshot", () => {
    const snapshot = [
      { id: "b", position: 1, batchId: null },
      { id: "c", position: 2, batchId: null },
    ];
    // Same ids and positions, but tab A persisted a batch id and confirmed an
    // upload whose local delete failed: those positions are taken server-side.
    expect(isShareGroupUnchanged(snapshot, [
      { id: "b", position: 1, batchId: "batch-1" },
      { id: "c", position: 2, batchId: "batch-1" },
    ])).toBe(false);
    expect(isShareGroupUnchanged(snapshot, [
      { id: "b", position: 1, batchId: null },
      { id: "c", position: 2, batchId: null },
    ])).toBe(true);
    // A row removed by a normal cross-tab upload also blocks the write.
    expect(isShareGroupUnchanged(snapshot, [{ id: "c", position: 2, batchId: null }])).toBe(false);
  });

  test("keeps the row when discard fails", async () => {
    seed([groupedRow("a", "g-1", 0, 1)]);
    getDb("wordkeep-share").failDelete = true;
    await expect(removePendingShare("a")).rejects.toThrow();
    getDb("wordkeep-share").failDelete = false;
    expect((await listPendingShares()).map(item => item.id)).toEqual(["a"]);
  });

  test("reports presence for the pre-upload existence check", async () => {
    seed([groupedRow("a", "g-1", 0, 1)]);
    expect(await hasPendingShare("a")).toBe(true);
    expect(await hasPendingShare("missing")).toBe(false);
    await removePendingShare("a");
    expect(await hasPendingShare("a")).toBe(false);
  });

  test("clears discard tombstones after compensation and retains them otherwise", async () => {
    seed([{ ...groupedRow("expired", "g-1", 0, 2), uploading: true, uploadClaimId: "stale-owner", uploadClaimExpiresAt: Date.now() - 1 }]);
    expect(await removePendingShareIfIdle("expired")).toBe("deleted");
    expect(await isPendingShareDiscardRequested("expired")).toBe(true);
    await clearPendingShareDiscard("expired");
    expect(await isPendingShareDiscardRequested("expired")).toBe(false);
    // No age-based expiry: a tombstone must outlive any suspended upload that
    // could still complete and check it, so an old tombstone stays until its
    // late upload observes it.
    const db = getDb("wordkeep-share");
    const oldAt = Date.now() - 8 * 24 * 60 * 60 * 1_000;
    db.rows.set("__wordkeep-discard__:old", { id: "__wordkeep-discard__:old", discardTombstone: true, discardedId: "old", requestedAt: oldAt });
    expect(await isPendingShareDiscardRequested("old")).toBe(true);
  });
});
