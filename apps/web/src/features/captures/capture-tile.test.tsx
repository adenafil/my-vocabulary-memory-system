import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CaptureTile } from "./capture-tile";
import type { TextCapture } from "@/types/api";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const baseCapture = {
  id: "cap-1",
  status: "inbox" as const,
  originalFilename: null,
  subtitleStartMs: null,
  subtitleEndMs: null,
  contextText: null,
  contextSource: null,
  ocrStatus: "not_applicable" as const,
  ocrText: null,
  ocrConfidence: null,
  ocrWeakWords: null,
  translation: null,
  personalNote: null,
  sourceType: "article",
  sourceTitle: "Football news",
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  uploadedAt: "2026-09-19T12:00:00.000Z",
  curatedAt: null,
  updatedAt: "2026-09-19T12:00:00.000Z",
  imageUrl: null,
  captureSessionId: null,
  sessionName: null,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
};

const textCapture: TextCapture = {
  ...baseCapture,
  kind: "text",
  textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza",
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
};

describe("capture tile", () => {
  test("renders an editorial text panel instead of an image", () => {
    render(<CaptureTile capture={textCapture} selecting selected={false} onToggle={() => {}} />);
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.getAllByText(/Brobbey hat-trick/).length).toBeGreaterThan(0);
    expect(document.querySelector("img")).toBeNull();
  });

  test("prefers an explicit context over the passage for the title", () => {
    render(<CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected={false} onToggle={() => {}} />);
    expect(screen.getByText("Title context")).toBeInTheDocument();
  });
});
