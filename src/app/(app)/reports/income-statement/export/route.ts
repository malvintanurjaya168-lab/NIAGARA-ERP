import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getIncomeStatement } from "@/lib/queries/financial-statements";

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
  const parseDay = (key: string) => {
    const value = params.get(key) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };

  const now = new Date();
  const startMonth = user.company.fiscalYearStartMonth;
  const m = now.getUTCMonth() + 1;
  const fyYear = m >= startMonth ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const from = parseDay("from") ?? new Date(Date.UTC(fyYear, startMonth - 1, 1));
  const to = parseDay("to") ?? now;

  const report = await getIncomeStatement(user.companyId, from, to);

  const rows: (string | number)[][] = [];
  rows.push(["Laporan Laba Rugi", `${report.from} s.d. ${report.to}`]);
  rows.push([]);
  for (const section of report.sections) {
    rows.push([section.label.toUpperCase(), "", "", section.subtotal]);
    for (const group of section.groups) {
      if (group.accounts.length === 0 && group.total === 0) continue;
      rows.push(["", group.label, "", group.total]);
      for (const a of group.accounts) {
        rows.push(["", "", `${a.code} ${a.name}`, a.balance]);
      }
    }
    rows.push(["", `Total ${section.label}`, "", section.subtotal]);
    rows.push([]);
  }
  rows.push(["LABA / RUGI BERSIH", "", "", report.netIncome]);
  rows.push(["TOTAL PENDAPATAN", "", "", report.totalRevenue]);
  rows.push(["TOTAL BEBAN", "", "", report.totalExpense]);

  const header = ["Bagian", "Uraian", "Akun", "Jumlah (IDR)"];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ];

  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laporan-laba-rugi-${report.from}_${report.to}.csv"`,
    },
  });
}
