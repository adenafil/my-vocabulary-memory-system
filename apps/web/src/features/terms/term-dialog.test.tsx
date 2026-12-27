import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { createEncounter, createTerm, searchTerms } from "./term-api";
import { TermDialog } from "./term-dialog";

vi.mock("./term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./term-api")>();
  return { ...actual, createEncounter: vi.fn(), createTerm: vi.fn(), searchTerms: vi.fn(async () => ({ terms: [] })) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedCreateTerm = vi.mocked(createTerm);
const mockedCreateEncounter = vi.mocked(createEncounter);
const mockedSearchTerms = vi.mocked(searchTerms);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(frameId: string | null = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><TermDialog captureId="cap-1" frameId={frameId} /></QueryClientProvider>);
  return queryClient;
}

describe("term dialog", () => {
  test("waits for two characters before searching and lets the user choose an existing term", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    const input = screen.getByLabelText("Canonical term");
    await user.type(input, "c");
    expect(mockedSearchTerms).not.toHaveBeenCalled();

    await user.type(input, "a");
    await waitFor(() => expect(mockedSearchTerms).toHaveBeenCalledWith("ca", expect.any(AbortSignal)));
    await screen.findByRole("option", { name: /cash/i });
    await user.keyboard("{ArrowDown}{Enter}");

    expect(screen.getByTestId("selected-canonical-term")).toHaveTextContent("cash");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /link existing term/i }));
    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ termId: "term-1" })));
    expect(mockedCreateTerm).not.toHaveBeenCalled();
  });

  test("does not choose a result when Enter confirms an IME composition", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    const input = screen.getByLabelText("Canonical term");
    await user.type(input, "ca");
    await screen.findByRole("option", { name: /cash/i });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

    expect(screen.queryByTestId("selected-canonical-term")).not.toBeInTheDocument();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  test("prefills the form shown from the selected term and submits an edited value", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await user.click(await screen.findByRole("option", { name: /cash/i }));

    const formShown = screen.getByLabelText("Form shown");
    expect(formShown).toHaveValue("cash");

    await user.clear(formShown);
    await user.type(formShown, "cashed");
    await user.click(screen.getByRole("button", { name: /link existing term/i }));

    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ termId: "term-1", surfaceForm: "cashed" })));
  });

  test("closes the search panel and keeps focus on the form shown field", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await screen.findByRole("listbox");

    const formShown = screen.getByLabelText("Form shown");
    await user.click(formShown);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(formShown).toHaveFocus();
  });

  test("replaces the prefilled form shown when another existing term is chosen", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [
      { id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" },
      { id: "term-2", canonicalForm: "cash out", normalizedForm: "cash out", partOfSpeech: "phrasal verb" },
    ] });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await user.click(await screen.findByText("cash", { selector: "strong" }));
    expect(screen.getByLabelText("Form shown")).toHaveValue("cash");

    await user.click(screen.getByRole("button", { name: /change/i }));
    const formShown = screen.getByLabelText("Form shown");
    await user.clear(formShown);
    await user.type(formShown, "cashed");

    const canonical = screen.getByLabelText("Canonical term");
    await user.clear(canonical);
    await user.type(canonical, "cash out");
    await user.click(await screen.findByText("cash out", { selector: "strong" }));

    expect(screen.getByLabelText("Form shown")).toHaveValue("cash out");
  });

  test("links the encounter to the frame that was open in the carousel", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog("frame-2");

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await user.click(await screen.findByRole("option", { name: /cash/i }));
    await user.click(screen.getByRole("button", { name: /link existing term/i }));

    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ termId: "term-1", captureMediaId: "frame-2" })));
  });

  test("anchors a new encounter to the selected Thread paragraph", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <TermDialog captureId="cap-1" threadItemId="item-p2" />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /add term/i }));
    expect(await screen.findByText(/how it appeared in this paragraph/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await user.click(await screen.findByRole("option", { name: /cash/i }));
    await user.click(screen.getByRole("button", { name: /link existing term/i }));

    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ termId: "term-1", threadItemId: "item-p2" })));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Term linked to this paragraph."));
  });

  test("leaves the frame empty when the capture has no frame carousel", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-1", canonicalForm: "cash", normalizedForm: "cash", partOfSpeech: "noun" }] });
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "cash");
    await user.click(await screen.findByRole("option", { name: /cash/i }));
    await user.click(screen.getByRole("button", { name: /link existing term/i }));

    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ captureMediaId: null })));
  });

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
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["capture-counts"] });
    invalidate.mockRestore();
  });

  test("keeps the full canonical form and change control for long selected terms", async () => {
    mockedSearchTerms.mockResolvedValue({ terms: [{ id: "term-long", canonicalForm: "bust balls (variasi ejaan: bust someone's balls)", normalizedForm: "bust balls (variasi ejaan: bust someone's balls)", partOfSpeech: "noun" }] });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "bust");
    await user.click(await screen.findByRole("option", { name: /bust balls/i }));

    expect(screen.getByTestId("selected-canonical-term")).toHaveTextContent("bust balls (variasi ejaan: bust someone's balls)");
    expect(screen.getByRole("button", { name: /change/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /link existing term/i })).toBeInTheDocument();
  });

  test("returns focus to the Add term trigger when the sheet closes", async () => {
    const user = userEvent.setup();
    renderDialog();

    const trigger = screen.getByRole("button", { name: /add term/i });
    await user.click(trigger);
    expect(await screen.findByRole("dialog", { name: "Link a term" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Link a term" })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  test("previews Markdown and submits the untouched source", async () => {
    mockedCreateTerm.mockResolvedValue({ term: { id: "term-1", canonicalForm: "carry away", partOfSpeech: "" } } as never);
    mockedCreateEncounter.mockResolvedValue({ encounter: { id: "encounter-1" } } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /add term/i }));
    await user.type(screen.getByLabelText("Canonical term"), "carry away");
    const meaning = screen.getByLabelText("Meaning in this context");
    await user.type(meaning, "**Makna:**");
    await user.keyboard("{Enter}1. Harfiah{Enter}2. Kiasan");
    await user.click(within(screen.getByRole("tablist", { name: "Editing mode for meaningInContext" })).getByRole("tab", { name: "Preview" }));

    const preview = () => screen.getByRole("tabpanel", { name: "Preview" });
    expect(preview()).toHaveTextContent("Makna:");
    expect(preview().querySelector("strong")).toHaveTextContent("Makna:");
    expect(preview().querySelectorAll("li")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /create and link term/i }));
    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-1", expect.objectContaining({ meaningInContext: "**Makna:**\n1. Harfiah\n2. Kiasan" })));
  });
});
