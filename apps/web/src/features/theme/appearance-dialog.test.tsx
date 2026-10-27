import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AppearanceDialog } from "./appearance-dialog";
import { ThemeProvider } from "./theme-provider";

function stubMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
    writable: true,
    configurable: true,
  });
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
  delete document.documentElement.dataset.skin;
  document.documentElement.style.colorScheme = "";
  stubMatchMedia();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe("AppearanceDialog", () => {
  test("switches skin and register from the dialog", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><AppearanceDialog open onOpenChange={() => undefined} /></ThemeProvider>);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sakura/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Sakura/ })).toHaveTextContent("Default");

    await user.click(screen.getByRole("button", { name: /Album/ }));
    expect(screen.getByRole("button", { name: /Album/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("album");

    await user.click(screen.getByRole("button", { name: /Garden/ }));
    expect(screen.getByRole("button", { name: /Garden/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("garden");

    await user.click(screen.getByRole("button", { name: /Editorial/ }));
    expect(screen.getByRole("button", { name: /Editorial/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("editorial");

    await user.click(screen.getByRole("button", { name: /Cinema/ }));
    expect(screen.getByRole("button", { name: /Cinema/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("cinema");

    await user.click(screen.getByRole("button", { name: /Midnight/ }));
    expect(screen.getByRole("button", { name: /Midnight/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("midnight");

    await user.click(screen.getByRole("button", { name: /Sakura/ }));
    expect(screen.getByRole("button", { name: /Sakura/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("sakura");

    await user.click(screen.getByRole("button", { name: /Terminal/ }));
    expect(screen.getByRole("button", { name: /Terminal/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("terminal");

    await user.click(screen.getByRole("button", { name: /Studio/ }));
    expect(screen.getByRole("button", { name: /Studio/ })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.skin).toBe("studio");

    await user.click(screen.getByRole("button", { name: /^dark$/i }));
    expect(screen.getByRole("button", { name: /^dark$/i })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  }, 10_000);

  test("keeps the heading, close control, and register outside the scrolling area", () => {
    render(<ThemeProvider><AppearanceDialog open onOpenChange={() => undefined} /></ThemeProvider>);

    const dialog = screen.getByRole("dialog");
    const scrollArea = screen.getByTestId("appearance-scroll");
    expect(dialog).toHaveClass("overflow-hidden", "flex-col");
    expect(dialog).toContainElement(scrollArea);
    expect(scrollArea).toHaveClass("overflow-y-auto", "min-h-0");
    expect(scrollArea).not.toContainElement(screen.getByRole("heading", { name: "Appearance" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: "Close" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: /^dark$/i }));
    expect(scrollArea).not.toContainElement(screen.getByText(/Stored on this device/i));
    expect(screen.getByText(/Install icon/i)).toBeInTheDocument();
    expect(screen.getByText(/reinstall or re-add/i)).toBeInTheDocument();
    expect(document.querySelector('img[src="/icons/pwa/wordkeep-sakura-light-192.png"]')).toBeInTheDocument();
    expect(scrollArea).not.toContainElement(screen.getByText(/Install icon/i));
  });
});
