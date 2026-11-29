"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { saveFinancialMappingsAction } from "@/lib/actions/financial-statements";
import {
  statementLinesForType,
  type StatementSection,
} from "@/lib/financial-statements";
import { ACCOUNT_TYPE_LABELS } from "@/lib/constants";
import type { AccountType } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

const NONE = "__none__";

const SECTION_GROUP_LABELS: Record<StatementSection, string> = {
  ASSET_CURRENT: "Aset Lancar",
  ASSET_NONCURRENT: "Aset Tidak Lancar",
  LIABILITY: "Liabilitas",
  EQUITY: "Ekuitas",
  REVENUE: "Pendapatan",
  EXPENSE: "Beban",
};

interface AccountRow {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
}

interface LineOption {
  key: string;
  label: string;
  section: StatementSection;
}

export function MappingEditor({
  accounts,
  initialMappings,
  statementLines,
}: {
  accounts: AccountRow[];
  initialMappings: Record<string, string>;
  statementLines: LineOption[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(saveFinancialMappingsAction, undefined);
  const [selections, setSelections] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const a of accounts) {
      init[a.id] = initialMappings[a.id] ?? NONE;
    }
    return init;
  });

  const lineByKey = useMemo(
    () => new Map(statementLines.map((l) => [l.key, l])),
    [statementLines],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, AccountRow[]>();
    for (const a of accounts) {
      const list = map.get(a.type) ?? [];
      list.push(a);
      map.set(a.type, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [accounts]);

  const mappingsJson = JSON.stringify(
    Object.entries(selections)
      .filter(([, line]) => line !== NONE)
      .map(([accountId, statementLine]) => ({ accountId, statementLine })),
  );

  const unmappedCount = accounts.filter((a) => (selections[a.id] ?? NONE) === NONE).length;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="mappings" value={mappingsJson} />

      {grouped.map(([type, rows]) => {
        const allowed = statementLinesForType(type as AccountType);
        const allowedKeys = new Set(allowed.map((l) => l.key));
        return (
          <div key={type}>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {ACCOUNT_TYPE_LABELS[type as keyof typeof ACCOUNT_TYPE_LABELS] ?? type}
            </p>
            <div className="divide-y divide-border/50 rounded-xl border border-border/60">
              {rows.map((account) => {
                const selected = selections[account.id] ?? NONE;
                const options = statementLines.filter((l) => allowedKeys.has(l.key));
                const currentInvalid =
                  selected !== NONE && !allowedKeys.has(selected);
                return (
                  <div
                    key={account.id}
                    className={cn(
                      "flex flex-wrap items-center gap-3 px-3 py-2.5",
                      !account.isActive && "opacity-60",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium">
                        <span className="mr-1.5 font-mono text-[11px] text-muted-foreground">
                          {account.code}
                        </span>
                        {account.name}
                        {!account.isActive ? (
                          <Badge variant="outline" className="ml-2 border-border px-1.5 py-0 text-[9.5px]">
                            nonaktif
                          </Badge>
                        ) : null}
                      </p>
                    </div>
                    <Select
                      value={selected}
                      onValueChange={(value) =>
                        setSelections((prev) => ({ ...prev, [account.id]: value }))
                      }
                    >
                      <SelectTrigger className="h-8 w-full text-[12px] sm:w-72">
                        <SelectValue placeholder="— Tidak dipetakan —" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>— Tidak dipetakan —</SelectItem>
                        {options.map((l) => (
                          <SelectItem key={l.key} value={l.key}>
                            {SECTION_GROUP_LABELS[l.section]} · {l.label}
                          </SelectItem>
                        ))}
                        {currentInvalid ? (
                          <SelectItem value={selected} disabled>
                            {lineByKey.get(selected)?.label ?? selected} (tipe tidak kompatibel)
                          </SelectItem>
                        ) : null}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-9 text-[13px]">
          {pending ? "Menyimpan…" : "Simpan pemetaan"}
        </Button>
        {unmappedCount > 0 ? (
          <span className="flex items-center gap-1.5 text-[12px] text-amber-700">
            <AlertTriangle className="size-3.5" />
            {unmappedCount} akun belum dipetakan — saldo akun tersebut tidak akan
            muncul pada laporan keuangan.
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-[12px] text-emerald-600">
            <CheckCircle2 className="size-3.5" />
            Semua akun telah dipetakan.
          </span>
        )}
        {state?.ok ? (
          <span className="flex items-center gap-1 text-[12px] text-emerald-600">
            <CheckCircle2 className="size-3.5" /> {state.message}
          </span>
        ) : state && !state.ok ? (
          <span className="text-[12px] text-rose-600">{state.error}</span>
        ) : null}
      </div>

      {/* Refresh server-rendered completeness info after save */}
      {state?.ok ? <RefreshEffect router={router} /> : null}
    </form>
  );
}

function RefreshEffect({ router }: { router: ReturnType<typeof useRouter> }) {
  useEffect(() => {
    router.refresh();
  }, [router]);
  return null;
}
