"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { postPayrollRunAction, saveEmployeeTaxProfileAction } from "@/lib/actions/tax";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const inputClass = "rounded-md border bg-background px-2 py-1.5 text-sm";

export function PayrollControls({
  period, disabled, employees,
}: {
  period: string;
  disabled: boolean;
  employees: { id: string; fullName: string; ptkpStatus: string; recipientType: string }[];
}) {
  const router = useRouter();
  const [gross, setGross] = useState<Record<string, string>>({});
  const [pension, setPension] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useActionState(postPayrollRunAction, undefined);
  const [method, setMethod] = useState("TER_MONTHLY");

  const lines = employees
    .map((e) => ({
      employeeId: e.id,
      grossAmount: Number(gross[e.id] ?? 0),
      pensionContribution: Number(pension[e.id] ?? 0) || undefined,
    }))
    .filter((l) => l.grossAmount > 0);

  return (
    <form
      action={async (fd) => {
        fd.set("lines", JSON.stringify(lines));
        fd.set("method", method);
        await formAction(fd);
        router.refresh();
      }}
      className="space-y-3"
    >
      <input type="hidden" name="period" value={period} />
      <div className="flex items-center gap-2 text-sm">
        <Label>Metode</Label>
        <select name="method" value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
          <option value="TER_MONTHLY">TER bulanan (Jan–Nov)</option>
          <option value="ANNUAL_RECONCILE">Rekonsiliasi tahunan (Desember)</option>
        </select>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {employees.map((e) => (
          <div key={e.id} className="flex items-center gap-2">
            <span className="w-40 truncate text-sm" title={`${e.fullName} (${e.ptkpStatus})`}>{e.fullName}</span>
            <Input
              type="number" min="0" className="w-32"
              placeholder="Bruto"
              value={gross[e.id] ?? ""}
              onChange={(ev) => setGross((g) => ({ ...g, [e.id]: ev.target.value }))}
            />
            <Input
              type="number" min="0" className="w-28"
              placeholder="Iuran pensiun"
              title="Iuran pensiun karyawan (potong PKP hanya pada rekonsiliasi Pasal 17)"
              value={pension[e.id] ?? ""}
              onChange={(ev) => setPension((g) => ({ ...g, [e.id]: ev.target.value }))}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={disabled || pending || lines.length === 0}>
          {pending ? "Memproses…" : "Posting payroll"}
        </Button>
        {state && (
          <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-600"}`}>
            {state.ok ? state.message : state.error}
          </span>
        )}
      </div>
    </form>
  );
}

export function EmployeeForm({
  employee, canManage,
}: {
  employee?: {
    id: string; fullName: string; npwp: string | null; identityNumber: string | null;
    ptkpStatus: string; recipientType: string; isActive: boolean;
    effectiveFrom: Date | null; effectiveTo?: Date | null;
  };
  canManage?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(saveEmployeeTaxProfileAction, undefined);

  if (employee && !open) {
    return (
      <>
        <span className="font-medium">{employee.fullName}</span>
        <span className="text-muted-foreground">PTKP {employee.ptkpStatus} · {employee.recipientType}</span>
        {!employee.isActive && <span className="text-xs text-red-600">nonaktif</span>}
        {canManage && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Ubah</Button>
        )}
      </>
    );
  }
  if (!canManage && !employee) return null;

  return (
    <form
      action={async (fd) => {
        await formAction(fd);
        router.refresh();
        setOpen(false);
      }}
      className="flex flex-wrap items-end gap-2"
    >
      {employee && <input type="hidden" name="employeeId" value={employee.id} />}
      <div><Label>Nama</Label><Input name="fullName" required defaultValue={employee?.fullName} className="w-44" /></div>
      <div><Label>NPWP</Label><Input name="npwp" defaultValue={employee?.npwp ?? ""} className="w-32" /></div>
      <div><Label>NIK</Label><Input name="identityNumber" defaultValue={employee?.identityNumber ?? ""} className="w-32" /></div>
      <div>
        <Label>PTKP</Label>
        <select name="ptkpStatus" defaultValue={employee?.ptkpStatus ?? "TK0"} className={inputClass}>
          {["TK0","TK1","TK2","TK3","K0","K1","K2","K3"].map((p) => <option key={p}>{p}</option>)}
        </select>
      </div>
      <div>
        <Label>Jenis</Label>
        <select name="recipientType" defaultValue={employee?.recipientType ?? "PERMANENT"} className={inputClass}>
          <option value="PERMANENT">Karyawan tetap</option>
          <option value="NON_PERMANENT">Tidak tetap</option>
          <option value="NON_EMPLOYEE">Bukan karyawan</option>
        </select>
      </div>
      <div>
        <Label>Aktif</Label>
        <select name="isActive" defaultValue={employee?.isActive === false ? "false" : "true"} className={inputClass}>
          <option value="true">Ya</option>
          <option value="false">Tidak</option>
        </select>
      </div>
      <div>
        <Label>Berlaku sejak</Label>
        <Input
          type="date" name="effectiveFrom" className="w-40"
          defaultValue={employee?.effectiveFrom ? employee.effectiveFrom.toISOString().slice(0, 10) : ""}
        />
      </div>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "…" : employee ? "Simpan" : "Tambah"}</Button>
      {employee && <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>}
      {state && !state.ok && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
