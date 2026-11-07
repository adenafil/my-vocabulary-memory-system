import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import type { Capture } from "@/types/api";
import { mergeCaptureFrames } from "./capture-api";
import { planCaptureSelectionMerge } from "./capture-selection-merge";
import { MergeSelectionDialog } from "./merge-selection-dialog";

vi.mock("./capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./capture-api")>();
  return { ...actual, mergeCaptureFrames: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedMerge = vi.mocked(mergeCaptureFrames);
const mockedToast = vi.mocked(toast);

function makeCapture(id: string, position: number, status: "inbox" | "in_progress" = "inbox"): Capture {
  return {
    id,
    status,
    kind: "image",
    textContent: null,
    originalFilename: `${id}.jpeg`,
    subtitleStartMs: position * 2_000,
    subtitleEndMs: position * 2_000 + 1_500,
    mimeType: "image/webp",
    byteSize: 100,
    width: 100,
    height: 50,
    contextText: `${id} context`,
    contextSource: "subtitle",
    ocrStatus: "pending",
    ocrText: null,
    ocrConfidence: null,
    ocrWeakWords: null,
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    encounteredAt: null,
    uploadedAt: "2026-09-19T12:00:00.000Z",
    curatedAt: null,
    updatedAt: "2026-09-19T12:00:00.000Z",
    imageUrl: `https://cdn.example/${id}.webp`,
    captureSessionId: "session-1",
    sessionName: null,
    frameCount: 1,
    videoImportId: "import-1",
    videoCuePosition: position,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

function renderDialog(plan: ReturnType<typeof planCaptureSelectionMerge>["plan"], options: { onOpenChange?: (open: boolean) => void; onMerged?: () => void } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onOpenChange = options.onOpenChange ?? vi.fn();
  const onMerged = options.onMerged ?? vi.fn();
  render(<QueryClientProvider client={queryClient}>
    <MergeSelectionDialog open onOpenChange={onOpenChange} plan={plan!} onMerged={onMerged} />
  </QueryClientProvider>);
  return { onOpenChange, onMerged };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("merge selection dialog", () => {
  test("merges the planned sources into the earliest capture and leaves selection mode", async () => {
    const plan = planCaptureSelectionMerge([
      makeCapture("cap-2", 1),
      makeCapture("cap-1", 0),
      makeCapture("cap-3", 2),
    ]).plan;
    mockedMerge.mockResolvedValue({ capture: makeCapture("cap-1", 0, "in_progress"), movedEncounterCount: 2 } as never);
    const user = userEvent.setup();
    const { onOpenChange, onMerged } = renderDialog(plan);

    expect(screen.getByRole("heading", { name: "Merge 3 frames?" })).toBeInTheDocument();
    expect(screen.getByText("cap-1 context")).toBeInTheDocument();
    expect(screen.getByText("cap-2 context")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Merge 3 frames" }));

    await waitFor(() => expect(mockedMerge).toHaveBeenCalledWith("cap-1", ["cap-2", "cap-3"]));
    await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockedToast.success).toHaveBeenCalledWith(expect.stringContaining("3 frames merged into the earliest capture."));
    expect(mockedToast.success).toHaveBeenCalledWith(expect.stringContaining("2 linked terms moved too."));
    expect(mockedToast.success).toHaveBeenCalledWith(expect.stringContaining("It moved to In progress."));
  });

  test("keeps the heading and actions pinned around the scrolling body", () => {
    const plan = planCaptureSelectionMerge([
      makeCapture("cap-1", 0),
      makeCapture("cap-2", 1),
      makeCapture("cap-3", 2),
    ]).plan;
    renderDialog(plan);

    const dialog = screen.getByRole("dialog", { name: "Merge 3 frames?" });
    const scrollArea = screen.getByTestId("merge-selection-scroll");
    expect(dialog).toHaveClass("flex-col", "overflow-hidden");
    expect(dialog).toContainElement(scrollArea);
    expect(scrollArea).toHaveClass("overflow-y-auto", "min-h-0");
    expect(scrollArea).toContainElement(screen.getByText("cap-2 context"));
    expect(scrollArea).not.toContainElement(screen.getByRole("heading", { name: "Merge 3 frames?" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: "Cancel" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: "Merge 3 frames" }));
  });

  test("keeps the dialog open and shows the server error when merge fails", async () => {
    const plan = planCaptureSelectionMerge([
      makeCapture("cap-1", 0),
      makeCapture("cap-2", 1),
    ]).plan;
    mockedMerge.mockRejectedValue(new Error("Cues are not adjacent."));
    const user = userEvent.setup();
    const { onOpenChange, onMerged } = renderDialog(plan);

    await user.click(screen.getByRole("button", { name: "Merge 2 frames" }));

    expect(await screen.findByText("Cues are not adjacent.")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onMerged).not.toHaveBeenCalled();
  });
});
