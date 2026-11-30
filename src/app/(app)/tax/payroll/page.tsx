import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getEmployees, getPayrollHistory } from "@/lib/queries/tax";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatIDR } from "@/lib/format";
import { PayrollControls, EmployeeForm } from "./payroll-controls";

export const metadata: Metadata = { title: "PPh 21 Payroll" };
export const dynamic = "force-dynamic";

export default async function PayrollPage() {
  const user = await requirePagePermission("tax.view");
  const [employees, runs] = await Promise.all([
    getEmployees(user.companyId),
    getPayrollHistory(user.companyId),
  ]);
  const canManage = user.role === "OWNER" || user.role === "FINANCE";
  const period = new Date().toISOString().slice(0, 7);
  const postedThisPeriod = runs.some((r) => r.period === period && r.status === "POSTED");
  const activeEmployees = employees.filter((e) => e.isActive);

  return (
    <div className="space-y-6">
      <PageHeader
        title="PPh 21 Payroll"
        description="Penghitungan TER bulanan / rekonsiliasi tahunan Pasal 17 (PP 58/2023 jo. PMK 168/2023)"
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href="/tax/export?report=payroll" download>
              <Download className="size-3.5" /> CSV
            </a>
          </Button>
        }
      />

      <SectionCard title={`Jalankan payroll ${period}`}>
        {canManage ? (
          <PayrollControls
            period={period}
            disabled={postedThisPeriod || activeEmployees.length === 0}
            employees={activeEmployees.map((e) => ({
              id: e.id, fullName: e.fullName, ptkpStatus: e.ptkpStatus, recipientType: e.recipientType,
            }))}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Hanya OWNER/FINANCE yang dapat memposting payroll.</p>
        )}
        {activeEmployees.length === 0 && (
          <p className="mt-2 text-sm text-amber-700">Belum ada profil karyawan aktif — tambahkan di bawah.</p>
        )}
      </SectionCard>

      <SectionCard title="Profil Karyawan / Penerima">
        <div className="mb-4 space-y-3">
          {employees.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
              <EmployeeForm employee={e} canManage={canManage} />
            </div>
          ))}
          {canManage && <EmployeeForm canManage />}
        </div>
      </SectionCard>

      <SectionCard title="Riwayat payroll">
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada payroll.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Periode</TableHead>
                <TableHead>Metode</TableHead>
                <TableHead>Bruto</TableHead>
                <TableHead>PPh 21</TableHead>
                <TableHead>Net</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.period}</TableCell>
                  <TableCell className="text-xs">{r.method} · {r.lines.length} karyawan</TableCell>
                  <TableCell>Rp {formatIDR(Number(r.totalGross))}</TableCell>
                  <TableCell>Rp {formatIDR(Number(r.totalTax))}</TableCell>
                  <TableCell>Rp {formatIDR(Number(r.totalNet))}</TableCell>
                  <TableCell><Badge variant={r.status === "POSTED" ? "default" : "secondary"}>{r.status}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}
