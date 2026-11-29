import { Prisma } from "@/generated/prisma/client";
import type { PrismaClient } from "@/generated/prisma/client";
import { roundMoney } from "@/lib/journal";

type Db = Prisma.TransactionClient | PrismaClient;

export interface ReceiptPayableInfo {
  receiptId: string;
  /** Whether a PURCHASE_RECEIPT journal exists for this receipt. */
  hasJournal: boolean;
  journalEntryId: string | null;
  /** Total AP-side credits on the receipt journal (the payable amount). */
  payableAmount: Prisma.Decimal;
  /** Credit lines of the receipt journal — accounts to debit on settlement. */
  creditLines: { accountId: string; credit: Prisma.Decimal }[];
  /** Sum of allocations belonging to POSTED (non-voided) payments. */
  paidAmount: Prisma.Decimal;
  /** payableAmount - paidAmount; negative values clamp to zero. */
  outstanding: Prisma.Decimal;
}

const EMPTY = (receiptId: string): ReceiptPayableInfo => ({
  receiptId,
  hasJournal: false,
  journalEntryId: null,
  payableAmount: new Prisma.Decimal(0),
  creditLines: [],
  paidAmount: new Prisma.Decimal(0),
  outstanding: new Prisma.Decimal(0),
});

/**
 * Computes receipt-level payable positions inside the caller's transaction.
 *
 * Source of truth: the AP credits on each receipt's PURCHASE_RECEIPT journal
 * minus allocations of payments whose status is POSTED (DRAFT/CANCELLED/VOIDED
 * payments do not reduce the payable). Callers must hold the per-receipt
 * advisory locks before invoking this for posting decisions.
 */
export async function getReceiptPayableInfo(
  db: Db,
  companyId: string,
  receiptIds: string[],
  options?: { excludePaymentId?: string },
): Promise<Map<string, ReceiptPayableInfo>> {
  const ids = [...new Set(receiptIds)];
  const result = new Map<string, ReceiptPayableInfo>();
  for (const id of ids) result.set(id, EMPTY(id));
  if (ids.length === 0) return result;

  const [journals, paidRows] = await Promise.all([
    db.journalEntry.findMany({
      where: {
        companyId,
        sourceType: "PURCHASE_RECEIPT",
        sourceId: { in: ids },
      },
      select: {
        id: true,
        sourceId: true,
        lines: {
          select: { accountId: true, debit: true, credit: true },
        },
      },
    }),
    db.supplierPaymentAllocation.findMany({
      where: {
        companyId,
        receiptId: { in: ids },
        payment: { is: { status: "POSTED" } },
        ...(options?.excludePaymentId
          ? { paymentId: { not: options.excludePaymentId } }
          : {}),
      },
      select: { receiptId: true, amount: true },
    }),
  ]);

  const paidByReceipt = new Map<string, Prisma.Decimal>();
  for (const row of paidRows) {
    paidByReceipt.set(
      row.receiptId,
      (paidByReceipt.get(row.receiptId) ?? new Prisma.Decimal(0)).add(row.amount),
    );
  }

  for (const journal of journals) {
    const info = result.get(journal.sourceId);
    if (!info) continue;
    const creditLines: { accountId: string; credit: Prisma.Decimal }[] =
      journal.lines
        .filter((line) => line.credit.gt(0))
        .map((line) => ({ accountId: line.accountId, credit: line.credit }));
    const payable = creditLines.reduce(
      (sum: Prisma.Decimal, line) => sum.add(line.credit),
      new Prisma.Decimal(0),
    );
    const paid = paidByReceipt.get(journal.sourceId) ?? new Prisma.Decimal(0);
    const rawOutstanding = payable.sub(paid);
    result.set(journal.sourceId, {
      receiptId: journal.sourceId,
      hasJournal: true,
      journalEntryId: journal.id,
      payableAmount: payable,
      creditLines,
      paidAmount: paid,
      outstanding: rawOutstanding.lt(0) ? new Prisma.Decimal(0) : rawOutstanding,
    });
  }

  return result;
}

/**
 * Splits one allocation amount across the credit accounts of its receipt's
 * original journal, proportionally to each credit line, with the rounding
 * remainder assigned to the last line so debits always equal the allocation.
 * Returns accountId → debit amount (aggregated across allocations).
 */
export function allocationAccountDebits(
  allocations: { receiptId: string; amount: Prisma.Decimal }[],
  payables: Map<string, ReceiptPayableInfo>,
): Map<string, Prisma.Decimal> {
  const byAccount = new Map<string, Prisma.Decimal>();
  const add = (accountId: string, amount: Prisma.Decimal) => {
    byAccount.set(
      accountId,
      (byAccount.get(accountId) ?? new Prisma.Decimal(0)).add(amount),
    );
  };

  for (const allocation of allocations) {
    const info = payables.get(allocation.receiptId);
    if (!info?.hasJournal || info.creditLines.length === 0) {
      throw new Error(`Receipt ${allocation.receiptId} has no payable journal.`);
    }
    const totalCredit = info.creditLines.reduce(
      (sum, line) => sum.add(line.credit),
      new Prisma.Decimal(0),
    );
    let remaining = allocation.amount;
    info.creditLines.forEach((line, index) => {
      const isLast = index === info.creditLines.length - 1;
      const share = isLast
        ? remaining
        : roundMoney(allocation.amount.mul(line.credit).div(totalCredit));
      if (!share.isZero()) add(line.accountId, share);
      remaining = remaining.sub(share);
    });
    if (!remaining.isZero()) {
      // Defensive: absorb any sub-cent drift into the first account.
      const first = info.creditLines[0].accountId;
      add(first, remaining);
    }
  }

  return byAccount;
}
