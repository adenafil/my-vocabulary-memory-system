import { expect, test } from "bun:test";
import { captureMergeSnapshots, captures, type CaptureMergeSnapshotData, type PdfTextSpan } from "../../src/db/schema";

test("jsonb columns pass objects and arrays to the driver untouched", () => {
  const spans: PdfTextSpan[] = [
    { x: 0.1, y: 0.2, width: 0.3, height: 0.05, text: "Hello" },
  ];
  // Bun SQL encodes JS values itself; stringifying here would make
  // PostgreSQL store a JSON string, which the pdf_page check rejects.
  expect(captures.pdfTextSpans.mapToDriverValue(spans)).toBe(spans);
  expect(captures.pdfTextSpans.mapFromDriverValue(JSON.stringify(spans))).toEqual(spans);

  const snapshot = {
    target: { id: "capture-1" },
    sources: [],
  } as unknown as CaptureMergeSnapshotData;
  expect(captureMergeSnapshots.data.mapToDriverValue(snapshot)).toBe(snapshot);
  expect(captureMergeSnapshots.data.mapFromDriverValue(JSON.stringify(snapshot))).toEqual(snapshot);
});
