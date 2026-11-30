import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getBalanceSheet } from "@/lib/queries/financial-statements";

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  if (!can(user.role, "reports.accounting.view")) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const dateParam = params.get("date") ?? "";
  let asOf = new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const parsed = new Date(`${dateParam}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) asOf = parsed;
  }

  const report = await getBalanceSheet(user.companyId, asOf, {
    fiscalYearStartMonth: user.company.fiscalYearStartMonth,
  });

  const rows: (string | number)[][] = [];
  rows.push(["Laporan Posisi Keuangan", `Per ${report.asOf}`]);
  rows.push([]);
  for (const section of report.sections) {
    rows.push([section.label.toUpperCase(), "", "", report.asOf, ""]);
    for (const group of section.groups) {
      if (group.accounts.length === 0 && group.total === 0) continue;
      rows.push(["", group.label, "", "", group.total]);
      for (const a of group.accounts) {
        rows.push(["", "", `${a.code} ${a.name}`, "", a.balance]);
      }
    }
    rows.push(["", `Total ${section.label}`, "", "", section.subtotal]);
    rows.push([]);
  }
  rows.push(["TOTAL ASET", "", "", "", report.totalAssets]);
  rows.push(["TOTAL LIABILITAS", "", "", "", report.totalLiabilities]);
  rows.push(["TOTAL EKUITAS", "", "", "", report.totalEquity]);
  rows.push(["TOTAL LIABILITAS DAN EKUITAS", "", "", "", report.totalLiabilitiesAndEquity]);
  rows.push(["SELISIH (ASET - L+E)", "", "", "", report.difference]);

  const header = ["Bagian", "Uraian", "Akun", "Kode Akun", "Jumlah (IDR)"];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ];

  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laporan-posisi-keuangan-${report.asOf}.csv"`,
    },
  });
}
