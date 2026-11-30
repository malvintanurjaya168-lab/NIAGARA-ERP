// Dev helper: dumps PDF text items with positions (top-down y).
// Usage: npx tsx scripts/dump-pdf.ts <file.pdf> [page]
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFileSync } from "fs";

interface DumpItem {
  str?: unknown;
  transform?: unknown;
}

const file = process.argv[2];
const p = Number(process.argv[3] ?? 1);
const doc = await getDocument({
  data: new Uint8Array(readFileSync(file)),
  useSystemFonts: true,
}).promise;
const page = await doc.getPage(p);
const vp = page.getViewport({ scale: 1 });
const tc = await page.getTextContent();
const rows = (tc.items as DumpItem[])
  .filter((i) => typeof i.str === "string" && i.str.trim().length > 0)
  .map((i) => {
    const t = i.transform as number[];
    return { s: i.str as string, x: t[4], y: vp.height - t[5] };
  })
  .sort((a, b) => b.y - a.y || a.x - b.x);
for (const r of rows) {
  console.log(
    String(r.y.toFixed(0)).padStart(4),
    String(r.x.toFixed(0)).padStart(4),
    r.s,
  );
}
