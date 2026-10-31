import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createTextCapture, createTextCaptures } from "./capture-api";
import { TextCaptureDialog } from "./text-capture-dialog";

vi.mock("./capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./capture-api")>();
  return { ...actual, createTextCapture: vi.fn(), createTextCaptures: vi.fn() };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedCreate = vi.mocked(createTextCapture);
const mockedCreateBatch = vi.mocked(createTextCaptures);

const synopsis = "In the wake of her mother’s tragic death, French teenager Junie transfers to a different high school. Though Junie lives mostly inside her own head, her beauty and stoicism win her the attention of the entire male student population. Junie begins dating the gentle Otto Cleves, but finds herself intensely drawn to her youthful Italian language teacher, Nemours. When Nemours begins to reciprocate, serious complications ensue.";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(sessionId: string | null = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><TextCaptureDialog captureSessionId={sessionId} /></QueryClientProvider>);
}

describe("text capture dialog", () => {
  test("requires text before saving", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("button", { name: /save text/i }));
    expect(await screen.findByText("Enter the text you found.")).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("saves text with source metadata", async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue({ capture: { id: "cap-1", kind: "text" } } as never);
    renderDialog("session-1");
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.type(screen.getByLabelText("Text"), "Manchester City 5-3 Sunderland");
    await user.type(screen.getByLabelText("Source title"), "Football news");
    await user.click(screen.getByRole("button", { name: /^save text$/i }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith({
      textContent: "Manchester City 5-3 Sunderland",
      sourceType: null,
      sourceTitle: "Football news",
      sourceUrl: null,
      captureSessionId: "session-1",
    }));
  });

  test("rejects an invalid source URL", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.type(screen.getByLabelText("Text"), "Some headline");
    await user.type(screen.getByLabelText("Source URL"), "not-a-url");
    await user.click(screen.getByRole("button", { name: /^save text$/i }));
    expect(await screen.findByText("Enter a valid URL.")).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("splits a page into editable cards and saves them together", async () => {
    const user = userEvent.setup();
    mockedCreateBatch.mockResolvedValue({ captures: [], createdCount: 3, duplicate: false } as never);
    renderDialog("session-1");
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("tab", { name: /split into cards/i }));
    fireEvent.change(screen.getByLabelText("Page text"), { target: { value: synopsis } });
    await user.click(screen.getByRole("button", { name: /^split text$/i }));

    expect(await screen.findByText("4 of 4 cards selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /merge card 2 into card 1/i }));
    expect(screen.getByText("3 of 3 cards selected")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Source type"), "Book");
    await user.type(screen.getByLabelText("Source title"), "The Beautiful Person");
    await user.click(screen.getByRole("button", { name: /^save 3 cards$/i }));

    await waitFor(() => expect(mockedCreateBatch).toHaveBeenCalledTimes(1));
    const payload = mockedCreateBatch.mock.calls[0]![0];
    expect(payload).toMatchObject({
      batchId: expect.any(String),
      captureSessionId: "session-1",
      sourceType: "Book",
      sourceTitle: "The Beautiful Person",
      sourceUrl: null,
    });
    expect(payload.chunks.map(chunk => chunk.textContent)).toEqual([
      "In the wake of her mother’s tragic death, French teenager Junie transfers to a different high school. Though Junie lives mostly inside her own head, her beauty and stoicism win her the attention of the entire male student population.",
      "Junie begins dating the gentle Otto Cleves, but finds herself intensely drawn to her youthful Italian language teacher, Nemours.",
      "When Nemours begins to reciprocate, serious complications ensue.",
    ]);
    expect(payload.chunks.map(chunk => chunk.position)).toEqual([0, 2, 3]);
    expect(payload.chunks.every(chunk => typeof chunk.id === "string" && chunk.id.length > 0)).toBe(true);
  });

  test("excludes unchecked cards from the save", async () => {
    const user = userEvent.setup();
    mockedCreateBatch.mockResolvedValue({ captures: [], createdCount: 2, duplicate: false } as never);
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("tab", { name: /split into cards/i }));
    fireEvent.change(screen.getByLabelText("Page text"), { target: { value: "One. Two. Three." } });
    await user.click(screen.getByRole("button", { name: /^split text$/i }));
    fireEvent.change(screen.getByLabelText("Card 1 text"), { target: { value: "Edited one." } });
    await user.click(screen.getByRole("checkbox", { name: /include card 2/i }));
    await user.click(screen.getByRole("button", { name: /^save 2 cards$/i }));

    await waitFor(() => expect(mockedCreateBatch).toHaveBeenCalledTimes(1));
    expect(mockedCreateBatch.mock.calls[0]![0].chunks.map(chunk => chunk.textContent)).toEqual(["Edited one.", "Three."]);
    expect(mockedCreateBatch.mock.calls[0]![0].captureSessionId).toBeUndefined();
  });

  test("asks for a page before splitting", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("tab", { name: /split into cards/i }));
    await user.click(screen.getByRole("button", { name: /^split text$/i }));
    expect(await screen.findByText("Paste the page you want to split.")).toBeInTheDocument();
  });

  test("does not save an empty split preview", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("tab", { name: /split into cards/i }));
    await user.click(screen.getByRole("button", { name: /^save 0 cards$/i }));
    expect(await screen.findByText("Split the page into cards before saving.")).toBeInTheDocument();
    expect(mockedCreateBatch).not.toHaveBeenCalled();
  });

  test("refuses to merge cards past the per-card limit", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("button", { name: /add text/i }));
    await user.click(screen.getByRole("tab", { name: /split into cards/i }));
    await user.click(screen.getByRole("tab", { name: /by paragraph/i }));
    fireEvent.change(screen.getByLabelText("Page text"), { target: { value: "a".repeat(10_001) } });
    await user.click(screen.getByRole("button", { name: /^split text$/i }));

    expect(await screen.findByText("2 of 2 cards selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /merge card 2 into card 1/i }));
    expect(screen.getByText("2 of 2 cards selected")).toBeInTheDocument();
    expect(await screen.findByText(/over 10,000 characters/i)).toBeInTheDocument();
    expect(mockedCreateBatch).not.toHaveBeenCalled();
  });
});
