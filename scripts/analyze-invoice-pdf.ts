// Step 13.1R helper: extracts text items with positions from fixture PDFs via
// pdfjs-dist and reports layout anomalies (out-of-bounds, overlaps, missing
// required strings). Read-only analysis — no production data involved.
// Usage: npx tsx scripts/analyze-invoice-pdf.ts <file.pdf> [more.pdf ...]
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40; // allow 2pt slack vs the 42pt layout margin

interface Word {
  str: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  page: number;
  /** Rotated text (the diagonal status watermark). */
  rotated: boolean;
}

const REQUIRED: Record<string, string[]> = {
  "01-one-page-vat": [
    "INVOICE",
    "INV-202611-0001",
    "PT NIAGARA DISTRIBUSI",
    "Toko Sinar Abadi",
    "TRX-20261115-0001",
    "Beras Premium Pandan Wangi 5kg",
    "JUMLAH",
    "PPN",
    "TOTAL",
    "LUNAS",
    "bukan Faktur Pajak",
    "Halaman 1 / 1",
  ],
  "02-multi-page-80": [
    "INVOICE",
    "Produk Uji Nomor 79",
    "Halaman 1 / ",
    "Halaman ",
  ],
  "03-long-names": ["INVOICE", "Koperasi", "PT DISTRIBUSI"],
  "04-non-vat-walkin": ["Pelanggan Umum", "TOTAL"],
  "05-voided": ["DIBATALKAN", "Salah input item oleh kasir", "v2"],
  "06-voided-multi-page": ["DIBATALKAN", "Halaman "],
};

async function analyze(path: string) {
  const data = new Uint8Array(readFileSync(path));
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  const words: Word[] = [];
  const pageCount = doc.numPages;

  for (let p = 1; p <= pageCount; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const item of tc.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const tx = item.transform as number[];
      // Rotated glyphs (watermark) have non-zero b/c transform terms; their
      // axis-aligned bbox is meaningless, so they are tracked separately.
      const rotated = Math.abs(tx[1]) > 0.01 || Math.abs(tx[2]) > 0.01;
      const x0 = tx[4];
      const yBottom = tx[5];
      // pdfjs y is bottom-up; convert to top-down for readability
      const y0 = vp.height - yBottom - (item.height ?? 10);
      const w = item.width ?? 0;
      const h = item.height ?? 10;
      words.push({
        str: item.str,
        x0,
        y0,
        x1: x0 + w,
        y1: y0 + h,
        page: p,
        rotated,
      });
    }
  }

  const base = path.split(/[\\/]/).pop()!.replace(/\.pdf$/, "");
  console.log(`\n=== ${base} — ${pageCount} page(s), ${words.length} text items ===`);

  // 1. Out-of-bounds check (rotated watermark excluded — it intentionally
  //    spans the page diagonally)
  const oob = words.filter(
    (w) =>
      !w.rotated &&
      (w.x0 < MARGIN - 2 || w.x1 > PAGE_W - MARGIN + 2 || w.y0 < -2 || w.y1 > PAGE_H + 2),
  );
  if (oob.length) {
    console.log(`  OUT-OF-BOUNDS (${oob.length}):`);
    for (const w of oob.slice(0, 8)) {
      console.log(`    p${w.page} "${w.str.slice(0, 40)}" x[${w.x0.toFixed(0)},${w.x1.toFixed(0)}] y[${w.y0.toFixed(0)},${w.y1.toFixed(0)}]`);
    }
  } else {
    console.log("  bounds: OK (all text inside margins)");
  }

  // 2. Overlap check: same page, vertical overlap > 40% of the smaller height,
  //    horizontal overlap > 2pt. Header/footer zones included — real overlaps
  //    only; adjacent table cells share baselines but not x-ranges.
  const overlaps: string[] = [];
  const byPage = new Map<number, Word[]>();
  for (const w of words) {
    const arr = byPage.get(w.page) ?? [];
    arr.push(w);
    byPage.set(w.page, arr);
  }
  for (const [page, ws] of byPage) {
    const flat = ws.filter((w) => !w.rotated);
    for (let i = 0; i < flat.length; i++) {
      for (let j = i + 1; j < flat.length; j++) {
        const a = flat[i];
        const b = flat[j];
        const yOverlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        const minH = Math.min(a.y1 - a.y0, b.y1 - b.y0);
        const xOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        if (yOverlap > minH * 0.4 && xOverlap > 2) {
          overlaps.push(
            `p${page} "${a.str.slice(0, 25)}" x "${b.str.slice(0, 25)}"`,
          );
        }
      }
    }
  }
  if (overlaps.length) {
    console.log(`  OVERLAPS (${overlaps.length}):`);
    for (const o of overlaps.slice(0, 15)) console.log(`    ${o}`);
  } else {
    console.log("  overlaps: none detected");
  }

  // 3. Required content
  const allText = words.map((w) => w.str).join(" ");
  const required = REQUIRED[base] ?? [];
  const missing = required.filter((r) => !allText.includes(r));
  if (missing.length) {
    console.log(`  MISSING: ${missing.join(", ")}`);
  } else {
    console.log(`  required content: OK (${required.length} checks)`);
  }

  // 4. Multi-page: running header + page numbers on every page
  if (pageCount > 1) {
    const headers = words.filter((w) => w.str.includes("Invoice INV-202611-0001"));
    const pageMarkers = words.filter((w) => w.str.startsWith("Halaman"));
    console.log(
      `  multipage: ${headers.length} running headers, ${pageMarkers.length} page markers (expect ${pageCount} each)`,
    );
  }

  // 4b. Watermark coverage: exactly one rotated LUNAS/DIBATALKAN per page.
  const watermarkPages = new Map<number, number>();
  for (const w of words) {
    if (w.rotated && /^(LUNAS|DIBATALKAN)$/.test(w.str.trim())) {
      watermarkPages.set(w.page, (watermarkPages.get(w.page) ?? 0) + 1);
    }
  }
  const wmMissing = [...Array(pageCount).keys()]
    .map((i) => i + 1)
    .filter((p) => !watermarkPages.has(p));
  const wmLabels = [...new Set(words.filter((w) => w.rotated).map((w) => w.str.trim()))];
  if (wmMissing.length || wmLabels.length !== 1) {
    console.log(
      `  WATERMARK: MISSING on pages [${wmMissing}] labels=[${wmLabels}]`,
    );
  } else {
    console.log(`  watermark: OK — "${wmLabels[0]}" on all ${pageCount} page(s)`);
  }

  // 5. Column sanity on first data row of page 1: numeric right edges
  const nums = words.filter(
    (w) => w.page === 1 && /Rp|\d{1,3}(\.\d{3})+/.test(w.str) && w.y0 > 250 && w.y0 < 700,
  );
  if (nums.length) {
    const maxRight = Math.max(...nums.map((w) => w.x1));
    console.log(`  amounts: max right edge ${maxRight.toFixed(1)} (limit ${PAGE_W - MARGIN})`);
  }
}

for (const f of process.argv.slice(2)) {
  await analyze(f);
}
