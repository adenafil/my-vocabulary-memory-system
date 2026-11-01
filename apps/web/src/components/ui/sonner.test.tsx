import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { Toaster } from "./sonner";

const originalSetPointerCapture = HTMLElement.prototype.setPointerCapture;

function stubMatchMedia(mobileMatches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn((query: string) => ({
      matches: query === "(max-width: 767px)" ? mobileMatches : false,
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

function toasterRegion() {
  const region = document.querySelector<HTMLElement>("[data-sonner-toaster]");
  if (!region) throw new Error("Sonner toaster region was not rendered.");
  return region;
}

async function renderWithToast() {
  render(<Toaster />);
  toast.success("Saved.");
  await waitFor(() => {
    if (!document.querySelector("[data-sonner-toaster]")) throw new Error("Waiting for the toast list.");
  });
  return toasterRegion();
}

afterEach(() => {
  toast.dismiss();
  cleanup();
  vi.useRealTimers();
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: originalSetPointerCapture });
  // jsdom ships without matchMedia; remove the stub so each test starts clean.
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe("Toaster", () => {
  test("replaces an existing toast when a stable id is reused", async () => {
    stubMatchMedia(true);
    render(<Toaster />);
    toast.success("First message.", { id: "dedupe-test" });
    toast.success("Updated message.", { id: "dedupe-test" });

    await waitFor(() => {
      const renderedMessages = Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast]"))
        .filter((element) => element.textContent?.includes("Updated message."));
      expect(renderedMessages).toHaveLength(1);
    });
  });

  test("resumes the toast dismissal timer after a cancelled pointer interaction", async () => {
    stubMatchMedia(true);

    render(<Toaster />);
    toast.success("Cancel me.", { id: "cancel-test", duration: 100 });
    const toastElement = await waitFor(() => {
      const element = Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast][data-mounted=true]"))
        .find((candidate) => candidate.textContent?.includes("Cancel me."));
      if (!element) throw new Error("Waiting for the mounted toast.");
      return element;
    });
    const region = toasterRegion();
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });

    fireEvent.pointerDown(toastElement, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(toastElement).toHaveAttribute("data-swiping", "true");
    fireEvent.pointerCancel(toastElement, { pointerId: 1 });
    expect(toastElement).toHaveAttribute("data-swiping", "false");

    await waitFor(() => expect(document.querySelector('[data-sonner-toast] [data-title="Cancel me."]')).not.toBeInTheDocument(), { timeout: 1000 });
  });

  test("anchors top-center on mobile widths so toasts clear the bottom nav", async () => {
    stubMatchMedia(true);

    const region = await renderWithToast();
    expect(region).toHaveAttribute("data-y-position", "top");
    expect(region).toHaveAttribute("data-x-position", "center");
    expect(region.style.getPropertyValue("--mobile-offset-top")).toBe("calc(76px + env(safe-area-inset-top))");
    // Sonner uses `offset` (not `mobileOffset`) above its 600px media query, so
    // 601-767px widths need the same clearance from the desktop offset var.
    expect(region.style.getPropertyValue("--offset-top")).toBe("calc(76px + env(safe-area-inset-top))");
    expect(region.querySelector("[data-close-button]")).toBeInTheDocument();
    expect(region.querySelector("[data-sonner-toast]")).toHaveClass("pointer-events-auto");
  });

  test("anchors bottom-right on desktop widths", async () => {
    stubMatchMedia(false);

    const region = await renderWithToast();
    expect(region).toHaveAttribute("data-y-position", "bottom");
    expect(region).toHaveAttribute("data-x-position", "right");
  });

  test("keeps the toaster defaults when a caller passes toastOptions", async () => {
    stubMatchMedia(true);
    render(<Toaster toastOptions={{ classNames: { toast: "caller-toast" } }} />);
    toast.success("Merged.");

    await waitFor(() => {
      const element = document.querySelector<HTMLElement>("[data-sonner-toast]");
      expect(element).toHaveClass("caller-toast");
      expect(element).toHaveClass("pointer-events-auto");
      expect(element).toHaveClass("!rounded-[var(--radius-control)]", "!border-border", "!bg-card", "!shadow-hard");
    });
    expect(toasterRegion().querySelector("[data-close-button]")).toBeInTheDocument();
  });
});
