import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  TrendingUp,
  TrendingDown,
  Wallet,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
  Pencil,
  Trash2,
  Download,
  FileSpreadsheet,
  BarChart3,
  RefreshCw,
  Users,
  ExternalLink,
  Calendar,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatCurrency, formatDisplayDate, todayISO } from '../lib/utils.ts';
import type {
  CompanySettings,
  Expense,
  FinanceOverviewResponse,
  Revenue,
} from '../types/models.ts';
import {
  AnimatedNumber,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from './ui/primitives.tsx';

type FinanceTab = 'overview' | 'revenues' | 'expenses' | 'ledger';

const EXPENSE_CATEGORIES = [
  'Opérations',
  'Logiciels & Outils SaaS',
  'Publicité & Marketing',
  'Sous-traitance & Freelance',
  'Loyer & Charges',
  'Salaires & Primes',
  'Matériel & Équipement',
  'Déplacements',
  'Banque & Frais',
  'Impôts & Taxes',
  'Autre dépense',
];

const REVENUE_CATEGORIES = [
  'Prestation ponctuelle',
  'Conseil & Audit',
  'Formation',
  'Partenariat / Affiliation',
  'Licence / Abonnement',
  'Commission',
  'Autre revenu',
];

const PAYMENT_METHODS = [
  'Virement bancaire',
  'Chèque',
  'Espèces',
  'Carte bancaire',
  'Prélèvement',
  'Autre',
];

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function formatPdfMoney(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  const neg = safe < 0;
  const abs = Math.abs(safe).toFixed(2);
  const [intPart, decPart] = abs.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '- ' : ''}${formattedInt},${decPart} ${currency || 'MAD'}`;
}

function exportFinanceReportPdf(
  overview: FinanceOverviewResponse,
  settings: CompanySettings | null,
  currency: string,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const agencyName = settings?.companyName?.trim() || 'EXPERT DIGITAL';

  doc.setFillColor(16, 24, 40);
  doc.rect(0, 0, pageWidth, 38, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 38, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(agencyName.toUpperCase(), margin, 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text('Rapport financier — Revenus, Dépenses & Bénéfices', margin, 24);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`BILAN ${overview.year}`, pageWidth - margin, 18, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(147, 197, 253);
  doc.text(
    overview.includePayroll ? 'Masse salariale incluse' : 'Flux enregistrés uniquement',
    pageWidth - margin,
    25,
    { align: 'right' },
  );

  // KPI strip
  const y = 48;
  const kpiW = (pageWidth - margin * 2 - 9) / 4;
  const kpiItems = [
    { l: 'REVENUS ENCAISSÉS', v: formatPdfMoney(overview.kpis.totalRevenue, currency) },
    { l: 'DÉPENSES TOTALES', v: formatPdfMoney(overview.kpis.totalExpenses, currency) },
    { l: 'BÉNÉFICE NET', v: formatPdfMoney(overview.kpis.netProfit, currency) },
    { l: 'MARGE NETTE', v: `${overview.kpis.profitMargin.toFixed(1)}%` },
  ];

  kpiItems.forEach((item, idx) => {
    const x = margin + idx * (kpiW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, kpiW, 20, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(item.l, x + 3.5, y + 6.5);
    doc.setFontSize(9.5);
    doc.setTextColor(16, 24, 40);
    doc.text(item.v, x + 3.5, y + 14.5);
  });

  // Monthly P&L table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(16, 24, 40);
  doc.text(`Compte de résultat mensuel (${overview.year})`, margin, y + 30);

  autoTable(doc, {
    startY: y + 34,
    margin: { left: margin, right: margin },
    head: [['Mois', 'Paiements clients', 'Autres revenus', 'Total Revenus', 'Dépenses', 'Bénéfice net', 'Marge']],
    body: overview.monthly.map((m) => [
      m.label,
      formatPdfMoney(m.clientPayments, currency),
      formatPdfMoney(m.directRevenues, currency),
      formatPdfMoney(m.revenue, currency),
      formatPdfMoney(m.expenses, currency),
      formatPdfMoney(m.profit, currency),
      `${m.margin.toFixed(1)}%`,
    ]),
    foot: [
      [
        'TOTAL',
        formatPdfMoney(overview.kpis.clientPaymentsTotal, currency),
        formatPdfMoney(overview.kpis.directRevenuesTotal, currency),
        formatPdfMoney(overview.kpis.totalRevenue, currency),
        formatPdfMoney(overview.kpis.totalExpenses, currency),
        formatPdfMoney(overview.kpis.netProfit, currency),
        `${overview.kpis.profitMargin.toFixed(1)}%`,
      ],
    ],
    theme: 'plain',
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold', cellPadding: 2.8 },
    bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], cellPadding: 2.5, lineColor: [226, 232, 240], lineWidth: { bottom: 0.2 } },
    footStyles: { fillColor: [16, 24, 40], textColor: [255, 255, 255], fontSize: 7.6, fontStyle: 'bold', cellPadding: 3 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
    },
  });

  // Expense breakdown
  const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  let nextY = (lastTable?.finalY ?? 150) + 10;
  if (overview.expenseBreakdown.length > 0) {
    if (nextY > pageHeight - 60) {
      doc.addPage();
      nextY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(16, 24, 40);
    doc.text('Répartition des dépenses par catégorie', margin, nextY);

    autoTable(doc, {
      startY: nextY + 4,
      margin: { left: margin, right: margin },
      head: [['Catégorie', 'Opérations', 'Montant', 'Part (%)']],
      body: overview.expenseBreakdown.map((e) => [
        e.name,
        String(e.count),
        formatPdfMoney(e.value, currency),
        `${e.percentage.toFixed(1)}%`,
      ]),
      theme: 'plain',
      headStyles: { fillColor: [16, 24, 40], textColor: [255, 255, 255], fontSize: 7.8, fontStyle: 'bold', cellPadding: 2.8 },
      bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59], cellPadding: 2.6, lineColor: [226, 232, 240], lineWidth: { bottom: 0.2 } },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'right' },
      },
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${agencyName} • Rapport financier ${overview.year}`, margin, pageHeight - 8);
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  doc.save(`rapport_financier_${overview.year}.pdf`);
}

interface ExpenseFormState {
  id: number | null;
  title: string;
  category: string;
  vendor: string;
  amount: string;
  expenseDate: string;
  paymentMethod: string;
  reference: string;
  status: 'Paid' | 'Pending';
  isRecurring: boolean;
  notes: string;
}

interface RevenueFormState {
  id: number | null;
  title: string;
  category: string;
  source: string;
  amount: string;
  revenueDate: string;
  paymentMethod: string;
  reference: string;
  status: 'Received' | 'Pending';
  notes: string;
}

const EMPTY_EXPENSE: ExpenseFormState = {
  id: null,
  title: '',
  category: 'Opérations',
  vendor: '',
  amount: '',
  expenseDate: todayISO(),
  paymentMethod: 'Virement bancaire',
  reference: '',
  status: 'Paid',
  isRecurring: false,
  notes: '',
};

const EMPTY_REVENUE: RevenueFormState = {
  id: null,
  title: '',
  category: 'Prestation ponctuelle',
  source: '',
  amount: '',
  revenueDate: todayISO(),
  paymentMethod: 'Virement bancaire',
  reference: '',
  status: 'Received',
  notes: '',
};

export function FinancesPage() {
  const { settings, currency, dateFormat, language, triggerRefresh, setActiveRoute } = useApp();

  const [tab, setTab] = useState<FinanceTab>('overview');
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [includePayroll, setIncludePayroll] = useState(false);

  const [overview, setOverview] = useState<FinanceOverviewResponse | null>(null);
  const [directRevenues, setDirectRevenues] = useState<Revenue[]>([]);
  const [expensesList, setExpensesList] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('ALL');
  const [expenseStatusFilter, setExpenseStatusFilter] = useState<'ALL' | 'Paid' | 'Pending'>('ALL');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'ALL' | 'inflow' | 'outflow'>('ALL');

  // Modals
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState<ExpenseFormState>(EMPTY_EXPENSE);
  const [savingExpense, setSavingExpense] = useState(false);

  const [revenueModalOpen, setRevenueModalOpen] = useState(false);
  const [revenueForm, setRevenueForm] = useState<RevenueFormState>(EMPTY_REVENUE);
  const [savingRevenue, setSavingRevenue] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'expense' | 'revenue'; id: number; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, revRes, expRes] = await Promise.all([
        authFetch(`/api/finances/overview?year=${year}&includePayroll=${includePayroll}`),
        authFetch('/api/revenues'),
        authFetch('/api/expenses'),
      ]);
      if (ovRes.ok) {
        const d: FinanceOverviewResponse = await ovRes.json();
        setOverview(d);
      }
      if (revRes.ok) {
        const d = await revRes.json();
        setDirectRevenues(d.revenues || []);
      }
      if (expRes.ok) {
        const d = await expRes.json();
        setExpensesList(d.expenses || []);
      }
    } catch {
      toast.error('Impossible de charger les données financières.');
    } finally {
      setLoading(false);
    }
  }, [year, includePayroll]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Expense handlers
  const openCreateExpense = () => {
    setExpenseForm({ ...EMPTY_EXPENSE, expenseDate: todayISO() });
    setExpenseModalOpen(true);
  };

  const openEditExpense = (e: Expense) => {
    setExpenseForm({
      id: e.id,
      title: e.title,
      category: e.category || 'Opérations',
      vendor: e.vendor || '',
      amount: String(Number(e.amount || 0)),
      expenseDate: e.expenseDate,
      paymentMethod: e.paymentMethod || 'Virement bancaire',
      reference: e.reference || '',
      status: e.status === 'Pending' ? 'Pending' : 'Paid',
      isRecurring: Boolean(e.isRecurring),
      notes: e.notes || '',
    });
    setExpenseModalOpen(true);
  };

  const handleSaveExpense = async () => {
    if (!expenseForm.title.trim()) {
      toast.error('Veuillez saisir l’intitulé de la dépense.');
      return;
    }
    const amt = Number(expenseForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Veuillez saisir un montant valide supérieur à 0.');
      return;
    }
    setSavingExpense(true);
    try {
      const res = await authFetch(
        expenseForm.id ? `/api/expenses/${expenseForm.id}` : '/api/expenses',
        {
          method: expenseForm.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: expenseForm.title.trim(),
            category: expenseForm.category,
            vendor: expenseForm.vendor.trim() || null,
            amount: amt,
            expenseDate: expenseForm.expenseDate,
            paymentMethod: expenseForm.paymentMethod,
            reference: expenseForm.reference.trim() || null,
            status: expenseForm.status,
            isRecurring: expenseForm.isRecurring,
            notes: expenseForm.notes.trim() || null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Enregistrement impossible.');
        return;
      }
      toast.success(expenseForm.id ? 'Dépense mise à jour.' : 'Dépense enregistrée.');
      setExpenseModalOpen(false);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur réseau.');
    } finally {
      setSavingExpense(false);
    }
  };

  // Revenue handlers
  const openCreateRevenue = () => {
    setRevenueForm({ ...EMPTY_REVENUE, revenueDate: todayISO() });
    setRevenueModalOpen(true);
  };

  const openEditRevenue = (r: Revenue) => {
    setRevenueForm({
      id: r.id,
      title: r.title,
      category: r.category || 'Autre revenu',
      source: r.source || '',
      amount: String(Number(r.amount || 0)),
      revenueDate: r.revenueDate,
      paymentMethod: r.paymentMethod || 'Virement bancaire',
      reference: r.reference || '',
      status: r.status === 'Pending' ? 'Pending' : 'Received',
      notes: r.notes || '',
    });
    setRevenueModalOpen(true);
  };

  const handleSaveRevenue = async () => {
    if (!revenueForm.title.trim()) {
      toast.error('Veuillez saisir l’intitulé du revenu.');
      return;
    }
    const amt = Number(revenueForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Veuillez saisir un montant valide supérieur à 0.');
      return;
    }
    setSavingRevenue(true);
    try {
      const res = await authFetch(
        revenueForm.id ? `/api/revenues/${revenueForm.id}` : '/api/revenues',
        {
          method: revenueForm.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: revenueForm.title.trim(),
            category: revenueForm.category,
            source: revenueForm.source.trim() || null,
            amount: amt,
            revenueDate: revenueForm.revenueDate,
            paymentMethod: revenueForm.paymentMethod,
            reference: revenueForm.reference.trim() || null,
            status: revenueForm.status,
            notes: revenueForm.notes.trim() || null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Enregistrement impossible.');
        return;
      }
      toast.success(revenueForm.id ? 'Revenu mis à jour.' : 'Revenu enregistré.');
      setRevenueModalOpen(false);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur réseau.');
    } finally {
      setSavingRevenue(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url =
        deleteTarget.kind === 'expense'
          ? `/api/expenses/${deleteTarget.id}`
          : `/api/revenues/${deleteTarget.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || 'Suppression impossible.');
        return;
      }
      toast.success(
        deleteTarget.kind === 'expense' ? 'Dépense supprimée.' : 'Revenu supprimé.',
      );
      setDeleteTarget(null);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur réseau.');
    } finally {
      setDeleting(false);
    }
  };

  // Filtered lists
  const yearStr = String(year);

  const filteredExpenses = useMemo(() => {
    const term = search.trim().toLowerCase();
    return expensesList.filter((e) => {
      if (!e.expenseDate?.startsWith(yearStr)) return false;
      if (expenseCategoryFilter !== 'ALL' && e.category !== expenseCategoryFilter) return false;
      if (expenseStatusFilter !== 'ALL' && (e.status || 'Paid') !== expenseStatusFilter) return false;
      if (!term) return true;
      return (
        e.title.toLowerCase().includes(term) ||
        e.category.toLowerCase().includes(term) ||
        (e.vendor || '').toLowerCase().includes(term) ||
        (e.reference || '').toLowerCase().includes(term)
      );
    });
  }, [expensesList, yearStr, expenseCategoryFilter, expenseStatusFilter, search]);

  const filteredRevenues = useMemo(() => {
    const term = search.trim().toLowerCase();
    return directRevenues.filter((r) => {
      if (!r.revenueDate?.startsWith(yearStr)) return false;
      if (!term) return true;
      return (
        r.revenueCode.toLowerCase().includes(term) ||
        r.title.toLowerCase().includes(term) ||
        r.category.toLowerCase().includes(term) ||
        (r.source || '').toLowerCase().includes(term)
      );
    });
  }, [directRevenues, yearStr, search]);

  const filteredLedger = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = overview?.ledger ?? [];
    return list.filter((row) => {
      if (ledgerTypeFilter !== 'ALL' && row.type !== ledgerTypeFilter) return false;
      if (!term) return true;
      return (
        row.code.toLowerCase().includes(term) ||
        row.title.toLowerCase().includes(term) ||
        row.category.toLowerCase().includes(term) ||
        row.counterparty.toLowerCase().includes(term)
      );
    });
  }, [overview, ledgerTypeFilter, search]);

  const exportLedgerCsv = () => {
    const list = overview?.ledger ?? [];
    if (list.length === 0) {
      toast.info('Aucune opération à exporter pour cette année.');
      return;
    }
    const headers = ['Date', 'Type', 'Code', 'Intitulé', 'Catégorie', 'Tiers', 'Méthode', 'Statut', 'Montant'];
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = list.map((r) => [
      r.date,
      r.type === 'inflow' ? 'Revenu' : 'Dépense',
      r.code,
      r.title,
      r.category,
      r.counterparty,
      r.method,
      r.status,
      (r.type === 'inflow' ? r.amount : -r.amount).toFixed(2),
    ]);
    const csv = `\uFEFF${[headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `journal_financier_${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Export CSV téléchargé.');
  };

  const kpis = overview?.kpis ?? {
    totalRevenue: 0,
    clientPaymentsTotal: 0,
    directRevenuesTotal: 0,
    pendingRevenue: 0,
    totalExpenses: 0,
    recordedExpensesTotal: 0,
    payrollAnnualized: 0,
    payrollMonthly: 0,
    pendingExpenses: 0,
    netProfit: 0,
    profitMargin: 0,
    bestMonth: null,
    avgMonthlyRevenue: 0,
    avgMonthlyExpenses: 0,
  };

  const availableYears = overview?.availableYears ?? [new Date().getFullYear()];
  const hasChartData = (overview?.monthly ?? []).some((m) => m.revenue > 0 || m.expenses > 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Finances & Profitability' : 'Finances & Rentabilité'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Manage revenues, expenses, net profit, and live financial analytics.'
              : 'Pilotez vos revenus, dépenses, bénéfices nets et statistiques financières en temps réel.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
            <Select
              value={String(year)}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-9 text-xs w-28 font-mono"
            >
              {availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </Select>
          </div>

          <button
            type="button"
            onClick={() => setIncludePayroll((v) => !v)}
            title={`Inclure la masse salariale active (${formatCurrency(kpis.payrollMonthly, currency)}/mois)`}
            className={cn(
              'h-9 inline-flex items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
              includePayroll
                ? 'border-[#2563EB] bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
            )}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Salaires {includePayroll ? 'inclus' : 'exclus'}</span>
          </button>

          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!overview}
            onClick={() => overview && exportFinanceReportPdf(overview, settings, currency)}
          >
            <Download className="h-3.5 w-3.5" />
            PDF
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={exportLedgerCsv}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            CSV
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={openCreateRevenue}>
            <Plus className="h-3.5 w-3.5 text-emerald-600" />
            Revenu
          </Button>
          <Button size="sm" className="h-9" onClick={openCreateExpense}>
            <Plus className="h-3.5 w-3.5" />
            Dépense
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Revenus encaissés ({year})
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalRevenue}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate tabular-nums">
                Clients : {formatCurrency(kpis.clientPaymentsTotal, currency)} • Autres :{' '}
                {formatCurrency(kpis.directRevenuesTotal, currency)}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <ArrowUpRight className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Dépenses totales ({year})
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalExpenses}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate tabular-nums">
                {includePayroll
                  ? `Charges : ${formatCurrency(kpis.recordedExpensesTotal, currency)} + Salaires`
                  : `Moy. mensuelle : ${formatCurrency(kpis.avgMonthlyExpenses, currency)}`}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <ArrowDownRight className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Bénéfice net ({year})
              </p>
              <p
                className={cn(
                  'mt-2 font-display text-2xl font-bold',
                  kpis.netProfit >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
                )}
              >
                <AnimatedNumber
                  value={kpis.netProfit}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate tabular-nums">
                {kpis.bestMonth
                  ? `Meilleur mois : ${kpis.bestMonth.label} (${formatCurrency(kpis.bestMonth.profit, currency)})`
                  : 'En attente de mouvements'}
              </p>
            </div>
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                kpis.netProfit >= 0
                  ? 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
              )}
            >
              {kpis.netProfit >= 0 ? (
                <TrendingUp className="h-5 w-5" />
              ) : (
                <TrendingDown className="h-5 w-5" />
              )}
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Marge bénéficiaire
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.profitMargin}
                  formatFn={(v) => `${v.toFixed(1)}%`}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate tabular-nums">
                {kpis.pendingRevenue > 0
                  ? `${formatCurrency(kpis.pendingRevenue, currency)} à encaisser`
                  : `Moy. rev. : ${formatCurrency(kpis.avgMonthlyRevenue, currency)}/mois`}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-[#7C3AED] dark:bg-purple-950/60 dark:text-purple-400">
              <Percent className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Tabs + Contextual Filters */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
            {[
              { id: 'overview' as FinanceTab, label: 'Statistiques & P&L' },
              { id: 'revenues' as FinanceTab, label: 'Revenus directs', count: filteredRevenues.length },
              { id: 'expenses' as FinanceTab, label: 'Dépenses', count: filteredExpenses.length },
              { id: 'ledger' as FinanceTab, label: 'Journal financier', count: overview?.ledger.length ?? 0 },
            ].map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                    active
                      ? 'bg-[#101828] text-white dark:bg-blue-600'
                      : 'text-slate-600 hover:bg-white hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white',
                  )}
                >
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span className={cn('font-mono text-[10.5px] tabular-nums', active ? 'text-blue-200' : 'text-slate-400')}>
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {tab !== 'overview' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[190px] sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher..."
                  className="pl-9 h-9 text-xs"
                />
              </div>

              {tab === 'expenses' && (
                <>
                  <Select
                    value={expenseCategoryFilter}
                    onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                    className="h-9 text-xs w-44"
                  >
                    <option value="ALL">Toutes catégories</option>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={expenseStatusFilter}
                    onChange={(e) => setExpenseStatusFilter(e.target.value as 'ALL' | 'Paid' | 'Pending')}
                    className="h-9 text-xs w-32"
                  >
                    <option value="ALL">Tous statuts</option>
                    <option value="Paid">Payée</option>
                    <option value="Pending">À payer</option>
                  </Select>
                </>
              )}

              {tab === 'ledger' && (
                <Select
                  value={ledgerTypeFilter}
                  onChange={(e) => setLedgerTypeFilter(e.target.value as 'ALL' | 'inflow' | 'outflow')}
                  className="h-9 text-xs w-36"
                >
                  <option value="ALL">Toutes opérations</option>
                  <option value="inflow">Entrées (+)</option>
                  <option value="outflow">Sorties (−)</option>
                </Select>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* TAB CONTENT */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-80 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      ) : tab === 'overview' ? (
        <div className="space-y-6">
          {/* Row 1: Monthly P&L Chart */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                  Évolution Revenus, Dépenses & Bénéfice net ({year})
                </h3>
                <p className="text-xs text-slate-500">
                  Comparaison mensuelle calculée à partir des paiements clients, revenus directs et dépenses.
                </p>
              </div>
              {includePayroll && (
                <span className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
                  Masse salariale incluse ({formatCurrency(kpis.payrollMonthly, currency)}/mois)
                </span>
              )}
            </div>

            {!hasChartData ? (
              <EmptyState
                icon={BarChart3}
                title={`Aucune donnée financière pour ${year}`}
                description="Enregistrez un paiement client, un revenu direct ou une dépense pour afficher les courbes de performance et le bénéfice net."
                actionLabel="Ajouter une dépense"
                onAction={openCreateExpense}
              />
            ) : (
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={overview?.monthly ?? []} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: unknown) => formatCurrency(Number(val ?? 0), currency)}
                      contentStyle={{
                        backgroundColor: '#101828',
                        border: 'none',
                        borderRadius: '10px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="revenue" name="Revenus" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="expenses" name="Dépenses" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Line
                      type="monotone"
                      dataKey="profit"
                      name="Bénéfice net"
                      stroke="#059669"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#059669' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Row 2: Breakdown Doughnuts + Margin */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Revenue Breakdown */}
            <Card className="p-5">
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white mb-1">
                Répartition des revenus par source
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Part des paiements clients et des revenus complémentaires.
              </p>
              {(overview?.revenueBreakdown.length ?? 0) === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Aucun revenu encaissé sur {year}.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-6 h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={overview?.revenueBreakdown}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={2}
                        >
                          {overview?.revenueBreakdown.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val: unknown) => formatCurrency(Number(val ?? 0), currency)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="sm:col-span-6 space-y-2.5">
                    {overview?.revenueBreakdown.map((entry) => (
                      <div key={entry.name} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
                          <span className="text-slate-700 dark:text-slate-300 truncate">{entry.name}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-semibold text-[#101828] dark:text-white tabular-nums">
                            {formatCurrency(entry.value, currency)}
                          </p>
                          <p className="text-[10.5px] text-slate-400 tabular-nums">{entry.percentage}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            {/* Expense Breakdown */}
            <Card className="p-5">
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white mb-1">
                Répartition des dépenses par catégorie
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Structure des coûts et postes de dépenses dominants.
              </p>
              {(overview?.expenseBreakdown.length ?? 0) === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Aucune dépense enregistrée sur {year}.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-6 h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={overview?.expenseBreakdown}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={2}
                        >
                          {overview?.expenseBreakdown.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val: unknown) => formatCurrency(Number(val ?? 0), currency)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="sm:col-span-6 space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {overview?.expenseBreakdown.map((entry) => (
                      <div key={entry.name} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
                          <span className="text-slate-700 dark:text-slate-300 truncate">{entry.name}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-semibold text-[#101828] dark:text-white tabular-nums">
                            {formatCurrency(entry.value, currency)}
                          </p>
                          <p className="text-[10.5px] text-slate-400 tabular-nums">{entry.percentage}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Row 3: Margin Curve + Top Clients */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7 p-5">
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white mb-1">
                Évolution de la marge bénéficiaire (%)
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Rentabilité mensuelle nette en pourcentage du chiffre d’affaires.
              </p>
              {!hasChartData ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  En attente de données mensuelles.
                </div>
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overview?.monthly ?? []} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="marginGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#7C3AED" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} unit="%" />
                      <Tooltip formatter={(val: unknown) => `${Number(val ?? 0).toFixed(1)}%`} />
                      <Area
                        type="monotone"
                        dataKey="margin"
                        name="Marge nette"
                        stroke="#7C3AED"
                        strokeWidth={2}
                        fill="url(#marginGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5 p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    Top clients ({year})
                  </h3>
                  <p className="text-xs text-slate-500">Contribution aux revenus encaissés.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoute('payments')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
                >
                  Paiements
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              {(overview?.topClients.length ?? 0) === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Aucun paiement client enregistré sur {year}.
                </div>
              ) : (
                <div className="space-y-3">
                  {overview?.topClients.map((cl) => {
                    const share =
                      kpis.clientPaymentsTotal > 0
                        ? Math.round((cl.totalPaid / kpis.clientPaymentsTotal) * 100)
                        : 0;
                    return (
                      <div key={cl.clientId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[#101828] dark:text-white truncate">
                            {cl.clientName}
                          </span>
                          <span className="font-mono font-semibold text-[#101828] dark:text-white tabular-nums shrink-0">
                            {formatCurrency(cl.totalPaid, currency)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#2563EB]"
                              style={{ width: `${share}%` }}
                            />
                          </div>
                          <span className="font-mono text-[10.5px] text-slate-400 tabular-nums w-8 text-right">
                            {share}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : tab === 'revenues' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="text-slate-600 dark:text-slate-300">
              Les paiements clients (<strong>{formatCurrency(kpis.clientPaymentsTotal, currency)}</strong> sur {year}) sont automatiquement synchronisés depuis le module{' '}
              <button
                type="button"
                onClick={() => setActiveRoute('payments')}
                className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                Paiements
              </button>
              . Ajoutez ici vos autres revenus (conseil, formation, affiliation, prestations ponctuelles).
            </span>
            <Button size="sm" onClick={openCreateRevenue}>
              <Plus className="h-3.5 w-3.5" />
              Ajouter un revenu
            </Button>
          </div>

          {filteredRevenues.length === 0 ? (
            <EmptyState
              icon={TrendingUp}
              title={`Aucun revenu direct enregistré en ${year}`}
              description="Ajoutez des revenus complémentaires hors paiements clients (formations, audits, partenariats, licences...) pour un calcul de bénéfice exact."
              actionLabel="Nouveau revenu"
              onAction={openCreateRevenue}
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                      <th className="py-3 px-4 whitespace-nowrap">Réf.</th>
                      <th className="py-3 px-4">Intitulé & Source</th>
                      <th className="py-3 px-4 whitespace-nowrap">Catégorie</th>
                      <th className="py-3 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Montant</th>
                      <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {filteredRevenues.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#101828] dark:text-white whitespace-nowrap">
                          {r.revenueCode}
                        </td>
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <p className="font-medium text-[#101828] dark:text-white truncate">{r.title}</p>
                          {r.source && <p className="text-xs text-slate-500 truncate">{r.source}</p>}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {r.category}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatDisplayDate(r.revenueDate, dateFormat, language)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          + {formatCurrency(r.amount, currency)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 text-xs font-medium',
                              r.status === 'Received'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400',
                            )}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {r.status === 'Received' ? 'Reçu' : 'En attente'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditRevenue(r)}
                              title="Modifier"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] cursor-pointer dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'revenue', id: r.id, label: r.title })}
                              title="Supprimer"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      ) : tab === 'expenses' ? (
        filteredExpenses.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={`Aucune dépense enregistrée en ${year}`}
            description="Ajoutez vos charges d’exploitation, abonnements SaaS, publicités, sous-traitance ou loyers pour calculer précisément votre bénéfice net."
            actionLabel="Ajouter une dépense"
            onAction={openCreateExpense}
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                    <th className="py-3 px-4">Intitulé & Fournisseur</th>
                    <th className="py-3 px-4 whitespace-nowrap">Catégorie</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4 whitespace-nowrap">Méthode</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Montant</th>
                    <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium text-[#101828] dark:text-white truncate">{e.title}</p>
                          {e.isRecurring && (
                            <span title="Charge récurrente" className="text-[#7C3AED] shrink-0">
                              <RefreshCw className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        {(e.vendor || e.reference) && (
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {[e.vendor, e.reference].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {e.category}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(e.expenseDate, dateFormat, language)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {e.paymentMethod || 'Virement bancaire'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums whitespace-nowrap">
                        − {formatCurrency(e.amount, currency)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 text-xs font-medium',
                            e.status === 'Pending'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400',
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          {e.status === 'Pending' ? 'À payer' : 'Payée'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditExpense(e)}
                            title="Modifier"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] cursor-pointer dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'expense', id: e.id, label: e.title })}
                            title="Supprimer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : filteredLedger.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="Aucune opération dans le journal"
          description="Toutes les entrées (paiements clients, revenus directs) et sorties (dépenses) apparaîtront ici automatiquement."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4 whitespace-nowrap">Réf.</th>
                  <th className="py-3 px-4">Opération</th>
                  <th className="py-3 px-4 whitespace-nowrap">Catégorie</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tiers</th>
                  <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredLedger.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {formatDisplayDate(row.date, dateFormat, language)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#101828] dark:text-white max-w-[260px] truncate">
                      {row.title}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {row.counterparty}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.status === 'Paid'
                        ? 'Payé'
                        : row.status === 'Received'
                          ? 'Reçu'
                          : row.status === 'Partially Paid'
                            ? 'Partiel'
                            : 'En attente'}
                    </td>
                    <td
                      className={cn(
                        'py-3 px-4 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap',
                        row.type === 'inflow'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400',
                      )}
                    >
                      {row.type === 'inflow' ? '+ ' : '− '}
                      {formatCurrency(row.amount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title={expenseForm.id ? 'Modifier la dépense' : 'Nouvelle dépense'}
        description="Enregistrez une charge ou dépense professionnelle pour mettre à jour le bénéfice net."
        size="md"
      >
        <div className="space-y-4">
          <Field label="Intitulé de la dépense" required>
            <Input
              value={expenseForm.title}
              onChange={(e) => setExpenseForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Ex. Abonnement suite logiciels / Campagne Meta Ads"
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Catégorie">
              <Select
                value={expenseForm.category}
                onChange={(e) => setExpenseForm((p) => ({ ...p, category: e.target.value }))}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fournisseur / Prestataire">
              <Input
                value={expenseForm.vendor}
                onChange={(e) => setExpenseForm((p) => ({ ...p, vendor: e.target.value }))}
                placeholder="Ex. Google, Meta, Hébergeur..."
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Field label={`Montant (${currency})`} required>
              <Input
                type="number"
                min="0.01"
                step="any"
                value={expenseForm.amount}
                onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))}
                className="text-right tabular-nums"
              />
            </Field>
            <Field label="Date" required>
              <Input
                type="date"
                value={expenseForm.expenseDate}
                onChange={(e) => setExpenseForm((p) => ({ ...p, expenseDate: e.target.value }))}
              />
            </Field>
            <Field label="Statut">
              <Select
                value={expenseForm.status}
                onChange={(e) =>
                  setExpenseForm((p) => ({ ...p, status: e.target.value as 'Paid' | 'Pending' }))
                }
              >
                <option value="Paid">Payée</option>
                <option value="Pending">À payer</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Méthode de paiement">
              <Select
                value={expenseForm.paymentMethod}
                onChange={(e) => setExpenseForm((p) => ({ ...p, paymentMethod: e.target.value }))}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Référence facture fournisseur">
              <Input
                value={expenseForm.reference}
                onChange={(e) => setExpenseForm((p) => ({ ...p, reference: e.target.value }))}
                placeholder="Ex. INV-88412"
              />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={expenseForm.isRecurring}
              onChange={(e) => setExpenseForm((p) => ({ ...p, isRecurring: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
            />
            <span>Marquer comme charge récurrente (mensuelle / annuelle)</span>
          </label>

          <Field label="Notes (optionnel)">
            <Textarea
              rows={2}
              value={expenseForm.notes}
              onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Détails complémentaires..."
            />
          </Field>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setExpenseModalOpen(false)} disabled={savingExpense}>
              Annuler
            </Button>
            <Button onClick={handleSaveExpense} loading={savingExpense}>
              {expenseForm.id ? 'Mettre à jour' : 'Enregistrer la dépense'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Direct Revenue Modal */}
      <Modal
        open={revenueModalOpen}
        onClose={() => setRevenueModalOpen(false)}
        title={revenueForm.id ? 'Modifier le revenu' : 'Nouveau revenu direct'}
        description="Pour les paiements liés à un client ou une facture, utilisez le module Paiements."
        size="md"
      >
        <div className="space-y-4">
          <Field label="Intitulé du revenu" required>
            <Input
              value={revenueForm.title}
              onChange={(e) => setRevenueForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Ex. Atelier de formation SEO / Commission partenaire"
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Catégorie">
              <Select
                value={revenueForm.category}
                onChange={(e) => setRevenueForm((p) => ({ ...p, category: e.target.value }))}
              >
                {REVENUE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Source / Tiers">
              <Input
                value={revenueForm.source}
                onChange={(e) => setRevenueForm((p) => ({ ...p, source: e.target.value }))}
                placeholder="Ex. Plateforme, Partenaire, École..."
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Field label={`Montant (${currency})`} required>
              <Input
                type="number"
                min="0.01"
                step="any"
                value={revenueForm.amount}
                onChange={(e) => setRevenueForm((p) => ({ ...p, amount: e.target.value }))}
                className="text-right tabular-nums"
              />
            </Field>
            <Field label="Date" required>
              <Input
                type="date"
                value={revenueForm.revenueDate}
                onChange={(e) => setRevenueForm((p) => ({ ...p, revenueDate: e.target.value }))}
              />
            </Field>
            <Field label="Statut">
              <Select
                value={revenueForm.status}
                onChange={(e) =>
                  setRevenueForm((p) => ({ ...p, status: e.target.value as 'Received' | 'Pending' }))
                }
              >
                <option value="Received">Reçu</option>
                <option value="Pending">En attente</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Méthode d’encaissement">
              <Select
                value={revenueForm.paymentMethod}
                onChange={(e) => setRevenueForm((p) => ({ ...p, paymentMethod: e.target.value }))}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Référence">
              <Input
                value={revenueForm.reference}
                onChange={(e) => setRevenueForm((p) => ({ ...p, reference: e.target.value }))}
                placeholder="N° virement / facture"
              />
            </Field>
          </div>

          <Field label="Notes (optionnel)">
            <Textarea
              rows={2}
              value={revenueForm.notes}
              onChange={(e) => setRevenueForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Détails complémentaires..."
            />
          </Field>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setRevenueModalOpen(false)} disabled={savingRevenue}>
              Annuler
            </Button>
            <Button onClick={handleSaveRevenue} loading={savingRevenue}>
              {revenueForm.id ? 'Mettre à jour' : 'Enregistrer le revenu'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={deleteTarget?.kind === 'expense' ? 'Supprimer cette dépense ?' : 'Supprimer ce revenu ?'}
        message={
          deleteTarget
            ? `« ${deleteTarget.label} » sera définitivement supprimé et les statistiques financières seront recalculées.`
            : ''
        }
      />
    </div>
  );
}
