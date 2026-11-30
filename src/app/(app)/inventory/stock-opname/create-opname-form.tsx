"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createOpnameSessionAction } from "@/lib/actions/stock-opname";
import type { WarehouseOption } from "@/lib/queries/stock-opname";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";

export function CreateOpnameForm({
  warehouses,
}: {
  warehouses: WarehouseOption[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    async (
      prev: Awaited<ReturnType<typeof createOpnameSessionAction>> | undefined,
      formData: FormData,
    ) => {
      const result = await createOpnameSessionAction(prev, formData);
      if (result.ok && result.id) {
        router.push(`/inventory/stock-opname/${result.id}`);
      }
      return result;
    },
    undefined,
  );
  useActionFeedback(state);
  const error = state && !state.ok ? state.error : null;

  return (
    <form action={formAction} className="space-y-3">
      <div>
        <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
          Gudang
        </label>
        <Select name="warehouseId" required>
          <SelectTrigger className="h-9 text-[12px]">
            <SelectValue placeholder="Pilih gudang" />
          </SelectTrigger>
          <SelectContent>
            {warehouses.map((warehouse) => (
              <SelectItem key={warehouse.id} value={warehouse.id}>
                {warehouse.name} ({warehouse.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
          Catatan (opsional)
        </label>
        <Textarea
          name="note"
          rows={2}
          maxLength={500}
          placeholder="Mis. opname rutin triwulan…"
          className="text-[12px]"
        />
      </div>
      {error ? (
        <p className="text-[11.5px] text-rose-600">{error}</p>
      ) : null}
      <Button type="submit" size="sm" className="w-full" disabled={pending}>
        {pending ? "Membuat…" : "Buat Sesi Opname"}
      </Button>
    </form>
  );
}
