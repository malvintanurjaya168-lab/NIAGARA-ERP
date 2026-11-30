"use client";

import { useActionState, useState } from "react";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  upsertAccountMappingAction,
  deleteAccountMappingAction,
} from "@/lib/actions/account-mappings";
import type {
  AccountMappingRow,
  PostableAccountOption,
} from "@/lib/queries/journals";

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  ASSET: "Aset",
  LIABILITY: "Utang",
  EQUITY: "Ekuitas",
  REVENUE: "Pendapatan",
  EXPENSE: "Beban",
};

interface AccountMappingPanelProps {
  mappings: AccountMappingRow[];
  accounts: PostableAccountOption[];
  canManage: boolean;
}

export function AccountMappingPanel({
  mappings,
  accounts,
  canManage,
}: AccountMappingPanelProps) {
  const [selections, setSelections] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      mappings
        .filter((mapping) => mapping.accountId)
        .map((mapping) => [mapping.purpose, mapping.accountId as string]),
    ),
  );

  const [upsertState, upsertAction, upsertPending] = useActionState(
    upsertAccountMappingAction,
    undefined,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteAccountMappingAction,
    undefined,
  );

  useActionFeedback(upsertState);
  useActionFeedback(deleteState);

  const optionsByType = new Map<string, PostableAccountOption[]>();
  for (const account of accounts) {
    const list = optionsByType.get(account.type) ?? [];
    list.push(account);
    optionsByType.set(account.type, list);
  }

  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">Pemetaan Akun Jurnal</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Tentukan akun yang digunakan jurnal otomatis untuk setiap tujuan.
        {canManage
          ? " Hanya pemilik yang dapat mengubah pemetaan ini."
          : " Hubungi pemilik untuk mengubah pemetaan."}
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tujuan</TableHead>
              <TableHead>Tipe Akun</TableHead>
              <TableHead>Akun</TableHead>
              {canManage ? <TableHead className="w-40" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {mappings.map((mapping) => {
              const options = optionsByType.get(mapping.expectedType) ?? [];
              const current =
                selections[mapping.purpose] ?? mapping.accountId ?? "";
              return (
                <TableRow key={mapping.purpose}>
                  <TableCell className="font-medium">
                    {mapping.purposeLabel}
                  </TableCell>
                  <TableCell>
                    {ACCOUNT_TYPE_LABELS[mapping.expectedType] ??
                      mapping.expectedType}
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Select
                        value={current || "__none__"}
                        onValueChange={(value) =>
                          setSelections((prev) => ({
                            ...prev,
                            [mapping.purpose]:
                              value === "__none__" ? "" : value,
                          }))
                        }
                      >
                        <SelectTrigger className="w-full sm:w-72">
                          <SelectValue placeholder="Pilih akun…" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">
                            — Belum diatur —
                          </SelectItem>
                          {options.map((account) => (
                            <SelectItem key={account.id} value={account.id}>
                              {account.code} — {account.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : mapping.accountCode ? (
                      `${mapping.accountCode} — ${mapping.accountName}`
                    ) : (
                      <span className="text-muted-foreground">
                        Belum diatur
                      </span>
                    )}
                  </TableCell>
                  {canManage ? (
                    <TableCell>
                      <div className="flex gap-2">
                        <form action={upsertAction}>
                          <input
                            type="hidden"
                            name="purpose"
                            value={mapping.purpose}
                          />
                          <input
                            type="hidden"
                            name="accountId"
                            value={current}
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={
                              upsertPending || !current || current === mapping.accountId
                            }
                          >
                            Simpan
                          </Button>
                        </form>
                        {mapping.accountId ? (
                          <form action={deleteAction}>
                            <input
                              type="hidden"
                              name="purpose"
                              value={mapping.purpose}
                            />
                            <Button
                              type="submit"
                              size="sm"
                              variant="ghost"
                              disabled={deletePending}
                            >
                              Hapus
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
