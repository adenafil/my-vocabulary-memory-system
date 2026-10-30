import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChromeVisibilityProvider } from "@/components/shell/chrome-visibility";
import { CapturePage } from "./capture-page";
import type { Capture } from "@/types/api";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, getCapture: vi.fn(async () => ({ capture: {
    id: "capture-1", status: "curated", kind: "text", textContent: "Saved passage",
    originalFilename: null, mimeType: null, byteSize: null, width: null, height: null,
    contextText: null, contextSource: null, ocrStatus: "not_applicable", ocrText: null, ocrConfidence: null, ocrWeakWords: null, translation: null, personalNote: null, sourceType: null,
    sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null,
    uploadedAt: "2026-09-19T12:00:00.000Z", curatedAt: null, updatedAt: "2026-09-19T12:00:00.000Z",
    imageUrl: null,
    encounters: [], captureSessionId: null, sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  } as Capture })), listCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })) };
});
vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, listAllSessions: vi.fn(async () => ({ sessions: [] })) };
});

const entry = "/captures/capture-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1";

beforeEach(() => {
  const NativeRequest = Request;
  vi.stubGlobal("Request", class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal: _signal, ...options } = init ?? {};
      super(input, options);
    }
  });
});

function CapturePageWithChrome() {
  return <ChromeVisibilityProvider enabled><CapturePage /></ChromeVisibilityProvider>;
}

function renderFromMoments() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/moments", element: <p>Moments feed</p> },
    { path: "/captures/:captureId", Component: CapturePageWithChrome },
  ], { initialEntries: ["/moments?sort=random&seed=stable-feed", entry], initialIndex: 1 });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", window.location.pathname);
});

test("Back returns to the originating Moment when session storage is blocked", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  window.history.replaceState({ idx: 1 }, "", window.location.pathname);
  const router = renderFromMoments();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Back" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/moments"));
  expect(router.state.location.hash).toBe("#moment-capture-1");
});

test("cancelling Back with unsaved changes does not leave a Moments return marker", async () => {
  const router = renderFromMoments();
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Context"), "Unsaved note");
  await user.click(screen.getByRole("button", { name: "Back" }));
  await user.click(await screen.findByRole("button", { name: "Keep editing" }));
  expect(router.state.location.pathname).toBe("/captures/capture-1");
  expect(sessionStorage.getItem("moments-return-capture")).toBeNull();
});
