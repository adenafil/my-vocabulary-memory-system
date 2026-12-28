import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ImageZoomViewer } from "./image-zoom-viewer";

afterEach(() => {
  cleanup();
});

test("opens PDF pages at fit width and lets the reader switch fit modes", async () => {
  render(<ImageZoomViewer src="https://cdn.example/page.webp" alt="PDF page" defaultFit="width" onClose={vi.fn()} />);

  expect(screen.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Fit page" })).toHaveAttribute("aria-pressed", "false");

  await userEvent.click(screen.getByRole("button", { name: "Fit page" }));
  expect(screen.getByRole("button", { name: "Fit page" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "false");

  await userEvent.click(screen.getByRole("button", { name: "Fit width" }));
  expect(screen.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("100%")).toBeInTheDocument();
});

test("switching fit resets a zoomed page to 100%", async () => {
  render(<ImageZoomViewer src="https://cdn.example/page.webp" alt="PDF page" onClose={vi.fn()} />);

  await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByText("150%")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Fit width" }));
  expect(screen.getByText("100%")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "true");

  fireEvent.keyDown(window, { key: "PageDown" });
  expect(screen.getByText("100%")).toBeInTheDocument();
});
