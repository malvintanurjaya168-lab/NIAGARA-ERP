import { prisma } from "@/lib/prisma";
import { D } from "@/lib/tax/engine";
import { TAX_MAPPING_PURPOSES } from "@/lib/tax/accounts";

export async function getTaxDashboard(companyId: string) {
  const now = new Date();
  const period = now.toISOString().slice(0, 7);
  const monthStart = new Date(`${period}-01T00:00:00Z`);
  const [profile, mappings, mSales, assessments, payroll, withholdings, settlements] =
    await Promise.all([
      prisma.companyTaxProfile.findUnique({ where: { companyId } }),
      prisma.taxAccountMapping.findMany({ where: { companyId }, select: { purpose: true } }),
      prisma.sale.aggregate({
        where: { companyId, status: "COMPLETED", soldAt: { gte: monthStart } },
        _sum: { totalAmount: true, outputVatTotal: true },
      }),
      prisma.taxAssessment.findMany({
        where: { companyId, status: "POSTED" },
        orderBy: [{ period: "desc" }, { taxType: "asc" }],
        take: 60,
      }),
      prisma.payrollRun.findMany({
        where: { companyId, status: "POSTED" },
        orderBy: { period: "desc" },
        take: 24,
      }),
      prisma.taxWithholding.findMany({
        where: { companyId, status: "POSTED" },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.taxSettlement.findMany({
        where: { companyId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

  const inputVat = await prisma.purchaseReceipt.aggregate({
    where: { companyId, inputVatAmount: { gt: 0 } },
    _sum: { inputVatAmount: true },
  });

  const pphFinalYtd = assessments
    .filter((a) => a.taxType === "PPH_FINAL")
    .reduce((s, a) => s.add(a.taxAmount), D(0));
  const pph21Ytd = payroll.reduce((s, r) => s.add(r.totalTax), D(0));
  const pph23Ytd = withholdings.reduce((s, w) => s.add(w.taxAmount), D(0));
  const settledYtd = settlements
    .filter((s) => s.paidAt.toISOString().slice(0, 4) === period.slice(0, 4))
    .reduce((s, x) => s.add(x.amount), D(0));

  const mappedPurposes = new Set(mappings.map((m) => m.purpose));
  const missingMappings = TAX_MAPPING_PURPOSES.filter((p) => !mappedPurposes.has(p));

  return {
    period,
    profile,
    mappingCount: mappings.length,
    missingMappings,
    monthRevenue: D(mSales._sum.totalAmount ?? 0).sub(D(mSales._sum.outputVatTotal ?? 0)),
    monthOutputVat: D(mSales._sum.outputVatTotal ?? 0),
    inputVatTotal: D(inputVat._sum.inputVatAmount ?? 0),
    pphFinalYtd,
    pph21Ytd,
    pph23Ytd,
    settledYtd,
    recentAssessments: assessments.slice(0, 12),
    recentPayroll: payroll.slice(0, 6),
  };
}

export async function getPpnRegister(companyId: string, period?: string) {
  const where = period
    ? {
        sale: { companyId, status: "COMPLETED" as const, soldAt: { gte: new Date(`${period}-01T00:00:00Z`), lt: new Date(new Date(`${period}-01T00:00:00Z`).getTime() + 32 * 86400000) } },
        vatAmount: { not: null },
      }
    : { sale: { companyId, status: "COMPLETED" as const }, vatAmount: { not: null } };
  const [outputLines, inputReceipts] = await Promise.all([
    prisma.saleItem.findMany({
      where,
      include: { sale: { select: { transactionNumber: true, soldAt: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.purchaseReceipt.findMany({
      where: { companyId, ...(period ? { receivedAt: { gte: new Date(`${period}-01T00:00:00Z`), lt: new Date(new Date(`${period}-01T00:00:00Z`).getTime() + 32 * 86400000) } } : {}) },
      select: {
        id: true, receiptNumber: true, receivedAt: true,
        inputVatAmount: true, vatRecoverable: true,
        taxInvoiceNumber: true, taxInvoiceDate: true,
        purchase: { select: { purchaseNumber: true } },
      },
      orderBy: { receivedAt: "desc" },
      take: 200,
    }),
  ]);
  return { outputLines, inputReceipts };
}

export async function getPpnAssessments(companyId: string) {
  return prisma.taxAssessment.findMany({
    where: { companyId, taxType: "PPN" },
    orderBy: { period: "desc" },
    take: 36,
  });
}

export async function getPphFinalHistory(companyId: string) {
  return prisma.taxAssessment.findMany({
    where: { companyId, taxType: "PPH_FINAL" },
    orderBy: { period: "desc" },
    take: 60,
  });
}

export async function getWithholdingRegister(companyId: string, taxType = "PPH23") {
  return prisma.taxWithholding.findMany({
    where: { companyId, taxType, status: "POSTED" },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
}

export async function getSettlements(companyId: string) {
  return prisma.taxSettlement.findMany({
    where: { companyId },
    orderBy: { paidAt: "desc" },
    take: 200,
  });
}

export async function getPayrollHistory(companyId: string) {
  return prisma.payrollRun.findMany({
    where: { companyId },
    orderBy: { period: "desc" },
    take: 60,
    include: { lines: { select: { employeeName: true, grossAmount: true, taxableIncome: true, pph21Amount: true, netAmount: true, terCategory: true, calculationMethod: true } } },
  });
}

export async function getEmployees(companyId: string) {
  return prisma.employeeTaxProfile.findMany({
    where: { companyId },
    orderBy: { fullName: "asc" },
    take: 500,
  });
}

export async function getTaxSettingsData(companyId: string) {
  const [profile, mappings, accounts, childRows] = await Promise.all([
    prisma.companyTaxProfile.findUnique({ where: { companyId } }),
    prisma.taxAccountMapping.findMany({ where: { companyId } }),
    prisma.account.findMany({
      where: { companyId, isActive: true, isPostable: true },
      select: { id: true, code: true, name: true, type: true },
      orderBy: { code: "asc" },
    }),
    prisma.account.findMany({
      where: { companyId, parentId: { not: null } },
      select: { parentId: true },
    }),
  ]);
  // Only leaf accounts are valid tax-mapping targets; isPostable alone does
  // not guarantee leaf status.
  const parentIds = new Set(childRows.map((r) => r.parentId));
  return {
    profile,
    mappings,
    accounts: accounts.filter((a) => !parentIds.has(a.id)),
  };
}

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
