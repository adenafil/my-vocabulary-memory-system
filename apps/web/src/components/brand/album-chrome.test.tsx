import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { AlbumChromeCover } from "./album-chrome";

const shader = vi.hoisted(() => ({ mounts: 0 }));

// The real shader needs WebGL2, which jsdom cannot provide. This stand-in
// mounts and then reports itself unavailable, so the wrapper's fallback can be
// observed after the lazy chunk resolves instead of racing the first paint.
vi.mock("./liquid-chrome", async () => {
  const { useEffect } = await import("react");
  return {
    LiquidChrome: ({ onUnavailable }: { onUnavailable?: () => void }) => {
      useEffect(() => {
        shader.mounts += 1;
        onUnavailable?.();
      }, [onUnavailable]);
      return <canvas data-testid="mock-shader" />;
    },
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  shader.mounts = 0;
  document.documentElement.removeAttribute("data-skin");
  document.documentElement.classList.remove("dark");
});

describe("AlbumChromeCover", () => {
  test("keeps a paused cover as the flat pressing", () => {
    localStorage.setItem("wordkeep-skin", "album");
    render(<ThemeProvider><AlbumChromeCover variant="empty" paused /></ThemeProvider>);
    expect(screen.getByTestId("album-chrome-poster")).toBeInTheDocument();
    expect(document.querySelector(".liquid-chrome")).toBeNull();
  });

  test("returns to the flat pressing when the shader cannot start", async () => {
    localStorage.setItem("wordkeep-skin", "album");
    render(<ThemeProvider><AlbumChromeCover variant="empty" /></ThemeProvider>);
    await waitFor(() => expect(shader.mounts).toBe(1));
    await waitFor(() => expect(screen.getByTestId("album-chrome-poster")).toBeInTheDocument());
    expect(screen.queryByTestId("mock-shader")).toBeNull();
  });

  test("stays off the other skins", () => {
    localStorage.setItem("wordkeep-skin", "sakura");
    render(<ThemeProvider><AlbumChromeCover variant="sleeve" /></ThemeProvider>);
    expect(document.querySelector("[data-album-chrome]")).toBeNull();
  });

  test("can force the Album preview outside the active skin", () => {
    localStorage.setItem("wordkeep-skin", "sakura");
    render(<ThemeProvider><AlbumChromeCover variant="tile" force modeOverride="dark" /></ThemeProvider>);
    expect(screen.getByTestId("album-chrome-poster")).toBeInTheDocument();
    expect(document.querySelector('[data-album-chrome="tile"]')).toHaveClass("dark");
  });
});
