import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getTrialBalance } from "@/lib/queries/accounting-reports";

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

  const report = await getTrialBalance({
    companyId: user.companyId,
    from: parseDay("from"),
    to: parseDay("to") ?? new Date(),
    q: params.get("q") ?? undefined,
    page: 1,
    pageSize: 10000,
  });

  const header = [
    "Kode",
    "Nama Akun",
    "Tipe",
    "Debit Awal",
    "Kredit Awal",
    "Debit Periode",
    "Kredit Periode",
    "Debit Akhir",
    "Kredit Akhir",
  ];
  const lines = [
    header.join(","),
    ...report.rows.map((row) =>
      [
        row.code,
        row.name,
        row.type,
        row.openingDebit.toFixed(2),
        row.openingCredit.toFixed(2),
        row.periodDebit.toFixed(2),
        row.periodCredit.toFixed(2),
        row.endingDebit.toFixed(2),
        row.endingCredit.toFixed(2),
      ]
        .map(csvCell)
        .join(","),
    ),
    [
      "TOTAL",
      "",
      "",
      report.totals.openingDebit.toFixed(2),
      report.totals.openingCredit.toFixed(2),
      report.totals.periodDebit.toFixed(2),
      report.totals.periodCredit.toFixed(2),
      report.totals.endingDebit.toFixed(2),
      report.totals.endingCredit.toFixed(2),
    ]
      .map(csvCell)
      .join(","),
  ];

  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="neraca-saldo-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
