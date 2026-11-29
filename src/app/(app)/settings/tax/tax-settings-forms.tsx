"use client";

import { useActionState } from "react";
import {
  saveTaxProfileAction,
  saveTaxAccountMappingAction,
} from "@/lib/actions/tax";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const inputClass = "w-full rounded-md border bg-background px-3 py-2 text-sm";

function Status({ state }: { state: { ok: boolean; message?: string; error?: string } | undefined }) {
  if (!state) return null;
  return (
    <p className={`text-sm ${state.ok ? "text-green-700" : "text-red-600"}`}>
      {state.ok ? state.message : state.error}
    </p>
  );
}

interface Profile {
  legalForm: string | null;
  npwp: string | null;
  pkpStatus: boolean;
  pkpEffectiveDate: Date | null;
  pphFinalRegime: string | null;
  pphFinalEntityType: string | null;
  pphFinalRegistrationDate: Date | null;
  pphFinalExternalTurnoverConfirmed: boolean;
  pphFinalExternalTurnoverYtd: unknown;
  pphFinalSpouseTurnoverYtd: unknown;
  pphFinalNotes: string | null;
}

function dec(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
function day(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

export function TaxProfileForm({ profile }: { profile: Profile | null }) {
  const [state, formAction, pending] = useActionState(saveTaxProfileAction, undefined);
  return (
    <form action={formAction} className="grid gap-4 md:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="legalForm">Bentuk Badan Usaha</Label>
        <Input id="legalForm" name="legalForm" defaultValue={profile?.legalForm ?? ""}
          placeholder="OP / PT Perorangan / Koperasi / CV / PT" className={inputClass} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="npwp">NPWP / NIK</Label>
        <Input id="npwp" name="npwp" defaultValue={profile?.npwp ?? ""} className={inputClass} />
      </div>
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" name="pkpStatus" defaultChecked={profile?.pkpStatus ?? false} />
        Pengusaha Kena Pajak (PKP)
      </label>
      <div className="space-y-1.5">
        <Label htmlFor="pkpEffectiveDate">Tanggal Efektif PKP</Label>
        <Input id="pkpEffectiveDate" name="pkpEffectiveDate" type="date"
          defaultValue={day(profile?.pkpEffectiveDate ?? null)} className={inputClass} />
      </div>

      <fieldset className="space-y-3 rounded-md border p-4 md:col-span-2">
        <legend className="px-1 text-sm font-semibold">PPh Final UMKM (PP 55/2022 jo. PP 20/2026)</legend>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pphFinalRegime">Rezim</Label>
            <select id="pphFinalRegime" name="pphFinalRegime" defaultValue={profile?.pphFinalRegime ?? ""} className={inputClass}>
              <option value="">Tidak menggunakan</option>
              <option value="FINAL_UMKM">PPh Final 0,5%</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pphFinalEntityType">Jenis Subjek</Label>
            <select id="pphFinalEntityType" name="pphFinalEntityType" defaultValue={profile?.pphFinalEntityType ?? ""} className={inputClass}>
              <option value="">—</option>
              <option value="WP_OP">WP Orang Pribadi</option>
              <option value="PT_OP">PT Perorangan</option>
              <option value="KOPERASI">Koperasi</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pphFinalRegistrationDate">Tanggal Pendirian/pendaftaran NPWP</Label>
            <Input id="pphFinalRegistrationDate" name="pphFinalRegistrationDate" type="date"
              defaultValue={day(profile?.pphFinalRegistrationDate ?? null)} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pphFinalExternalTurnoverYtd">Omzet usaha lain (YTD, di luar perusahaan ini)</Label>
            <Input id="pphFinalExternalTurnoverYtd" name="pphFinalExternalTurnoverYtd" type="number" min="0"
              defaultValue={dec(profile?.pphFinalExternalTurnoverYtd)} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pphFinalSpouseTurnoverYtd">Omzet pasangan + PT OP pasangan (YTD)</Label>
            <Input id="pphFinalSpouseTurnoverYtd" name="pphFinalSpouseTurnoverYtd" type="number" min="0"
              defaultValue={dec(profile?.pphFinalSpouseTurnoverYtd)} className={inputClass} />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" name="pphFinalExternalTurnoverConfirmed"
              defaultChecked={profile?.pphFinalExternalTurnoverConfirmed ?? false} />
            Saya mengonfirmasi data omzet eksternal di atas sudah benar
          </label>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pphFinalNotes">Catatan kelayakan</Label>
          <textarea id="pphFinalNotes" name="pphFinalNotes" rows={2} defaultValue={profile?.pphFinalNotes ?? ""} className={inputClass} />
        </div>
      </fieldset>

      <div className="flex items-center gap-3 md:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Menyimpan…" : "Simpan Profil"}</Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function TaxMappingForm({
  purpose, label, accountId, accounts, disabled,
}: {
  purpose: string;
  label: string;
  accountId: string;
  accounts: { id: string; code: string; name: string; type: string }[];
  disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveTaxAccountMappingAction, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="purpose" value={purpose} />
      <div className="min-w-56 flex-1 space-y-1">
        <Label>{label}</Label>
        <select name="accountId" defaultValue={accountId} disabled={disabled} className={inputClass}>
          <option value="">— pilih akun —</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.type})</option>
          ))}
        </select>
      </div>
      {!disabled && (
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "…" : "Simpan"}
        </Button>
      )}
      <Status state={state} />
    </form>
  );
}
