"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/format";
import type {
  BalanceSheetSection,
  IncomeStatementLineGroup,
} from "@/lib/queries/financial-statements";

function money(value: number): string {
  if (Math.abs(value) < 0.005) return "—";
  return formatIDR(value);
}

export function StatementAccountRows({
  accounts,
}: {
  accounts: { accountId: string; code: string; name: string; balance: number }[];
}) {
  if (accounts.length === 0) return null;
  return (
    <>
      {accounts.map((a) => (
        <tr key={a.accountId} className="border-b border-border/40 last:border-0">
          <td className="py-1.5 pl-8 pr-3 font-mono text-[11px] text-muted-foreground">
            {a.code}
          </td>
          <td className="py-1.5 pr-3 text-[12px] text-muted-foreground">
            {a.name}
          </td>
          <td className="py-1.5" />
          <td className="py-1.5 text-right text-[12px] tabular-nums text-muted-foreground">
            {money(a.balance)}
          </td>
        </tr>
      ))}
    </>
  );
}

export function BalanceSheetView({
  sections,
}: {
  sections: BalanceSheetSection[];
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setOpen((s) => ({ ...s, [key]: !s[key] }));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Uraian</th>
            <th className="py-2 pr-3" />
            <th className="py-2 pr-3" />
            <th className="py-2 text-right font-medium">Jumlah</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <SectionRows
              key={section.key}
              section={section}
              open={open}
              toggle={toggle}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionRows({
  section,
  open,
  toggle,
}: {
  section: BalanceSheetSection;
  open: Record<string, boolean>;
  toggle: (key: string) => void;
}) {
  return (
    <>
      <tr className="border-b border-border/70 bg-muted/40">
        <td className="py-2 pr-3 text-[12px] font-semibold uppercase tracking-wide">
          {section.label}
        </td>
        <td colSpan={3} className="py-2 text-right text-[12px] font-semibold tabular-nums">
          {money(section.subtotal)}
        </td>
      </tr>
      {section.groups.map((group) => {
        const expanded = open[group.key] ?? false;
        return (
          <GroupRows
            key={group.key}
            group={group}
            expanded={expanded}
            onToggle={() => toggle(group.key)}
          />
        );
      })}
      <tr className="border-b border-border/70">
        <td className="py-2 pr-3 pl-4 text-[12px] font-semibold">
          Total {section.label}
        </td>
        <td colSpan={3} className="py-2 text-right text-[12px] font-semibold tabular-nums">
          {money(section.subtotal)}
        </td>
      </tr>
    </>
  );
}

function GroupRows({
  group,
  expanded,
  onToggle,
}: {
  group: BalanceSheetSection["groups"][number];
  expanded: boolean;
  onToggle: () => void;
}) {
  const hasAccounts = group.accounts.length > 0;
  return (
    <>
      <tr
        className={cn(
          "border-b border-border/50",
          hasAccounts && "cursor-pointer hover:bg-muted/30",
        )}
        onClick={hasAccounts ? onToggle : undefined}
      >
        <td className="py-2 pr-3 pl-4 text-[12.5px] font-medium">
          <span className="inline-flex items-center gap-1.5">
            {hasAccounts ? (
              expanded ? (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground" />
              )
            ) : (
              <span className="inline-block w-3.5" />
            )}
            {group.label}
          </span>
        </td>
        <td className="py-2 pr-3" />
        <td className="py-2 pr-3" />
        <td className="py-2 text-right text-[12.5px] tabular-nums">
          {group.normal === "credit" && group.total !== 0 ? `(${money(Math.abs(group.total))})` : money(group.total)}
        </td>
      </tr>
      {expanded ? (
        <StatementAccountRows accounts={group.accounts} />
      ) : null}
    </>
  );
}

export function IncomeStatementView({
  sections,
  totalRevenue,
  totalExpense,
  netIncome,
}: {
  sections: {
    key: string;
    label: string;
    groups: IncomeStatementLineGroup[];
    subtotal: number;
  }[];
  totalRevenue: number;
  totalExpense: number;
  netIncome: number;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setOpen((s) => ({ ...s, [key]: !s[key] }));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <tbody>
          {sections.map((section) => (
            <FragmentSection
              key={section.key}
              section={section}
              open={open}
              toggle={toggle}
            />
          ))}
          <tr className="border-t-2 border-border">
            <td className="py-2.5 pr-3 text-[13px] font-bold">
              LABA / RUGI BERSIH
            </td>
            <td className="py-2.5 text-right text-[14px] font-bold tabular-nums">
              {formatIDR(netIncome)}
            </td>
          </tr>
        </tbody>
      </table>
      <div className="mt-3 grid gap-2 text-[12px] sm:grid-cols-3">
        <div className="rounded-lg border border-border/70 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Total Pendapatan</p>
          <p className="font-semibold tabular-nums">{formatIDR(totalRevenue)}</p>
        </div>
        <div className="rounded-lg border border-border/70 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Total Beban</p>
          <p className="font-semibold tabular-nums">{formatIDR(totalExpense)}</p>
        </div>
        <div className="rounded-lg border border-border/70 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Laba/Rugi Bersih</p>
          <p className={cn("font-semibold tabular-nums", netIncome < 0 && "text-rose-600")}>
            {formatIDR(netIncome)}
          </p>
        </div>
      </div>
    </div>
  );
}

function FragmentSection({
  section,
  open,
  toggle,
}: {
  section: {
    key: string;
    label: string;
    groups: IncomeStatementLineGroup[];
    subtotal: number;
  };
  open: Record<string, boolean>;
  toggle: (key: string) => void;
}) {
  return (
    <>
      <tr className="border-b border-border/70 bg-muted/40">
        <td className="py-2 pr-3 text-[12px] font-semibold uppercase tracking-wide">
          {section.label}
        </td>
        <td className="py-2 text-right text-[12px] font-semibold tabular-nums">
          {money(section.subtotal)}
        </td>
      </tr>
      {section.groups.map((group) => {
        const expanded = open[group.key] ?? false;
        const hasAccounts = group.accounts.length > 0;
        return (
          <FragmentGroup
            key={group.key}
            group={group}
            expanded={expanded}
            onToggle={() => toggle(group.key)}
            hasAccounts={hasAccounts}
          />
        );
      })}
      <tr className="border-b border-border/70">
        <td className="py-2 pr-3 pl-4 text-[12px] font-semibold">
          Total {section.label}
        </td>
        <td className="py-2 text-right text-[12px] font-semibold tabular-nums">
          {money(section.subtotal)}
        </td>
      </tr>
    </>
  );
}

function FragmentGroup({
  group,
  expanded,
  onToggle,
  hasAccounts,
}: {
  group: IncomeStatementLineGroup;
  expanded: boolean;
  onToggle: () => void;
  hasAccounts: boolean;
}) {
  return (
    <>
      <tr
        className={cn(
          "border-b border-border/50",
          hasAccounts && "cursor-pointer hover:bg-muted/30",
        )}
        onClick={hasAccounts ? onToggle : undefined}
      >
        <td className="py-2 pr-3 pl-4 text-[12.5px] font-medium">
          <span className="inline-flex items-center gap-1.5">
            {hasAccounts ? (
              expanded ? (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground" />
              )
            ) : (
              <span className="inline-block w-3.5" />
            )}
            {group.label}
          </span>
        </td>
        <td className="py-2 text-right text-[12.5px] tabular-nums">
          {money(group.total)}
        </td>
      </tr>
      {expanded ? <StatementAccountRows accounts={group.accounts} /> : null}
    </>
  );
}
