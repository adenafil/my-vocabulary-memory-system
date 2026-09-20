import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createTextCapture } from "./capture-api";
import { TextCaptureDialog } from "./text-capture-dialog";

vi.mock("./capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./capture-api")>();
  return { ...actual, createTextCapture: vi.fn() };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedCreate = vi.mocked(createTextCapture);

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
});
