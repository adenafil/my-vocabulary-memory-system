import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { InstallBanner } from "./install-banner";
import { InstallButton } from "./install-button";
import { InstallPromptProvider, type InstallPromptEvent } from "./install-prompt";

function renderPrompt() {
  return render(
    <ThemeProvider>
      <InstallPromptProvider>
        <InstallButton />
        <InstallBanner />
      </InstallPromptProvider>
    </ThemeProvider>,
  );
}

function offerInstall(outcome = "accepted") {
  const prompt = vi.fn(async () => undefined);
  const event = new Event("beforeinstallprompt", { cancelable: true }) as InstallPromptEvent;
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  act(() => {
    window.dispatchEvent(event);
  });
  return { event, prompt };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

test("offers install after the browser fires beforeinstallprompt", () => {
  renderPrompt();
  expect(screen.queryByRole("button", { name: "Install Wordkeep" })).not.toBeInTheDocument();

  const { event } = offerInstall();

  expect(event.defaultPrevented).toBe(true);
  expect(screen.getByRole("button", { name: "Install Wordkeep" })).toBeInTheDocument();
  const banner = screen.getByRole("complementary", { name: "Install Wordkeep" });
  expect(within(banner).getByText(/one tap away/)).toBeInTheDocument();
  expect(window.localStorage.getItem("wordkeep-install-banner-seen")).toBe("1");
});

test("dismisses the banner but keeps the header install action", async () => {
  renderPrompt();
  offerInstall();
  const user = userEvent.setup();

  const banner = screen.getByRole("complementary", { name: "Install Wordkeep" });
  await user.click(within(banner).getByRole("button", { name: "Not now" }));

  expect(screen.queryByRole("complementary", { name: "Install Wordkeep" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Install Wordkeep" })).toBeInTheDocument();
});

test("uses the browser prompt once and hides both affordances", async () => {
  renderPrompt();
  const { prompt } = offerInstall();
  const user = userEvent.setup();

  const banner = screen.getByRole("complementary", { name: "Install Wordkeep" });
  await user.click(within(banner).getByRole("button", { name: "Install" }));

  expect(prompt).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("complementary", { name: "Install Wordkeep" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Install Wordkeep" })).not.toBeInTheDocument();
});

test("shows the banner only once across page loads", () => {
  renderPrompt();
  offerInstall();
  expect(screen.getByRole("complementary", { name: "Install Wordkeep" })).toBeInTheDocument();

  cleanup();
  renderPrompt();
  offerInstall();

  expect(screen.queryByRole("complementary", { name: "Install Wordkeep" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Install Wordkeep" })).toBeInTheDocument();
});

test("does not offer install when already running as an installed app", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(display-mode: standalone)",
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

  renderPrompt();
  offerInstall();

  expect(screen.queryByRole("button", { name: "Install Wordkeep" })).not.toBeInTheDocument();
  expect(screen.queryByRole("complementary", { name: "Install Wordkeep" })).not.toBeInTheDocument();
});
