import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { formatDateTime, formatIDR, formatQuantity } from "@/lib/format";
import { PAYMENT_LABELS } from "@/lib/constants";
import type { InvoiceSnapshot } from "./snapshot";
import { INVOICE_GENERATOR_VERSION } from "./snapshot";

// ---------------------------------------------------------------------------
// A4 commercial invoice renderer (pdf-lib, server-side only).
// Standard Helvetica fonts only — all strings are sanitized to WinAnsi-safe
// characters before drawing. Multi-page with repeated table headers.
//
// Determinism: CreationDate/ModDate are pinned to snapshot.issuedAt so a
// document regenerated from its stored snapshot reproduces byte-identical
// output — required for pdfSha256-based integrity verification.
// ---------------------------------------------------------------------------

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 42;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT_EDGE = PAGE_W - MARGIN;

const COLOR_TEXT = rgb(0.12, 0.12, 0.12);
const COLOR_MUTED = rgb(0.42, 0.42, 0.42);
const COLOR_LINE = rgb(0.82, 0.82, 0.82);
const COLOR_HEADER_BG = rgb(0.95, 0.95, 0.95);
const COLOR_ACCENT = rgb(0.05, 0.25, 0.55);
const COLOR_VOID = rgb(0.75, 0.1, 0.15);

/** Normalize typographic chars, then degrade remaining non-WinAnsi glyphs. */
function safe(text: string): string {
  return text
    .replace(/…/g, "...")
    .replace(/[—–]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function money(value: string | null | undefined): string {
  if (value === null || value === undefined) return "-";
  return formatIDR(value);
}

function qty(value: string): string {
  return formatQuantity(value);
}

function rate(value: string | null): string {
  if (!value) return "-";
  const n = Number(value);
  return Number.isFinite(n) ? `${(n * 100).toFixed(2).replace(/\.?0+$/, "")}%` : value;
}

const DPP_LABELS: Record<string, string> = {
  DPP_NILAI_LAIN: "DPP Nilai Lain",
  DPP: "DPP",
};

interface Ctx {
  page: PDFPage;
  y: number;
}

interface Fonts {
  reg: PDFFont;
  bold: PDFFont;
}

function fontFor(fonts: Fonts, bold?: boolean): PDFFont {
  return bold ? fonts.bold : fonts.reg;
}

/**
 * Draws right-aligned text that shrinks to fit `maxWidth`. `candidates` are
 * tried in order at each descending size, so a shorter representation at full
 * size beats a longer one shrunk. Pathological overflow ellipsizes at 5.5pt —
 * only reachable for absurd amounts; digits are never silently altered at
 * readable sizes because money() strings are never truncated above that floor.
 */
function fitRight(
  ctx: Ctx,
  fonts: Fonts,
  candidates: string | string[],
  rightX: number,
  maxWidth: number,
  opts: { size?: number; bold?: boolean; color?: typeof COLOR_TEXT } = {},
) {
  const base = opts.size ?? 8;
  const font = fontFor(fonts, opts.bold);
  const list = (Array.isArray(candidates) ? candidates : [candidates]).map(String);
  for (let size = base; size >= 5.5; size -= 0.5) {
    for (const cand of list) {
      const s = safe(cand);
      const w = font.widthOfTextAtSize(s, size);
      if (w <= maxWidth) {
        ctx.page.drawText(s, {
          x: rightX - w,
          y: ctx.y,
          size,
          font,
          color: opts.color ?? COLOR_TEXT,
        });
        return;
      }
    }
  }
  const fallback = ellipsize(font, list[0], maxWidth, 5.5);
  const w = font.widthOfTextAtSize(fallback, 5.5);
  ctx.page.drawText(fallback, {
    x: rightX - w,
    y: ctx.y,
    size: 5.5,
    font,
    color: opts.color ?? COLOR_TEXT,
  });
}

function ellipsize(font: PDFFont, text: string, maxWidth: number, size: number): string {
  const s = safe(text);
  if (font.widthOfTextAtSize(s, size) <= maxWidth) return s;
  let t = s;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > maxWidth) {
    t = t.slice(0, -1);
  }
  return `${t}...`;
}

/** Left-aligned text truncated with an ellipsis to maxWidth. */
function fitLeft(
  ctx: Ctx,
  fonts: Fonts,
  text: string,
  x: number,
  maxWidth: number,
  opts: { size?: number; bold?: boolean; color?: typeof COLOR_TEXT } = {},
) {
  const size = opts.size ?? 9;
  const font = fontFor(fonts, opts.bold);
  const s = ellipsize(font, text, maxWidth, size);
  ctx.page.drawText(s, {
    x,
    y: ctx.y,
    size,
    font,
    color: opts.color ?? COLOR_TEXT,
  });
}

function wrapText(
  font: PDFFont,
  text: string,
  size: number,
  maxWidth: number,
  maxLines = 3,
): string[] {
  // Hard-split words wider than the column so unbroken strings (long SKUs,
  // URLs, concatenated names) wrap instead of overflowing the table.
  const words = safe(text)
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => {
      if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
      const chunks: string[] = [];
      let rest = word;
      while (rest && font.widthOfTextAtSize(rest, size) > maxWidth) {
        let cut = rest.length;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) {
          cut -= 1;
        }
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      if (rest) chunks.push(rest);
      return chunks;
    });
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  const truncated = lines.length === maxLines && words.join(" ") !== lines.join(" ");
  if (truncated) {
    lines[maxLines - 1] = ellipsize(font, lines[maxLines - 1], maxWidth, size);
  }
  return lines.length ? lines : [""];
}

// Column geometry. Right edges are strictly increasing and every numeric cell
// is drawn through fitRight with maxWidth = gap to the previous right edge, so
// adjacent columns can never overlap regardless of amount magnitude.
const COL = {
  no: MARGIN, // 42
  sku: MARGIN + 22, // 64
  name: MARGIN + 88, // 130
  unit: MARGIN + 270, // 312
};
const SKU_MAX_W = COL.name - COL.sku - 8; // 60
const UNIT_MAX_W = 44;
const NAME_W = COL.unit - COL.name - 8; // 174
const QTY_LEFT_BOUND = COL.unit + UNIT_MAX_W + 6; // 362 — nothing numeric may start left of this
const COL_RIGHT = {
  qty: MARGIN + 378, // 420
  price: MARGIN + 438, // 480
  jumlah: RIGHT_EDGE, // 553.28
};
const NUM_MAX_W = {
  qty: COL_RIGHT.qty - QTY_LEFT_BOUND - 4,
  price: COL_RIGHT.price - COL_RIGHT.qty - 6,
  jumlah: COL_RIGHT.jumlah - COL_RIGHT.price - 6,
};
const TABLE_BOTTOM = 120;

function drawTableHeader(ctx: Ctx, fonts: Fonts) {
  const h = 16;
  ctx.page.drawRectangle({
    x: MARGIN,
    y: ctx.y - h + 4,
    width: CONTENT_W,
    height: h,
    color: COLOR_HEADER_BG,
  });
  ctx.y -= 2;
  const left: [string, number, number][] = [
    ["NO", COL.no, SKU_MAX_W + 20],
    ["SKU", COL.sku, SKU_MAX_W],
    ["URAIAN", COL.name, NAME_W],
    ["SAT", COL.unit, UNIT_MAX_W],
  ];
  for (const [label, x, maxW] of left) {
    fitLeft(ctx, fonts, label, x, maxW, { size: 7, bold: true, color: COLOR_MUTED });
  }
  const right: [string, number, number][] = [
    ["QTY", COL_RIGHT.qty, NUM_MAX_W.qty],
    ["HARGA", COL_RIGHT.price, NUM_MAX_W.price],
    ["JUMLAH", COL_RIGHT.jumlah, NUM_MAX_W.jumlah],
  ];
  for (const [label, rightX, maxW] of right) {
    fitRight(ctx, fonts, label, rightX, maxW, { size: 7, bold: true, color: COLOR_MUTED });
  }
  ctx.y -= h - 4;
  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: RIGHT_EDGE, y: ctx.y },
    thickness: 0.7,
    color: COLOR_LINE,
  });
  ctx.y -= 4;
}

/**
 * Diagonal status watermark drawn into the page content BEFORE all invoice
 * content, so it sits behind text/tables and stays printable. The label comes
 * exclusively from the immutable version's statusSnapshot — never from
 * client input. Only LUNAS / DIBATALKAN exist in the sales model.
 */
function drawWatermark(page: PDFPage, fonts: Fonts, snapshot: InvoiceSnapshot) {
  const label = snapshot.status === "VOIDED" ? "DIBATALKAN" : "LUNAS";
  const size = label === "DIBATALKAN" ? 58 : 72;
  const font = fonts.bold;
  const angle = degrees(-30); // descends left-to-right
  const rad = (-30 * Math.PI) / 180;
  const w = font.widthOfTextAtSize(safe(label), size);
  const cx = PAGE_W / 2;
  const cy = PAGE_H / 2;
  // Origin = point on the baseline such that the text midpoint lands on the
  // page centre after rotation about that origin.
  const x = cx - (w / 2) * Math.cos(rad);
  const y = cy - (w / 2) * Math.sin(rad) - size * 0.18;
  page.drawText(safe(label), {
    x,
    y,
    size,
    font,
    color: rgb(0.55, 0.55, 0.55),
    opacity: 0.1,
    rotate: angle,
  });
}

export async function renderInvoicePdf(snapshot: InvoiceSnapshot): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Pin document dates to the invoice issue timestamp so regeneration from
  // the stored snapshot is byte-deterministic (pdfSha256 verification).
  const issuedDate = new Date(snapshot.issuedAt);
  doc.setCreationDate(issuedDate);
  doc.setModificationDate(issuedDate);
  doc.setTitle(`Invoice ${snapshot.invoiceNumber}`);
  doc.setAuthor(snapshot.company.name);
  doc.setSubject("Invoice komersial — bukan Faktur Pajak");

  const fonts: Fonts = {
    reg: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };

  let page = doc.addPage([PAGE_W, PAGE_H]);
  drawWatermark(page, fonts, snapshot);
  const ctx: Ctx = { page, y: PAGE_H - MARGIN };

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    drawWatermark(page, fonts, snapshot);
    ctx.page = page;
    ctx.y = PAGE_H - MARGIN;
    drawRunningHeader(ctx, fonts, snapshot);
    drawTableHeader(ctx, fonts);
  };

  // ---------------- Header (first page) ----------------
  // Company name is capped so it can never collide with the INVOICE title.
  fitLeft(ctx, fonts, snapshot.company.name.toUpperCase(), MARGIN, RIGHT_EDGE - 100 - MARGIN, {
    size: 15,
    bold: true,
    color: COLOR_ACCENT,
  });
  ctx.y -= 12;
  const companyLines = [
    snapshot.company.address,
    [snapshot.company.phone, snapshot.company.email].filter(Boolean).join("  ·  ") || null,
    snapshot.company.npwp ? `NPWP: ${snapshot.company.npwp}` : null,
  ].filter((line): line is string => Boolean(line));
  for (const line of companyLines) {
    fitLeft(ctx, fonts, line, MARGIN, CONTENT_W - 90, { size: 8, color: COLOR_MUTED });
    ctx.y -= 10;
  }

  // Right-aligned invoice identity.
  const rightX = RIGHT_EDGE;
  const titleY = PAGE_H - MARGIN - 4;
  {
    const title = "INVOICE";
    const w = fonts.bold.widthOfTextAtSize(title, 22);
    page.drawText(title, { x: rightX - w, y: titleY, size: 22, font: fonts.bold, color: COLOR_ACCENT });
    ctx.y = Math.min(ctx.y, titleY - 26);
  }
  const metaLines = [
    `No. Invoice : ${snapshot.invoiceNumber}`,
    `Terbit      : ${formatDateTime(snapshot.issuedAt)}`,
    `Versi       : v${snapshot.version}`,
    `No. Transaksi: ${snapshot.transactionNumber}`,
    `Tgl. Transaksi: ${formatDateTime(snapshot.soldAt)}`,
  ];
  for (const line of metaLines) {
    fitRight(ctx, fonts, line, rightX, 230, { size: 8.5 });
    ctx.y -= 11;
  }
  const statusLabel =
    snapshot.status === "VOIDED" ? "DIBATALKAN" : "LUNAS";
  const statusColor = snapshot.status === "VOIDED" ? COLOR_VOID : rgb(0.05, 0.45, 0.2);
  fitRight(ctx, fonts, `Status: ${statusLabel}`, rightX, 230, {
    size: 9,
    bold: true,
    color: statusColor,
  });
  ctx.y -= 6;

  // ---------------- Bill-to + payment ----------------
  ctx.y -= 6;
  page.drawRectangle({
    x: MARGIN,
    y: ctx.y - 64,
    width: CONTENT_W,
    height: 70,
    borderColor: COLOR_LINE,
    borderWidth: 0.7,
  });
  const boxTop = ctx.y - 8;
  drawText(ctx, fonts, "Kepada", MARGIN + 8, { size: 7, bold: true, color: COLOR_MUTED });
  // Customer block occupies the left ~60% of the box; payment lines stay
  // right-aligned and can never be overlapped because customer text is
  // width-capped well clear of the payment zone.
  const CUSTOMER_MAX_W = 300;
  const billY = boxTop - 12;
  const customerName = snapshot.customer?.name ?? "Pelanggan Umum";
  const nameLines = wrapText(fonts.bold, customerName, 10, CUSTOMER_MAX_W, 2);
  nameLines.forEach((line, i) => {
    page.drawText(safe(line), {
      x: MARGIN + 8,
      y: billY - i * 12,
      size: 10,
      font: fonts.bold,
      color: COLOR_TEXT,
    });
  });
  let cy = billY - nameLines.length * 12 - 2;
  const custDetails: string[] = [];
  if (snapshot.customer?.address) {
    custDetails.push(...wrapText(fonts.reg, snapshot.customer.address, 8, CUSTOMER_MAX_W, 2));
  }
  if (snapshot.customer?.npwp) custDetails.push(`NPWP: ${snapshot.customer.npwp}`);
  for (const line of custDetails.slice(0, 3)) {
    page.drawText(safe(ellipsize(fonts.reg, line, CUSTOMER_MAX_W, 8)), {
      x: MARGIN + 8,
      y: cy,
      size: 8,
      font: fonts.reg,
      color: COLOR_MUTED,
    });
    cy -= 10;
  }

  const payY = boxTop - 12;
  const payLines = [
    `Metode      : ${PAYMENT_LABELS[snapshot.paymentMethod as keyof typeof PAYMENT_LABELS] ?? snapshot.paymentMethod}`,
    `Status      : ${statusLabel}`,
  ];
  let py = payY;
  for (const line of payLines) {
    const w = fonts.reg.widthOfTextAtSize(safe(line), 8);
    page.drawText(safe(line), { x: rightX - 8 - w, y: py, size: 8, font: fonts.reg, color: COLOR_TEXT });
    py -= 10;
  }
  ctx.y = ctx.y - 70 - 14;

  // ---------------- Items table ----------------
  drawTableHeader(ctx, fonts);

  for (const item of snapshot.items) {
    const nameLines = wrapText(fonts.reg, item.name, 8, NAME_W, 3);
    const vatText = item.vatAmount
      ? [
          `PPN ${rate(item.vatRate)}: ${money(item.vatAmount)}`,
          item.dppMethod ? `(${DPP_LABELS[item.dppMethod] ?? item.dppMethod})` : null,
        ]
          .filter(Boolean)
          .join(" ")
      : null;
    const rowH = Math.max(15, nameLines.length * 9 + 6) + (vatText ? 11 : 0);
    if (ctx.y - rowH < TABLE_BOTTOM) {
      newPage();
    }
    const top = ctx.y;
    const baseline = top - 10;
    ctx.y = baseline;

    drawText(ctx, fonts, String(item.no), COL.no, { size: 8 });
    fitLeft(ctx, fonts, item.sku, COL.sku, SKU_MAX_W, { size: 8, color: COLOR_MUTED });
    // name (wrapped)
    nameLines.forEach((line, i) => {
      page.drawText(safe(line), {
        x: COL.name,
        y: top - 9 - i * 9,
        size: 8,
        font: fonts.reg,
        color: COLOR_TEXT,
      });
    });
    fitLeft(ctx, fonts, item.unit, COL.unit, UNIT_MAX_W, { size: 8, color: COLOR_MUTED });
    const qtyFull =
      Number(item.conversionFactor) !== 1
        ? `${qty(item.quantity)} ${item.unit} (= ${qty(item.baseQuantity)})`
        : `${qty(item.quantity)} ${item.unit}`;
    const qtyShort = `${qty(item.quantity)} ${item.unit}`;
    fitRight(ctx, fonts, [qtyFull, qtyShort], COL_RIGHT.qty, NUM_MAX_W.qty, { size: 8 });
    fitRight(ctx, fonts, money(item.unitPrice), COL_RIGHT.price, NUM_MAX_W.price, { size: 8 });
    fitRight(ctx, fonts, money(item.subtotal), COL_RIGHT.jumlah, NUM_MAX_W.jumlah, { size: 8 });

    if (vatText) {
      // VAT detail as a muted sub-line inside the row — never a competing
      // numeric column, so it cannot overlap the amount columns.
      page.drawText(
        safe(ellipsize(fonts.reg, vatText, COL_RIGHT.jumlah - COL.name - 8, 7)),
        {
          x: COL.name + 4,
          y: top - 9 - nameLines.length * 9 - 2,
          size: 7,
          font: fonts.reg,
          color: COLOR_MUTED,
        },
      );
    }

    ctx.y = top - rowH;
    page.drawLine({
      start: { x: MARGIN, y: ctx.y },
      end: { x: RIGHT_EDGE, y: ctx.y },
      thickness: 0.4,
      color: COLOR_LINE,
    });
    ctx.y -= 5;
  }

  // ---------------- Totals ----------------
  ctx.y -= 8;
  const totalsX = RIGHT_EDGE - 190;
  const vatRates = [
    ...new Set(snapshot.items.map((i) => i.vatRate).filter((r): r is string => Boolean(r))),
  ];
  const vatLabel =
    vatRates.length === 1 ? `PPN ${rate(vatRates[0])}` : "PPN";
  const totalRows: [string, string, boolean?][] = [
    ["Subtotal", money(snapshot.totals.subtotal)],
    [vatLabel, money(snapshot.totals.vatTotal)],
    ["TOTAL", money(snapshot.totals.total), true],
  ];
  for (const [label, value, strong] of totalRows) {
    if (ctx.y - 16 < TABLE_BOTTOM) newPage();
    drawText(ctx, fonts, label, totalsX, { size: strong ? 10 : 8.5, bold: Boolean(strong) });
    rightText(ctx, fonts, value, RIGHT_EDGE, { size: strong ? 12 : 9, bold: Boolean(strong) });
    ctx.y -= strong ? 18 : 13;
  }
  ctx.y -= 4;
  drawText(ctx, fonts, `Metode Pembayaran: ${PAYMENT_LABELS[snapshot.paymentMethod as keyof typeof PAYMENT_LABELS] ?? snapshot.paymentMethod}`, totalsX, { size: 8, color: COLOR_MUTED });
  ctx.y -= 10;

  if (snapshot.status === "VOIDED") {
    const voidFont = fonts.bold;
    const voidText = `Transaksi ini DIBATALKAN${snapshot.voidedAt ? ` pada ${formatDateTime(snapshot.voidedAt)}` : ""}${snapshot.voidReason ? ` - ${snapshot.voidReason}` : ""}`;
    const vSize = 8;
    const vDisplay = ellipsize(voidFont, voidText, CONTENT_W, vSize);
    page.drawText(safe(vDisplay), {
      x: MARGIN,
      y: ctx.y,
      size: vSize,
      font: voidFont,
      color: COLOR_VOID,
    });
  }

  // ---------------- Footers ----------------
  const pages = doc.getPages();
  pages.forEach((p, index) => {
    const footerY = 30;
    const disclaimer =
      "Dokumen ini merupakan invoice komersial dan bukan Faktur Pajak.";
    p.drawText(safe(disclaimer), {
      x: MARGIN,
      y: footerY,
      size: 7,
      font: fonts.reg,
      color: COLOR_MUTED,
    });
    const gen = `${snapshot.invoiceNumber} v${snapshot.version} · ${INVOICE_GENERATOR_VERSION}`;
    const gw = fonts.reg.widthOfTextAtSize(safe(gen), 7);
    p.drawText(safe(gen), {
      x: RIGHT_EDGE - gw,
      y: footerY,
      size: 7,
      font: fonts.reg,
      color: COLOR_MUTED,
    });
    const pg = `Halaman ${index + 1} / ${pages.length}`;
    const pw = fonts.reg.widthOfTextAtSize(safe(pg), 7);
    p.drawText(safe(pg), {
      x: PAGE_W / 2 - pw / 2,
      y: 18,
      size: 7,
      font: fonts.reg,
      color: COLOR_MUTED,
    });
  });

  return doc.save();
}

function drawText(
  ctx: Ctx,
  fonts: Fonts,
  text: string,
  x: number,
  opts: { size?: number; bold?: boolean; color?: typeof COLOR_TEXT } = {},
) {
  ctx.page.drawText(safe(text), {
    x,
    y: ctx.y,
    size: opts.size ?? 9,
    font: fontFor(fonts, opts.bold),
    color: opts.color ?? COLOR_TEXT,
  });
}

function rightText(
  ctx: Ctx,
  fonts: Fonts,
  text: string,
  rightX: number,
  opts: { size?: number; bold?: boolean; color?: typeof COLOR_TEXT } = {},
) {
  const size = opts.size ?? 9;
  const font = fontFor(fonts, opts.bold);
  const w = font.widthOfTextAtSize(safe(text), size);
  ctx.page.drawText(safe(text), {
    x: rightX - w,
    y: ctx.y,
    size,
    font,
    color: opts.color ?? COLOR_TEXT,
  });
}

/** Compact running header repeated on continuation pages. */
function drawRunningHeader(
  ctx: Ctx,
  fonts: Fonts,
  snapshot: InvoiceSnapshot,
) {
  fitLeft(
    ctx,
    fonts,
    `${snapshot.company.name} - Invoice ${snapshot.invoiceNumber} (v${snapshot.version})`,
    MARGIN,
    CONTENT_W,
    { size: 9, bold: true, color: COLOR_ACCENT },
  );
  ctx.y -= 14;
  drawTableHeader(ctx, fonts);
}
