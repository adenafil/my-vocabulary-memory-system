import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getTermDetail } from "@/features/terms/term-api";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
import { TermDetailPage } from "./term-detail-page";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/features/terms/term-api", () => ({
  getTermDetail: vi.fn(async () => ({
    term: { id: "term-1", canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "phrasal verb", generalNote: null },
    encounterCount: 3,
    firstSeen: "2026-09-19T12:00:00.000Z",
    lastSeen: "2026-09-20T12:00:00.000Z",
    recognitionSequence: ["unknown", "known"],
    encounters: [
      {
        id: "encounter-1",
        surfaceForm: "shelled out",
        meaningInContext: "membayar",
        recognition: "unknown" as const,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
        capture: {
          id: "capture-1",
          status: "curated" as const,
          kind: "image" as const,
          textContent: null,
          contextText: "shelled out for pay-per-view",
          translation: null,
          personalNote: null,
          sourceType: null,
          sourceTitle: null,
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-19T12:00:00.000Z",
          curatedAt: null,
          imageUrl: "https://cdn.example/display-1.webp",
        },
      },
      {
        id: "encounter-2",
        surfaceForm: "shell out",
        meaningInContext: "membayar",
        recognition: "known" as const,
        note: null,
        createdAt: "2026-09-20T12:00:00.000Z",
        updatedAt: "2026-09-20T12:00:00.000Z",
        capture: {
          id: "capture-2",
          status: "curated" as const,
          kind: "image" as const,
          textContent: null,
          contextText: "shell out for a laptop",
          translation: null,
          personalNote: null,
          sourceType: "video",
          sourceTitle: "A useful scene",
          sourceDetail: "A channel",
          sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
          subtitleStartMs: 90_000,
          subtitleEndMs: 91_500,
          encounteredAt: null,
          uploadedAt: "2026-09-20T12:00:00.000Z",
          curatedAt: null,
          imageUrl: "https://cdn.example/display-2.webp",
        },
      },
      {
        id: "encounter-3",
        surfaceForm: "hat-trick",
        meaningInContext: "tiga gol",
        recognition: "familiar" as const,
        note: null,
        createdAt: "2026-09-21T12:00:00.000Z",
        updatedAt: "2026-09-21T12:00:00.000Z",
        capture: {
          id: "capture-3",
          status: "curated" as const,
          kind: "text" as const,
          textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless",
          contextText: null,
          translation: null,
          personalNote: null,
          sourceType: "article",
          sourceTitle: "Football news",
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-21T12:00:00.000Z",
          curatedAt: null,
          imageUrl: null,
        },
      },
    ],
  })),
}));

afterEach(() => {
  cleanup();
  delete (navigator as unknown as Record<string, unknown>).clipboard;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => window.localStorage.clear());

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("term detail page", () => {
  test("prints the desk byline, at-a-glance box, and related reading", async () => {
    renderPage();

    await screen.findByText("Encounters");
    expect(screen.getByText("The Wordkeep Desk")).toBeInTheDocument();
    expect(screen.getByText(/Source: your archive/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ikhtisar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /How this word has been reviewed/ })).toHaveAttribute("href", "/terms/term-1/reviews");
    expect(screen.getByText(/A version of this entry appears in print/)).toBeInTheDocument();
  });

  test("renders sharp display images without cropping", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("Encounters");
    const articles = [...document.querySelectorAll("ol > li > article")];
    expect(articles).toHaveLength(3);
    for (const card of articles) {
      expect(card.innerHTML).not.toContain("md:grid-cols");
    }
    const images = [...document.querySelectorAll("ol img")];
    expect(images).toHaveLength(2);
    for (const image of images) {
      const src = image.getAttribute("src") ?? "";
      expect(src).toContain("display");
      expect(src).not.toContain("thumb");
      expect(image.className).toContain("object-contain");
      expect(image.className).toContain("max-h-[70vh]");
      expect(image.className).not.toContain("object-cover");
    }
  });

  test("uses the encounter's merged frame for the hero and capture link", async () => {
    const base = await getTermDetail("term-1");
    const encounter = base.encounters[0]!;
    const frame = (id: string, isPrimary: boolean, imageUrl: string) => ({
      id,
      isPrimary,
      sourceCaptureId: id,
      imageUrl,
      mimeType: "image/webp",
      width: 100,
      height: 50,
      subtitleStartMs: null,
      subtitleEndMs: null,
      contextText: null,
      sourceUrl: null,
    });
    vi.mocked(getTermDetail).mockResolvedValueOnce({
      ...base,
      framesByCapture: {
        [encounter.capture.id]: [
          frame("frame-1", true, "https://cdn.example/frame-1.webp"),
          frame("frame-2", false, "https://cdn.example/frame-2.webp"),
        ],
      },
      encounters: [{ ...encounter, frameId: "frame-2" }, ...base.encounters.slice(1)],
    });
    renderPage();

    await screen.findByText("Encounters");
    const hero = document.querySelector("figure.broadsheet-article-hero img");
    expect(hero).toHaveAttribute("src", "https://cdn.example/frame-2.webp");
    const firstArticle = document.querySelector("ol > li > article") as HTMLElement;
    expect(within(firstArticle).getByRole("link", { name: /Open capture/ })).toHaveAttribute("href", `/captures/${encounter.capture.id}?frame=frame-2`);
  });

  test("renders saved passages as text panels", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText(/Brobbey hat-trick proves fruitless/)).toBeInTheDocument();
    expect(screen.getAllByText("Text capture").length).toBeGreaterThan(0);
  });

  test("shows the anchored paragraph instead of the full text capture", async () => {
    vi.mocked(getTermDetail).mockResolvedValueOnce({
      term: { id: "term-1", canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "phrasal verb", generalNote: null },
      encounterCount: 1,
      firstSeen: "2026-09-21T12:00:00.000Z",
      lastSeen: "2026-09-21T12:00:00.000Z",
      recognitionSequence: ["family" as never],
      encounters: [{
        id: "encounter-thread",
        surfaceForm: "shelled out",
        meaningInContext: "membayar",
        recognition: "familiar",
        note: null,
        createdAt: "2026-09-21T12:00:00.000Z",
        updatedAt: "2026-09-21T12:00:00.000Z",
        threadItem: { id: "p2", position: 2, text: "Anchored paragraph for this encounter." },
        threadItemId: "p2",
        capture: {
          id: "capture-thread",
          status: "curated",
          kind: "text",
          textContent: "Full page text that should not be shown.",
          contextText: "Page-level context.",
          translation: null,
          personalNote: null,
          sourceType: "article",
          sourceTitle: "Football news",
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-21T12:00:00.000Z",
          curatedAt: null,
          imageUrl: null,
        },
      }],
    } as never);
    renderPage();

    expect(await screen.findByText("Anchored paragraph for this encounter.")).toBeInTheDocument();
    expect(screen.queryByText(/Full page text that should not be shown/)).not.toBeInTheDocument();
    expect(screen.queryByText("Page-level context.")).not.toBeInTheDocument();
  });

  test("preserves Moments return context when changing encounter order", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByText("Encounters");
    fireEvent.click(screen.getByRole("tab", { name: "Newest first" }));
    await waitFor(() => expect(router.state.location.search).toContain("from=moments"));
    expect(router.state.location.search).toContain("seed=stable-feed");
    expect(router.state.location.search).toContain("captureId=capture-1");
  });

  test("returns to the Session term list with its search and sort", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1?from=session-terms&sessionId=session-1&q=alpha&sort=alpha"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    const back = await screen.findByRole("link", { name: "Session terms" });
    expect(back).toHaveAttribute("href", "/sessions/session-1/terms?q=alpha&sort=alpha");
  });

  test("links to the full review history with the current context intact", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([
      { path: "/terms/:termId", Component: TermDetailPage },
      { path: "/terms/:termId/reviews", Component: () => <p>review history page</p> },
    ], { initialEntries: ["/terms/term-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    const link = await screen.findByRole("link", { name: "Review history" });
    expect(link).toHaveAttribute("href", "/terms/term-1/reviews?from=moments&sort=random&seed=stable-feed&captureId=capture-1");
    expect(screen.queryByRole("heading", { name: "Reviews" })).not.toBeInTheDocument();
    expect(document.getElementById("encounter-encounter-1")).toBeInTheDocument();
  });

  test("returns to the originating Moment without writing a marker on a modified click", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
    // The article's "More in Terms" module also links to Moments; the
    // backlink is the one that carries the originating sort and seed.
    const back = (await screen.findAllByRole("link", { name: "Moments" }))
      .find(link => link.getAttribute("href")?.startsWith("/moments?sort=random"))!;
    expect(back).toHaveAttribute("href", "/moments?sort=random&seed=stable-feed#moment-capture-1");
    const preventNavigation = (event: MouseEvent) => event.preventDefault();
    back.addEventListener("click", preventNavigation);
    fireEvent.click(back, { ctrlKey: true });
    back.removeEventListener("click", preventNavigation);
    expect(router.state.location.pathname).toBe("/terms/term-1");
    expect(setItem).not.toHaveBeenCalledWith("moments-return-capture", "capture-1");
  });

  test("offers US English pronunciation for the canonical form", async () => {
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("Encounters");
    const header = document.querySelector("header");
    await userEvent.click(within(header as HTMLElement).getByRole("button", { name: "Play pronunciation of “shell out”" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shell out", lang: "en-US" });
  });

  test("offers pronunciation of each encounter's own surface form", async () => {
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }, { path: "/captures/:captureId", Component: () => <p>capture page</p> }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await userEvent.click(await screen.findByRole("button", { name: "Play pronunciation of “shelled out”" }));
    await userEvent.click(screen.getByRole("button", { name: "Play pronunciation of “hat-trick”" }));

    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shelled out", lang: "en-US" });
    expect(speak.mock.calls[1]?.[0]).toMatchObject({ text: "hat-trick", lang: "en-US" });
    expect(router.state.location.pathname).toBe("/terms/term-1");
  });

  test("offers pronunciation of each encounter's context sentence", async () => {
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("Encounters");
    const contextButtons = screen.getAllByRole("button", { name: "Play context sentence" });
    expect(contextButtons).toHaveLength(2);
    await userEvent.click(contextButtons[0]!);

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shelled out for pay-per-view", lang: "en-US" });
  });

  test("reads the term heading, markdown note, and part of speech as one highlighted passage", async () => {
    class MockUtterance {
      lang = "";
      rate = 1;
      pitch = 0;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onboundary: ((event: { name?: string; charIndex: number }) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      constructor(public text: string) {}
    }
    class FakeHighlight {
      ranges: Range[];
      constructor(...ranges: Range[]) { this.ranges = ranges; }
    }
    const base = await getTermDetail("term-1");
    vi.mocked(getTermDetail).mockResolvedValueOnce({
      ...base,
      term: { ...base.term, generalNote: "A **brave** new word" },
    });
    const highlights = new Map<string, FakeHighlight>();
    const utterances: MockUtterance[] = [];
    const synth = { speak: vi.fn((utterance: MockUtterance) => utterances.push(utterance)), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal("Highlight", FakeHighlight);
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("speechSynthesis", synth);
    renderPage();

    await screen.findByText("Encounters");
    expect(screen.getByText("brave").tagName).toBe("STRONG");
    const listens = screen.getAllByRole("button", { name: "Listen to this article" });
    expect(listens).toHaveLength(2);
    await userEvent.click(listens[0]!);

    expect(utterances[0]!.text).toBe("shell out. A brave new word. phrasal verb");
    act(() => utterances[0]!.onstart?.());
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.querySelector("mark")?.textContent).toBe("shell");
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 6 }));
    expect(heading.querySelector("mark")?.textContent).toBe("out");

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 11 }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["A"]);
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 13 }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["brave"]);
    expect(screen.getByText("brave").tagName).toBe("STRONG");

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 29 }));
    expect(heading.querySelector("mark")).toBeNull();
    expect(screen.getByText("phrasal", { selector: "mark" })).toBeInTheDocument();

    expect(screen.getAllByRole("button", { name: "Pause reading" })).toHaveLength(2);
    await userEvent.click(screen.getAllByRole("button", { name: "Pause reading" })[1]!);
    expect(synth.pause).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Resume reading" })).toHaveLength(2);
  });

  test("offers the saved YouTube moment on a video capture", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("Encounters");
    expect(screen.getByRole("button", { name: "Hear it" })).toBeInTheDocument();
  });

  test("offers a usage prompt for every encounter", async () => {
    renderPage();
    await screen.findByText("Encounters");

    expect(screen.getAllByRole("button", { name: /^Copy usage prompt for/ })).toHaveLength(3);
  });

  test("offers every CEFR level in the copy dialog", async () => {
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));

    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    for (const level of ["A1", "A2", "B1", "B2", "C1", "C2", "Mixed"]) {
      expect(within(dialog).getByRole("radio", { name: level })).toBeInTheDocument();
    }
    expect(within(dialog).getByRole("radio", { name: "B2" })).toBeChecked();
  });

  test("can add phrase meanings to every example", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    expect(within(dialog).getByRole("radio", { name: "None" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("radio", { name: "Phrases" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("**Makna per frasa:**");
    expect(prompt).not.toContain("**Makna per kata:**");
    expect(window.localStorage.getItem("wordkeep-usage-prompt-gloss")).toBe("phrases");
    expect(toast.success).toHaveBeenCalledWith(
      "Usage prompt copied at B2 with phrase meanings. Paste it into your AI chat.",
      { id: "usage-prompt-encounter-3" },
    );
  });

  test("can add phrase and content-word meanings to every example", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    await userEvent.click(within(dialog).getByRole("radio", { name: "Phrases + words" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("**Makna per frasa:**");
    expect(prompt).toContain("**Makna per kata:**");
    expect(window.localStorage.getItem("wordkeep-usage-prompt-gloss")).toBe("phrases-and-words");
    expect(toast.success).toHaveBeenCalledWith(
      "Usage prompt copied at B2 with phrase and word meanings. Paste it into your AI chat.",
      { id: "usage-prompt-encounter-3" },
    );
  });

  test("uses the remembered meaning breakdown for the copied prompt", async () => {
    window.localStorage.setItem("wordkeep-usage-prompt-gloss", "phrases-and-words");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    expect(within(dialog).getByRole("radio", { name: "Phrases + words" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    expect(writeText.mock.calls[0]?.[0]).toContain("**Makna per kata:**");
  });

  test("copies the usage prompt for the clicked encounter", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy prompt" }));

    expect(writeText).toHaveBeenCalledTimes(1);
    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Term: shell out");
    expect(prompt).toContain("Exact form in my source: hat-trick");
    expect(prompt).toContain("Definition in this context (my own words, possibly Indonesian): tiga gol");
    expect(prompt).toContain("Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless");
    expect(prompt).toContain("Other recorded senses to avoid:");
    expect(prompt).toContain("- membayar");
    expect(toast.success).toHaveBeenCalledWith("Usage prompt copied at B2. Paste it into your AI chat.", { id: "usage-prompt-encounter-3" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("uses the remembered example level for the copied prompt", async () => {
    window.localStorage.setItem("wordkeep-usage-prompt-level", "c1");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    expect(within(dialog).getByRole("radio", { name: "C1" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Target CEFR level: C1");
    expect(toast.success).toHaveBeenCalledWith("Usage prompt copied at C1. Paste it into your AI chat.", { id: "usage-prompt-encounter-3" });
  });

  test("remembers a level chosen in the copy dialog", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (hat-trick)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    await userEvent.click(within(dialog).getByRole("radio", { name: "C1" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    expect(writeText.mock.calls[0]?.[0]).toContain("Target CEFR level: C1");
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("c1");
  });

  test("keeps the clicked encounter's sense out of the other-senses list", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (shelled out)" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain('Context sentence: "shelled out for pay-per-view"');
    const start = prompt.indexOf("Other recorded senses to avoid:");
    const end = prompt.indexOf("Context sentence:");
    expect(start).toBeGreaterThan(-1);
    const block = prompt.slice(start, end);
    expect(block).toContain("- tiga gol");
    expect(block).not.toContain("membayar");
  });

  test("reports a clipboard failure and keeps the dialog open", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    await screen.findByText("Encounters");

    await userEvent.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (shelled out)" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy prompt" }));

    expect(toast.error).toHaveBeenCalledWith("Could not copy the prompt. Try again.", { id: "usage-prompt-encounter-1" });
    expect(screen.getByRole("dialog", { name: "Copy usage prompt" })).toBeInTheDocument();
  });
});
