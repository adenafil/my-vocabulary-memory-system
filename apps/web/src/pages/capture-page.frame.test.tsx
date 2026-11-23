import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { toast } from "sonner";
import { afterEach, expect, test, vi } from "vitest";
import { ChromeVisibilityProvider } from "@/components/shell/chrome-visibility";
import { getCapture, requestCaptureFrame } from "@/features/captures/capture-api";
import type { MomentCapture } from "@/types/api";
import { CapturePage } from "./capture-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return {
    ...actual,
    getCapture: vi.fn(),
    listCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    listSessionCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    requestCaptureFrame: vi.fn(),
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const moment: MomentCapture = {
  id: "moment-1",
  status: "inbox",
  kind: "moment",
  textContent: null,
  originalFilename: null,
  subtitleStartMs: 12_000,
  subtitleEndMs: 14_000,
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  contextText: "Va-t'en, espèce de crétin.",
  contextSource: "subtitle",
  frameStatus: null,
  frameRequestedAt: null,
  frameAttemptedAt: null,
  frameError: null,
  ocrStatus: "not_applicable",
  ocrText: null,
  ocrConfidence: null,
  ocrWeakWords: null,
  translation: null,
  personalNote: null,
  sourceType: "YouTube",
  sourceTitle: "A French film scene",
  sourceDetail: "Cinema Clips",
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s",
  encounteredAt: null,
  uploadedAt: "2026-11-06T10:00:00.000Z",
  curatedAt: null,
  updatedAt: "2026-11-06T10:00:00.000Z",
  imageUrl: null,
  encounters: [],
  captureSessionId: null,
  sessionName: null,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("queues a still frame for a timestamp-only moment and shows the queued state", async () => {
  let current = moment;
  vi.mocked(getCapture).mockImplementation(async () => ({ capture: current }));
  vi.mocked(requestCaptureFrame).mockImplementation(async () => {
    current = {
      ...current,
      frameStatus: "queued",
      frameRequestedAt: "2026-11-06T10:01:00.000Z",
    };
    return { capture: current };
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    {
      path: "/captures/:captureId",
      element: <ChromeVisibilityProvider enabled><CapturePage /></ChromeVisibilityProvider>,
    },
  ], { initialEntries: ["/captures/moment-1"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);

  const user = userEvent.setup();
  await screen.findByRole("button", { name: "Generate still frame" });
  await user.click(screen.getByRole("button", { name: "Show details" }));
  const details = await screen.findByRole("dialog", { name: "Capture details" });
  expect(within(details).getByText("Va-t'en, espèce de crétin.")).toBeInTheDocument();
  await user.click(within(details).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Capture details" })).not.toBeInTheDocument());

  await user.click(screen.getByRole("button", { name: "Generate still frame" }));
  const confirm = await screen.findByRole("alertdialog");
  expect(within(confirm).getByText(/The video worker re-downloads this section around 00:00:12–00:00:14/)).toBeInTheDocument();
  await user.click(within(confirm).getByRole("button", { name: "Generate still frame" }));

  await waitFor(() => expect(requestCaptureFrame).toHaveBeenCalledWith("moment-1"));
  expect(await screen.findByRole("button", { name: "Still frame queued" })).toBeDisabled();
  expect(toast.success).toHaveBeenCalledWith("Still frame queued. The video worker will download this section and render it.");
});
