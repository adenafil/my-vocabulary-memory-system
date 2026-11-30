import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { READING_SCALE_VALUES, setReadingScale, useReadingScale } from "./reading-scale";

function Probe() {
  const { scale } = useReadingScale();
  return <span>{scale}</span>;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.style.removeProperty("--reading-size");
  delete document.documentElement.dataset.readingScale;
  act(() => setReadingScale("standard"));
});

describe("reading scale", () => {
  test("starts at the standard measure", () => {
    render(<Probe />);
    expect(screen.getByText("standard")).toBeInTheDocument();
  });

  test("switches the reading measure and keeps the choice on this device", async () => {
    render(<Probe />);
    act(() => setReadingScale("large"));

    expect(screen.getByText("large")).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.style.getPropertyValue("--reading-size")).toBe(READING_SCALE_VALUES.large));
    expect(document.documentElement.dataset.readingScale).toBe("large");
    expect(window.localStorage.getItem("wordkeep-reading-scale")).toBe("large");
  });

  test("restores a stored choice", async () => {
    window.localStorage.setItem("wordkeep-reading-scale", "small");
    render(<Probe />);

    expect(screen.getByText("small")).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.style.getPropertyValue("--reading-size")).toBe(READING_SCALE_VALUES.small));
  });
});
