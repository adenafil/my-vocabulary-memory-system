import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import type { CaptureSession } from "@/types/api";
import { SessionEditDialog } from "./session-edit-dialog";
import { updateSession } from "./session-api";

vi.mock("./session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session-api")>();
  return { ...actual, updateSession: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedUpdate = vi.mocked(updateSession);
const mockedToast = vi.mocked(toast.success);

const session: CaptureSession = {
  id: "session-1",
  name: "Old name",
  sourceType: "Series",
  sourceTitle: "Shameless",
  sourceDetail: "S01E02",
  sourceUrl: null,
  encounteredAt: "2026-09-19T12:00:00.000Z",
  pinnedAt: null,
  createdAt: "2026-09-19T12:00:00.000Z",
  updatedAt: "2026-09-19T12:00:00.000Z",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(value: CaptureSession = session) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", Component: () => <SessionEditDialog session={value} /> }], { initialEntries: ["/"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return queryClient;
}

describe("session edit dialog", () => {
  test("prefills current values and sends cleared fields as null", async () => {
    mockedUpdate.mockResolvedValue({ session } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit old name/i }));
    expect(screen.getByLabelText("Session name")).toHaveValue("Old name");
    expect(screen.getByLabelText("Source title")).toHaveValue("Shameless");

    await user.clear(screen.getByLabelText("Source title"));
    await user.clear(screen.getByLabelText("Session name"));
    await user.type(screen.getByLabelText("Session name"), "New name");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("session-1", expect.objectContaining({
      name: "New name",
      sourceTitle: null,
      sourceType: "Series",
      sourceDetail: "S01E02",
    })));
    expect(mockedToast).toHaveBeenCalledWith("Session updated.");
  });

  test("keeps the original encountered instant when the date is untouched", async () => {
    mockedUpdate.mockResolvedValue({ session } as never);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit old name/i }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("session-1", expect.objectContaining({
      encounteredAt: "2026-09-19T12:00:00.000Z",
    })));
  });

  test("keeps the form open and shows the error when saving fails", async () => {
    mockedUpdate.mockRejectedValue(new Error("Could not save."));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /edit old name/i }));
    await user.clear(screen.getByLabelText("Session name"));
    await user.type(screen.getByLabelText("Session name"), "Attempted");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    expect(await screen.findByText("Could not save.")).toBeInTheDocument();
    expect(screen.getByLabelText("Session name")).toHaveValue("Attempted");
    expect(mockedUpdate).toHaveBeenCalled();
  });
});
