import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ApiKey } from "@/types/api";
import { createApiKey, listApiKeys, revokeApiKey } from "./api-keys-api";
import { ApiKeysDialog } from "./api-keys-dialog";

vi.mock("./api-keys-api", () => ({
  createApiKey: vi.fn(),
  listApiKeys: vi.fn(),
  revokeApiKey: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedList = vi.mocked(listApiKeys);
const mockedCreate = vi.mocked(createApiKey);
const mockedRevoke = vi.mocked(revokeApiKey);

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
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

const activeKey: ApiKey = {
  id: "key-1",
  name: "Pixel 7",
  prefix: "wk_abcd1234",
  scopes: ["video_import"],
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdAt: "2026-10-01T10:00:00.000Z",
};

const revokedKey: ApiKey = {
  ...activeKey,
  id: "key-2",
  name: "Old phone",
  prefix: "wk_old999",
  revokedAt: "2026-10-02T10:00:00.000Z",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Harness() {
    const [open, setOpen] = useState(true);
    return <>
      <button type="button" onClick={() => setOpen(true)}>Open keys</button>
      <ApiKeysDialog open={open} onOpenChange={setOpen} />
    </>;
  }
  render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>);
}

describe("API keys dialog", () => {
  test("lists active and revoked keys without showing a token", async () => {
    mockedList.mockResolvedValue({ keys: [activeKey, revokedKey] });
    renderDialog();

    expect(await screen.findByText("Pixel 7")).toBeInTheDocument();
    expect(screen.getByText("Old phone")).toBeInTheDocument();
    expect(screen.getByText("wk_abcd1234…")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Revoked")).toBeInTheDocument();
    expect(screen.getAllByText(/No expiry/)).toHaveLength(2);
    expect(screen.queryByText(/wk_secret/)).not.toBeInTheDocument();
  });

  test("creates a key, copies the token once, and clears it when the dialog closes", async () => {
    mockedList.mockResolvedValue({ keys: [] });
    mockedCreate.mockResolvedValue({ key: activeKey, token: "wk_secret_token" });
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/No API keys yet/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Label"));
    await user.type(screen.getByLabelText("Label"), "Pixel 7");
    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith({ name: "Pixel 7" }));
    expect(await screen.findByText("wk_secret_token")).toBeInTheDocument();
    expect(screen.getByText("export WORDKEEP_API_KEY=wk_secret_token")).toBeInTheDocument();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(screen.getByRole("button", { name: "Copy token" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("wk_secret_token"));
    expect(toast.success).toHaveBeenCalledWith("Token copied.");

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText("wk_secret_token")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Open keys" }));
    expect(await screen.findByText(/No API keys yet/)).toBeInTheDocument();
    expect(screen.queryByText("wk_secret_token")).not.toBeInTheDocument();
  });

  test("sends an expiry when one is selected", async () => {
    mockedList.mockResolvedValue({ keys: [] });
    mockedCreate.mockResolvedValue({ key: activeKey, token: "wk_secret_token" });
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText(/No API keys yet/);
    await user.click(screen.getByRole("combobox", { name: "Expiry" }));
    await user.click(await screen.findByRole("option", { name: "90 days" }));
    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith({ name: "Termux", expiresInDays: 90 }));
  });

  test("revokes a key after confirmation and refreshes the list", async () => {
    mockedList
      .mockResolvedValueOnce({ keys: [activeKey] })
      .mockResolvedValue({ keys: [{ ...activeKey, revokedAt: "2026-10-03T10:00:00.000Z" }] });
    mockedRevoke.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("Pixel 7");
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    expect(await screen.findByText(/Revoke “Pixel 7”/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revoke key" }));

    await waitFor(() => expect(mockedRevoke).toHaveBeenCalledWith("key-1"));
    expect(await screen.findByText("Revoked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("API key revoked.");
  });

  test("shows a list error without hiding the create form", async () => {
    mockedList.mockRejectedValue(new Error("Could not load keys."));
    renderDialog();

    expect(await screen.findByText("Could not load keys.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create key" })).toBeInTheDocument();
  });
});
