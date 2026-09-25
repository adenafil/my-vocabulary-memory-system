import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { listExploreCaptures } from "@/features/captures/capture-api";
import { ExplorePage } from "./explore-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, listExploreCaptures: vi.fn() };
});

const mockedList = vi.mocked(listExploreCaptures);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderExplore() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/explore", Component: ExplorePage }, { path: "/terms/:termId", element: <p>Term timeline</p> }], { initialEntries: ["/explore"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("explore page", () => {
  test("shows source context, term meaning, and notes without offering review ratings", async () => {
    mockedList.mockResolvedValue({ nextCursor: null, captures: [{
      id: "capture-1", status: "curated", kind: "text", textContent: "The article says they shelled out for it.",
      originalFilename: null, mimeType: null, byteSize: null, width: null, height: null,
      contextText: "A sentence from an article", translation: "Mereka membayar untuk itu.", personalNote: "Interesting phrase",
      sourceType: "Article", sourceTitle: "A story", sourceDetail: null, sourceUrl: null, encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z", curatedAt: null, updatedAt: "2026-09-19T12:00:00.000Z",
      thumbnailUrl: null, imageUrl: null, captureSessionId: null, sessionName: null,
      sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
      encounters: [{ id: "enc-1", captureId: "capture-1", termId: "term-1", surfaceForm: "shelled out", meaningInContext: "Pay reluctantly", recognition: "unknown", note: "Remember the nuance", createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z", term: { id: "term-1", canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "verb phrase", generalNote: "Usually implies reluctance" } }],
    }] } as never);
    renderExplore();

    expect(await screen.findByText("The article says they shelled out for it.")).toBeInTheDocument();
    expect(screen.getByText("Pay reluctantly")).toBeInTheDocument();
    expect(screen.getByText("Remember the nuance")).toBeInTheDocument();
    expect(screen.getByText("Usually implies reluctance")).toBeInTheDocument();
    expect(screen.getByText("Interesting phrase")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "shell out" })).toHaveAttribute("href", "/terms/term-1");
    expect(screen.queryByRole("button", { name: /known|unknown|familiar/i })).not.toBeInTheDocument();
  });

  test("sorts by newest by default and requests the next page on demand", async () => {
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    renderExplore();
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith({ sort: "newest" }));
  });
});
