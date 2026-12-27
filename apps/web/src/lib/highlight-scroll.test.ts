import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { scrollElementIntoViewIfNeeded, scrollRangeIntoViewIfNeeded } from "./highlight-scroll";

function rect(top: number, left: number, width: number, height: number): DOMRect {
  return {
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function appendElement(tag = "mark") {
  const element = document.createElement(tag);
  const scrollIntoView = vi.fn();
  element.scrollIntoView = scrollIntoView;
  document.body.append(element);
  return { element, scrollIntoView };
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("highlight scrolling", () => {
  test("leaves a word that is already visible where it is", () => {
    const { element, scrollIntoView } = appendElement();
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(100, 40, 80, 20));

    scrollElementIntoViewIfNeeded(element);

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("brings an offscreen word into view with the nearest alignment", () => {
    const { element, scrollIntoView } = appendElement();
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(700, 40, 80, 20));

    scrollElementIntoViewIfNeeded(element);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("scrolls when a scrolling ancestor clips the word", () => {
    const parent = document.createElement("div");
    parent.style.overflow = "auto";
    vi.spyOn(parent, "getBoundingClientRect").mockReturnValue(rect(0, 0, 300, 80));
    const element = document.createElement("mark");
    const scrollIntoView = vi.fn();
    element.scrollIntoView = scrollIntoView;
    parent.append(element);
    document.body.append(parent);
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(100, 10, 40, 20));

    scrollElementIntoViewIfNeeded(element);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  test("does not scroll for a visible markdown range", () => {
    const { element, scrollIntoView } = appendElement("p");
    const text = document.createTextNode("Hello world");
    element.append(text);
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 11);
    range.getClientRects = () => [rect(100, 40, 60, 20)] as unknown as DOMRectList;

    scrollRangeIntoViewIfNeeded(range);

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("scrolls for an offscreen markdown range", () => {
    const { element, scrollIntoView } = appendElement("p");
    const text = document.createTextNode("Hello world");
    element.append(text);
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 11);
    range.getClientRects = () => [rect(700, 40, 60, 20)] as unknown as DOMRectList;

    scrollRangeIntoViewIfNeeded(range);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("scrolls a range clipped by an inner scrolling panel even when it is inside the viewport", () => {
    const panel = document.createElement("div");
    panel.style.overflow = "auto";
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(rect(0, 0, 300, 80));
    const block = document.createElement("p");
    const scrollIntoView = vi.fn();
    block.scrollIntoView = scrollIntoView;
    panel.append(block);
    document.body.append(panel);
    const text = document.createTextNode("Hello world");
    block.append(text);
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 11);
    range.getClientRects = () => [rect(100, 40, 60, 20)] as unknown as DOMRectList;

    scrollRangeIntoViewIfNeeded(range);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("falls back to the anchor element when a range has no layout rects", () => {
    const { element, scrollIntoView } = appendElement("p");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(100, 40, 200, 20));
    const text = document.createTextNode("Hello world");
    element.append(text);
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 11);
    range.getClientRects = () => [] as unknown as DOMRectList;

    scrollRangeIntoViewIfNeeded(range);
    expect(scrollIntoView).not.toHaveBeenCalled();

    vi.mocked(element.getBoundingClientRect).mockReturnValue(rect(700, 40, 200, 20));
    scrollRangeIntoViewIfNeeded(range);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
