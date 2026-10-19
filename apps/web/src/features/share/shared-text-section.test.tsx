import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createTextCapture, deleteCapture } from "@/features/captures/capture-api";
import { claimPendingSharedTextForUpload, clearPendingSharedTextDiscard, isPendingSharedTextDiscardRequested, listPendingSharedTexts, releasePendingSharedTextUploadClaim, removePendingSharedTextForUpload, removePendingSharedTextIfIdle, renewPendingSharedTextUploadClaim, setPendingSharedTextStatus } from "@/features/share/share-text-store";
import { SharedTextSection } from "./shared-text-section";

vi.mock("@/features/captures/capture-api", () => ({ createTextCapture: vi.fn(), deleteCapture: vi.fn() }));
vi.mock("@/features/share/share-text-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/share/share-text-store")>(),
  listPendingSharedTexts: vi.fn(),
  claimPendingSharedTextForUpload: vi.fn(),
  renewPendingSharedTextUploadClaim: vi.fn(),
  releasePendingSharedTextUploadClaim: vi.fn(),
  removePendingSharedTextForUpload: vi.fn(),
  removePendingSharedTextIfIdle: vi.fn(),
  isPendingSharedTextDiscardRequested: vi.fn(),
  clearPendingSharedTextDiscard: vi.fn(),
  setPendingSharedTextStatus: vi.fn(),
}));

function pendingText(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    textContent: "extravaganza",
    sourceType: "shared",
    sourceTitle: "Football news",
    sourceUrl: "https://example.com/match",
    receivedAt: "2026-09-25T08:00:00.000Z",
    status: "pending",
    ...overrides,
  };
}

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", Component: () => <SharedTextSection /> }], { initialEntries: ["/"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(listPendingSharedTexts).mockResolvedValue([]);
  vi.mocked(claimPendingSharedTextForUpload).mockImplementation(async id => ({
    status: "claimed",
    entry: { ...pendingText(id), uploading: true } as never,
    claimId: `claim-${id}`,
  }));
  vi.mocked(renewPendingSharedTextUploadClaim).mockResolvedValue(true);
  vi.mocked(releasePendingSharedTextUploadClaim).mockResolvedValue(undefined);
  vi.mocked(removePendingSharedTextForUpload).mockResolvedValue(true);
  vi.mocked(removePendingSharedTextIfIdle).mockResolvedValue("deleted");
  vi.mocked(isPendingSharedTextDiscardRequested).mockResolvedValue(false);
  vi.mocked(clearPendingSharedTextDiscard).mockResolvedValue(undefined);
  vi.mocked(setPendingSharedTextStatus).mockResolvedValue(undefined);
  vi.mocked(createTextCapture).mockResolvedValue({ capture: { id: "capture-1" } } as never);
  vi.mocked(deleteCapture).mockResolvedValue(undefined as never);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("shared text section", () => {
  test("auto-saves shared text with its idempotency key and links to the capture", async () => {
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-1") as never]);

    renderSection();

    await waitFor(() => expect(createTextCapture).toHaveBeenCalledWith({
      textContent: "extravaganza",
      sourceType: "shared",
      sourceTitle: "Football news",
      sourceUrl: "https://example.com/match",
      clientRequestId: "share-1",
    }));
    expect(await screen.findByRole("link", { name: "Open" })).toBeInTheDocument();
    expect(removePendingSharedTextForUpload).toHaveBeenCalledWith("share-1", "claim-share-1");
  });

  test("strips a legacy Android link from the text before saving", async () => {
    const legacy = pendingText("share-legacy", {
      textContent: '"Headline"\nhttps://example.com/article',
      sourceTitle: "Headline",
      sourceUrl: null,
    });
    vi.mocked(listPendingSharedTexts).mockResolvedValue([legacy as never]);
    vi.mocked(claimPendingSharedTextForUpload).mockResolvedValue({
      status: "claimed",
      entry: { ...legacy, uploading: true } as never,
      claimId: "claim-share-legacy",
    });

    renderSection();

    await waitFor(() => expect(createTextCapture).toHaveBeenCalledWith({
      textContent: '"Headline"',
      sourceType: "shared",
      sourceTitle: "Headline",
      sourceUrl: "https://example.com/article",
      clientRequestId: "share-legacy",
    }));
  });

  test("treats an idempotent duplicate as saved without creating a copy", async () => {
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-dup") as never]);
    vi.mocked(createTextCapture).mockResolvedValue({ capture: { id: "capture-orig" }, duplicate: true } as never);

    renderSection();

    expect(await screen.findByRole("link", { name: "Original" })).toBeInTheDocument();
    expect(removePendingSharedTextForUpload).toHaveBeenCalledWith("share-dup", "claim-share-dup");
  });

  test("shows a validation error without calling the api for over-long text", async () => {
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-long", { textContent: "a".repeat(10_001) }) as never]);

    renderSection();

    expect(await screen.findByText(/10,000 character/i)).toBeInTheDocument();
    expect(createTextCapture).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /discard shared text/i })).toBeInTheDocument();
  });

  test("retries a failed save and discards with confirmation", async () => {
    const user = userEvent.setup();
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-retry", { status: "failed", lastError: "Offline" }) as never]);

    renderSection();

    await user.click(await screen.findByRole("button", { name: /retry saving shared text/i }));
    await waitFor(() => expect(createTextCapture).toHaveBeenCalled());

    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-drop") as never]);
    vi.mocked(createTextCapture).mockRejectedValue(new Error("nope"));
    cleanup();
    renderSection();
    await screen.findByText("extravaganza");
    await user.click(screen.getByRole("button", { name: /discard shared text/i }));
    await user.click(screen.getByRole("button", { name: /confirm discard shared text/i }));
    await waitFor(() => expect(removePendingSharedTextIfIdle).toHaveBeenCalledWith("share-drop"));
  });

  test("retry-all resends stored failures instead of doing nothing", async () => {
    const user = userEvent.setup();
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-failed", { status: "failed", lastError: "Offline" }) as never]);

    renderSection();

    // Stored failures are not auto-saved; they need the explicit retry-all.
    expect(await screen.findByRole("button", { name: /retry 1 failed/i })).toBeInTheDocument();
    expect(createTextCapture).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /retry 1 failed/i }));
    await waitFor(() => expect(createTextCapture).toHaveBeenCalledWith(expect.objectContaining({ clientRequestId: "share-failed" })));
    expect(await screen.findByRole("link", { name: "Open" })).toBeInTheDocument();
  });

  test("drops a save when the row was discarded first and keeps a discard blocked by an active save", async () => {
    const user = userEvent.setup();
    // Discard won the race: the claim reports missing, so no network request.
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-gone") as never]);
    vi.mocked(claimPendingSharedTextForUpload).mockResolvedValueOnce({ status: "missing" });

    renderSection();
    await waitFor(() => expect(claimPendingSharedTextForUpload).toHaveBeenCalledWith("share-gone"));
    expect(createTextCapture).not.toHaveBeenCalled();
    expect(screen.queryByText("extravaganza")).not.toBeInTheDocument();

    // Save won the race: the discard reports uploading and keeps the row.
    cleanup();
    vi.mocked(listPendingSharedTexts).mockResolvedValue([pendingText("share-busy", { status: "failed", lastError: "Offline" }) as never]);
    vi.mocked(claimPendingSharedTextForUpload).mockImplementation(async id => ({
      status: "claimed",
      entry: { ...pendingText(id), uploading: true } as never,
      claimId: `claim-${id}`,
    }));
    vi.mocked(removePendingSharedTextIfIdle).mockResolvedValueOnce("uploading");
    vi.mocked(createTextCapture).mockResolvedValue({ capture: { id: "capture-1" } } as never);
    renderSection();
    await screen.findByText("extravaganza");
    await user.click(screen.getByRole("button", { name: /discard shared text/i }));
    await user.click(screen.getByRole("button", { name: /confirm discard shared text/i }));
    await waitFor(() => expect(removePendingSharedTextIfIdle).toHaveBeenCalledWith("share-busy"));
    expect(screen.getByText("extravaganza")).toBeInTheDocument();
    expect(await screen.findByText(/save is active/i)).toBeInTheDocument();
  });
});
