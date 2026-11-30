"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function buildQuery(
  current: URLSearchParams,
  patch: Record<string, string>,
): string {
  const params = new URLSearchParams(current.toString());
  for (const [key, value] of Object.entries(patch)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  params.delete("page");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function GeneralLedgerFilters({
  from,
  to,
  q,
}: {
  from: string;
  to: string;
  q: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const navigate = (patch: Record<string, string>) => {
    router.push(`/reports/general-ledger${buildQuery(searchParams, patch)}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        className="relative w-full sm:w-[240px]"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          navigate({ q: String(data.get("q") ?? "").trim() });
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          name="q"
          defaultValue={q}
          placeholder="Cari no. jurnal, referensi, deskripsi…"
          aria-label="Cari jurnal"
          className="h-9 pl-9"
        />
      </form>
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
          href={`/reports/general-ledger/export?${searchParams.toString()}`}
          download
        >
          <Download className="size-3.5" />
          CSV
        </a>
      </Button>
    </div>
  );
}
