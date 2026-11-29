import { Prisma } from "@/generated/prisma/client";
import type {
  AccountType,
  JournalAccountPurpose,
  JournalSourceType,
  PaymentMethod,
} from "@/generated/prisma/enums";
import { ActionError } from "@/lib/errors";
import { todayKey } from "@/lib/periods";

type Tx = Prisma.TransactionClient;

const MONEY_ROUND = {
  rounding: Prisma.Decimal.ROUND_HALF_UP,
  decimalPlaces: 2,
} as const;

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(MONEY_ROUND.decimalPlaces, MONEY_ROUND.rounding);
}

// ---------------------------------------------------------------------------
// Account mapping
// ---------------------------------------------------------------------------

/** Expected AccountType for each mapping purpose — enforced at write time. */
export const PURPOSE_ACCOUNT_TYPE: Record<JournalAccountPurpose, AccountType> = {
  CASH_RECEIPT_CASH: "ASSET",
  CASH_RECEIPT_BANK_TRANSFER: "ASSET",
  CASH_RECEIPT_QRIS: "ASSET",
  CASH_RECEIPT_CARD: "ASSET",
  CASH_RECEIPT_E_WALLET: "ASSET",
  CASH_RECEIPT_DEFAULT: "ASSET",
  SALES_REVENUE: "REVENUE",
  COGS: "EXPENSE",
  INVENTORY: "ASSET",
  ACCOUNTS_PAYABLE: "LIABILITY",
  FIXED_ASSET: "ASSET",
  ACCUMULATED_DEPRECIATION: "ASSET",
  DEPRECIATION_EXPENSE: "EXPENSE",
  DISPOSAL_GAIN: "REVENUE",
  DISPOSAL_LOSS: "EXPENSE",
};

export const PAYMENT_METHOD_PURPOSE: Record<PaymentMethod, JournalAccountPurpose> = {
  CASH: "CASH_RECEIPT_CASH",
  BANK_TRANSFER: "CASH_RECEIPT_BANK_TRANSFER",
  QRIS: "CASH_RECEIPT_QRIS",
  CARD: "CASH_RECEIPT_CARD",
  E_WALLET: "CASH_RECEIPT_E_WALLET",
};

export const JOURNAL_ACCOUNT_PURPOSES = [
  "CASH_RECEIPT_CASH",
  "CASH_RECEIPT_BANK_TRANSFER",
  "CASH_RECEIPT_QRIS",
  "CASH_RECEIPT_CARD",
  "CASH_RECEIPT_E_WALLET",
  "CASH_RECEIPT_DEFAULT",
  "SALES_REVENUE",
  "COGS",
  "INVENTORY",
  "ACCOUNTS_PAYABLE",
  "FIXED_ASSET",
  "ACCUMULATED_DEPRECIATION",
  "DEPRECIATION_EXPENSE",
  "DISPOSAL_GAIN",
  "DISPOSAL_LOSS",
] as const satisfies readonly JournalAccountPurpose[];

export const PURPOSE_LABELS: Record<JournalAccountPurpose, string> = {
  CASH_RECEIPT_CASH: "Penerimaan Penjualan — Tunai",
  CASH_RECEIPT_BANK_TRANSFER: "Penerimaan Penjualan — Transfer Bank",
  CASH_RECEIPT_QRIS: "Penerimaan Penjualan — QRIS",
  CASH_RECEIPT_CARD: "Penerimaan Penjualan — Kartu",
  CASH_RECEIPT_E_WALLET: "Penerimaan Penjualan — E-Wallet",
  CASH_RECEIPT_DEFAULT: "Akun Penerimaan Default (fallback)",
  SALES_REVENUE: "Pendapatan Penjualan",
  COGS: "Beban Pokok Penjualan",
  INVENTORY: "Persediaan Barang",
  ACCOUNTS_PAYABLE: "Utang Usaha",
  FIXED_ASSET: "Aset Tetap",
  ACCUMULATED_DEPRECIATION: "Akumulasi Penyusutan",
  DEPRECIATION_EXPENSE: "Beban Penyusutan",
  DISPOSAL_GAIN: "Laba Pelepasan Aset",
  DISPOSAL_LOSS: "Rugi Pelepasan Aset",
};

export async function getAccountMappings(
  tx: Tx,
  companyId: string,
): Promise<Map<JournalAccountPurpose, string>> {
  const rows = await tx.accountMapping.findMany({
    where: { companyId },
    select: { purpose: true, accountId: true },
  });
  return new Map(rows.map((row) => [row.purpose, row.accountId]));
}

/**
 * Resolves the receipt account for a payment method: the method-specific
 * mapping wins; otherwise the configured default. Missing configuration fails
 * closed — an account is never guessed.
 */
export async function resolveReceiptAccountId(
  tx: Tx,
  companyId: string,
  paymentMethod: PaymentMethod,
): Promise<string> {
  const mappings = await getAccountMappings(tx, companyId);
  const methodPurpose = PAYMENT_METHOD_PURPOSE[paymentMethod];
  const accountId =
    mappings.get(methodPurpose) ?? mappings.get("CASH_RECEIPT_DEFAULT");
  if (!accountId) {
    throw new ActionError(
      "Pemetaan akun penerimaan pembayaran belum diatur. Atur pemetaan akun di menu Akun.",
      "BUSINESS",
    );
  }
  return accountId;
}

/** Resolves a required mapping purpose to an account id, failing closed. */
export async function requireMappedAccountId(
  tx: Tx,
  companyId: string,
  purpose: JournalAccountPurpose,
): Promise<string> {
  const mappings = await getAccountMappings(tx, companyId);
  const accountId = mappings.get(purpose);
  if (!accountId) {
    throw new ActionError(
      `Pemetaan akun "${PURPOSE_LABELS[purpose]}" belum diatur. Atur pemetaan akun di menu Akun.`,
      "BUSINESS",
    );
  }
  return accountId;
}

// ---------------------------------------------------------------------------
// Journal posting
// ---------------------------------------------------------------------------

export interface JournalLineInput {
  accountId: string;
  debit?: Prisma.Decimal | number;
  credit?: Prisma.Decimal | number;
  memo?: string;
}

export interface PostJournalParams {
  companyId: string;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  memo?: string;
  lines: JournalLineInput[];
  createdById: string;
  /** Pre-generated number (used inside retry loops); generated when omitted. */
  entryNumber?: string;
  entryDate?: Date;
  reversesEntryId?: string;
}

async function nextJournalNumber(tx: Tx, companyId: string): Promise<string> {
  const prefix = `JRN-${todayKey().replaceAll("-", "")}`;
  const last = await tx.journalEntry.findFirst({
    where: { companyId, entryNumber: { startsWith: prefix } },
    orderBy: { entryNumber: "desc" },
    select: { entryNumber: true },
  });
  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(last.entryNumber.slice(prefix.length + 1), 10);
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }
  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Posts a balanced journal entry inside the caller's transaction.
 *
 * Guarantees:
 * - every line has nonnegative debit/credit and never both > 0
 * - total debits equal total credits (asserted before insert)
 * - zero-value lines are dropped; a fully empty entry is rejected
 * - unique (companyId, sourceType, sourceId) makes double-posting impossible —
 *   a concurrent duplicate surfaces as P2002 and rolls back the whole tx
 */
export async function postJournal(
  tx: Tx,
  params: PostJournalParams,
): Promise<{ id: string; entryNumber: string }> {
  const lines = params.lines
    .map((line) => ({
      accountId: line.accountId,
      debit: roundMoney(new Prisma.Decimal(line.debit ?? 0)),
      credit: roundMoney(new Prisma.Decimal(line.credit ?? 0)),
      memo: line.memo ?? null,
    }))
    .filter((line) => !line.debit.isZero() || !line.credit.isZero());

  if (lines.length === 0) {
    throw new ActionError(
      "Jurnal tidak memiliki baris bernilai.",
      "VALIDATION",
    );
  }

  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);
  for (const line of lines) {
    if (line.debit.lt(0) || line.credit.lt(0)) {
      throw new ActionError("Nilai debit/kredit tidak boleh negatif.", "VALIDATION");
    }
    if (line.debit.gt(0) && line.credit.gt(0)) {
      throw new ActionError(
        "Satu baris jurnal tidak boleh memiliki debit dan kredit sekaligus.",
        "VALIDATION",
      );
    }
    totalDebit = totalDebit.add(line.debit);
    totalCredit = totalCredit.add(line.credit);
  }
  if (!totalDebit.equals(totalCredit)) {
    throw new ActionError(
      `Jurnal tidak balance: debit ${totalDebit.toString()} != kredit ${totalCredit.toString()}.`,
      "VALIDATION",
    );
  }

  const entryNumber = params.entryNumber ?? (await nextJournalNumber(tx, params.companyId));

  const entry = await tx.journalEntry.create({
    data: {
      companyId: params.companyId,
      entryNumber,
      entryDate: params.entryDate ?? new Date(),
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      description: params.description,
      memo: params.memo ?? null,
      reversesEntryId: params.reversesEntryId ?? null,
      createdById: params.createdById,
      lines: {
        create: lines.map((line) => ({ ...line, companyId: params.companyId })),
      },
    },
    select: { id: true, entryNumber: true },
  });

  return entry;
}

// ---------------------------------------------------------------------------
// Journal reversal
// ---------------------------------------------------------------------------

/**
 * Creates a reversal entry that mirrors the original lines with debit/credit
 * swapped. The unique reversesEntryId guarantees a source journal can be
 * reversed at most once; a duplicate attempt surfaces as P2002.
 */
export async function reverseJournal(
  tx: Tx,
  params: {
    companyId: string;
    /** Reversal source type, e.g. SALE_VOID. */
    sourceType: JournalSourceType;
    /** Business record id (e.g. sale id). */
    sourceId: string;
    reversesEntryId: string;
    description: string;
    memo?: string;
    createdById: string;
    entryNumber?: string;
    entryDate?: Date;
  },
): Promise<{ id: string; entryNumber: string }> {
  const original = await tx.journalEntry.findFirst({
    where: { id: params.reversesEntryId, companyId: params.companyId },
    select: {
      id: true,
      lines: {
        select: { accountId: true, debit: true, credit: true, memo: true },
      },
    },
  });
  if (!original) {
    throw new ActionError("Jurnal asal tidak ditemukan.", "NOT_FOUND");
  }

  return postJournal(tx, {
    companyId: params.companyId,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    description: params.description,
    memo: params.memo ?? `Reversal of ${original.id}`,
    reversesEntryId: original.id,
    createdById: params.createdById,
    entryNumber: params.entryNumber,
    entryDate: params.entryDate,
    lines: original.lines.map((line) => ({
      accountId: line.accountId,
      debit: line.credit,
      credit: line.debit,
      memo: line.memo ?? undefined,
    })),
  });
}
