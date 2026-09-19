import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useGlobalShortcuts } from "./use-global-shortcuts";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function Harness({ helpOpen = false, onOpenHelp = () => {}, onCloseHelp = () => {} }: { helpOpen?: boolean; onOpenHelp?: () => void; onCloseHelp?: () => void }) {
  useGlobalShortcuts({ helpOpen, onOpenHelp, onCloseHelp });
  return <div><input id="term-search" aria-label="search" /><input aria-label="other" /></div>;
}

function press(key: string, target: Element = document.body, modifiers: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }));
}

describe("global shortcut hook", () => {
  test("slash focuses the terms search field", () => {
    render(<Harness />);
    const search = screen.getByLabelText("search");
    expect(document.activeElement).not.toBe(search);
    press("/");
    expect(document.activeElement).toBe(search);
  });

  test("typing inside another field never steals focus", () => {
    render(<Harness />);
    const other = screen.getByLabelText("other");
    const search = screen.getByLabelText("search");
    other.focus();
    press("/", other);
    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(search);
  });

  test("modifier combinations do not trigger shortcuts", () => {
    const onOpenHelp = vi.fn();
    render(<Harness onOpenHelp={onOpenHelp} />);
    press("?", document.body, { ctrlKey: true });
    press("/", document.body, { metaKey: true });
    expect(onOpenHelp).not.toHaveBeenCalled();
  });

  test("question opens help and escape closes it", () => {
    const onOpenHelp = vi.fn();
    const onCloseHelp = vi.fn();
    const { rerender } = render(<Harness onOpenHelp={onOpenHelp} onCloseHelp={onCloseHelp} />);
    press("?");
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
    rerender(<Harness helpOpen onOpenHelp={onOpenHelp} onCloseHelp={onCloseHelp} />);
    press("Escape");
    expect(onCloseHelp).toHaveBeenCalledTimes(1);
  });

  test("shortcuts stay quiet while another dialog owns focus", () => {
    const onOpenHelp = vi.fn();
    document.body.innerHTML += '<div role="dialog">other dialog</div>';
    render(<Harness onOpenHelp={onOpenHelp} />);
    press("?");
    press("/");
    expect(onOpenHelp).not.toHaveBeenCalled();
    document.querySelector('[role="dialog"]')?.remove();
  });
});
