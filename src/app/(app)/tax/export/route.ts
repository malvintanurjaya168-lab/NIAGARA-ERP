import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  csvEscape,
  getPpnRegister,
  getPphFinalHistory,
  getWithholdingRegister,
  getSettlements,
  getPayrollHistory,
} from "@/lib/queries/tax";

function csvResponse(lines: string[], filename: string) {
  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

function periodParam(url: URL): string | undefined {
  const value = url.searchParams.get("period") ?? "";
  return /^\d{4}-\d{2}$/.test(value) ? value : undefined;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  if (!can(user.role, "tax.view")) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const url = new URL(request.url);
  const report = url.searchParams.get("report") ?? "";
  const period = periodParam(url);
  const companyId = user.companyId;
  const stamp = new Date().toISOString().slice(0, 10);

  switch (report) {
    case "ppn": {
      const { outputLines, inputReceipts } = await getPpnRegister(companyId, period);
      const outVat = outputLines.reduce((s, l) => s + Number(l.vatAmount ?? 0), 0);
      const inVat = inputReceipts.reduce((s, r) => s + Number(r.inputVatAmount), 0);
      const lines = [
        ["Jenis", "Tanggal", "No. Referensi", "Keterangan", "DPP", "Tarif", "PPN"].map(csvEscape).join(","),
        ...outputLines.map((l) =>
          ["PPN Keluaran", l.sale.soldAt.toISOString().slice(0, 10), l.sale.transactionNumber, l.productNameSnapshot,
            Number(l.netAmount ?? 0).toFixed(2), l.vatRate ? (Number(l.vatRate) * 100).toFixed(2) : "", Number(l.vatAmount ?? 0).toFixed(2)]
            .map(csvEscape).join(","),
        ),
        ...inputReceipts.map((r) =>
          ["PPN Masukan", r.receivedAt.toISOString().slice(0, 10), r.taxInvoiceNumber ?? r.receiptNumber,
            `${r.receiptNumber} (${r.purchase.purchaseNumber})`, "", "", Number(r.inputVatAmount).toFixed(2)]
            .map(csvEscape).join(","),
        ),
        ["TOTAL", "", "", "", "", "", outVat.toFixed(2)].map(csvEscape).join(","),
        ["TOTAL MASUKAN", "", "", "", "", "", inVat.toFixed(2)].map(csvEscape).join(","),
        ["NETO", "", "", "", "", "", (outVat - inVat).toFixed(2)].map(csvEscape).join(","),
      ];
      return csvResponse(lines, `register-ppn-${period ?? "semua"}-${stamp}.csv`);
    }

    case "ppn-summary": {
      const { outputLines, inputReceipts } = await getPpnRegister(companyId, period);
      const byMonth = new Map<string, { out: number; input: number; recoverable: number }>();
      for (const l of outputLines) {
        const key = l.sale.soldAt.toISOString().slice(0, 7);
        const row = byMonth.get(key) ?? { out: 0, input: 0, recoverable: 0 };
        row.out += Number(l.vatAmount ?? 0);
        byMonth.set(key, row);
      }
      for (const r of inputReceipts) {
        const key = r.receivedAt.toISOString().slice(0, 7);
        const row = byMonth.get(key) ?? { out: 0, input: 0, recoverable: 0 };
        row.input += Number(r.inputVatAmount);
        if (r.vatRecoverable) row.recoverable += Number(r.inputVatAmount);
        byMonth.set(key, row);
      }
      const lines = [
        ["Periode", "PPN Keluaran", "PPN Masukan", "PPN Masukan Dapat Dikreditkan", "PPN Kurang/Lebih Bayar"].map(csvEscape).join(","),
        ...[...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, row]) =>
          [key, row.out.toFixed(2), row.input.toFixed(2), row.recoverable.toFixed(2), (row.out - row.recoverable).toFixed(2)]
            .map(csvEscape).join(","),
        ),
      ];
      return csvResponse(lines, `ringkasan-ppn-${period ?? "semua"}-${stamp}.csv`);
    }

    case "pph-final": {
      const assessments = await getPphFinalHistory(companyId);
      const lines = [
        ["Periode", "Status", "DPP", "PPh Terutang", "Versi Aturan", "Dinilai Pada"].map(csvEscape).join(","),
        ...assessments.map((a) =>
          [a.period, a.status, Number(a.taxableBase).toFixed(2), Number(a.taxAmount).toFixed(2), a.ruleVersion ?? "", a.assessedAt?.toISOString().slice(0, 10) ?? ""]
            .map(csvEscape).join(","),
        ),
      ];
      return csvResponse(lines, `pph-final-${stamp}.csv`);
    }

    case "payroll": {
      const runs = await getPayrollHistory(companyId);
      const lines = [
        ["Periode", "Status", "Nama", "Penghasilan Bruto", "Penghasilan Kena Pajak", "PPh 21", "Dibayar Bersih", "Kategori TER", "Metode"].map(csvEscape).join(","),
        ...runs.flatMap((run) =>
          run.lines.map((l) =>
            [run.period, run.status, l.employeeName, Number(l.grossAmount).toFixed(2), Number(l.taxableIncome).toFixed(2),
              Number(l.pph21Amount).toFixed(2), Number(l.netAmount).toFixed(2), l.terCategory ?? "", l.calculationMethod]
              .map(csvEscape).join(","),
          ),
        ),
      ];
      return csvResponse(lines, `register-pph21-${stamp}.csv`);
    }

    case "withholding": {
      const taxType = url.searchParams.get("type") === "PPH21" ? "PPH21" : "PPH23";
      const rows = await getWithholdingRegister(companyId, taxType);
      const lines = [
        ["Tanggal", "Objek", "Dasar Potong", "Tarif", "PPh Dipotong", "Periode", "Versi Aturan"].map(csvEscape).join(","),
        ...rows.map((w) =>
          [w.createdAt.toISOString().slice(0, 10), w.objectKey, Number(w.baseAmount).toFixed(2),
            (Number(w.rate) * 100).toFixed(2), Number(w.taxAmount).toFixed(2), w.period, w.ruleVersion ?? ""]
            .map(csvEscape).join(","),
        ),
      ];
      return csvResponse(lines, `register-${taxType.toLowerCase()}-${stamp}.csv`);
    }

    case "settlements": {
      const rows = await getSettlements(companyId);
      const lines = [
        ["Tanggal Bayar", "Jenis Pajak", "Periode", "Jumlah", "Kode Billing", "Referensi Bukti", "Status"].map(csvEscape).join(","),
        ...rows.map((s) =>
          [s.paidAt.toISOString().slice(0, 10), s.taxType, s.period, Number(s.amount).toFixed(2),
            s.billingCode ?? "", s.evidenceRef ?? "", "TERCATAT"]
            .map(csvEscape).join(","),
        ),
      ];
      return csvResponse(lines, `riwayat-pelunasan-${stamp}.csv`);
    }

    default:
      return new NextResponse("Invalid report", { status: 400 });
  }
}
