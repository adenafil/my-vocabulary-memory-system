import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { setMobileArticlePattern, useMobileArticlePattern } from "./mobile-article-pattern";

function Probe() {
  const pattern = useMobileArticlePattern();
  return <span>{pattern}</span>;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  act(() => setMobileArticlePattern("toolbar"));
});

describe("mobile article pattern", () => {
  test("starts on the story toolbar", () => {
    render(<Probe />);
    expect(screen.getByText("toolbar")).toBeInTheDocument();
  });

  test("switches to bottom tabs without a reload", () => {
    render(<Probe />);
    act(() => setMobileArticlePattern("tabs"));
    expect(screen.getByText("tabs")).toBeInTheDocument();
  });

  test("keeps the reader's choice on this device", () => {
    window.localStorage.setItem("wordkeep-mobile-article-tools", "tabs");
    render(<Probe />);
    expect(screen.getByText("tabs")).toBeInTheDocument();
  });
});
