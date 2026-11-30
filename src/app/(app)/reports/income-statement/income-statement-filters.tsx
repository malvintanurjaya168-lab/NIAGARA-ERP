"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function IncomeStatementFilters({
  from,
  to,
}: {
  from: string;
  to: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const navigate = (patch: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    router.push(`/reports/income-statement${qs ? `?${qs}` : ""}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        defaultValue={from}
        onChange={(event) => navigate({ from: event.target.value })}
        className="h-9 w-[150px] text-[12px]"
        aria-label="Dari tanggal"
      />
      <Input
        type="date"
        defaultValue={to}
        onChange={(event) => navigate({ to: event.target.value })}
        className="h-9 w-[150px] text-[12px]"
        aria-label="Sampai tanggal"
      />
      <Button asChild variant="outline" size="sm" className="gap-1.5">
        <a
          href={`/reports/income-statement/export?${searchParams.toString()}`}
          download
        >
          <Download className="size-3.5" />
          CSV
        </a>
      </Button>
    </div>
  );
}
