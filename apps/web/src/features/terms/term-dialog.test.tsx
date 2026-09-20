import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createEncounter, createTerm } from "./term-api";
import { TermDialog } from "./term-dialog";

vi.mock("./term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./term-api")>();
  return { ...actual, createEncounter: vi.fn(), createTerm: vi.fn(), searchTerms: vi.fn(async () => ({ terms: [] })) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedCreateTerm = vi.mocked(createTerm);
const mockedCreateEncounter = vi.mocked(createEncounter);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><TermDialog captureId="cap-1" /></QueryClientProvider>);
  return queryClient;
}

describe("term dialog", () => {
  test("refreshes recent activity after creating and linking a term", async () => {
    mockedCreateTerm.mockResolvedValue({ term: { id: "term-1", canonicalForm: "hat-trick", partOfSpeech: "noun" } } as never);
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "hat-trick");
    await user.click(screen.getByRole("button", { name: /create and link term/i }));

    await waitFor(() => expect(mockedCreateTerm).toHaveBeenCalled());
    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalled());
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stats-activity"] }));
    invalidate.mockRestore();
  });
});
