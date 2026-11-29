"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchInput } from "@/components/shared/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { JOURNAL_SOURCE_LABELS } from "@/lib/constants";

interface JournalFiltersProps {
  q: string;
  sourceType: string;
}

export function JournalFilters({ q, sourceType }: JournalFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function updateSource(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value && value !== "all") params.set("source", value);
    else params.delete("source");
    params.delete("page");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="sm:w-72">
        <SearchInput
          defaultValue={q}
          placeholder="Cari nomor atau keterangan jurnal…"
        />
      </div>
      <Select
        value={sourceType || "all"}
        onValueChange={updateSource}
      >
        <SelectTrigger className="sm:w-56">
          <SelectValue placeholder="Semua sumber" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Semua sumber</SelectItem>
          {Object.entries(JOURNAL_SOURCE_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
