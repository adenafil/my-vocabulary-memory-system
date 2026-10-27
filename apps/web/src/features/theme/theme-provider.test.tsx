import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ThemeProvider, useTheme } from "./theme-provider";

function Probe() {
  const { skin, mode, setSkin, setMode } = useTheme();
  return <div>
    <output data-testid="state">{skin}:{mode}</output>
    <button type="button" onClick={() => setSkin("studio")}>studio</button>
    <button type="button" onClick={() => setSkin("terminal")}>terminal</button>
    <button type="button" onClick={() => setSkin("album")}>album</button>
    <button type="button" onClick={() => setSkin("garden")}>garden</button>
    <button type="button" onClick={() => setSkin("editorial")}>editorial</button>
    <button type="button" onClick={() => setSkin("cinema")}>cinema</button>
    <button type="button" onClick={() => setSkin("midnight")}>midnight</button>
    <button type="button" onClick={() => setSkin("sakura")}>sakura</button>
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
  document.querySelectorAll('link[data-spark-favicon], link[data-spark-favicon-alt], link[data-spark-manifest], link[data-spark-apple-touch]').forEach(node => node.remove());
});

describe("ThemeProvider", () => {
  test("defaults to Sakura and follows the light system register", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:light");
    expect(document.documentElement.dataset.skin).toBe("sakura");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  test("follows a dark system register when no preference is saved", () => {
    stubMatchMedia(true);

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:dark");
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

  test("applies and persists the Studio skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "terminal" }));
    await user.click(screen.getByRole("button", { name: "studio" }));

    expect(screen.getByTestId("state")).toHaveTextContent("studio:light");
    expect(document.documentElement.dataset.skin).toBe("studio");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("studio");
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

  test("applies and persists the Cinema skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "cinema" }));

    expect(screen.getByTestId("state")).toHaveTextContent("cinema:light");
    expect(document.documentElement.dataset.skin).toBe("cinema");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("cinema");
  });

  test("applies and persists the Midnight skin", async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    await user.click(screen.getByRole("button", { name: "midnight" }));

    expect(screen.getByTestId("state")).toHaveTextContent("midnight:light");
    expect(document.documentElement.dataset.skin).toBe("midnight");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("midnight");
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

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:dark");
    expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");
    expect(window.localStorage.getItem("wordkeep-theme")).toBeNull();
  });

  test("moves the old Studio default to Sakura once, then honours an explicit Studio pick", async () => {
    window.localStorage.setItem("wordkeep-skin", "studio");

    const user = userEvent.setup();
    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("sakura:light");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("sakura");
    expect(window.localStorage.getItem("wordkeep-sakura-migrated")).toBe("1");

    await user.click(screen.getByRole("button", { name: "studio" }));
    expect(screen.getByTestId("state")).toHaveTextContent("studio:light");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("studio");
  });

  test("keeps an explicit Studio pick after the migration flag exists", () => {
    window.localStorage.setItem("wordkeep-skin", "studio");
    window.localStorage.setItem("wordkeep-sakura-migrated", "1");

    render(<ThemeProvider><Probe /></ThemeProvider>);

    expect(screen.getByTestId("state")).toHaveTextContent("studio:light");
    expect(window.localStorage.getItem("wordkeep-skin")).toBe("studio");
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

    expect(meta.content).toBe("#fff7f5");

    await user.click(screen.getByRole("button", { name: "album" }));
    expect(meta.content).toBe("#fbf4e4");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(meta.content).toBe("#211c16");

    await user.click(screen.getByRole("button", { name: "garden" }));
    expect(meta.content).toBe("#0b1a22");

    await user.click(screen.getByRole("button", { name: "editorial" }));
    expect(meta.content).toBe("#191816");

    await user.click(screen.getByRole("button", { name: "cinema" }));
    expect(meta.content).toBe("#0d0907");

    await user.click(screen.getByRole("button", { name: "midnight" }));
    expect(meta.content).toBe("#0f1110");

    await user.click(screen.getByRole("button", { name: "studio" }));
    expect(meta.content).toBe("#151a15");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(meta.content).toBe("#1b1726");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(meta.content).toBe("#fff7f5");

    await user.click(screen.getByRole("button", { name: "studio" }));
    expect(meta.content).toBe("#f7f6f0");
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

    expect(spark.getAttribute("href")).toBe("/icons/favicon-sakura-light.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-sakura-light.png");

    await user.click(screen.getByRole("button", { name: "terminal" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-terminal-light.svg");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-terminal-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-terminal-dark.png");

    await user.click(screen.getByRole("button", { name: "cinema" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-cinema-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-cinema-dark.png");

    await user.click(screen.getByRole("button", { name: "midnight" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-midnight-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-midnight-dark.png");

    await user.click(screen.getByRole("button", { name: "sakura" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-sakura-dark.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-sakura-dark.png");

    await user.click(screen.getByRole("button", { name: "light" }));
    expect(spark.getAttribute("href")).toBe("/icons/favicon-sakura-light.svg");
    expect(alt.getAttribute("href")).toBe("/icons/favicon-sakura-light.png");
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

    expect(manifest.getAttribute("href")).toBe("/manifests/sakura-light.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-sakura-light.png");

    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/sakura-dark.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-sakura-dark.png");

    await user.click(screen.getByRole("button", { name: "album" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/album-dark.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-album-dark.png");

    await user.click(screen.getByRole("button", { name: "garden" }));
    await user.click(screen.getByRole("button", { name: "light" }));
    expect(manifest.getAttribute("href")).toBe("/manifests/garden-light.webmanifest");
    expect(apple.getAttribute("href")).toBe("/icons/pwa/apple-touch-garden-light.png");
  });
});
