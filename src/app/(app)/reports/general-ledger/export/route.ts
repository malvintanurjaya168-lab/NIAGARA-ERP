import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getGeneralLedger } from "@/lib/queries/accounting-reports";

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
  const accountId = params.get("account") ?? "";
  if (!accountId) return new NextResponse("Account wajib dipilih", { status: 400 });

  const parseDay = (key: string) => {
    const value = params.get(key) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };

  const ledger = await getGeneralLedger({
    companyId: user.companyId,
    accountId,
    from: parseDay("from"),
    to: parseDay("to"),
    q: params.get("q") ?? undefined,
    page: 1,
    pageSize: 10000,
  });
  if (!ledger.account) return new NextResponse("Akun tidak ditemukan", { status: 404 });

  const header = [
    "Tanggal",
    "No. Jurnal",
    "Tipe Sumber",
    "ID Sumber",
    "Deskripsi",
    "Debit",
    "Kredit",
    "Saldo Berjalan",
    "Oleh",
  ];
  const lines = [
    header.join(","),
    ...ledger.rows.map((row) =>
      [
        row.entryDate,
        row.entryNumber,
        row.sourceType,
        row.sourceId,
        row.description,
        row.debit.toFixed(2),
        row.credit.toFixed(2),
        row.runningBalance.toFixed(2),
        row.createdByName ?? "",
      ]
        .map(csvCell)
        .join(","),
    ),
  ];

  const safeCode = ledger.account.code.replace(/[^\w-]+/g, "-");
  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="buku-besar-${safeCode}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
