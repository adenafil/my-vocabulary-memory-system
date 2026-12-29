import { describe, expect, test } from "vitest";
import { createZip } from "./zip";

const decoder = new TextDecoder();

describe("createZip", () => {
  test("writes stored entries with a valid local header and CRC", () => {
    const bytes = createZip([{ name: "hello.txt", data: "hello" }]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true)).toBe(0x0800);
    expect(view.getUint16(8, true)).toBe(0);
    expect(view.getUint32(14, true)).toBe(0x3610a686);
    expect(view.getUint32(18, true)).toBe(5);
    const nameLength = view.getUint16(26, true);
    expect(decoder.decode(bytes.slice(30, 30 + nameLength))).toBe("hello.txt");
    const dataStart = 30 + nameLength;
    expect(decoder.decode(bytes.slice(dataStart, dataStart + 5))).toBe("hello");

    const endOffset = bytes.byteLength - 22;
    expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(endOffset + 10, true)).toBe(1);
    expect(view.getUint32(endOffset + 16, true)).toBe(30 + nameLength + 5);
  });

  test("stores multiple UTF-8 entries and binary data", () => {
    const bytes = createZip([
      { name: "film.track2.eng.srt", data: "Halo dunia\n" },
      { name: "film.track3.ara.srt", data: new Uint8Array([0, 1, 2, 255]) },
    ]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const endOffset = bytes.byteLength - 22;

    expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(endOffset + 8, true)).toBe(2);
    expect(view.getUint16(endOffset + 10, true)).toBe(2);
    expect(decoder.decode(bytes)).toContain("film.track2.eng.srt");
    expect(decoder.decode(bytes)).toContain("film.track3.ara.srt");
  });

  test("produces a valid empty archive", () => {
    const bytes = createZip([]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    expect(bytes.byteLength).toBe(22);
    expect(view.getUint32(0, true)).toBe(0x06054b50);
    expect(view.getUint16(10, true)).toBe(0);
  });
});
