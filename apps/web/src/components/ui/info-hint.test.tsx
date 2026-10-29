import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { InfoHint } from "./info-hint";

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderHint() {
  render(<InfoHint title="How far ratings moved"><p>Each bar groups repeat reviews by how far the rating moved.</p></InfoHint>);
  return screen.getByRole("button", { name: "What is How far ratings moved?" });
}

describe("info hint", () => {
  test("opens on click and closes on a second click", async () => {
    const user = userEvent.setup();
    const trigger = renderHint();

    expect(screen.queryByText("Each bar groups repeat reviews by how far the rating moved.")).not.toBeInTheDocument();
    await user.click(trigger);
    expect(await screen.findByText("Each bar groups repeat reviews by how far the rating moved.")).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    await user.click(trigger);
    await waitFor(() => expect(screen.queryByText("Each bar groups repeat reviews by how far the rating moved.")).not.toBeInTheDocument());
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("opens on hover with a mouse and closes when the pointer leaves", async () => {
    const trigger = renderHint();

    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    expect(await screen.findByText("Each bar groups repeat reviews by how far the rating moved.")).toBeInTheDocument();

    fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByText("Each bar groups repeat reviews by how far the rating moved.")).not.toBeInTheDocument());
  });

  test("stays open while the pointer moves into the hint body", async () => {
    const trigger = renderHint();

    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    const body = await screen.findByText("Each bar groups repeat reviews by how far the rating moved.");

    fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
    fireEvent.pointerEnter(body, { pointerType: "mouse" });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.getByText("Each bar groups repeat reviews by how far the rating moved.")).toBeInTheDocument();

    fireEvent.pointerLeave(body, { pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByText("Each bar groups repeat reviews by how far the rating moved.")).not.toBeInTheDocument());
  });

  test("ignores hover from a touch pointer", async () => {
    const trigger = renderHint();

    fireEvent.pointerEnter(trigger, { pointerType: "touch" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText("Each bar groups repeat reviews by how far the rating moved.")).not.toBeInTheDocument();
  });

  test("uses a custom accessible label when provided", () => {
    render(<InfoHint title="Rating ladder" label="About ratings">Anything.</InfoHint>);
    expect(screen.getByRole("button", { name: "About ratings" })).toBeInTheDocument();
  });
});
