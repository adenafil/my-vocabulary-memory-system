import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ThemeProvider, useTheme } from "./theme-provider";

function Probe() {
  const { skin, mode, setSkin, setMode } = useTheme();
  return <div>
    <output data-testid="state">{skin}:{mode}</output>
    <button type="button" onClick={() => setSkin("album")}>album</button>
    <button type="button" onClick={() => setSkin("garden")}>garden</button>
    <button type="button" onClick={() => setSkin("editorial")}>editorial</button>
    <button type="button" onClick={() => setMode("dark")}>dark</button>
    <button type="button" onClick={() => setMode("light")}>light</button>
  </div>;
}

function stubMatchMedia(dark: boolean) {
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" ? dark : false,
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
  stubMatchMedia(false);
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  document.querySelectorAll('meta[name="theme-color"]').forEach(node => node.remove());
});

describe("ThemeProvider", () => {
  test("defaults to the Terminal skin and follows the light system register", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("terminal:light");
    expect(document.documentElement.dataset.skin).toBe("terminal");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  test("follows a dark system register when no preference is saved", () => {
    stubMatchMedia(true);

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("terminal:dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  test("applies and persists a chosen skin and register", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "album" }));
    await user.click(screen.getByRole("button", { name: "dark" }));

    expect(screen.getByTestId("state")).toHaveTextContent("album:dark");
    expect(document.documentElement.dataset.skin).toBe("album");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("album");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");
  });

  test("applies and persists the Garden skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "garden" }));

    expect(screen.getByTestId("state")).toHaveTextContent("garden:light");
    expect(document.documentElement.dataset.skin).toBe("garden");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("garden");
  });

  test("applies and persists the Editorial skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "editorial" }));

    expect(screen.getByTestId("state")).toHaveTextContent("editorial:light");
    expect(document.documentElement.dataset.skin).toBe("editorial");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("editorial");
  });

  test("migrates the legacy wordkeep-theme preference", () => {
    window.localStorage.setItem("wordkeep-theme", "dark");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("terminal:dark");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");
    expect(window.localStorage.getItem("wordkeep-theme")).toBeNull();
  });

  test("restores saved skin and register values", () => {
    window.localStorage.setItem("wordkeep-skin", "album");
    window.localStorage.setItem("wordkeep-mode", "dark");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:dark");
    expect(document.documentElement.dataset.skin).toBe("album");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  test("keeps the browser theme-color in sync with the skin", async () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(meta.content).toBe("#f4f7f2");

    await user.click(screen.getByRole("button", { name: "album" }));
    expect(meta.content).toBe("#fbf4e4");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(meta.content).toBe("#211c16");

    await user.click(screen.getByRole("button", { name: "garden" }));
    expect(meta.content).toBe("#0b1a22");

    await user.click(screen.getByRole("button", { name: "editorial" }));
    expect(meta.content).toBe("#191816");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(meta.content).toBe("#f5f2ea");
  });
});
