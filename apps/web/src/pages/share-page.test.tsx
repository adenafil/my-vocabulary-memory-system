import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { uploadCapture } from "@/features/captures/capture-api";
import { createUploadBatch } from "@/features/sessions/session-api";
import { claimPendingShareBatchId, claimPendingShareBatchIds, claimPendingShareForUpload, listPendingShares, removePendingShareForUpload, reorderPendingShareGroupIfUnchanged, splitPendingShareGroup, type PendingShare } from "@/features/share/share-store";
import { SharePage } from "./share-page";

vi.mock("@/features/captures/capture-api", () => ({ uploadCapture: vi.fn(), deleteCapture: vi.fn(), createTextCapture: vi.fn() }));
vi.mock("@/features/sessions/session-api", () => ({ createUploadBatch: vi.fn() }));
vi.mock("@/features/share/share-text-store", () => ({
  listPendingSharedTexts: vi.fn().mockResolvedValue([]),
  removePendingSharedText: vi.fn().mockResolvedValue(undefined),
  setPendingSharedTextStatus: vi.fn().mockResolvedValue(undefined),
  validateSharedTextInput: (input: { textContent: string }) => (!input.textContent.trim() ? "Shared text is empty." : input.textContent.length > 10_000 ? "Shared text exceeds the 10,000 character limit. Copy it manually via Add text." : null),
}));
vi.mock("@/features/share/share-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/share/share-store")>(),
  listPendingShares: vi.fn(),
  claimPendingShareBatchId: vi.fn(),
  claimPendingShareBatchIds: vi.fn(),
  claimPendingShareForUpload: vi.fn(),
  removePendingShareForUpload: vi.fn(),
  reorderPendingShareGroupIfUnchanged: vi.fn(),
  splitPendingShareGroup: vi.fn(),
}));

function pending(id: string, overrides: Partial<PendingShare> = {}): PendingShare {
  return {
    id, groupId: id, position: 0, expectedCount: 1, batchId: null,
    status: "pending", uploading: false, name: `${id}.png`, type: "image/png",
    blob: new Blob(["pixels"], { type: "image/png" }), title: "", text: "", url: "",
    receivedAt: "2026-09-25T08:00:00.000Z",
    ...overrides,
  };
}

function renderShare() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/share", Component: SharePage }], { initialEntries: ["/share"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(createUploadBatch).mockResolvedValue({ batch: { id: "batch-1" } });
  vi.mocked(claimPendingShareBatchId).mockResolvedValue({ status: "claimed" });
  vi.mocked(claimPendingShareBatchIds).mockImplementation(async (requests) => new Map(
    requests.map(request => [request.groupId, { status: "claimed" } as const]),
  ));
  vi.mocked(claimPendingShareForUpload).mockImplementation(async id => ({
    status: "claimed",
    entry: pending(id),
    claimId: `claim-${id}`,
  }));
  vi.mocked(removePendingShareForUpload).mockResolvedValue(true);
  vi.mocked(reorderPendingShareGroupIfUnchanged).mockResolvedValue("ok");
  vi.mocked(splitPendingShareGroup).mockResolvedValue("ok");
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("share page queue actions", () => {
  test("offers Start after an auto-started single-file queue changes in another tab", async () => {
    vi.mocked(listPendingShares)
      .mockResolvedValueOnce([pending("first")])
      .mockResolvedValueOnce([pending("replacement")]);

    renderShare();
    expect(await screen.findByText("replacement.png")).toBeInTheDocument();
    expect(await screen.findByText(/queue changed on this device/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start upload/i })).toBeInTheDocument();
  });

  test("does not offer a local discard for a confirmed upload", async () => {
    const file = pending("uploaded");
    vi.mocked(listPendingShares).mockResolvedValue([file]);
    vi.mocked(claimPendingShareForUpload).mockResolvedValue({ status: "claimed", entry: file, claimId: "claim-1" });
    vi.mocked(uploadCapture).mockResolvedValue({ capture: { id: "capture-1" }, duplicate: false } as never);

    renderShare();
    await waitFor(() => expect(screen.getByRole("link", { name: "Open" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /discard uploaded.png/i })).not.toBeInTheDocument();
  });

  test("still offers discard for a file waiting on this device", async () => {
    vi.mocked(listPendingShares).mockResolvedValue([{ ...pending("waiting"), status: "failed", lastError: "Try again" }]);
    renderShare();
    expect(await screen.findByRole("button", { name: "Discard waiting.png" })).toBeInTheDocument();
  });

  test("uploads a healthy group when another group cannot be repaired", async () => {
    const broken = [
      pending("broken-1", { groupId: "broken", position: 0, batchId: "legacy-batch", receivedAt: "2026-09-25T08:00:00.000Z" }),
      pending("broken-2", { groupId: "broken", position: 0, batchId: "legacy-batch", receivedAt: "2026-09-25T08:00:00.001Z" }),
    ];
    const healthy = pending("healthy", { groupId: "healthy", receivedAt: "2026-09-25T08:01:00.000Z" });
    vi.mocked(listPendingShares).mockResolvedValue([...broken, healthy]);
    vi.mocked(claimPendingShareForUpload).mockImplementation(async id => ({
      status: "claimed",
      entry: [...broken, healthy].find(item => item.id === id)!,
      claimId: `claim-${id}`,
    }));
    vi.mocked(uploadCapture).mockResolvedValue({ capture: { id: "capture-healthy" }, duplicate: false } as never);

    renderShare();
    fireEvent.click(await screen.findByRole("button", { name: /start upload/i }));

    await waitFor(() => expect(uploadCapture).toHaveBeenCalledTimes(1));
    expect(uploadCapture).toHaveBeenCalledWith(expect.anything(), { id: "batch-1", position: 0 });
    expect(screen.getAllByText(/could not save the screenshot order/i)).toHaveLength(2);
    expect(screen.getByText("healthy.png")).toBeInTheDocument();
  });

  test("keeps receipt order when UUID order is reversed", async () => {
    const first = pending("zzzz", { groupId: "zzzz", receivedAt: "2026-09-25T08:00:00.000Z" });
    const second = pending("aaaa", { groupId: "aaaa", receivedAt: "2026-09-25T08:01:00.000Z" });
    vi.mocked(listPendingShares).mockResolvedValue([second, first]);
    vi.mocked(createUploadBatch)
      .mockResolvedValueOnce({ batch: { id: "batch-first" } })
      .mockResolvedValueOnce({ batch: { id: "batch-second" } });
    vi.mocked(claimPendingShareForUpload).mockImplementation(async id => ({
      status: "claimed",
      entry: id === first.id ? first : second,
      claimId: `claim-${id}`,
    }));
    vi.mocked(uploadCapture).mockResolvedValue({ capture: { id: "capture" }, duplicate: false } as never);

    renderShare();
    fireEvent.click(await screen.findByRole("button", { name: /start upload/i }));

    await waitFor(() => expect(uploadCapture).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText(/zzzz\.png|aaaa\.png/).map(element => element.textContent)).toEqual(["zzzz.png", "aaaa.png"]);
    expect(vi.mocked(createUploadBatch).mock.calls.map(([count]) => count)).toEqual([1, 1]);
    expect(vi.mocked(uploadCapture).mock.calls.map(([file]) => file.name)).toEqual(["zzzz.png", "aaaa.png"]);
  });

  test("keeps a reviewed legacy split in story order", async () => {
    const parent = "legacy:2026-09-25T08:00:00.000Z";
    vi.mocked(listPendingShares)
      .mockResolvedValueOnce([
        // The user reviewed this legacy set as C, A, B before splitting.
        pending("c", { groupId: parent, position: 0, expectedCount: 3, receivedAt: "2026-09-25T08:00:02.000Z" }),
        pending("a", { groupId: parent, position: 1, expectedCount: 3, receivedAt: "2026-09-25T08:00:00.000Z" }),
        pending("b", { groupId: parent, position: 2, expectedCount: 3, receivedAt: "2026-09-25T08:00:01.000Z" }),
      ])
      .mockResolvedValueOnce([
        pending("c", { groupId: `${parent}/1`, position: 0, expectedCount: 1, receivedAt: "2026-09-25T08:00:02.000Z" }),
        pending("a", { groupId: `${parent}/2`, position: 0, expectedCount: 2, receivedAt: "2026-09-25T08:00:00.000Z" }),
        pending("b", { groupId: `${parent}/2`, position: 1, expectedCount: 2, receivedAt: "2026-09-25T08:00:01.000Z" }),
      ]);

    renderShare();
    await screen.findByText("b.png");
    fireEvent.click(screen.getByRole("button", { name: /split into a separate story from a\.png/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/a\.png|b\.png|c\.png/).map(element => element.textContent)).toEqual(["c.png", "a.png", "b.png"]);
    });
  });
});
