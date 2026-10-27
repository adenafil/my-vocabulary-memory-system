import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Encounter } from "@/types/api";
import { EncounterEditDialog } from "./encounter-edit-dialog";
import { searchTerms, updateEncounter } from "./term-api";

vi.mock("./term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./term-api")>();
  return { ...actual, searchTerms: vi.fn(), updateEncounter: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedSearchTerms = vi.mocked(searchTerms);
const mockedUpdateEncounter = vi.mocked(updateEncounter);

const encounter: Encounter = {
  id: "encounter-1",
  captureId: "cap-1",
  termId: "term-baik",
  surfaceForm: "baik",
  meaningInContext: "good",
  recognition: "uncertain",
  note: null,
  createdAt: "2026-09-19T12:00:00.000Z",
  updatedAt: "2026-09-19T12:00:00.000Z",
  term: { id: "term-baik", canonicalForm: "baik", normalizedForm: "baik", partOfSpeech: "adjective", generalNote: null },
};

const bailTerm = { id: "term-bail", canonicalForm: "bail", normalizedForm: "bail", partOfSpeech: "verb", generalNote: null };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><EncounterEditDialog captureId="cap-1" encounter={encounter} /></QueryClientProvider>);
  return queryClient;
}

describe("encounter edit dialog", () => {
  test("saves field edits without a termId when the term is unchanged", async () => {
    mockedUpdateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit baik/i }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(mockedUpdateEncounter).toHaveBeenCalledWith("encounter-1", expect.objectContaining({ surfaceForm: "baik" })));
    expect(mockedUpdateEncounter).not.toHaveBeenCalledWith("encounter-1", expect.objectContaining({ termId: expect.anything() }));
  });

  test("moves the encounter when another term is picked", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [bailTerm] });
    mockedUpdateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit baik/i }));
    expect(screen.getByTestId("selected-encounter-term")).toHaveTextContent("baik");
    await user.click(screen.getByRole("button", { name: "Change" }));

    const input = screen.getByLabelText("Term");
    await user.clear(input);
    await user.type(input, "ba");
    await waitFor(() => expect(mockedSearchTerms).toHaveBeenCalledWith("ba", expect.any(AbortSignal)));
    await screen.findByRole("option", { name: /bail/i });
    await user.click(screen.getByRole("option", { name: /bail/i }));

    expect(screen.getByTestId("selected-encounter-term")).toHaveTextContent("bail");
    await user.click(screen.getByRole("button", { name: /move to/i }));
    await waitFor(() => expect(mockedUpdateEncounter).toHaveBeenCalledWith("encounter-1", expect.objectContaining({ termId: "term-bail" })));
  });

  test("keeps the heading, close control, and save actions outside the scrolling body", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit baik/i }));

    const scrollArea = screen.getByTestId("encounter-edit-scroll");
    expect(scrollArea).toHaveClass("overflow-y-auto", "min-h-0");
    expect(scrollArea).toContainElement(screen.getByLabelText("Form shown"));
    expect(scrollArea).toContainElement(screen.getByLabelText("Meaning in this context"));
    expect(scrollArea).not.toContainElement(screen.getByRole("heading", { name: "Edit encounter" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: "Close" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: /save changes/i }));
  });

  test("keeps a save failure visible outside the scrolling body", async () => {
    mockedUpdateEncounter.mockRejectedValue(new Error("Network error"));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit baik/i }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Network error");
    expect(screen.getByTestId("encounter-edit-scroll")).not.toContainElement(alert);
    expect(alert.parentElement).toContainElement(screen.getByRole("button", { name: /save changes/i }));
  });

  test("keeps the full term name and move control for long selected terms", async () => {
    const longTerm = { id: "term-long", canonicalForm: "bust balls (variasi ejaan: bust someone's balls)", normalizedForm: "bust balls (variasi ejaan: bust someone's balls)", partOfSpeech: "noun", generalNote: null };
    mockedSearchTerms.mockResolvedValue({ terms: [longTerm] });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit baik/i }));
    await user.click(screen.getByRole("button", { name: "Change" }));

    const input = screen.getByLabelText("Term");
    await user.clear(input);
    await user.type(input, "bu");
    await waitFor(() => expect(mockedSearchTerms).toHaveBeenCalledWith("bu", expect.any(AbortSignal)));
    await user.click(await screen.findByRole("option", { name: /bust balls/i }));

    expect(screen.getByTestId("selected-encounter-term")).toHaveTextContent("bust balls (variasi ejaan: bust someone's balls)");
    expect(screen.getByRole("button", { name: /change/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /move to/i })).toHaveTextContent("bust balls (variasi ejaan: bust someone's balls)");
  });
});
