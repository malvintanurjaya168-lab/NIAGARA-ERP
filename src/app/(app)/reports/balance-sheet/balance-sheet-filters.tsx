"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function BalanceSheetFilters({ date }: { date: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        defaultValue={date}
        onChange={(event) => {
          const value = event.target.value;
          const params = new URLSearchParams(searchParams.toString());
          if (value) params.set("date", value);
          else params.delete("date");
          const qs = params.toString();
          router.push(`/reports/balance-sheet${qs ? `?${qs}` : ""}`);
        }}
        className="h-9 w-[160px] text-[12px]"
        aria-label="Tanggal laporan"
      />
      <Button asChild variant="outline" size="sm" className="gap-1.5">
        <a href={`/reports/balance-sheet/export?${searchParams.toString()}`} download>
          <Download className="size-3.5" />
          CSV
        </a>
      </Button>
    </div>
  );
}
