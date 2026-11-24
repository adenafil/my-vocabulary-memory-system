import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { AlbumChromeCover } from "./album-chrome";

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-skin");
  document.documentElement.classList.remove("dark");
});

describe("AlbumChromeCover", () => {
  test("falls back to the flat pressing when WebGL2 is unavailable", async () => {
    render(<ThemeProvider><AlbumChromeCover variant="empty" /></ThemeProvider>);
    expect(await screen.findByTestId("album-chrome-poster")).toBeInTheDocument();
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
