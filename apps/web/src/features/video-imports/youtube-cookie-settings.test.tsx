import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import type { YouTubeCookieStatus } from "@/types/api";
import { clearYouTubeCookies, getYouTubeCookies, uploadYouTubeCookies } from "./video-import-api";
import { YouTubeCookieSettings } from "./youtube-cookie-settings";

vi.mock("./video-import-api", () => ({
  clearYouTubeCookies: vi.fn(),
  getYouTubeCookies: vi.fn(),
  uploadYouTubeCookies: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedGet = vi.mocked(getYouTubeCookies);
const mockedUpload = vi.mocked(uploadYouTubeCookies);
const mockedClear = vi.mocked(clearYouTubeCookies);

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", MockResizeObserver);
if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
}
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};

const emptyStatus: YouTubeCookieStatus = {
  configured: false,
  writable: true,
  updatedAt: null,
  sizeBytes: null,
};

const configuredStatus: YouTubeCookieStatus = {
  configured: true,
  writable: true,
  updatedAt: "2026-11-02T10:00:00.000Z",
  sizeBytes: 2_883,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <YouTubeCookieSettings />
    </QueryClientProvider>,
  );
}

describe("YouTube cookie settings", () => {
  test("explains how to export cookies and disables upload until a file is chosen", async () => {
    mockedGet.mockResolvedValue({ cookies: emptyStatus });
    renderSettings();

    expect(await screen.findByText("No cookies uploaded")).toBeInTheDocument();
    expect(screen.getByText(/How to export cookies/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload cookies" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  test("uploads a cookies.txt file and shows the new status", async () => {
    mockedGet.mockResolvedValue({ cookies: emptyStatus });
    mockedUpload.mockResolvedValue({ cookies: configuredStatus });
    const user = userEvent.setup();
    renderSettings();

    const file = new File([
      "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t1809182977\tSID\tabc123\n",
    ], "cookies.txt", { type: "text/plain" });
    await user.upload(await screen.findByLabelText("cookies.txt"), file);
    await user.click(screen.getByRole("button", { name: "Upload cookies" }));

    await waitFor(() => expect(mockedUpload).toHaveBeenCalledWith(file, expect.anything()));
    expect(await screen.findByText("Cookies uploaded")).toBeInTheDocument();
    expect(screen.getByText(/3 KB/)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("YouTube cookies saved. The next import will use them.");
  });

  test("removes the jar after confirmation", async () => {
    mockedGet.mockResolvedValue({ cookies: configuredStatus });
    mockedClear.mockResolvedValue({ cookies: emptyStatus });
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove cookies" }));

    await waitFor(() => expect(mockedClear).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("No cookies uploaded")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("YouTube cookies removed.");
  });

  test("blocks upload and removal when the server path is read-only", async () => {
    mockedGet.mockResolvedValue({ cookies: { ...configuredStatus, writable: false } });
    renderSettings();

    expect(await screen.findByText("Read-only path")).toBeInTheDocument();
    expect(screen.getByText(/cookie path is read-only/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload cookies" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    expect(screen.getByLabelText("cookies.txt")).toBeDisabled();
  });

  test("shows a status error when the server cannot read the cookie settings", async () => {
    mockedGet.mockRejectedValue(new Error("Cookie settings are unavailable."));
    renderSettings();

    expect(await screen.findByRole("alert")).toHaveTextContent("Cookie settings are unavailable.");
  });
});
