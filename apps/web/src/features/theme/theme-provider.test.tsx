import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ThemeProvider, useTheme } from "./theme-provider";

function Probe() {
  const { skin, mode, preference, setSkin, setPreference } = useTheme();
  return <div>
    <output data-testid="state">{skin}:{mode}:{preference}</output>
    <button type="button" onClick={() => setSkin("claude")}>claude</button>
    <button type="button" onClick={() => setSkin("terminal")}>terminal</button>
    <button type="button" onClick={() => setSkin("album")}>album</button>
    <button type="button" onClick={() => setSkin("broadsheet")}>broadsheet</button>
    <button type="button" onClick={() => setSkin("cinema")}>cinema</button>
    <button type="button" onClick={() => setSkin("sakura")}>sakura</button>
    <button type="button" onClick={() => setPreference("dark")}>dark</button>
    <button type="button" onClick={() => setPreference("light")}>light</button>
    <button type="button" onClick={() => setPreference("system")}>system</button>
  </div>;
}

type MediaListener = (event: MediaQueryListEvent) => void;

function stubMatchMedia(dark: boolean) {
  const listeners = new Set<MediaListener>();
  const media = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    addEventListener: vi.fn((type: string, listener: MediaListener) => {
      if (type === "change") listeners.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: MediaListener) => {
      if (type === "change") listeners.delete(listener);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  };
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn((query: string) => query === "(prefers-color-scheme: dark)"
      ? media
      : { ...media, matches: false }),
    writable: true,
    configurable: true,
  });
  return {
    setDark(next: boolean) {
      media.matches = next;
      for (const listener of [...listeners]) listener({ matches: next } as MediaQueryListEvent);
    },
    listenerCount: () => listeners.size,
  };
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
  document.querySelectorAll('meta[name="theme-color"], meta[name="color-scheme"]').forEach(node => node.remove());
  document.querySelectorAll('link[data-spark-favicon], link[data-spark-favicon-alt], link[data-spark-manifest], link[data-spark-apple-touch]').forEach(node => node.remove());
});

describe("ThemeProvider", () => {
  test("defaults to Album and follows the light system register", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:light");
    expect(document.documentElement.dataset.skin).toBe("album");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  test("follows a dark system register when no preference is saved", () => {
    stubMatchMedia(true);

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:system");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("wordkeep-mode")).toBeNull();
  });

  test("follows system changes only while System is selected", async () => {
    const media = stubMatchMedia(false);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:light:system");

    act(() => media.setDark(true));
    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:system");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("wordkeep-mode")).toBeNull();

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:dark");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");

    act(() => media.setDark(false));
    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  test("returns to System by removing the stored override", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("wordkeep-mode", "dark");
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:dark");

    await user.click(screen.getByRole("button", { name: "system" }));

    expect(screen.getByTestId("state")).toHaveTextContent("album:light:system");
    expect(window.localStorage.getItem("wordkeep-mode")).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  test("mirrors skin and register changes from another tab", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);

    act(() => {
      window.localStorage.setItem("wordkeep-mode", "dark");
      window.dispatchEvent(new StorageEvent("storage", { key: "wordkeep-mode", newValue: "dark" }));
    });
    expect(screen.getByTestId("state")).toHaveTextContent("album:dark:dark");

    act(() => {
      window.localStorage.setItem("wordkeep-skin", "sakura");
      window.dispatchEvent(new StorageEvent("storage", { key: "wordkeep-skin", newValue: "sakura" }));
    });
    expect(screen.getByTestId("state")).toHaveTextContent("sakura:dark:dark");

    act(() => {
      window.localStorage.removeItem("wordkeep-mode");
      window.dispatchEvent(new StorageEvent("storage", { key: "wordkeep-mode", newValue: null }));
    });
    expect(screen.getByTestId("state")).toHaveTextContent("sakura:light:system");
  });

  test("keeps the color-scheme meta in step with the preference", async () => {
    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    meta.content = "light dark";
    document.head.append(meta);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(meta.content).toBe("light dark");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(meta.content).toBe("dark");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(meta.content).toBe("light");

    await user.click(screen.getByRole("button", { name: "system" }));
    expect(meta.content).toBe("light dark");
  });

  test("applies and persists a chosen skin and register", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "sakura" }));
    await user.click(screen.getByRole("button", { name: "dark" }));

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:dark");
    expect(document.documentElement.dataset.skin).toBe("sakura");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("sakura");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");
  });

  test("applies and persists the Claude skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "terminal" }));
    await user.click(screen.getByRole("button", { name: "claude" }));

    expect(screen.getByTestId("state")).toHaveTextContent("claude:light");
    expect(document.documentElement.dataset.skin).toBe("claude");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("claude");
  });

  test("falls back to Album when the retired Garden skin is saved", () => {
    window.localStorage.setItem("wordkeep-skin", "garden");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:light");
    expect(document.documentElement.dataset.skin).toBe("album");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("album");
  });

  test("moves a saved Editorial skin to Broadsheet", () => {
    window.localStorage.setItem("wordkeep-skin", "editorial");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("broadsheet:light");
    expect(document.documentElement.dataset.skin).toBe("broadsheet");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("broadsheet");
  });

  test("applies and persists the Broadsheet skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "broadsheet" }));

    expect(screen.getByTestId("state")).toHaveTextContent("broadsheet:light");
    expect(document.documentElement.dataset.skin).toBe("broadsheet");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("broadsheet");
  });

  test("applies and persists the Cinema skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "cinema" }));

    expect(screen.getByTestId("state")).toHaveTextContent("cinema:light");
    expect(document.documentElement.dataset.skin).toBe("cinema");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("cinema");
  });

  test("moves a saved Studio skin to Claude", () => {
    window.localStorage.setItem("wordkeep-skin", "studio");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("claude:light");
    expect(document.documentElement.dataset.skin).toBe("claude");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("claude");
  });

  test("moves a saved Midnight skin to Claude", () => {
    window.localStorage.setItem("wordkeep-skin", "midnight");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("claude:light");
    expect(document.documentElement.dataset.skin).toBe("claude");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("claude");
  });

  test("applies and persists the Sakura skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "sakura" }));

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:light");
    expect(document.documentElement.dataset.skin).toBe("sakura");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("sakura");
  });

  test("migrates the legacy wordkeep-theme preference", () => {
    window.localStorage.setItem("wordkeep-theme", "dark");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("album:dark");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");
    expect(window.localStorage.getItem("wordkeep-theme")).toBeNull();
  });

  test("restores a saved Sakura skin without migrating it", () => {
    window.localStorage.setItem("wordkeep-skin", "sakura");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:light");
    expect(document.documentElement.dataset.skin).toBe("sakura");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("sakura");
  });

  test("restores a saved Claude skin without migrating it", () => {
    window.localStorage.setItem("wordkeep-skin", "claude");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("claude:light");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("claude");
  });

  test("restores saved skin and register values", () => {
    window.localStorage.setItem("wordkeep-skin", "sakura");
    window.localStorage.setItem("wordkeep-mode", "dark");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:dark");
    expect(document.documentElement.dataset.skin).toBe("sakura");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  test("keeps the browser theme-color in sync with the skin", async () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(meta.content).toBe("#fffdf5");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(meta.content).toBe("#fff7f5");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(meta.content).toBe("#1b1726");

    await user.click(screen.getByRole("button", { name: "album" }));
    expect(meta.content).toBe("#0a0a0a");

    await user.click(screen.getByRole("button", { name: "broadsheet" }));
    expect(meta.content).toBe("#121212");

    await user.click(screen.getByRole("button", { name: "cinema" }));
    expect(meta.content).toBe("#0d0907");

    await user.click(screen.getByRole("button", { name: "claude" }));
    expect(meta.content).toBe("#262624");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(meta.content).toBe("#faf9f5");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(meta.content).toBe("#fff7f5");
  });

  test("keeps the spark favicon riding the active skin", async () => {
    const spark = document.createElement("link");
    spark.rel = "icon";
    spark.dataset.sparkFavicon = "";
    const alt = document.createElement("link");
    alt.rel = "alternate icon";
    alt.dataset.sparkFaviconAlt = "";
    document.head.append(spark, alt);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(spark.getAttribute("href")).toBe("/icons/favicon-album-light.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-album-light.png");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-sakura-light.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-sakura-light.png");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-sakura-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-sakura-dark.png");

    await user.click(screen.getByRole("button", { name: "terminal" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-terminal-dark.svg");

    await user.click(screen.getByRole("button", { name: "cinema" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-cinema-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-cinema-dark.png");

    await user.click(screen.getByRole("button", { name: "claude" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-claude-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-claude-dark.png");

    await user.click(screen.getByRole("button", { name: "album" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-album-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-album-dark.png");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-album-light.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-album-light.png");
  });

  test("points the install manifest and iOS icon at the active skin and register", async () => {
    const manifest = document.createElement("link");
    manifest.rel = "manifest";
    manifest.dataset.sparkManifest = "";
    const apple = document.createElement("link");
    apple.rel = "apple-touch-icon";
    apple.dataset.sparkAppleTouch = "";
    document.head.append(manifest, apple);
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(manifest.getAttribute("href")).toBe("/manifests/album-light.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-album-light.png");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/album-dark.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-album-dark.png");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/sakura-dark.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-sakura-dark.png");

    await user.click(screen.getByRole("button", { name: "broadsheet" }));
    await user.click(screen.getByRole("button", { name: "light" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/broadsheet-light.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-broadsheet-light.png");
  });
});
