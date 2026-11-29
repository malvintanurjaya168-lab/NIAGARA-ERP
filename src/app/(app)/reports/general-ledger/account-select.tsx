"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function GeneralLedgerAccountSelect({
  accounts,
  current,
}: {
  accounts: { id: string; code: string; name: string }[];
  current: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  return (
    <Select
      value={current}
      onValueChange={(value) => {
        const params = new URLSearchParams(searchParams.toString());
        if (value) params.set("account", value);
        else params.delete("account");
        params.delete("page");
        const qs = params.toString();
        router.push(`/reports/general-ledger${qs ? `?${qs}` : ""}`);
      }}
    >
      <SelectTrigger className="h-9 w-[280px] text-[12px]">
        <SelectValue placeholder="Pilih akun…" />
      </SelectTrigger>
      <SelectContent>
        {accounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            {account.code} — {account.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
