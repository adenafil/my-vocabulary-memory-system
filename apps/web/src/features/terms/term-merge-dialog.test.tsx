import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { listTermReviews } from "@/features/reviews/review-api";
import type { Term } from "@/types/api";
import { TermMergeDialog } from "./term-merge-dialog";
import { getTermDetail, mergeTerms, searchTerms } from "./term-api";

vi.mock("./term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./term-api")>();
  return { ...actual, getTermDetail: vi.fn(), mergeTerms: vi.fn(), searchTerms: vi.fn() };
});

vi.mock("@/features/reviews/review-api", () => ({ listTermReviews: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedSearchTerms = vi.mocked(searchTerms);
const mockedGetTermDetail = vi.mocked(getTermDetail);
const mockedMergeTerms = vi.mocked(mergeTerms);
const mockedListTermReviews = vi.mocked(listTermReviews);

const sourceTerm = { id: "term-baik", canonicalForm: "baik", normalizedForm: "baik", partOfSpeech: "adjective", generalNote: null };
const bailTerm = { id: "term-bail", canonicalForm: "bail", normalizedForm: "bail", partOfSpeech: "verb", generalNote: null };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(source: Term = sourceTerm) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", Component: () => <TermMergeDialog term={source} encounterCount={2} /> }], { initialEntries: ["/"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return queryClient;
}

describe("term merge dialog", () => {
  test("previews counts and merges into the chosen term", async () => {
    mockedListTermReviews.mockResolvedValue({ reviews: [{ id: "review-1" }] } as never);
    mockedSearchTerms.mockResolvedValue({ terms: [bailTerm] });
    mockedGetTermDetail.mockResolvedValue({ term: bailTerm, encounterCount: 3 } as never);
    mockedMergeTerms.mockResolvedValue({ term: bailTerm, movedEncounters: 2, movedReviews: 1 } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /merge term/i }));
    await user.type(screen.getByLabelText("Merge into"), "ba");
    await waitFor(() => expect(mockedSearchTerms).toHaveBeenCalledWith("ba", expect.any(AbortSignal)));
    await user.click(await screen.findByRole("option", { name: /bail/i }));

    expect(await screen.findByTestId("selected-merge-target")).toHaveTextContent("bail");
    await waitFor(() => expect(mockedGetTermDetail).toHaveBeenCalledWith("term-bail"));
    expect(await screen.findByText(/move 2 encounters and 1 review from “baik” into “bail”/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /merge into “bail”/i }));
    await waitFor(() => expect(mockedMergeTerms).toHaveBeenCalledWith("term-baik", { targetTermId: "term-bail" }));
  });

  test("disables merging until the review count loads", async () => {
    mockedListTermReviews.mockReturnValue(new Promise(() => {}));
    mockedSearchTerms.mockResolvedValue({ terms: [bailTerm] });
    mockedGetTermDetail.mockResolvedValue({ term: bailTerm, encounterCount: 3 } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /merge term/i }));
    await user.type(screen.getByLabelText("Merge into"), "ba");
    await user.click(await screen.findByRole("option", { name: /bail/i }));
    await screen.findByTestId("selected-merge-target");

    const confirm = await screen.findByRole("button", { name: /merge into “bail”/i });
    expect(confirm).toBeDisabled();
    expect(mockedMergeTerms).not.toHaveBeenCalled();
  });

  test("asks which general note to keep when both terms have different notes", async () => {
    const notedSource = { ...sourceTerm, generalNote: "**Source note.**" };
    mockedListTermReviews.mockResolvedValue({ reviews: [] } as never);
    mockedSearchTerms.mockResolvedValue({ terms: [{ ...bailTerm, generalNote: "## Target note." }] });
    mockedGetTermDetail.mockResolvedValue({ term: { ...bailTerm, generalNote: "## Target note." }, encounterCount: 1 } as never);
    mockedMergeTerms.mockResolvedValue({ term: bailTerm, movedEncounters: 1, movedReviews: 0 } as never);
    const user = userEvent.setup();
    renderDialog(notedSource);

    await user.click(screen.getByRole("button", { name: /merge term/i }));
    await user.type(screen.getByLabelText("Merge into"), "ba");
    await user.click(await screen.findByRole("option", { name: /bail/i }));
    expect(await screen.findByText(/both terms have a general note/i)).toBeInTheDocument();
    expect(screen.getByText("Keep “bail”: Target note.")).toBeInTheDocument();

    await user.click(screen.getByLabelText(/use “baik”/i));
    await user.click(screen.getByRole("button", { name: /merge into “bail”/i }));
    await waitFor(() => expect(mockedMergeTerms).toHaveBeenCalledWith("term-baik", { targetTermId: "term-bail", generalNote: "**Source note.**" }));
  });
});
