import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("stores PDF spans and merge snapshots as real jsonb structures", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });

  try {
    await runMigrations(db);
    await client`truncate table captures cascade`;

    const captureId = crypto.randomUUID();
    const legacyCaptureId = crypto.randomUUID();
    const spans = [
      { x: 0.1, y: 0.2, width: 0.3, height: 0.05, text: "Hello" },
    ];

    await db.insert(schema.captures).values([
      {
        id: captureId,
        objectKey: "captures/2026/12/pdf-jsonb-test/display.webp",
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 100,
        pdfPageNumber: 1,
        pdfPageCount: 1,
        pdfDocumentName: "Annual Report",
        pdfPageText: "Hello",
        pdfTextSpans: spans,
      },
      {
        id: legacyCaptureId,
        objectKey: "captures/2026/12/pdf-jsonb-legacy-test/display.webp",
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 100,
      },
    ]);

    const [spanRow] = await client`
      select jsonb_typeof(pdf_text_spans) as span_type
      from captures
      where id = ${captureId}
    `;
    expect(spanRow?.span_type).toBe("array");

    const [storedCapture] = await db
      .select({ pdfTextSpans: schema.captures.pdfTextSpans })
      .from(schema.captures)
      .where(eq(schema.captures.id, captureId));
    expect(storedCapture?.pdfTextSpans).toEqual(spans);

    const snapshot = {
      target: { id: captureId },
      sources: [],
    } as unknown as schema.CaptureMergeSnapshotData;
    await db.insert(schema.captureMergeSnapshots).values({
      id: crypto.randomUUID(),
      captureId,
      data: snapshot,
    });
    const [snapshotRow] = await client`
      select jsonb_typeof(data) as data_type
      from capture_merge_snapshots
      where capture_id = ${captureId}
    `;
    expect(snapshotRow?.data_type).toBe("object");

    // Rows written before the jsonb fix hold a JSON string; reads must
    // still hand the parsed object back to the application.
    const legacySnapshot = {
      target: { id: legacyCaptureId },
      sources: [],
    } as unknown as schema.CaptureMergeSnapshotData;
    await client`
      insert into capture_merge_snapshots (id, capture_id, data)
      values (${crypto.randomUUID()}, ${legacyCaptureId}, ${JSON.stringify(legacySnapshot)}::jsonb)
    `;
    const [legacyStored] = await db
      .select({ data: schema.captureMergeSnapshots.data })
      .from(schema.captureMergeSnapshots)
      .where(eq(schema.captureMergeSnapshots.captureId, legacyCaptureId));
    expect(legacyStored?.data).toEqual(legacySnapshot);
  } finally {
    await client`truncate table captures cascade`.catch(() => undefined);
    await client.close();
  }
});
