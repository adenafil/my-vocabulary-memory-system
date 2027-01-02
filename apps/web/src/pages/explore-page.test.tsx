import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { createPortal } from "react-dom";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useSearchParams } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { listExploreCaptures } from "@/features/captures/capture-api";
import { ExplorePage, __resetMomentsSeedForTests } from "./explore-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, listExploreCaptures: vi.fn() };
});

const mockedList = vi.mocked(listExploreCaptures);
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

beforeEach(() => {
  const NativeRequest = Request;
  // jsdom's AbortSignal is not accepted by Node's Request during memory-router navigation.
  vi.stubGlobal("Request", class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal: _signal, ...options } = init ?? {};
      super(input, options);
    }
  });
});

afterEach(() => {
  cleanup();
  __resetMomentsSeedForTests();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", originalUrl);
  if (originalScrollTo) Object.defineProperty(HTMLElement.prototype, "scrollTo", originalScrollTo);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
});

function renderExplore() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }, { path: "/explore", Component: ExplorePage }, { path: "/terms/:termId", Component: () => <p>Term timeline</p> }, { path: "/captures/:captureId", Component: () => <p>Capture detail</p> }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("explore page", () => {
  test("shows source context, term meaning, and notes without offering review ratings", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{
      id: "capture-1", status: "curated", kind: "text", textContent: "The article says they shelled out for it.",
      originalFilename: null, subtitleStartMs: null, subtitleEndMs: null, mimeType: null, byteSize: null, width: null, height: null,
      contextText: "A **sentence** from an\narticle", translation: "Mereka *membayar* untuk itu.", personalNote: "Interesting **phrase**",
       sourceType: "Article", sourceTitle: "A story", sourceDetail: "Chapter 2", sourceUrl: null, encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z", curatedAt: null, updatedAt: "2026-09-19T12:00:00.000Z",
      imageUrl: null, captureSessionId: null, sessionName: null,
      sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
      encounters: [{ id: "enc-1", captureId: "capture-1", termId: "term-1", surfaceForm: "shelled out", meaningInContext: "Pay **reluctantly**", recognition: "unknown", note: "Remember the\nnuance", createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z", term: { id: "term-1", canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "verb phrase", generalNote: "Usually implies *reluctance*" } }],
    }] } as never);
    renderExplore();

    expect(await screen.findByText("The article says they shelled out for it.")).toBeInTheDocument();
    expect(screen.getByText("reluctantly").tagName).toBe("STRONG");
    expect(screen.getByText("reluctantly").closest("p")).toHaveTextContent("Pay reluctantly");
    const encounterNote = screen.getByText("Encounter note").nextElementSibling;
    expect(encounterNote).toHaveTextContent("Remember the nuance");
    expect(encounterNote?.querySelectorAll("br")).toHaveLength(1);
    expect(screen.getByText("reluctance").tagName).toBe("EM");
    expect(screen.getByText("reluctance").closest("p")).toHaveTextContent("Usually implies reluctance");
    expect(screen.getByText("phrase").tagName).toBe("STRONG");
    expect(screen.getByText("membayar").tagName).toBe("EM");
    const markdownContext = screen.getByText("sentence").closest("div");
    expect(markdownContext?.querySelectorAll("br")).toHaveLength(1);
    expect(screen.getByText(/Article · A story · Chapter 2/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "shell out" })).toHaveAttribute("href", expect.stringContaining("/terms/term-1?from=moments"));
    expect(screen.queryByRole("button", { name: /known|unknown|familiar/i })).not.toBeInTheDocument();
  });

  test("offers pronunciation for the canonical form and the surface form", async () => {
    class MockUtterance {
      text: string;
      lang = "";
      rate = 0;
      pitch = 0;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    const utterances: MockUtterance[] = [];
    const speak = vi.fn((utterance: MockUtterance) => { utterances.push(utterance); });
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });

    mockedList.mockResolvedValue({ nextCursor: null, captures: [{
      id: "capture-1", status: "curated", kind: "text", textContent: "A saved phrase",
      originalFilename: null, subtitleStartMs: null, subtitleEndMs: null, mimeType: null, byteSize: null, width: null, height: null,
      contextText: null, translation: null, personalNote: null, sourceType: null,
      sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z", curatedAt: null, updatedAt: "2026-09-19T12:00:00.000Z",
      imageUrl: null, captureSessionId: null, sessionName: null,
      sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
      encounters: [{
        id: "enc-1", captureId: "capture-1", termId: "term-1", surfaceForm: "bear witness",
        meaningInContext: "Menyaksikan", recognition: null, note: null,
        createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z",
        term: { id: "term-1", canonicalForm: "bear witness", normalizedForm: "bear witness", partOfSpeech: "verb", generalNote: null },
      }],
    }] } as never);
    renderExplore();

    const canonical = await screen.findByRole("button", { name: "Play pronunciation of “bear witness”" });
    const surface = screen.getByRole("button", { name: "Play pronunciation of the form shown “bear witness”" });

    await userEvent.click(canonical);
    await userEvent.click(surface);

    expect(speak).toHaveBeenCalledTimes(2);
    expect(utterances.map(utterance => utterance.text)).toEqual(["bear witness", "bear witness"]);
    expect(utterances.every(utterance => utterance.lang === "en-US")).toBe(true);
  });

  test("uses the session name when a moment has no source metadata", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{
      id: "capture-1", kind: "text", textContent: "A saved phrase", encounters: [],
      sourceType: null, sourceTitle: null, sourceDetail: null, sessionName: "Evening reading",
      uploadedAt: "2026-09-19T12:00:00Z",
    }] } as never);
    renderExplore();
    expect(await screen.findByText(/Evening reading ·/)).toBeInTheDocument();
  });

  test("uses a stable seeded random order from the URL", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "navigate" } as PerformanceNavigationTiming]);
    vi.stubGlobal("location", new URL("http://localhost/moments?sort=random&seed=test-seed"));
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "random", seed: "test-seed" }));
  });

  test("keeps the URL seed when returning from a term after a browser reload", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" } as PerformanceNavigationTiming]);
    vi.stubGlobal("location", new URL("http://localhost/terms/term-1?sort=random&seed=test-seed"));
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "random", seed: "test-seed" }));
  });

  test("generates a new seed when the Moments document itself is reloaded", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: "http://localhost/moments?sort=random&seed=test-seed" } as PerformanceNavigationTiming]);
    window.history.replaceState(null, "", "/moments?sort=random&seed=test-seed");
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalled());
    expect(mockedList.mock.calls[0]?.[0]).toEqual({ sort: "random", seed: expect.not.stringMatching(/^test-seed$/) });
  });

  test("generates a new reload seed under Strict Mode", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: "http://localhost/moments?sort=random&seed=test-seed" } as PerformanceNavigationTiming]);
    window.history.replaceState(null, "", "/moments?sort=random&seed=test-seed");
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    render(<StrictMode><QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
    await waitFor(() => expect(mockedList).toHaveBeenCalled());
    expect(mockedList.mock.calls[0]?.[0]).toEqual({ sort: "random", seed: expect.not.stringMatching(/^test-seed$/) });
  });

  test("keeps the return seed when remounting Moments in the same reloaded document", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: "http://localhost/moments?sort=random&seed=test-seed" } as PerformanceNavigationTiming]);
    window.history.replaceState(null, "", "/moments?sort=random&seed=test-seed");
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const firstClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const firstRouter = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    render(<QueryClientProvider client={firstClient}><RouterProvider router={firstRouter} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalled());
    expect(mockedList.mock.calls[0]?.[0]).toEqual({ sort: "random", seed: expect.not.stringMatching(/^test-seed$/) });

    cleanup();
    mockedList.mockClear();
    window.history.replaceState(null, "", "/moments?sort=random&seed=return-seed");
    const secondClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const secondRouter = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=return-seed"] });
    render(<QueryClientProvider client={secondClient}><RouterProvider router={secondRouter} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "random", seed: "return-seed" }));
  });

  test("opens and traps focus in the image viewer when activated by keyboard", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    const openButton = await screen.findByRole("button", { name: /open image viewer/i });
    openButton.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Image detail viewer" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close image viewer" })));
    const zoomArea = screen.getByRole("group", { name: /image zoom area/i });
    zoomArea.focus();
    fireEvent.keyDown(zoomArea, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Fit page" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Fit page" }), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(zoomArea);
    fireEvent.click(screen.getByRole("button", { name: "Close image viewer" }));
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(openButton);
  });

  test("opens the image viewer with a single click", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
  });

  test("does not interpret lifting two pinch fingers as a double tap", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const area = screen.getByRole("group", { name: /image zoom area/i });
    area.setPointerCapture = vi.fn();
    const image = screen.getByRole("img", { name: "Saved screenshot" });
    fireEvent.pointerDown(area, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerDown(area, { pointerId: 2, clientX: 100, clientY: 10 });
    fireEvent.pointerUp(area, { pointerId: 1 });
    fireEvent.pointerUp(area, { pointerId: 2 });
    fireEvent.click(image);
    fireEvent.click(image);
    expect(screen.getByText("200%")).toBeInTheDocument();
  });

  test("still zooms on a genuine single-finger double tap", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    const image = screen.getByRole("img", { name: "Saved screenshot" });
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(image);
    now = 1200;
    fireEvent.click(image);
    expect(screen.getByText("200%")).toBeInTheDocument();
  });

  test("keeps panning with the remaining finger after pinching", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    const area = screen.getByRole("group", { name: /image zoom area/i });
    const image = screen.getByRole("img", { name: "Saved screenshot" });
    area.setPointerCapture = vi.fn();
    Object.defineProperty(area, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(area, "offsetHeight", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetHeight", { configurable: true, value: 200 });

    fireEvent.pointerDown(area, { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerDown(area, { pointerId: 2, clientX: 140, clientY: 40 });
    fireEvent.pointerMove(area, { pointerId: 2, clientX: 180, clientY: 40 });
    expect(screen.getByText("140%")).toBeInTheDocument();
    fireEvent.pointerUp(area, { pointerId: 2 });
    fireEvent.pointerMove(area, { pointerId: 1, clientX: 80, clientY: 40 });
    expect(image).toHaveStyle({ transform: "translate(40px, 0px) scale(1.4)" });
  });

  test("starts panning immediately when one finger lifts before a pinch update renders", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    const area = screen.getByRole("group", { name: /image zoom area/i });
    const image = screen.getByRole("img", { name: "Saved screenshot" });
    area.setPointerCapture = vi.fn();
    Object.defineProperty(area, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(area, "offsetHeight", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetHeight", { configurable: true, value: 200 });

    fireEvent.pointerDown(area, { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerDown(area, { pointerId: 2, clientX: 140, clientY: 40 });
    act(() => {
      fireEvent.pointerMove(area, { pointerId: 2, clientX: 180, clientY: 40 });
      fireEvent.pointerUp(area, { pointerId: 2 });
      fireEvent.pointerMove(area, { pointerId: 1, clientX: 80, clientY: 40 });
    });
    expect(image).toHaveStyle({ transform: "translate(40px, 0px) scale(1.4)" });
  });

  test("uses the clamped post-pinch offset as the remaining finger's pan anchor", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{ id: "capture-image", kind: "image", imageUrl: "https://cdn.example/image.webp", textContent: null, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }] } as never);
    renderExplore();
    fireEvent.click(await screen.findByRole("button", { name: /open image viewer/i }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const area = screen.getByRole("group", { name: /image zoom area/i });
    const image = screen.getByRole("img", { name: "Saved screenshot" });
    area.setPointerCapture = vi.fn();
    Object.defineProperty(area, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(area, "offsetHeight", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(image, "offsetHeight", { configurable: true, value: 200 });

    fireEvent.pointerDown(area, { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerMove(area, { pointerId: 1, clientX: 140, clientY: 40 });
    fireEvent.pointerUp(area, { pointerId: 1 });
    expect(image).toHaveStyle({ transform: "translate(100px, 0px) scale(2)" });

    fireEvent.pointerDown(area, { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerDown(area, { pointerId: 2, clientX: 140, clientY: 40 });
    act(() => {
      fireEvent.pointerMove(area, { pointerId: 2, clientX: 110, clientY: 40 });
      fireEvent.pointerUp(area, { pointerId: 2 });
      fireEvent.pointerMove(area, { pointerId: 1, clientX: 10, clientY: 40 });
    });
    expect(image).toHaveStyle({ transform: "translate(40px, 0px) scale(1.4)" });
  });

  test("requests a deep-linked capture through pagination and retains the hash when writing a seed", async () => {
    const targetCapture = { id: "capture-target", kind: "text", textContent: "Deep moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" };
    const firstPage = { captures: [{ ...targetCapture, id: "capture-first", textContent: "First moment" }], nextCursor: "cursor-next" };
    mockedList.mockResolvedValueOnce(firstPage as never).mockResolvedValueOnce({ captures: [targetCapture], nextCursor: null } as never);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments#moment-capture-target"] });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByText("Deep moment");
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(router.state.location.hash).toBe("#moment-capture-target"));
    expect(router.state.location.search).toContain("seed=");
  });

  test("keeps all linked terms inside the single reel details scroller", async () => {
    const encounter = (id: string, canonicalForm: string) => ({
      id, captureId: "capture-1", termId: id, surfaceForm: canonicalForm,
      meaningInContext: `Meaning of ${canonicalForm}`, recognition: null, note: null,
      createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z",
      term: { id, canonicalForm, normalizedForm: canonicalForm.toLowerCase(), partOfSpeech: "noun", generalNote: null },
    });
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{
      id: "capture-1", status: "curated", kind: "text", textContent: "One saved capture",
      originalFilename: null, subtitleStartMs: null, subtitleEndMs: null, mimeType: null, byteSize: null, width: null, height: null,
      contextText: null, translation: null, personalNote: null, sourceType: null, sourceTitle: null,
      sourceDetail: null, sourceUrl: null, encounteredAt: null, uploadedAt: "2026-09-19T12:00:00.000Z",
      curatedAt: null, updatedAt: "2026-09-19T12:00:00.000Z", imageUrl: null,
      captureSessionId: null, sessionName: null,
      sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
      encounters: [encounter("term-1", "First"), encounter("term-2", "Second"), encounter("term-3", "Third"), encounter("term-4", "Fourth")],
    }] } as never);
    renderExplore();
    expect(await screen.findByText("Fourth")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Moment 1" })).toContainElement(screen.getByText("First"));
    expect(screen.getByRole("article", { name: "Moment 1" })).toContainElement(screen.getByText("Fourth"));
    expect(screen.getByLabelText("Capture details, 4 linked terms")).toHaveClass("overflow-y-auto");
    expect(screen.getByLabelText("Capture details, 4 linked terms")).not.toHaveClass("overscroll-y-contain");
    const details = screen.getByLabelText("Capture details, 4 linked terms");
    const footer = screen.getByRole("link", { name: /Open capture/ }).parentElement;
    expect(details.parentElement).toHaveClass("flex", "flex-col", "overflow-hidden");
    expect(footer).toHaveClass("shrink-0");
    expect(footer).not.toHaveClass("absolute", "bottom-0");
  });

  test("shows cleared placeholders for captures without content", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [
      { id: "text-cleared", kind: "text", textContent: null, hasContent: false, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
      { id: "image-cleared", kind: "image", imageUrl: null, textContent: null, hasContent: false, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
    ] } as never);
    renderExplore();

    expect(await screen.findByRole("article", { name: "Moment 1" })).toHaveTextContent("Content cleared");
    expect(screen.getByText("Open this capture to add text.")).toBeInTheDocument();
    expect(screen.getByText("Open this capture to add an image.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open image viewer" })).not.toBeInTheDocument();
  });

  test("shows the full-feed empty state without ordering controls", async () => {
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    renderExplore();
    await screen.findByRole("heading", { name: "No moments yet" });
    expect(screen.queryByRole("combobox", { name: "Order moments" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Shuffle again" })).not.toBeInTheDocument();
    expect(screen.queryByText("One saved moment at a time.")).not.toBeInTheDocument();
  });

  test("does not render previous/next buttons inside the feed", async () => {
    mockedList.mockResolvedValue({ captures: [{ id: "capture-1", kind: "text", textContent: "A saved phrase", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }], nextCursor: null } as never);
    renderExplore();
    expect(await screen.findByText("A saved phrase")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous moment" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next moment" })).not.toBeInTheDocument();
  });

  test("adopts a new URL seed without remounting the feed", async () => {
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=seed-a"] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "random", seed: "seed-a" }));
    mockedList.mockClear();
    await router.navigate("/moments?sort=random&seed=seed-b");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "random", seed: "seed-b" }));
  });

  test("resets scroll when switching back to a cached feed without a saved position", async () => {
    mockedList.mockImplementation(async ({ seed }) => ({
      captures: [{ id: `capture-${seed}`, kind: "text", textContent: `Moment ${seed}`, encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }],
      nextCursor: null,
    }) as never);
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: scrollTo });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=seed-a"] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByText("Moment seed-a");
    await router.navigate("/moments?sort=random&seed=seed-b");
    await screen.findByText("Moment seed-b");
    const scroller = screen.getByRole("region", { name: /Saved capture feed/ });
    scroller.scrollTop = 500;
    await router.navigate("/moments?sort=random&seed=seed-a");
    await screen.findByText("Moment seed-a");
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" }));
  });

  test("keeps a saved later-page target while the first page becomes visible", async () => {
    const first = { id: "capture-first", kind: "text", textContent: "First moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" };
    const target = { ...first, id: "capture-target", textContent: "Saved moment" };
    let resolveNext!: (page: { captures: typeof first[]; nextCursor: null }) => void;
    const nextPage = new Promise<{ captures: typeof first[]; nextCursor: null }>(resolve => { resolveNext = resolve; });
    mockedList.mockResolvedValueOnce({ captures: [first], nextCursor: "cursor-next" } as never).mockImplementation(() => nextPage as never);
    window.sessionStorage.setItem("moments-position:random:test-seed", JSON.stringify({ captureId: target.id, scrollTop: 800 }));
    const observers: Array<{ callback: IntersectionObserverCallback; observer: IntersectionObserver; target: Element }> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(element: Element) { observers.push({ callback: this.callback, observer: this as unknown as IntersectionObserver, target: element }); }
      disconnect() {}
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: scrollTo });

    renderExplore();
    await screen.findByText("First moment");
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
    await act(async () => {
      const visible = observers.find(item => item.target.getAttribute("data-capture-id") === first.id)!;
      visible.callback([{ target: visible.target, isIntersecting: true, intersectionRatio: 0.8 } as IntersectionObserverEntry], visible.observer);
    });
    expect(scrollTo).not.toHaveBeenCalled();
    resolveNext({ captures: [target], nextCursor: null });
    await screen.findByText("Saved moment");
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: screen.getByText("Saved moment").closest("article")!.offsetTop, behavior: "instant" }));
    expect(window.sessionStorage.getItem("moments-position:random:test-seed")).toContain(target.id);
  });

  test("lets arrow keys scroll focused capture content instead of switching moments", async () => {
    mockedList.mockResolvedValue({ captures: [
      { id: "capture-first", kind: "text", textContent: "Long capture text", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
      { id: "capture-second", kind: "text", textContent: "Second capture text", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
    ], nextCursor: null } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    renderExplore();
    await screen.findByText("Long capture text");
    const text = screen.getAllByLabelText("Capture text")[0]!;
    text.focus();
    fireEvent.keyDown(text, { key: "ArrowDown" });
    expect(scrollIntoView).not.toHaveBeenCalled();
    const details = screen.getAllByLabelText("Capture details, 0 linked terms")[0]!;
    details.focus();
    fireEvent.keyDown(details, { key: "PageDown" });
    expect(scrollIntoView).not.toHaveBeenCalled();
    const feed = screen.getByRole("region", { name: /Saved capture feed/ });
    feed.focus();
    fireEvent.keyDown(feed, { key: "ArrowDown" });
    expect(scrollIntoView).toHaveBeenCalled();
  });

  test("does not navigate moments when another dialog is open", async () => {
    mockedList.mockResolvedValue({ captures: [
      { id: "capture-first", kind: "text", textContent: "First moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
      { id: "capture-second", kind: "text", textContent: "Second moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" },
    ], nextCursor: null } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/moments", Component: () => <><ExplorePage />{createPortal(<div role="dialog" tabIndex={0}>Keyboard shortcuts</div>, document.body)}</> }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByText("First moment");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowDown" });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("shows navigation exits when the initial feed fails", async () => {
    mockedList.mockRejectedValue(new Error("Feed unavailable"));
    renderExplore();
    expect(await screen.findByText("Feed unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
    expect(screen.getByRole("link", { name: "Browse terms" })).toHaveAttribute("href", "/terms");
  });

  test("keeps the pagination retry visible inside the feed layout", async () => {
    const firstPage = { captures: [{ id: "capture-first", kind: "text", textContent: "First moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }], nextCursor: "cursor-next" };
    mockedList.mockResolvedValueOnce(firstPage as never).mockRejectedValueOnce(new Error("More unavailable")).mockResolvedValueOnce({ captures: [{ ...firstPage.captures[0], id: "capture-second", textContent: "Second moment" }], nextCursor: null } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    const router = createMemoryRouter([{ path: "/moments", Component: ExplorePage }], { initialEntries: ["/moments?sort=random&seed=test-seed"] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    expect(await screen.findByText("First moment")).toBeInTheDocument();
    await waitFor(() => {
      fireEvent.keyDown(screen.getByRole("region", { name: /Saved capture feed/ }), { key: "ArrowDown" });
      expect(mockedList).toHaveBeenCalledTimes(2);
    });
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry).toBeInTheDocument();
    expect(document.querySelector("main")).toHaveClass("flex-col");
    expect(retry.closest(".shrink-0")).toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByText("Second moment")).toBeInTheDocument();
  });

  test("does not restart a pending page fetch when Down is held at the boundary", async () => {
    const firstPage = { captures: [{ id: "capture-first", kind: "text", textContent: "First moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }], nextCursor: "cursor-next" };
    let resolveNext!: (page: { captures: typeof firstPage.captures; nextCursor: null }) => void;
    const nextPage = new Promise<{ captures: typeof firstPage.captures; nextCursor: null }>(resolve => { resolveNext = resolve; });
    mockedList.mockResolvedValueOnce(firstPage as never).mockImplementation(() => nextPage as never);
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() => this.callback([{ target, isIntersecting: true, intersectionRatio: 0.8 } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
      }
      disconnect() {}
    });
    const router = renderExplore();
    expect(await screen.findByText("First moment")).toBeInTheDocument();
    const feed = screen.getByRole("region", { name: /Saved capture feed/ });
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fireEvent.keyDown(feed, { key: "ArrowDown", repeat: true });
    fireEvent.keyDown(feed, { key: "ArrowDown", repeat: true });
    const callCount = mockedList.mock.calls.length;
    resolveNext({ captures: [], nextCursor: null });
    await waitFor(() => expect(screen.queryByText("Loading more captures…")).not.toBeInTheDocument());
    expect(callCount).toBe(2);
    expect(router.state.location.pathname).toBe("/moments");
  });

  test("does not automatically retry a failed next page while its last capture is visible", async () => {
    const firstPage = { captures: [{ id: "capture-first", kind: "text", textContent: "First moment", encounters: [], uploadedAt: "2026-09-19T12:00:00Z" }], nextCursor: "cursor-next" };
    mockedList.mockResolvedValueOnce(firstPage as never).mockRejectedValue(new Error("More unavailable"));
    const observations: Array<{ target: Element; callback: IntersectionObserverCallback; observer: IntersectionObserver }> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        observations.push({ target, callback: this.callback, observer: this as unknown as IntersectionObserver });
        if (observations.length === 1) {
          queueMicrotask(() => this.callback([{ target, isIntersecting: true, intersectionRatio: 0.8 } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
        }
      }
      disconnect() {}
    });

    renderExplore();
    expect(await screen.findByText("First moment")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
    await act(async () => {
      const { target, callback, observer } = observations.at(-1)!;
      callback([{ target, isIntersecting: true, intersectionRatio: 0.8 } as IntersectionObserverEntry], observer);
    });
    expect(mockedList).toHaveBeenCalledTimes(2);
  });
});
