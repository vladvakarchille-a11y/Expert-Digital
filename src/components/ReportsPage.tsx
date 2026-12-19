import { useEffect, useState } from 'react';
import {
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  RotateCcw,
  BarChart3,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { exportToCSV, exportToPDF, exportToXLSX } from '../lib/dataExport.ts';
import { formatCurrency, formatDisplayDate } from '../lib/utils.ts';
import type { Client, ReportsData, ServicePackage } from '../types/models.ts';
import { Button, Card, EmptyState, Input, Select, Skeleton, StatusText } from './ui/primitives.tsx';

type ReportTab = 'revenue' | 'clients' | 'employees' | 'packages' | 'payments' | 'projects';

const TABS: { id: ReportTab; label: string }[] = [
  { id: 'revenue', label: 'Financier & Revenus' },
  { id: 'clients', label: 'Acquisition clients' },
  { id: 'employees', label: 'Personnel' },
  { id: 'packages', label: 'Performance packs' },
  { id: 'payments', label: 'Suivi paiements' },
  { id: 'projects', label: 'Projets' },
];

export function ReportsPage() {
  const { currency, dateFormat, language, settings } = useApp();

  const [activeTab, setActiveTab] = useState<ReportTab>('revenue');
  const [data, setData] = useState<ReportsData | null>(null);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [clientsList, setClientsList] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    year: '',
    month: '',
    packageId: '',
    clientId: '',
    paymentStatus: 'all',
  });

  const loadRefs = async () => {
    const [pRes, cRes] = await Promise.all([authFetch('/api/packages'), authFetch('/api/clients')]);
    if (pRes.ok) {
      const d = await pRes.json();
      setPackages(d.packages ?? []);
    }
    if (cRes.ok) {
      const d = await cRes.json();
      setClientsList(d.clients ?? []);
    }
  };

  const loadReport = async (f = filters) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (f.startDate) qs.set('startDate', f.startDate);
      if (f.endDate) qs.set('endDate', f.endDate);
      if (f.year) qs.set('year', f.year);
      if (f.month) qs.set('month', f.month);
      if (f.packageId) qs.set('packageId', f.packageId);
      if (f.clientId) qs.set('clientId', f.clientId);
      if (f.paymentStatus && f.paymentStatus !== 'all') qs.set('paymentStatus', f.paymentStatus);

      const res = await authFetch(`/api/reports?${qs.toString()}`);
      if (!res.ok) throw new Error('Erreur lors du chargement du rapport.');
      const json: ReportsData = await res.json();
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRefs();
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetFilters = () => {
    const empty = {
      startDate: '',
      endDate: '',
      year: '',
      month: '',
      packageId: '',
      clientId: '',
      paymentStatus: 'all',
    };
    setFilters(empty);
    loadReport(empty);
  };

  const getExportTable = (): { title: string; headers: string[]; rows: (string | number)[][] } => {
    if (!data) return { title: 'Rapport', headers: [], rows: [] };
    switch (activeTab) {
      case 'clients':
        return {
          title: 'Rapport d’Acquisition Clients',
          headers: ['ID', 'Entreprise / Client', 'Contact', 'E-mail', 'Pack', 'Montant Contrat', 'Paiement', 'Statut', 'Inscription'],
          rows: data.clients.map((c) => [
            c.clientCode,
            c.companyName,
            c.contactPerson,
            c.email,
            c.packageCode || '—',
            Number(c.contractAmount || 0),
            c.paymentStatus,
            c.status,
            c.registrationDate,
          ]),
        };
      case 'employees':
        return {
          title: 'Statistiques du Personnel',
          headers: ['ID', 'Nom', 'Poste', 'Département', 'Contrat', 'E-mail', 'Salaire Mensuel', 'Statut'],
          rows: data.employees.map((e) => [
            e.employeeCode,
            `${e.firstName} ${e.lastName}`,
            e.position,
            e.department,
            e.employmentType,
            e.email,
            Number(e.monthlySalary || 0),
            e.status,
          ]),
        };
      case 'packages':
        return {
          title: 'Rapport de Performance des Packs',
          headers: ['Code', 'Service', 'Clients', 'Projets', 'Volume Contrats', 'Actif'],
          rows: data.packagePerformance.map((p) => [
            p.code,
            p.title,
            p.clientCount,
            p.projectCount,
            p.revenue,
            p.active ? 'Oui' : 'Non',
          ]),
        };
      case 'payments':
        return {
          title: 'Rapport de Suivi des Paiements',
          headers: ['ID', 'Client', 'Montant', 'Date', 'Méthode', 'Référence', 'Statut'],
          rows: data.payments.map((p) => [
            p.paymentCode,
            p.clientName || '—',
            Number(p.amount || 0),
            p.paymentDate,
            p.method,
            p.reference || '—',
            p.status,
          ]),
        };
      case 'projects':
        return {
          title: 'Rapport d’Avancement des Projets',
          headers: ['ID', 'Titre', 'Client', 'Pack', 'Responsable', 'Budget', 'Début', 'Échéance', 'Statut'],
          rows: data.projects.map((p) => [
            p.projectCode,
            p.title,
            p.clientName || '—',
            p.packageTitle || '—',
            p.employeeName || '—',
            Number(p.budget || 0),
            p.startDate,
            p.deadline || '—',
            p.status,
          ]),
        };
      default:
        return {
          title: 'Rapport Financier Mensuel',
          headers: ['Mois', `Revenus (${currency})`, `Charges (${currency})`, `Résultat (${currency})`, 'Nouveaux Clients'],
          rows: data.monthlyRevenue.map((m) => [m.month, m.revenue, m.expenses, m.profit, m.clients]),
        };
    }
  };

  const exportCSV = () => {
    const { title, headers, rows } = getExportTable();
    if (!rows.length) {
      toast.info('Aucune donnée à exporter.');
      return;
    }
    const filename = `expert-digital-${activeTab}-${new Date().toISOString().slice(0, 10)}.csv`;
    exportToCSV(filename, headers, rows);
    toast.success(`${title} exporté en CSV.`);
  };

  const exportXLSX = () => {
    if (!data) return;
    const { headers, rows } = getExportTable();
    const filename = `expert-digital-${activeTab}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    exportToXLSX(filename, activeTab.toUpperCase(), headers, rows, [
      ['Indicateur', 'Valeur'],
      ['Entreprise', settings?.companyName || 'Expert Digital'],
      ['Date génération', new Date().toLocaleDateString('fr-FR')],
      ['Revenu total', data.summary.totalRevenue],
      ['Paiements en attente', data.summary.pendingAmount],
      ['Total clients', data.summary.totalClients],
      ['Total employés', data.summary.totalEmployees],
      ['Taux réalisation projets (%)', data.summary.completionRate],
    ]);
    toast.success('Fichier Excel (XLSX) généré.');
  };

  const exportPDF = () => {
    if (!data) return;
    const { title, headers, rows } = getExportTable();
    const filename = `expert-digital-${activeTab}-${new Date().toISOString().slice(0, 10)}.pdf`;
    exportToPDF({
      filename,
      title,
      companyName: settings?.companyName || 'EXPERT DIGITAL',
      summaryLine: `Revenu: ${formatCurrency(data.summary.totalRevenue, currency)}  |  En attente: ${formatCurrency(data.summary.pendingAmount, currency)}  |  Clients: ${data.summary.totalClients}  |  Employes: ${data.summary.totalEmployees}  |  Projets termines: ${data.summary.completionRate}%`,
      headers,
      rows,
      orientation: 'landscape',
    });
    toast.success('Rapport PDF généré.');
  };

  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Business Reports' : 'Rapports & Analyses'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Filtrez vos indicateurs d’activité et exportez vos rapports en PDF, Excel ou CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={exportCSV}>
            <FileText className="h-3.5 w-3.5" />
            CSV
          </Button>
          <Button size="sm" variant="outline" onClick={exportXLSX}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel (XLSX)
          </Button>
          <Button size="sm" variant="secondary" onClick={exportPDF}>
            <FileDown className="h-3.5 w-3.5" />
            Exporter PDF
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-medium text-slate-500">
          <Filter className="h-3.5 w-3.5" />
          Filtres de rapport
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <Input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
            title="Date début"
          />
          <Input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
            title="Date fin"
          />
          <Select value={filters.month} onChange={(e) => setFilters((f) => ({ ...f, month: e.target.value }))}>
            <option value="">Tous les mois</option>
            {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m, i) => (
              <option key={m} value={m}>
                {['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][i]}
              </option>
            ))}
          </Select>
          <Select value={filters.year} onChange={(e) => setFilters((f) => ({ ...f, year: e.target.value }))}>
            <option value="">Toutes années</option>
            {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </Select>
          <Select value={filters.packageId} onChange={(e) => setFilters((f) => ({ ...f, packageId: e.target.value }))}>
            <option value="">Tous les packs</option>
            {packages.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.code}
              </option>
            ))}
          </Select>
          <Select value={filters.clientId} onChange={(e) => setFilters((f) => ({ ...f, clientId: e.target.value }))}>
            <option value="">Tous les clients</option>
            {clientsList.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.companyName}
              </option>
            ))}
          </Select>
          <Select value={filters.paymentStatus} onChange={(e) => setFilters((f) => ({ ...f, paymentStatus: e.target.value }))}>
            <option value="all">Tous paiements</option>
            <option value="Paid">Payé</option>
            <option value="Partially Paid">Partiel</option>
            <option value="Pending">En attente</option>
          </Select>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" />
            Réinitialiser
          </Button>
          <Button size="sm" onClick={() => loadReport(filters)}>
            Appliquer les filtres
          </Button>
        </div>
      </Card>

      {/* Summary strip */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500">Revenus encaissés</p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#101828] dark:text-white">
              {formatCurrency(data.summary.totalRevenue, currency)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Paiements en attente</p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatCurrency(data.summary.pendingAmount, currency)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Masse salariale mensuelle</p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#101828] dark:text-white">
              {formatCurrency(data.summary.totalPayroll, currency)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Taux de complétion</p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
              {data.summary.completionRate}%
            </p>
          </Card>
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 w-fit dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-white text-[#101828] shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Report Content */}
      <Card className="overflow-hidden">
        {loading || !data ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-60 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : activeTab === 'revenue' ? (
          <div className="p-6 space-y-6">
            <div className="h-[280px]">
              {data.monthlyRevenue.some((m) => m.revenue > 0 || m.expenses > 0) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthlyRevenue}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(val) => formatCurrency(Number(val ?? 0), currency)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="revenue" name="Revenus" fill="#2563EB" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" name="Dépenses" fill="#64748B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="profit" name="Résultat net" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState
                  icon={BarChart3}
                  title="Aucune donnée financière sur cette période"
                  description="Les barres apparaîtront dès l’enregistrement de paiements ou contrats payés."
                />
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                    <th className="px-4 py-3">Mois</th>
                    <th className="px-4 py-3 text-right">Revenus</th>
                    <th className="px-4 py-3 text-right">Dépenses</th>
                    <th className="px-4 py-3 text-right">Résultat</th>
                    <th className="px-4 py-3 text-right">Nouveaux clients</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.monthlyRevenue.map((m) => (
                    <tr key={m.month}>
                      <td className="px-4 py-2.5 font-medium">{m.month}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatCurrency(m.revenue, currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatCurrency(m.expenses, currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrency(m.profit, currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{m.clients}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'clients' ? (
          <div className="overflow-x-auto">
            {data.clients.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={BarChart3} title="Aucun client" description="Ajustez vos filtres ou ajoutez un client." />
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Pack</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Paiement</th>
                    <th className="px-4 py-3">Inscription</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.clients.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{c.clientCode}</td>
                      <td className="px-4 py-3 font-medium">{c.companyName}</td>
                      <td className="px-4 py-3 text-xs">{c.packageCode || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(c.contractAmount, currency)}</td>
                      <td className="px-4 py-3"><StatusText status={c.paymentStatus} /></td>
                      <td className="px-4 py-3 text-xs tabular-nums">{formatDisplayDate(c.registrationDate, dateFormat, language)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : activeTab === 'employees' ? (
          <div className="overflow-x-auto">
            {data.employees.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={BarChart3} title="Aucun employé" description="Ajoutez des collaborateurs pour voir ce rapport." />
              </div>
            ) : (
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Nom complet</th>
                    <th className="px-4 py-3">Poste</th>
                    <th className="px-4 py-3">Département</th>
                    <th className="px-4 py-3 text-right">Salaire</th>
                    <th className="px-4 py-3">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.employees.map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{e.employeeCode}</td>
                      <td className="px-4 py-3 font-medium">{e.firstName} {e.lastName}</td>
                      <td className="px-4 py-3 text-xs">{e.position}</td>
                      <td className="px-4 py-3 text-xs">{e.department}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {e.monthlySalary ? formatCurrency(e.monthlySalary, currency) : '—'}
                      </td>
                      <td className="px-4 py-3"><StatusText status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : activeTab === 'packages' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3 text-right">Clients</th>
                  <th className="px-4 py-3 text-right">Projets</th>
                  <th className="px-4 py-3 text-right">Volume contrats</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.packagePerformance.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{p.code}</td>
                    <td className="px-4 py-3 font-medium">{p.title}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{p.clientCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{p.projectCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(p.revenue, currency)}</td>
                    <td className="px-4 py-3"><StatusText status={p.active ? 'Active' : 'Inactive'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'payments' ? (
          <div className="overflow-x-auto">
            {data.payments.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={BarChart3} title="Aucun paiement" description="Les paiements enregistrés s’afficheront ici." />
              </div>
            ) : (
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Méthode</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.payments.map((pay) => (
                    <tr key={pay.id}>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{pay.paymentCode}</td>
                      <td className="px-4 py-3 font-medium">{pay.clientName || '—'}</td>
                      <td className="px-4 py-3 text-xs tabular-nums">{formatDisplayDate(pay.paymentDate, dateFormat, language)}</td>
                      <td className="px-4 py-3 text-xs">{pay.method}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(pay.amount, currency)}</td>
                      <td className="px-4 py-3"><StatusText status={pay.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {data.projects.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={BarChart3} title="Aucun projet" description="Les projets créés s’afficheront ici." />
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Projet</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Responsable</th>
                    <th className="px-4 py-3 text-right">Budget</th>
                    <th className="px-4 py-3">Échéance</th>
                    <th className="px-4 py-3">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.projects.map((prj) => (
                    <tr key={prj.id}>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{prj.projectCode}</td>
                      <td className="px-4 py-3 font-medium">{prj.title}</td>
                      <td className="px-4 py-3 text-xs">{prj.clientName || '—'}</td>
                      <td className="px-4 py-3 text-xs">{prj.employeeName || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(prj.budget, currency)}</td>
                      <td className="px-4 py-3 text-xs tabular-nums">{formatDisplayDate(prj.deadline, dateFormat, language)}</td>
                      <td className="px-4 py-3"><StatusText status={prj.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
