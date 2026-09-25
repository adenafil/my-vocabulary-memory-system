import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { Toaster } from "./sonner";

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
  cleanup();
  // jsdom ships without matchMedia; remove the stub so each test starts clean.
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe("Toaster", () => {
  test("anchors top-center on mobile widths so toasts clear the bottom nav", async () => {
    stubMatchMedia(true);

    const region = await renderWithToast();
    expect(region).toHaveAttribute("data-y-position", "top");
    expect(region).toHaveAttribute("data-x-position", "center");
    expect(region.style.getPropertyValue("--mobile-offset-top")).toBe("calc(76px + env(safe-area-inset-top))");
    // Sonner uses `offset` (not `mobileOffset`) above its 600px media query, so
    // 601-767px widths need the same clearance from the desktop offset var.
    expect(region.style.getPropertyValue("--offset-top")).toBe("calc(76px + env(safe-area-inset-top))");
  });

  test("anchors bottom-right on desktop widths", async () => {
    stubMatchMedia(false);

    const region = await renderWithToast();
    expect(region).toHaveAttribute("data-y-position", "bottom");
    expect(region).toHaveAttribute("data-x-position", "right");
  });
});
