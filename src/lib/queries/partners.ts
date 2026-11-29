import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import type { PartnerType } from "@/generated/prisma/client";

export type PartnerKindFilter = "all" | "customer" | "supplier";
export type PartnerStatusFilter = "all" | "active" | "inactive";

export interface PartnerListParams {
  companyId: string;
  q?: string;
  kind?: PartnerKindFilter;
  status?: PartnerStatusFilter;
  page?: number;
  pageSize?: number;
}

export interface PartnerRow {
  id: string;
  name: string;
  code: string | null;
  partnerType: PartnerType;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  npwp: string | null;
  pph23Exempt: boolean;
  createdAt: string;
}

export interface PartnerListResult {
  items: PartnerRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

function kindWhere(kind: PartnerKindFilter) {
  if (kind === "customer") return { partnerType: { in: ["CUSTOMER", "BOTH"] as PartnerType[] } };
  if (kind === "supplier") return { partnerType: { in: ["SUPPLIER", "BOTH"] as PartnerType[] } };
  return {};
}

export async function getPartnerList({
  companyId,
  q,
  kind = "all",
  status = "all",
  page = 1,
  pageSize = PAGE_SIZE,
}: PartnerListParams): Promise<PartnerListResult> {
  const search = q?.trim();
  const safePage = Math.max(1, Math.floor(page));

  const where = {
    companyId,
    ...kindWhere(kind),
    ...(status === "active" ? { isActive: true } : {}),
    ...(status === "inactive" ? { isActive: false } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { code: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search, mode: "insensitive" as const } },
            { email: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, partners] = await Promise.all([
    prisma.businessPartner.count({ where }),
    prisma.businessPartner.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        code: true,
        partnerType: true,
        phone: true,
        email: true,
        address: true,
        notes: true,
        isActive: true,
        npwp: true,
        pph23Exempt: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    items: partners.map((partner) => ({
      ...partner,
      createdAt: partner.createdAt.toISOString(),
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface PartnerStats {
  total: number;
  customers: number;
  suppliers: number;
  inactive: number;
}

export async function getPartnerStats(companyId: string): Promise<PartnerStats> {
  const [total, customers, suppliers, inactive] = await Promise.all([
    prisma.businessPartner.count({ where: { companyId } }),
    prisma.businessPartner.count({
      where: { companyId, partnerType: { in: ["CUSTOMER", "BOTH"] } },
    }),
    prisma.businessPartner.count({
      where: { companyId, partnerType: { in: ["SUPPLIER", "BOTH"] } },
    }),
    prisma.businessPartner.count({ where: { companyId, isActive: false } }),
  ]);

  return { total, customers, suppliers, inactive };
}

export interface PartnerDetail {
  id: string;
  name: string;
  code: string | null;
  partnerType: PartnerType;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  npwp: string | null;
  pph23Exempt: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function getPartnerById(
  companyId: string,
  partnerId: string,
): Promise<PartnerDetail | null> {
  const partner = await prisma.businessPartner.findFirst({
    where: { id: partnerId, companyId },
    select: {
      id: true,
      name: true,
      code: true,
      partnerType: true,
      phone: true,
      email: true,
      address: true,
      notes: true,
      isActive: true,
      npwp: true,
      pph23Exempt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!partner) return null;

  return {
    ...partner,
    createdAt: partner.createdAt.toISOString(),
    updatedAt: partner.updatedAt.toISOString(),
  };
}
