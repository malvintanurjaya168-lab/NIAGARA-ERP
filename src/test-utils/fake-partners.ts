/**
 * Minimal in-memory fake of the Prisma `businessPartner` delegate used by
 * unit tests. Supports equality filters, `NOT`, `OR` with `contains`/
 * `mode: "insensitive"`, `in` lists, `orderBy`, `skip`/`take`, and writes.
 */

export interface FakePartnerRow {
  id: string;
  companyId: string;
  name: string;
  code: string | null;
  partnerType: "CUSTOMER" | "SUPPLIER" | "BOTH";
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  npwp: string | null;
  pph23Exempt: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

type Where = Record<string, unknown>;

export const partnerRows: FakePartnerRow[] = [];
let idCounter = 0;

export function resetPartnerRows(rows: FakePartnerRow[] = []) {
  partnerRows.length = 0;
  partnerRows.push(...rows);
  idCounter = 0;
}

export function makePartner(
  overrides: Partial<FakePartnerRow> & { id: string; companyId: string },
): FakePartnerRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    name: `Mitra ${overrides.id}`,
    code: null,
    partnerType: "CUSTOMER",
    phone: null,
    email: null,
    address: null,
    notes: null,
    npwp: null,
    pph23Exempt: false,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition !== null && typeof condition === "object") {
    const cond = condition as Record<string, unknown>;
    if ("contains" in cond) {
      const needle = String(cond.contains ?? "").toLowerCase();
      const haystack = String(value ?? "").toLowerCase();
      return haystack.includes(needle);
    }
    if ("in" in cond && Array.isArray(cond.in)) {
      return cond.in.includes(value);
    }
    if ("equals" in cond) {
      return value === cond.equals;
    }
    return false;
  }
  return value === condition;
}

function matchWhere(row: FakePartnerRow, where: Where | undefined): boolean {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (key === "OR" && Array.isArray(condition)) {
      if (!condition.some((sub) => matchWhere(row, sub as Where))) return false;
      continue;
    }
    if (key === "AND" && Array.isArray(condition)) {
      if (!condition.every((sub) => matchWhere(row, sub as Where))) return false;
      continue;
    }
    if (key === "NOT") {
      if (matchWhere(row, condition as Where)) return false;
      continue;
    }
    if (!matchesCondition(row[key as keyof FakePartnerRow], condition)) {
      return false;
    }
  }
  return true;
}

function applyOrderBy(rows: FakePartnerRow[], orderBy: unknown): FakePartnerRow[] {
  if (!Array.isArray(orderBy) || orderBy.length === 0) return rows;
  const clauses = (orderBy as Record<string, string>[]).map(
    (clause) => Object.entries(clause)[0] as [string, string],
  );
  return [...rows].sort((a, b) => {
    for (const [field, direction] of clauses) {
      const av = a[field as keyof FakePartnerRow];
      const bv = b[field as keyof FakePartnerRow];
      let cmp: number;
      if (typeof av === "boolean" && typeof bv === "boolean") {
        cmp = Number(av) - Number(bv);
      } else {
        cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      }
      if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
    }
    return 0;
  });
}

interface FakePrismaClient {
  businessPartner: {
    findFirst(args?: { where?: Where }): Promise<unknown>;
    findMany(args?: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: Record<string, boolean>;
    }): Promise<unknown[]>;
    count(args?: { where?: Where }): Promise<number>;
    create(args: { data: Partial<FakePartnerRow> }): Promise<unknown>;
    update(args: {
      where?: Where;
      data: Partial<FakePartnerRow>;
    }): Promise<unknown>;
  };
  auditLog: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
  $transaction(
    callback: (tx: FakePrismaClient) => Promise<unknown> | unknown,
  ): Promise<unknown>;
}

function findRow(where: Where | undefined): FakePartnerRow | undefined {
  return partnerRows.find((candidate) => matchWhere(candidate, where));
}

function pick<T extends object>(row: T, select?: Record<string, boolean>): T {
  if (!select) return row;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(select)) {
    if (select[key]) out[key] = (row as Record<string, unknown>)[key];
  }
  return out as T;
}

export const fakePartnerPrisma: FakePrismaClient = {
  businessPartner: {
    async findFirst(args: { where?: Where } = {}) {
      const row = findRow(args.where);
      return row ?? null;
    },
    async findMany(
      args: {
        where?: Where;
        orderBy?: unknown;
        skip?: number;
        take?: number;
        select?: Record<string, boolean>;
      } = {},
    ) {
      const matched = partnerRows.filter((row) => matchWhere(row, args.where));
      const ordered = applyOrderBy(matched, args.orderBy);
      const sliced = ordered.slice(
        args.skip ?? 0,
        (args.skip ?? 0) + (args.take ?? ordered.length),
      );
      return sliced.map((row) => pick(row, args.select));
    },
    async count(args: { where?: Where } = {}) {
      return partnerRows.filter((row) => matchWhere(row, args.where)).length;
    },
    async create(args: { data: Partial<FakePartnerRow> }) {
      const now = new Date();
      const row: FakePartnerRow = {
        id: `bp-${String(++idCounter).padStart(4, "0")}`,
        companyId: "",
        name: "",
        code: null,
        partnerType: "CUSTOMER",
        phone: null,
        email: null,
        address: null,
        notes: null,
        npwp: null,
        pph23Exempt: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        ...args.data,
      } as FakePartnerRow;
      partnerRows.push(row);
      return pick(row, undefined);
    },
    async update(args: { where?: Where; data: Partial<FakePartnerRow> }) {
      const row = findRow(args.where);
      if (!row) {
        const error = new Error("Record to update not found.") as Error & {
          code?: string;
        };
        error.code = "P2025";
        throw error;
      }
      Object.assign(row, args.data, { updatedAt: new Date() });
      return pick(row, undefined);
    },
  },
  auditLog: {
    async create(args: { data: Record<string, unknown> }) {
      return { id: `audit-${++idCounter}`, ...args.data };
    },
  },
  $transaction(callback) {
    return Promise.resolve(callback(fakePartnerPrisma));
  },
};
