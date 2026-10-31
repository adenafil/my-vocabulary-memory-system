import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { SubtitleImport } from "@/types/api";
import { cancelSubtitleImport, listActiveSubtitleImports, uploadSubtitleFile } from "./subtitle-import-api";
import { SubtitleImportDialog } from "./subtitle-import-dialog";
import { SubtitleImportProgress } from "./subtitle-import-progress";

vi.mock("./subtitle-import-api", () => ({
  cancelSubtitleImport: vi.fn(),
  listActiveSubtitleImports: vi.fn(),
  uploadSubtitleFile: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedUpload = vi.mocked(uploadSubtitleFile);
const mockedList = vi.mocked(listActiveSubtitleImports);
const mockedCancel = vi.mocked(cancelSubtitleImport);

const activeImport: SubtitleImport = {
  id: "import-1",
  captureSessionId: "session-1",
  uploadBatchId: "batch-1",
  originalFilename: "film.srt",
  status: "processing",
  totalCues: 100,
  importedCues: 12,
  errorMessage: null,
  createdAt: "2026-10-31T10:00:00.000Z",
  updatedAt: "2026-10-31T10:05:00.000Z",
  completedAt: null,
  sessionName: "The Beautiful Person",
};

function renderWithClient(element: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("subtitle import dialog", () => {
  test("queues the chosen SRT file in the current Session", async () => {
    const user = userEvent.setup();
    mockedUpload.mockResolvedValue({ import: { ...activeImport, status: "queued", importedCues: 0 } });
    renderWithClient(<SubtitleImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /import srt/i }));
    const file = new File(["1\n00:00:01,000 --> 00:00:02,000\nHello\n"], "film.srt", { type: "application/x-subrip" });
    await user.upload(screen.getByLabelText("File"), file);
    await user.click(screen.getByRole("button", { name: /queue import/i }));

    await waitFor(() => expect(mockedUpload).toHaveBeenCalledWith(file, "session-1"));
    expect(toast.success).toHaveBeenCalledWith("100 cues queued. They will arrive in the Inbox gradually.");
  });
});

describe("subtitle import progress", () => {
  test("shows active imports and cancels one", async () => {
    const user = userEvent.setup();
    mockedList.mockResolvedValue({ imports: [activeImport] });
    mockedCancel.mockResolvedValue({ import: { ...activeImport, status: "canceled" } });
    renderWithClient(<SubtitleImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText("film.srt")).toBeInTheDocument();
    expect(screen.getByText("12 / 100")).toBeInTheDocument();
    expect(screen.getByText("The Beautiful Person · queued in order")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "film.srt import progress" })).toHaveAttribute("aria-valuenow", "12");

    await user.click(screen.getByRole("button", { name: /cancel import/i }));

    await waitFor(() => expect(mockedCancel).toHaveBeenCalledWith("import-1"));
    expect(toast.success).toHaveBeenCalledWith("Subtitle import canceled. Cues already in the Inbox stay there.");
  });

  test("renders nothing when no import is active", async () => {
    mockedList.mockResolvedValue({ imports: [] });
    const { container } = renderWithClient(<SubtitleImportProgress />);

    await waitFor(() => expect(mockedList).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
