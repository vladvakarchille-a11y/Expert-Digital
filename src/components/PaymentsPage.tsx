import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  CreditCard,
  Banknote,
  CheckCircle2,
  Clock,
  AlertTriangle,
  TrendingUp,
  Download,
  History,
  Pencil,
  Trash2,
  ExternalLink,
  Receipt,
  FileSpreadsheet,
  Wallet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import {
  cn,
  formatCurrency,
  formatDisplayDate,
  todayISO,
} from '../lib/utils.ts';
import type {
  ClientPaymentSummary,
  CompanySettings,
  Invoice,
  Payment,
  PaymentsSummaryResponse,
  Project,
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
  StatusText,
  Textarea,
} from './ui/primitives.tsx';

type PaymentTab = 'balances' | 'history' | 'open_invoices';
type PaymentStatus = Payment['status'];

const PAYMENT_METHODS = [
  'Virement bancaire',
  'Chèque',
  'Espèces',
  'Carte bancaire',
  'Autre',
];

const PAY_STATUS_LABELS: Record<PaymentStatus, string> = {
  Paid: 'Payé',
  'Partially Paid': 'Partiel',
  Pending: 'En attente',
};

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function formatPdfMoney(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = safe.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formattedInt},${decPart} ${currency || 'MAD'}`;
}

function exportReceiptPdf(
  payment: Payment,
  clientSummary: ClientPaymentSummary | undefined,
  settings: CompanySettings | null,
  currency: string,
  dateFormat: string,
  language: 'fr' | 'en',
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const agencyName = settings?.companyName?.trim() || 'EXPERT DIGITAL';

  // Header band
  doc.setFillColor(16, 24, 40);
  doc.rect(0, 0, pageWidth, 42, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 42, pageWidth, 1.8, 'F');

  let textStartX = margin;
  const rawLogo = settings?.logoUrl?.trim() || '';
  const isPdfSafeDataUrl = /^data:image\/(png|jpeg|jpg);base64,/i.test(rawLogo);
  let logoDrawn = false;
  if (isPdfSafeDataUrl) {
    try {
      const format = rawLogo.toLowerCase().includes('image/png') ? 'PNG' : 'JPEG';
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 10, 16, 16, 2.5, 2.5, 'F');
      doc.addImage(rawLogo, format, margin + 1, 11, 14, 14);
      logoDrawn = true;
      textStartX = margin + 21;
    } catch {
      logoDrawn = false;
    }
  }
  if (!logoDrawn) {
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(margin, 11, 14, 14, 2.5, 2.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    const initials =
      agencyName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'ED';
    doc.text(initials, margin + 7, 19.5, { align: 'center' });
    textStartX = margin + 19;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(agencyName.toUpperCase(), textStartX, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  const contactLines = [
    settings?.address,
    [settings?.email, settings?.phone].filter(Boolean).join('  |  '),
    settings?.website,
  ].filter(Boolean) as string[];
  if (contactLines.length === 0) contactLines.push('Agence digitale — Social Media, Web, SEO & SEA');
  contactLines.slice(0, 3).forEach((line, idx) => doc.text(line, textStartX, 23 + idx * 4.2));

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(language === 'en' ? 'PAYMENT RECEIPT' : 'REÇU DE PAIEMENT', pageWidth - margin, 18, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(payment.paymentCode, pageWidth - margin, 25, { align: 'right' });

  doc.setFontSize(8.2);
  doc.setTextColor(110, 231, 183);
  doc.text(PAY_STATUS_LABELS[payment.status].toUpperCase(), pageWidth - margin, 31.5, {
    align: 'right',
  });

  // Amount highlight card
  let y = 56;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 28, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('MONTANT REÇU', margin + 8, y + 10);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(16, 24, 40);
  doc.text(formatPdfMoney(Number(payment.amount || 0), currency), margin + 8, y + 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Date : ${formatDisplayDate(payment.paymentDate, dateFormat, language)}`,
    pageWidth - margin - 8,
    y + 11.5,
    { align: 'right' },
  );
  doc.text(`Mode : ${payment.method}`, pageWidth - margin - 8, y + 18.5, { align: 'right' });

  // Details Grid
  y += 38;
  const rows: [string, string][] = [
    ['Client', payment.clientName || clientSummary?.companyName || '—'],
    ['Code client', payment.clientCode || clientSummary?.clientCode || '—'],
    ['Référence de paiement', payment.reference || '—'],
  ];
  if (payment.invoiceCode) rows.push(['Facture associée', payment.invoiceCode]);
  if (payment.projectTitle) rows.push(['Projet associé', payment.projectTitle]);
  rows.push(['Statut', PAY_STATUS_LABELS[payment.status]]);

  doc.setDrawColor(226, 232, 240);
  doc.setFontSize(9.5);
  rows.forEach(([label, val], idx) => {
    const ry = y + idx * 10;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label, margin, ry);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 24, 40);
    doc.text(val, pageWidth - margin, ry, { align: 'right' });
    doc.line(margin, ry + 3.2, pageWidth - margin, ry + 3.2);
  });

  y += rows.length * 10 + 10;

  if (clientSummary) {
    doc.setFillColor(16, 24, 40);
    doc.roundedRect(margin, y, contentWidth, 26, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(147, 197, 253);
    doc.text('SITUATION DU COMPTE CLIENT', margin + 8, y + 8);

    const colW = (contentWidth - 16) / 3;
    const stats = [
      { l: 'Total dû', v: formatPdfMoney(clientSummary.totalDue, currency) },
      { l: 'Total encaissé', v: formatPdfMoney(clientSummary.totalPaid, currency) },
      { l: 'Solde restant', v: formatPdfMoney(clientSummary.balanceDue, currency) },
    ];
    stats.forEach((s, idx) => {
      const sx = margin + 8 + idx * colW;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(203, 213, 225);
      doc.text(s.l, sx, y + 14.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(255, 255, 255);
      doc.text(s.v, sx, y + 21);
    });
    y += 36;
  }

  if (payment.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(16, 24, 40);
    doc.text('NOTES', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    const lines = doc.splitTextToSize(payment.notes, contentWidth);
    doc.text(lines, margin, y + 5.5);
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  const footerParts = [agencyName, settings?.email, settings?.phone, settings?.website].filter(Boolean);
  doc.text(footerParts.join('  •  '), margin, pageHeight - 8.5);
  doc.text('Page 1 / 1', pageWidth - margin, pageHeight - 8.5, { align: 'right' });

  doc.save(`${payment.paymentCode}_recu.pdf`);
}

interface PaymentFormState {
  id: number | null;
  clientId: string;
  invoiceId: string;
  projectId: string;
  amount: string;
  paymentDate: string;
  method: string;
  status: PaymentStatus;
  reference: string;
  notes: string;
}

const EMPTY_FORM: PaymentFormState = {
  id: null,
  clientId: '',
  invoiceId: '',
  projectId: '',
  amount: '',
  paymentDate: todayISO(),
  method: 'Virement bancaire',
  status: 'Paid',
  reference: '',
  notes: '',
};

export function PaymentsPage() {
  const {
    settings,
    currency,
    dateFormat,
    language,
    triggerRefresh,
    setActiveRoute,
    setSelectedClientId,
  } = useApp();

  const [tab, setTab] = useState<PaymentTab>('balances');
  const [summary, setSummary] = useState<PaymentsSummaryResponse | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [clientFilterStatus, setClientFilterStatus] = useState<'ALL' | 'Paid' | 'Partially Paid' | 'Pending' | 'WITH_BALANCE'>('ALL');
  const [clientSort, setClientSort] = useState<'balance_desc' | 'name_asc' | 'paid_desc' | 'rate_asc'>('balance_desc');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<string>('ALL');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PaymentFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [historyClient, setHistoryClient] = useState<ClientPaymentSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, payRes, prjRes] = await Promise.all([
        authFetch('/api/payments/summary'),
        authFetch('/api/payments'),
        authFetch('/api/projects'),
      ]);
      if (sumRes.ok) {
        const d: PaymentsSummaryResponse = await sumRes.json();
        setSummary(d);
        setHistoryClient((prev) =>
          prev ? d.clients.find((c) => c.clientId === prev.clientId) ?? null : null,
        );
      }
      if (payRes.ok) {
        const d = await payRes.json();
        setPayments(d.payments || []);
      }
      if (prjRes.ok) {
        const d = await prjRes.json();
        setProjects(d.projects || []);
      }
    } catch {
      toast.error('Impossible de charger le suivi des paiements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const clients = summary?.clients ?? [];
  const openInvoices = summary?.openInvoices ?? [];
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.clientId, c])), [clients]);

  // Filtered clients (Soldes tab)
  const filteredClients = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = clients.filter((c) => {
      if (clientFilterStatus === 'WITH_BALANCE' && c.balanceDue <= 0.01) return false;
      if (
        clientFilterStatus !== 'ALL' &&
        clientFilterStatus !== 'WITH_BALANCE' &&
        c.paymentStatus !== clientFilterStatus
      ) {
        return false;
      }
      if (!term) return true;
      return (
        c.companyName.toLowerCase().includes(term) ||
        c.clientCode.toLowerCase().includes(term) ||
        c.contactPerson.toLowerCase().includes(term) ||
        c.email.toLowerCase().includes(term)
      );
    });

    return [...list].sort((a, b) => {
      if (clientSort === 'name_asc') return a.companyName.localeCompare(b.companyName);
      if (clientSort === 'paid_desc') return b.totalPaid - a.totalPaid;
      if (clientSort === 'rate_asc') return a.collectionRate - b.collectionRate;
      return b.balanceDue - a.balanceDue;
    });
  }, [clients, search, clientFilterStatus, clientSort]);

  // Filtered history
  const filteredPayments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (historyStatusFilter !== 'ALL' && p.status !== historyStatusFilter) return false;
      if (historyMethodFilter !== 'ALL' && p.method !== historyMethodFilter) return false;
      if (!term) return true;
      return (
        p.paymentCode.toLowerCase().includes(term) ||
        (p.clientName || '').toLowerCase().includes(term) ||
        (p.invoiceCode || '').toLowerCase().includes(term) ||
        (p.reference || '').toLowerCase().includes(term) ||
        (p.projectTitle || '').toLowerCase().includes(term)
      );
    });
  }, [payments, search, historyStatusFilter, historyMethodFilter]);

  // Filtered open invoices
  const filteredOpenInvoices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return openInvoices.filter((inv) => {
      if (!term) return true;
      return (
        inv.invoiceCode.toLowerCase().includes(term) ||
        inv.title.toLowerCase().includes(term) ||
        inv.recipientName.toLowerCase().includes(term)
      );
    });
  }, [openInvoices, search]);

  // Modal helpers
  const openNewPayment = (opts?: { clientId?: number; invoice?: Invoice; suggestedAmount?: number }) => {
    const inv = opts?.invoice;
    const cId = opts?.clientId ?? inv?.clientId ?? undefined;
    const amount =
      opts?.suggestedAmount !== undefined
        ? String(round2(opts.suggestedAmount))
        : inv
          ? String(round2(Number(inv.balanceDue || 0)))
          : '';
    setForm({
      ...EMPTY_FORM,
      clientId: cId ? String(cId) : '',
      invoiceId: inv ? String(inv.id) : '',
      amount,
      paymentDate: todayISO(),
      reference: inv ? inv.invoiceCode : '',
    });
    setFormOpen(true);
  };

  const openEditPayment = (pay: Payment) => {
    setForm({
      id: pay.id,
      clientId: String(pay.clientId),
      invoiceId: pay.invoiceId ? String(pay.invoiceId) : '',
      projectId: pay.projectId ? String(pay.projectId) : '',
      amount: String(Number(pay.amount || 0)),
      paymentDate: pay.paymentDate,
      method: pay.method || 'Virement bancaire',
      status: pay.status,
      reference: pay.reference || '',
      notes: pay.notes || '',
    });
    setFormOpen(true);
  };

  const availableInvoicesForForm = useMemo(() => {
    if (!form.clientId) return [];
    const cId = Number(form.clientId);
    return openInvoices.filter((i) => i.clientId === cId || String(i.id) === form.invoiceId);
  }, [openInvoices, form.clientId, form.invoiceId]);

  const availableProjectsForForm = useMemo(() => {
    if (!form.clientId) return [];
    const cId = Number(form.clientId);
    return projects.filter((p) => p.clientId === cId);
  }, [projects, form.clientId]);

  const selectedFormInvoice = useMemo(
    () => availableInvoicesForForm.find((i) => String(i.id) === form.invoiceId) ?? null,
    [availableInvoicesForForm, form.invoiceId],
  );

  const selectedFormClient = useMemo(
    () => (form.clientId ? clientMap.get(Number(form.clientId)) ?? null : null),
    [clientMap, form.clientId],
  );

  // Live balance preview inside modal
  const liveRemainingPreview = useMemo(() => {
    const amt = Math.max(0, Number(form.amount) || 0);
    const countsAsCollected = form.status === 'Paid' || form.status === 'Partially Paid';
    if (selectedFormInvoice) {
      const currentBal = Number(selectedFormInvoice.balanceDue || 0);
      const nextBal = countsAsCollected ? round2(Math.max(0, currentBal - amt)) : currentBal;
      return { label: `Solde facture ${selectedFormInvoice.invoiceCode}`, current: currentBal, next: nextBal };
    }
    if (selectedFormClient) {
      const currentBal = selectedFormClient.balanceDue;
      const nextBal = countsAsCollected ? round2(Math.max(0, currentBal - amt)) : currentBal;
      return { label: `Solde client ${selectedFormClient.companyName}`, current: currentBal, next: nextBal };
    }
    return null;
  }, [form.amount, form.status, selectedFormInvoice, selectedFormClient]);

  const handleSavePayment = async () => {
    if (!form.clientId) {
      toast.error('Veuillez sélectionner un client.');
      return;
    }
    const amt = Number(form.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Veuillez saisir un montant valide supérieur à 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        clientId: Number(form.clientId),
        invoiceId: form.invoiceId ? Number(form.invoiceId) : null,
        projectId: form.projectId ? Number(form.projectId) : null,
        amount: amt,
        paymentDate: form.paymentDate,
        method: form.method,
        status: form.status,
        reference: form.reference.trim() || null,
        notes: form.notes.trim() || null,
      };
      const res = await authFetch(
        form.id ? `/api/payments/${form.id}` : '/api/payments',
        {
          method: form.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Enregistrement impossible.');
        return;
      }
      toast.success(
        form.id
          ? 'Paiement mis à jour et soldes recalculés.'
          : 'Paiement enregistré et soldes mis à jour.',
      );
      setFormOpen(false);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Impossible de joindre le serveur.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/payments/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || 'Suppression impossible.');
        return;
      }
      toast.success(`Paiement ${deleteTarget.paymentCode} supprimé et soldes recalculés.`);
      setDeleteTarget(null);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur réseau.');
    } finally {
      setDeleting(false);
    }
  };

  const exportHistoryCsv = () => {
    if (filteredPayments.length === 0) {
      toast.info('Aucun paiement à exporter.');
      return;
    }
    const headers = ['Code', 'Date', 'Client', 'Facture', 'Projet', 'Méthode', 'Montant', 'Statut', 'Référence', 'Notes'];
    const esc = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredPayments.map((p) => [
      p.paymentCode,
      p.paymentDate,
      p.clientName || '',
      p.invoiceCode || '',
      p.projectTitle || '',
      p.method,
      Number(p.amount || 0).toFixed(2),
      PAY_STATUS_LABELS[p.status],
      p.reference || '',
      p.notes || '',
    ]);
    const csv = `\uFEFF${[headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `historique_paiements_${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Export CSV téléchargé.');
  };

  const kpis = summary?.kpis ?? {
    totalDue: 0,
    totalCollected: 0,
    totalPending: 0,
    totalBalance: 0,
    partialClientsCount: 0,
    overdueInvoicesCount: 0,
    paymentsCount: 0,
  };
  const globalRate =
    kpis.totalDue > 0 ? Math.min(100, Math.round((kpis.totalCollected / kpis.totalDue) * 100)) : 0;

  // Payments & open invoices for the history modal client
  const modalClientPayments = useMemo(
    () => (historyClient ? payments.filter((p) => p.clientId === historyClient.clientId) : []),
    [historyClient, payments],
  );
  const modalClientOpenInvoices = useMemo(
    () => (historyClient ? openInvoices.filter((i) => i.clientId === historyClient.clientId) : []),
    [historyClient, openInvoices],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Client Payments' : 'Suivi des paiements clients'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Track payment history, partial installments, and remaining balances synchronized with invoices.'
              : 'Historique complet des encaissements, gestion des paiements partiels et calcul automatique des soldes restants.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportHistoryCsv}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Exporter CSV
          </Button>
          <Button onClick={() => openNewPayment()}>
            <Plus className="h-4 w-4" />
            Nouveau paiement
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Total attendu (dû)
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber value={kpis.totalDue} formatFn={(v) => formatCurrency(v, currency)} />
              </p>
              <p className="mt-1 text-xs text-slate-500">Factures actives & contrats</p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#101828] dark:bg-slate-800 dark:text-white">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Total encaissé
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalCollected}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                Recouvrement : {globalRate}% ({kpis.paymentsCount} op.)
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Solde restant dû
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalBalance}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.totalPending > 0
                  ? `${formatCurrency(kpis.totalPending, currency)} en attente`
                  : 'À recouvrer sur comptes clients'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
              <Wallet className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Paiements partiels / retards
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber value={kpis.partialClientsCount} />
              </p>
              <p
                className={cn(
                  'mt-1 text-xs tabular-nums',
                  kpis.overdueInvoicesCount > 0
                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                    : 'text-slate-500',
                )}
              >
                {kpis.overdueInvoicesCount} facture{kpis.overdueInvoicesCount > 1 ? 's' : ''} en retard
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              {kpis.overdueInvoicesCount > 0 ? (
                <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              ) : (
                <Clock className="h-5 w-5" />
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Tabs + Filters */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Segmented tabs */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
            {[
              { id: 'balances' as PaymentTab, label: 'Soldes par client', count: clients.length },
              { id: 'history' as PaymentTab, label: 'Historique', count: payments.length },
              {
                id: 'open_invoices' as PaymentTab,
                label: 'Factures à encaisser',
                count: openInvoices.length,
              },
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
                  <span
                    className={cn(
                      'font-mono text-[10.5px] tabular-nums',
                      active ? 'text-blue-200 dark:text-blue-100' : 'text-slate-400',
                    )}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & contextual filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === 'balances'
                    ? 'Rechercher un client...'
                    : tab === 'history'
                      ? 'Code, client, facture, réf...'
                      : 'N° facture, client...'
                }
                className="pl-9 h-9 text-xs"
              />
            </div>

            {tab === 'balances' && (
              <>
                <Select
                  value={clientFilterStatus}
                  onChange={(e) => setClientFilterStatus(e.target.value as typeof clientFilterStatus)}
                  className="h-9 text-xs w-40"
                >
                  <option value="ALL">Tous les statuts</option>
                  <option value="WITH_BALANCE">Avec solde dû</option>
                  <option value="Partially Paid">Paiement partiel</option>
                  <option value="Pending">En attente</option>
                  <option value="Paid">Soldé</option>
                </Select>
                <Select
                  value={clientSort}
                  onChange={(e) => setClientSort(e.target.value as typeof clientSort)}
                  className="h-9 text-xs w-44"
                >
                  <option value="balance_desc">Solde restant décroissant</option>
                  <option value="paid_desc">Total encaissé</option>
                  <option value="rate_asc">Recouvrement croissant</option>
                  <option value="name_asc">Nom A–Z</option>
                </Select>
              </>
            )}

            {tab === 'history' && (
              <>
                <Select
                  value={historyStatusFilter}
                  onChange={(e) => setHistoryStatusFilter(e.target.value as typeof historyStatusFilter)}
                  className="h-9 text-xs w-36"
                >
                  <option value="ALL">Tous statuts</option>
                  <option value="Paid">Payé</option>
                  <option value="Partially Paid">Partiel</option>
                  <option value="Pending">En attente</option>
                </Select>
                <Select
                  value={historyMethodFilter}
                  onChange={(e) => setHistoryMethodFilter(e.target.value)}
                  className="h-9 text-xs w-40"
                >
                  <option value="ALL">Toutes méthodes</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Main Content */}
      {loading ? (
        <Card className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : tab === 'balances' ? (
        clients.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="Aucun client enregistré"
            description="Ajoutez d’abord des clients ou des factures pour suivre leurs règlements, paiements partiels et soldes restants."
            actionLabel="Aller vers Clients"
            onAction={() => setActiveRoute('clients')}
          />
        ) : filteredClients.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Aucun résultat"
            description="Aucun client ne correspond à votre filtre actuel."
            actionLabel="Réinitialiser"
            onAction={() => {
              setSearch('');
              setClientFilterStatus('ALL');
            }}
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total dû</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total payé</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Solde restant</th>
                    <th className="py-3 px-4 w-44">Progression</th>
                    <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredClients.map((c) => {
                    const barColor =
                      c.paymentStatus === 'Paid'
                        ? 'bg-emerald-500'
                        : c.paymentStatus === 'Partially Paid'
                          ? 'bg-amber-500'
                          : 'bg-slate-300 dark:bg-slate-700';
                    return (
                      <tr
                        key={c.clientId}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <p className="font-medium text-[#101828] dark:text-white truncate">
                            {c.companyName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            <span className="font-mono">{c.clientCode}</span>
                            {c.openInvoicesCount > 0
                              ? ` • ${c.openInvoicesCount} facture${c.openInvoicesCount > 1 ? 's' : ''} ouverte${c.openInvoicesCount > 1 ? 's' : ''}`
                              : c.lastPaymentDate
                                ? ` • Dernier : ${formatDisplayDate(c.lastPaymentDate, dateFormat, language)}`
                                : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatCurrency(c.totalDue, currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatCurrency(c.totalPaid, currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              c.balanceDue <= 0.01
                                ? 'text-slate-400 dark:text-slate-500'
                                : c.overdueInvoicesCount > 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-[#101828] dark:text-white'
                            }
                          >
                            {formatCurrency(c.balanceDue, currency)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={cn('h-full rounded-full transition-all', barColor)}
                                style={{ width: `${c.collectionRate}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums w-9 text-right">
                              {c.collectionRate}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusText status={c.paymentStatus} />
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openNewPayment({ clientId: c.clientId, suggestedAmount: c.balanceDue > 0 ? c.balanceDue : undefined })}
                              title="Enregistrer un paiement"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50 cursor-pointer"
                            >
                              <Banknote className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryClient(c)}
                              title="Voir l’historique du client"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                            >
                              <History className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClientId(c.clientId);
                                setActiveRoute('clients');
                              }}
                              title="Ouvrir la fiche client"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 cursor-pointer"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : tab === 'history' ? (
        payments.length === 0 ? (
          <EmptyState
            icon={History}
            title="Aucun paiement enregistré"
            description="Enregistrez un règlement complet ou partiel pour alimenter l’historique et recalculer automatiquement les soldes clients."
            actionLabel="Enregistrer un paiement"
            onAction={() => openNewPayment()}
          />
        ) : filteredPayments.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Aucun résultat"
            description="Aucun paiement ne correspond à vos filtres."
            actionLabel="Réinitialiser"
            onAction={() => {
              setSearch('');
              setHistoryStatusFilter('ALL');
              setHistoryMethodFilter('ALL');
            }}
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                    <th className="py-3 px-4 whitespace-nowrap">Réf.</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Facture / Projet</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4 whitespace-nowrap">Méthode</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Montant</th>
                    <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredPayments.map((pay) => (
                    <tr
                      key={pay.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-[#101828] dark:text-white">
                          {pay.paymentCode}
                        </span>
                        {pay.reference && (
                          <p className="text-[11px] text-slate-400 truncate max-w-[140px]">
                            {pay.reference}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#101828] dark:text-white whitespace-nowrap">
                        {pay.clientName || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 max-w-[200px] truncate">
                        {pay.invoiceCode ? (
                          <span className="font-mono text-[#2563EB] dark:text-blue-400 font-medium">
                            {pay.invoiceCode}
                          </span>
                        ) : pay.projectTitle ? (
                          pay.projectTitle
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(pay.paymentDate, dateFormat, language)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {pay.method}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-[#101828] dark:text-white tabular-nums whitespace-nowrap">
                        {formatCurrency(pay.amount, currency)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusText status={pay.status} />
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                exportReceiptPdf(
                                  pay,
                                  clientMap.get(pay.clientId),
                                  settings,
                                  currency,
                                  dateFormat,
                                  language,
                                );
                                toast.success(`Reçu PDF généré : ${pay.paymentCode}`);
                              } catch {
                                toast.error('Erreur lors de la génération du reçu.');
                              }
                            }}
                            title="Télécharger le reçu PDF"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 cursor-pointer"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditPayment(pay)}
                            title="Modifier"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(pay)}
                            title="Supprimer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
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
      ) : openInvoices.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Toutes les factures sont soldées"
          description="Aucune facture en attente ou partiellement payée pour le moment."
          actionLabel="Ouvrir Facturation"
          onAction={() => setActiveRoute('invoices')}
        />
      ) : filteredOpenInvoices.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Aucun résultat"
          description="Aucune facture ouverte ne correspond à votre recherche."
          actionLabel="Effacer la recherche"
          onAction={() => setSearch('')}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">N° Facture</th>
                  <th className="py-3 px-4">Client & Objet</th>
                  <th className="py-3 px-4 whitespace-nowrap">Échéance</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Total TTC</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Déjà payé</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Reste dû</th>
                  <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredOpenInvoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#101828] dark:text-white whitespace-nowrap">
                      {inv.invoiceCode}
                    </td>
                    <td className="py-3.5 px-4 max-w-[260px]">
                      <p className="font-medium text-[#101828] dark:text-white truncate">
                        {inv.recipientName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {inv.title}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs tabular-nums whitespace-nowrap">
                      <span
                        className={
                          inv.status === 'Overdue'
                            ? 'font-semibold text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {inv.dueDate ? formatDisplayDate(inv.dueDate, dateFormat, language) : '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.totalAmount, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.amountPaid, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-[#101828] dark:text-white tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.balanceDue, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-xs font-medium',
                          inv.status === 'Overdue'
                            ? 'text-rose-700 dark:text-rose-400'
                            : inv.status === 'Partially Paid'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-blue-700 dark:text-blue-400',
                        )}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {inv.status === 'Overdue'
                          ? 'En retard'
                          : inv.status === 'Partially Paid'
                            ? 'Partielle'
                            : inv.status === 'Draft'
                              ? 'Brouillon'
                              : 'Envoyée'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!inv.clientId}
                        title={
                          inv.clientId
                            ? 'Enregistrer un paiement'
                            : 'Associez d’abord cette facture à un client enregistré'
                        }
                        onClick={() => openNewPayment({ invoice: inv })}
                      >
                        <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                        Encaisser
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Client Payment History Modal */}
      <Modal
        open={Boolean(historyClient)}
        onClose={() => setHistoryClient(null)}
        title={historyClient ? `Historique — ${historyClient.companyName}` : 'Historique client'}
        description={
          historyClient
            ? `${historyClient.clientCode} • ${historyClient.contactPerson}`
            : undefined
        }
        size="xl"
      >
        {historyClient && (
          <div className="space-y-5">
            {/* Summary strip */}
            <div className="rounded-xl bg-[#101828] p-4 text-white space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <p className="text-[11px] text-slate-400">Total dû</p>
                  <p className="font-mono text-lg font-bold tabular-nums mt-0.5">
                    {formatCurrency(historyClient.totalDue, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Total encaissé</p>
                  <p className="font-mono text-lg font-bold tabular-nums text-emerald-400 mt-0.5">
                    {formatCurrency(historyClient.totalPaid, currency)}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[11px] text-blue-300 font-medium">SOLDE RESTANT</p>
                  <p className="font-mono text-lg font-bold tabular-nums mt-0.5">
                    {formatCurrency(historyClient.balanceDue, currency)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all"
                    style={{ width: `${historyClient.collectionRate}%` }}
                  />
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-300">
                  {historyClient.collectionRate}%
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Paiements enregistrés ({modalClientPayments.length})
              </span>
              <Button
                size="sm"
                onClick={() =>
                  openNewPayment({
                    clientId: historyClient.clientId,
                    suggestedAmount:
                      historyClient.balanceDue > 0 ? historyClient.balanceDue : undefined,
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Ajouter un paiement
              </Button>
            </div>

            {modalClientOpenInvoices.length > 0 && (
              <div className="rounded-lg border border-slate-200/80 p-3 space-y-2 dark:border-slate-800">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Factures ouvertes ({modalClientOpenInvoices.length})
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {modalClientOpenInvoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#101828] dark:text-white">
                          {inv.invoiceCode}
                        </span>
                        <span className="ml-2 text-slate-500 truncate">{inv.title}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          Reste : <strong>{formatCurrency(inv.balanceDue, inv.currency)}</strong>
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-[11px]"
                          onClick={() => openNewPayment({ invoice: inv })}
                        >
                          Régler
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {modalClientPayments.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Aucun paiement enregistré pour ce client.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                {modalClientPayments.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[#101828] dark:text-white">
                          {pay.paymentCode}
                        </span>
                        <StatusText status={pay.status} />
                        {pay.invoiceCode && (
                          <span className="font-mono text-[11px] text-[#2563EB] dark:text-blue-400">
                            {pay.invoiceCode}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-slate-500">
                        {formatDisplayDate(pay.paymentDate, dateFormat, language)} • {pay.method}
                        {pay.reference ? ` • Réf. ${pay.reference}` : ''}
                      </p>
                      {pay.notes && <p className="mt-0.5 text-slate-400">{pay.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#101828] dark:text-white tabular-nums">
                        {formatCurrency(pay.amount, currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          exportReceiptPdf(
                            pay,
                            historyClient,
                            settings,
                            currency,
                            dateFormat,
                            language,
                          )
                        }
                        title="Reçu PDF"
                        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPayment(pay)}
                        title="Modifier"
                        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create / Edit Payment Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.id ? 'Modifier le paiement' : 'Enregistrer un paiement client'}
        description="Les paiements partiels et soldes restants de la facture et du client sont recalculés automatiquement."
        size="md"
      >
        <div className="space-y-4">
          <Field label="Client" required>
            <Select
              value={form.clientId}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  clientId: e.target.value,
                  invoiceId: '',
                  projectId: '',
                }))
              }
            >
              <option value="">Sélectionner un client…</option>
              {clients.map((c) => (
                <option key={c.clientId} value={String(c.clientId)}>
                  {c.companyName} ({c.clientCode}) — Solde : {formatCurrency(c.balanceDue, currency)}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Facture associée (optionnel)">
              <Select
                value={form.invoiceId}
                disabled={!form.clientId}
                onChange={(e) => {
                  const invId = e.target.value;
                  const inv = availableInvoicesForForm.find((i) => String(i.id) === invId);
                  setForm((p) => ({
                    ...p,
                    invoiceId: invId,
                    reference: inv ? inv.invoiceCode : p.reference,
                    amount: !p.amount && inv ? String(round2(Number(inv.balanceDue || 0))) : p.amount,
                  }));
                }}
              >
                <option value="">Aucune facture liée</option>
                {availableInvoicesForForm.map((inv) => (
                  <option key={inv.id} value={String(inv.id)}>
                    {inv.invoiceCode} — Reste {formatCurrency(inv.balanceDue, inv.currency)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Projet associé (optionnel)">
              <Select
                value={form.projectId}
                disabled={!form.clientId}
                onChange={(e) => setForm((p) => ({ ...p, projectId: e.target.value }))}
              >
                <option value="">Aucun projet lié</option>
                {availableProjectsForForm.map((pr) => (
                  <option key={pr.id} value={String(pr.id)}>
                    {pr.projectCode} — {pr.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label={`Montant (${currency})`} required>
              <div className="flex gap-2">
                <Input
                  type="number"
                  min="0.01"
                  step="any"
                  value={form.amount}
                  onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                  placeholder="0.00"
                  className="text-right tabular-nums"
                />
                {liveRemainingPreview && liveRemainingPreview.current > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 shrink-0"
                    onClick={() =>
                      setForm((p) => ({ ...p, amount: String(round2(liveRemainingPreview.current)) }))
                    }
                  >
                    Solder
                  </Button>
                )}
              </div>
            </Field>
            <Field label="Date du paiement" required>
              <Input
                type="date"
                value={form.paymentDate}
                onChange={(e) => setForm((p) => ({ ...p, paymentDate: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Méthode de paiement">
              <Select
                value={form.method}
                onChange={(e) => setForm((p) => ({ ...p, method: e.target.value }))}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Statut du règlement">
              <Select
                value={form.status}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: e.target.value as PaymentStatus }))
                }
              >
                <option value="Paid">Payé (encaissé)</option>
                <option value="Partially Paid">Paiement partiel (encaissé)</option>
                <option value="Pending">En attente d’encaissement</option>
              </Select>
            </Field>
          </div>

          <Field label="Référence (n° virement, chèque...)">
            <Input
              value={form.reference}
              onChange={(e) => setForm((p) => ({ ...p, reference: e.target.value }))}
              placeholder="Ex. VIR-2026-0412"
            />
          </Field>

          <Field label="Notes (optionnel)">
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Ex. Acompte 50% à la commande..."
            />
          </Field>

          {liveRemainingPreview && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs dark:border-slate-800 dark:bg-slate-950">
              <span className="text-slate-500">{liveRemainingPreview.label}</span>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="text-slate-500 line-through">
                  {formatCurrency(liveRemainingPreview.current, currency)}
                </span>
                <span className="text-slate-400">→</span>
                <span
                  className={cn(
                    'font-bold',
                    liveRemainingPreview.next <= 0.01
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[#101828] dark:text-white',
                  )}
                >
                  {formatCurrency(liveRemainingPreview.next, currency)}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Annuler
            </Button>
            <Button onClick={handleSavePayment} loading={saving}>
              <CheckCircle2 className="h-4 w-4" />
              {form.id ? 'Mettre à jour' : 'Enregistrer le paiement'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeletePayment}
        loading={deleting}
        title="Supprimer ce paiement ?"
        message={
          deleteTarget
            ? `Le paiement ${deleteTarget.paymentCode} de ${formatCurrency(deleteTarget.amount, currency)} sera supprimé et le solde restant du client / de la facture sera recalculé automatiquement.`
            : ''
        }
      />
    </div>
  );
}
