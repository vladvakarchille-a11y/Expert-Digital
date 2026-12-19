import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Receipt,
  Download,
  Copy,
  Pencil,
  Trash2,
  Eye,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Package,
  CheckCircle2,
  Clock,
  AlertTriangle,
  TrendingUp,
  Save,
  Building2,
  Mail,
  Phone,
  MapPin,
  Printer,
  FileText,
  Banknote,
  Sparkles,
  Hash,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import {
  cn,
  formatCurrency,
  formatDisplayDate,
  safeImageUrl,
  todayISO,
} from '../lib/utils.ts';
import type {
  Client,
  CompanySettings,
  Invoice,
  Quote,
  ServicePackage,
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

type InvoiceStatus = Invoice['status'];
type DiscountType = Invoice['discountType'];

interface EditableInvoiceItem {
  localId: string;
  packageId: number | null;
  description: string;
  details: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

interface InvoiceFormState {
  id: number | null;
  invoiceCode: string | null;
  quoteId: string;
  quoteCode: string | null;
  title: string;
  clientId: string;
  recipientName: string;
  recipientContact: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientTaxId: string;
  issueDate: string;
  dueDate: string;
  paidAt: string;
  paymentMethod: string;
  status: InvoiceStatus;
  currency: string;
  discountType: DiscountType;
  discountValue: string;
  taxRate: string;
  amountPaid: string;
  paymentTerms: string;
  notes: string;
  items: EditableInvoiceItem[];
}

const STATUS_META: Record<
  InvoiceStatus,
  { labelFr: string; labelEn: string; textClass: string; dotClass: string }
> = {
  Draft: {
    labelFr: 'Brouillon',
    labelEn: 'Draft',
    textClass: 'text-slate-600 dark:text-slate-300',
    dotClass: 'bg-slate-400',
  },
  Sent: {
    labelFr: 'Envoyée',
    labelEn: 'Sent',
    textClass: 'text-blue-700 dark:text-blue-400',
    dotClass: 'bg-blue-500',
  },
  'Partially Paid': {
    labelFr: 'Partielle',
    labelEn: 'Partial',
    textClass: 'text-amber-700 dark:text-amber-400',
    dotClass: 'bg-amber-500',
  },
  Paid: {
    labelFr: 'Payée',
    labelEn: 'Paid',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500',
  },
  Overdue: {
    labelFr: 'En retard',
    labelEn: 'Overdue',
    textClass: 'text-rose-700 dark:text-rose-400',
    dotClass: 'bg-rose-500',
  },
  Cancelled: {
    labelFr: 'Annulée',
    labelEn: 'Cancelled',
    textClass: 'text-slate-500 dark:text-slate-400',
    dotClass: 'bg-slate-400',
  },
};

const UNIT_OPTIONS = ['Forfait', 'Mois', 'Jour', 'Heure', 'Unité', 'Campagne'];
const CURRENCY_OPTIONS = ['MAD', 'EUR', 'USD', 'XOF'];
const PAYMENT_METHODS = [
  'Virement bancaire',
  'Chèque',
  'Espèces',
  'Carte bancaire',
  'Autre',
];
const TAX_PRESETS = [0, 7, 10, 14, 20];

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function addDaysISO(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return todayISO();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function makeLocalId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatPdfMoney(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = safe.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formattedInt},${decPart} ${currency || 'MAD'}`;
}

function formatPdfQty(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Number.isInteger(safe)) return String(safe);
  return safe.toFixed(2).replace('.', ',');
}

function createEmptyItem(): EditableInvoiceItem {
  return {
    localId: makeLocalId(),
    packageId: null,
    description: '',
    details: '',
    quantity: '1',
    unit: 'Forfait',
    unitPrice: '0',
  };
}

function createDefaultForm(defaultCurrency: string): InvoiceFormState {
  const today = todayISO();
  return {
    id: null,
    invoiceCode: null,
    quoteId: '',
    quoteCode: null,
    title: '',
    clientId: '',
    recipientName: '',
    recipientContact: '',
    recipientEmail: '',
    recipientPhone: '',
    recipientAddress: '',
    recipientTaxId: '',
    issueDate: today,
    dueDate: addDaysISO(today, 30),
    paidAt: '',
    paymentMethod: 'Virement bancaire',
    status: 'Draft',
    currency: defaultCurrency || 'MAD',
    discountType: 'percent',
    discountValue: '0',
    taxRate: '20',
    amountPaid: '0',
    paymentTerms: 'Paiement à 30 jours par virement bancaire.',
    notes: 'Merci pour votre confiance. En cas de retard de paiement, des pénalités conformément à la réglementation en vigueur pourront s’appliquer.',
    items: [createEmptyItem()],
  };
}

function invoiceToForm(inv: Invoice): InvoiceFormState {
  return {
    id: inv.id,
    invoiceCode: inv.invoiceCode,
    quoteId: inv.quoteId ? String(inv.quoteId) : '',
    quoteCode: inv.quoteCode || null,
    title: inv.title,
    clientId: inv.clientId ? String(inv.clientId) : '',
    recipientName: inv.recipientName,
    recipientContact: inv.recipientContact || '',
    recipientEmail: inv.recipientEmail || '',
    recipientPhone: inv.recipientPhone || '',
    recipientAddress: inv.recipientAddress || '',
    recipientTaxId: inv.recipientTaxId || '',
    issueDate: inv.issueDate,
    dueDate: inv.dueDate || '',
    paidAt: inv.paidAt || '',
    paymentMethod: inv.paymentMethod || 'Virement bancaire',
    status: inv.status,
    currency: inv.currency || 'MAD',
    discountType: inv.discountType || 'percent',
    discountValue: String(Number(inv.discountValue || 0)),
    taxRate: String(Number(inv.taxRate ?? 20)),
    amountPaid: String(Number(inv.amountPaid || 0)),
    paymentTerms: inv.paymentTerms || '',
    notes: inv.notes || '',
    items:
      inv.items && inv.items.length > 0
        ? inv.items.map((it) => ({
            localId: makeLocalId(),
            packageId: it.packageId ?? null,
            description: it.description,
            details: it.details || '',
            quantity: String(Number(it.quantity || 1)),
            unit: it.unit || 'Forfait',
            unitPrice: String(Number(it.unitPrice || 0)),
          }))
        : [createEmptyItem()],
  };
}

function computeTotals(
  items: EditableInvoiceItem[],
  discountType: DiscountType,
  discountValueRaw: string,
  taxRateRaw: string,
  amountPaidRaw: string,
  status: InvoiceStatus,
) {
  const computedItems = items.map((it) => {
    const qty = Math.max(0, Number(it.quantity) || 0);
    const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
    const lineTotal = round2(qty * unitPrice);
    return { ...it, qty, unitPrice, lineTotal };
  });

  const subtotal = round2(computedItems.reduce((sum, it) => sum + it.lineTotal, 0));
  const rawDiscount = Math.max(0, Number(discountValueRaw) || 0);
  const clampedDiscountValue =
    discountType === 'percent' ? Math.min(100, rawDiscount) : Math.min(subtotal, rawDiscount);
  const discountAmount =
    discountType === 'percent'
      ? round2((subtotal * clampedDiscountValue) / 100)
      : round2(clampedDiscountValue);
  const taxableAmount = round2(Math.max(0, subtotal - discountAmount));
  const taxRate = Math.min(100, Math.max(0, Number(taxRateRaw) || 0));
  const taxAmount = round2((taxableAmount * taxRate) / 100);
  const totalAmount = round2(taxableAmount + taxAmount);

  const amountPaid =
    status === 'Paid'
      ? totalAmount
      : round2(Math.min(totalAmount, Math.max(0, Number(amountPaidRaw) || 0)));
  const balanceDue = round2(Math.max(0, totalAmount - amountPaid));

  return {
    computedItems,
    subtotal,
    discountAmount,
    taxableAmount,
    taxRate,
    taxAmount,
    totalAmount,
    amountPaid,
    balanceDue,
  };
}

interface PdfInvoicePayload {
  invoiceCode: string;
  quoteCode: string | null;
  title: string;
  recipientName: string;
  recipientContact: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  recipientTaxId: string | null;
  issueDate: string;
  dueDate: string | null;
  paidAt: string | null;
  paymentMethod: string | null;
  status: InvoiceStatus;
  currency: string;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  paymentTerms: string | null;
  notes: string | null;
  items: {
    description: string;
    details: string | null;
    quantity: number;
    unit: string;
    unitPrice: number;
    lineTotal: number;
  }[];
}

function generateInvoicePdf(
  payload: PdfInvoicePayload,
  settings: CompanySettings | null,
  dateFormat: string,
  language: 'fr' | 'en',
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  const agencyName = settings?.companyName?.trim() || 'EXPERT DIGITAL';
  const statusInfo = STATUS_META[payload.status] ?? STATUS_META.Draft;
  const statusLabel = language === 'en' ? statusInfo.labelEn : statusInfo.labelFr;

  // Header band
  doc.setFillColor(16, 24, 40);
  doc.rect(0, 0, pageWidth, 44, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 44, pageWidth, 1.8, 'F');

  // Logo or vector monogram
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

  // Agency info
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(agencyName.toUpperCase(), textStartX, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  const contactLines: string[] = [];
  if (settings?.address) contactLines.push(settings.address);
  const emailPhone = [settings?.email, settings?.phone].filter(Boolean).join('  |  ');
  if (emailPhone) contactLines.push(emailPhone);
  if (settings?.website) contactLines.push(settings.website);
  if (contactLines.length === 0) {
    contactLines.push('Agence digitale — Social Media, Web, SEO & SEA');
  }
  contactLines.slice(0, 3).forEach((line, idx) => {
    doc.text(line, textStartX, 23 + idx * 4.2);
  });

  // Right header: FACTURE title + number + status
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(language === 'en' ? 'INVOICE' : 'FACTURE', pageWidth - margin, 18, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(payload.invoiceCode, pageWidth - margin, 25, { align: 'right' });

  doc.setFontSize(8);
  if (payload.status === 'Paid') {
    doc.setTextColor(110, 231, 183);
  } else if (payload.status === 'Overdue') {
    doc.setTextColor(253, 164, 175);
  } else {
    doc.setTextColor(203, 213, 225);
  }
  doc.text(
    `${language === 'en' ? 'Status' : 'Statut'} : ${statusLabel.toUpperCase()}`,
    pageWidth - margin,
    31.5,
    { align: 'right' },
  );
  if (payload.quoteCode) {
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`Réf. devis : ${payload.quoteCode}`, pageWidth - margin, 36.8, { align: 'right' });
  }

  // Recipient & Invoice info row
  let y = 54;
  const colGap = 6;
  const leftW = contentWidth * 0.54;
  const rightW = contentWidth - leftW - colGap;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, leftW, 38, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(language === 'en' ? 'BILL TO' : 'FACTURÉ À', margin + 5, y + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 24, 40);
  doc.text(payload.recipientName || '—', margin + 5, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(71, 85, 105);
  let ry = y + 18;
  if (payload.recipientContact) {
    doc.text(`À l’att. de : ${payload.recipientContact}`, margin + 5, ry);
    ry += 4.2;
  }
  const recEmailPhone = [payload.recipientEmail, payload.recipientPhone].filter(Boolean).join('  |  ');
  if (recEmailPhone) {
    doc.text(recEmailPhone, margin + 5, ry, { maxWidth: leftW - 10 });
    ry += 4.2;
  }
  if (payload.recipientAddress) {
    doc.text(payload.recipientAddress, margin + 5, ry, { maxWidth: leftW - 10 });
    ry += 4.2;
  }
  if (payload.recipientTaxId) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 24, 40);
    doc.text(`ICE / TVA : ${payload.recipientTaxId}`, margin + 5, ry);
  }

  // Invoice Details box
  const rx = margin + leftW + colGap;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rx, y, rightW, 38, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(language === 'en' ? 'INVOICE DETAILS' : 'DÉTAILS DE FACTURATION', rx + 5, y + 6.5);

  const infoRows: [string, string][] = [
    [
      language === 'en' ? 'Issue date' : 'Date d’émission',
      formatDisplayDate(payload.issueDate, dateFormat, language),
    ],
    [
      language === 'en' ? 'Due date' : 'Échéance',
      payload.dueDate ? formatDisplayDate(payload.dueDate, dateFormat, language) : '—',
    ],
    [
      language === 'en' ? 'Method' : 'Règlement',
      payload.paymentMethod || 'Virement bancaire',
    ],
    [language === 'en' ? 'Currency' : 'Devise', payload.currency || 'MAD'],
    [language === 'en' ? 'VAT rate' : 'Taux TVA', `${payload.taxRate}%`],
  ];

  doc.setFontSize(8.2);
  infoRows.forEach(([label, val], idx) => {
    const rowY = y + 13 + idx * 5.0;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label, rx + 5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 24, 40);
    doc.text(val, rx + rightW - 5, rowY, { align: 'right' });
  });

  // Object / Subject
  y += 46;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(37, 99, 235);
  doc.text(language === 'en' ? 'SUBJECT' : 'OBJET', margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 24, 40);
  const titleLines = doc.splitTextToSize(payload.title || 'Prestations digitales', contentWidth);
  doc.text(titleLines, margin, y + 5.5);
  y += 6 + titleLines.length * 5;

  // Items Table
  const tableBody = payload.items.map((it) => {
    const descText = it.details ? `${it.description}\n${it.details}` : it.description;
    return [
      descText,
      formatPdfQty(it.quantity),
      it.unit,
      formatPdfMoney(it.unitPrice, payload.currency),
      formatPdfMoney(it.lineTotal, payload.currency),
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [
      [
        language === 'en' ? 'Description' : 'Prestation & Désignation',
        language === 'en' ? 'Qty' : 'Qté',
        language === 'en' ? 'Unit' : 'Unité',
        language === 'en' ? 'Unit Price' : 'P.U. HT',
        language === 'en' ? 'Total' : 'Total HT',
      ],
    ],
    body: tableBody,
    theme: 'plain',
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: { top: 3.5, bottom: 3.5, left: 3.5, right: 3.5 },
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [30, 41, 59],
      cellPadding: { top: 3.8, bottom: 3.8, left: 3.5, right: 3.5 },
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.25 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 'auto', halign: 'left' },
      1: { cellWidth: 16, halign: 'right' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(hookData) {
      if (hookData.section === 'head' && [1, 3, 4].includes(hookData.column.index)) {
        hookData.cell.styles.halign = 'right';
      } else if (hookData.section === 'head' && hookData.column.index === 2) {
        hookData.cell.styles.halign = 'center';
      }
    },
  });

  const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  let endY = (lastTable?.finalY ?? y + 30) + 8;

  if (endY > pageHeight - 82) {
    doc.addPage();
    endY = 20;
  }

  // Left: Payment terms + Notes + Paid stamp
  const termsWidth = contentWidth * 0.52;
  const totalsWidth = contentWidth * 0.43;
  const totalsX = pageWidth - margin - totalsWidth;

  let termsY = endY;
  if (payload.paymentTerms) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(16, 24, 40);
    doc.text(
      language === 'en' ? 'PAYMENT TERMS' : 'CONDITIONS DE PAIEMENT',
      margin,
      termsY + 4,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    const pLines = doc.splitTextToSize(payload.paymentTerms, termsWidth);
    doc.text(pLines, margin, termsY + 9);
    termsY += 11 + pLines.length * 4;
  }

  if (payload.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(16, 24, 40);
    doc.text(
      language === 'en' ? 'NOTES & LEGAL MENTIONS' : 'NOTES & MENTIONS',
      margin,
      termsY + 4,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const nLines = doc.splitTextToSize(payload.notes, termsWidth);
    doc.text(nLines, margin, termsY + 9);
    termsY += 11 + nLines.length * 3.8;
  }

  if (payload.status === 'Paid') {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
    doc.roundedRect(margin, termsY + 3, 56, 12, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(4, 120, 87);
    doc.text(
      language === 'en' ? 'PAID IN FULL' : 'FACTURE ACQUITTÉE',
      margin + 28,
      termsY + 8.5,
      { align: 'center' },
    );
    if (payload.paidAt) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(
        `Le ${formatDisplayDate(payload.paidAt, dateFormat, language)}`,
        margin + 28,
        termsY + 12.8,
        { align: 'center' },
      );
    }
  }

  // Right: Totals summary box
  const summaryRows: { label: string; value: string; tone?: 'muted' | 'success' | 'normal' }[] = [
    {
      label: language === 'en' ? 'Subtotal (excl. VAT)' : 'Sous-total HT',
      value: formatPdfMoney(payload.subtotal, payload.currency),
    },
  ];
  if (payload.discountAmount > 0) {
    const discTag =
      payload.discountType === 'percent' ? ` (${payload.discountValue}%)` : '';
    summaryRows.push({
      label: `${language === 'en' ? 'Discount' : 'Remise'}${discTag}`,
      value: `- ${formatPdfMoney(payload.discountAmount, payload.currency)}`,
      tone: 'muted',
    });
    summaryRows.push({
      label: language === 'en' ? 'Net excl. VAT' : 'Net HT',
      value: formatPdfMoney(payload.taxableAmount, payload.currency),
    });
  }
  summaryRows.push({
    label: `${language === 'en' ? 'VAT' : 'TVA'} (${payload.taxRate}%)`,
    value: formatPdfMoney(payload.taxAmount, payload.currency),
  });
  summaryRows.push({
    label: language === 'en' ? 'Total (incl. VAT)' : 'Total TTC',
    value: formatPdfMoney(payload.totalAmount, payload.currency),
  });
  if (payload.amountPaid > 0 && payload.status !== 'Paid') {
    summaryRows.push({
      label: language === 'en' ? 'Amount paid' : 'Déjà payé',
      value: `- ${formatPdfMoney(payload.amountPaid, payload.currency)}`,
      tone: 'success',
    });
  }

  const boxHeight = summaryRows.length * 6.8 + 16;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(totalsX, endY, totalsWidth, boxHeight, 2.2, 2.2, 'FD');

  summaryRows.forEach((row, idx) => {
    const ryRow = endY + 6.8 + idx * 6.8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    if (row.tone === 'muted') {
      doc.setTextColor(185, 28, 28);
    } else if (row.tone === 'success') {
      doc.setTextColor(4, 120, 87);
    } else {
      doc.setTextColor(71, 85, 105);
    }
    doc.text(row.label, totalsX + 4.5, ryRow);
    doc.setFont('helvetica', 'bold');
    if (row.tone === 'muted') {
      doc.setTextColor(185, 28, 28);
    } else if (row.tone === 'success') {
      doc.setTextColor(4, 120, 87);
    } else {
      doc.setTextColor(16, 24, 40);
    }
    doc.text(row.value, totalsX + totalsWidth - 4.5, ryRow, { align: 'right' });
  });

  // Highlight bar: Net à payer or Total TTC
  const barLabel =
    payload.status === 'Paid'
      ? language === 'en' ? 'PAID' : 'TOTAL PAYÉ'
      : payload.amountPaid > 0
        ? language === 'en' ? 'BALANCE DUE' : 'NET À PAYER'
        : language === 'en' ? 'TOTAL DUE' : 'TOTAL TTC';
  const barValue =
    payload.status === 'Paid'
      ? payload.totalAmount
      : payload.amountPaid > 0
        ? payload.balanceDue
        : payload.totalAmount;

  const totalBarY = endY + boxHeight - 11.5;
  doc.setFillColor(payload.status === 'Paid' ? 5 : 16, payload.status === 'Paid' ? 150 : 24, payload.status === 'Paid' ? 105 : 40);
  doc.roundedRect(totalsX, totalBarY, totalsWidth, 11.5, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(255, 255, 255);
  doc.text(barLabel, totalsX + 4.5, totalBarY + 7.4);
  doc.text(formatPdfMoney(barValue, payload.currency), totalsX + totalsWidth - 4.5, totalBarY + 7.4, {
    align: 'right',
  });

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    const footerParts = [agencyName, settings?.email, settings?.phone, settings?.website].filter(Boolean);
    doc.text(footerParts.join('  •  '), margin, pageHeight - 8);
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  const safeCode = (payload.invoiceCode || 'BROUILLON').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeClient = (payload.recipientName || 'client')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  doc.save(`${safeCode}_${safeClient || 'facture'}.pdf`);
}

function invoiceToPdfPayload(inv: Invoice): PdfInvoicePayload {
  return {
    invoiceCode: inv.invoiceCode,
    quoteCode: inv.quoteCode || null,
    title: inv.title,
    recipientName: inv.recipientName,
    recipientContact: inv.recipientContact,
    recipientEmail: inv.recipientEmail,
    recipientPhone: inv.recipientPhone,
    recipientAddress: inv.recipientAddress,
    recipientTaxId: inv.recipientTaxId,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    paidAt: inv.paidAt,
    paymentMethod: inv.paymentMethod,
    status: inv.status,
    currency: inv.currency || 'MAD',
    discountType: inv.discountType || 'percent',
    discountValue: Number(inv.discountValue || 0),
    taxRate: Number(inv.taxRate ?? 20),
    subtotal: Number(inv.subtotal || 0),
    discountAmount: Number(inv.discountAmount || 0),
    taxableAmount: Number(inv.taxableAmount || 0),
    taxAmount: Number(inv.taxAmount || 0),
    totalAmount: Number(inv.totalAmount || 0),
    amountPaid: Number(inv.amountPaid || 0),
    balanceDue: Number(inv.balanceDue || 0),
    paymentTerms: inv.paymentTerms,
    notes: inv.notes,
    items: (inv.items || []).map((it) => ({
      description: it.description,
      details: it.details,
      quantity: Number(it.quantity || 1),
      unit: it.unit || 'Forfait',
      unitPrice: Number(it.unitPrice || 0),
      lineTotal: Number(it.lineTotal || 0),
    })),
  };
}

function InvoiceDocumentPreview({
  payload,
  settings,
  dateFormat,
  language,
}: {
  payload: PdfInvoicePayload;
  settings: CompanySettings | null;
  dateFormat: string;
  language: 'fr' | 'en';
}) {
  const logoUrl = safeImageUrl(settings?.logoUrl);
  const agencyName = settings?.companyName?.trim() || 'Expert Digital';
  const statusInfo = STATUS_META[payload.status] ?? STATUS_META.Draft;

  return (
    <div className="rounded-xl border border-slate-200 bg-white text-[#101828] shadow-[0_1px_4px_rgba(16,24,40,0.06)] overflow-hidden dark:border-slate-700">
      {/* Header Band */}
      <div className="bg-[#101828] px-6 py-5 text-white border-b-[3px] border-[#2563EB]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={agencyName}
                className="h-11 w-11 rounded-lg bg-white object-contain p-1 shrink-0"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-sm font-bold text-white">
                {agencyName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() || '')
                  .join('') || 'ED'}
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display text-base font-bold tracking-tight uppercase">
                {agencyName}
              </p>
              <div className="mt-1 space-y-0.5 text-[11px] text-slate-300">
                {settings?.address && <p className="truncate">{settings.address}</p>}
                {(settings?.email || settings?.phone) && (
                  <p className="truncate">
                    {[settings?.email, settings?.phone].filter(Boolean).join(' • ')}
                  </p>
                )}
                {settings?.website && <p className="truncate">{settings.website}</p>}
                {!settings?.address && !settings?.email && !settings?.phone && (
                  <p>Social Media • Développement Web • SEO • SEA</p>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="font-display text-xl font-bold tracking-wide">
              {language === 'en' ? 'INVOICE' : 'FACTURE'}
            </p>
            <p className="font-mono text-xs text-blue-300 mt-0.5">{payload.invoiceCode}</p>
            <p
              className={cn(
                'text-[11px] mt-1 font-medium',
                payload.status === 'Paid'
                  ? 'text-emerald-300'
                  : payload.status === 'Overdue'
                    ? 'text-rose-300'
                    : 'text-slate-300',
              )}
            >
              {language === 'en' ? statusInfo.labelEn : statusInfo.labelFr}
            </p>
            {payload.quoteCode && (
              <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
                Réf. {payload.quoteCode}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="p-6 space-y-5 text-xs">
        {/* Recipient & Details */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-7 rounded-lg bg-[#F8FAFC] border border-slate-200/80 p-3.5">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              {language === 'en' ? 'Bill to' : 'Facturé à'}
            </p>
            <p className="mt-1.5 text-sm font-bold text-[#101828]">
              {payload.recipientName || 'Nom du client / entreprise'}
            </p>
            <div className="mt-1 space-y-0.5 text-[11px] text-slate-600">
              {payload.recipientContact && <p>À l’att. de : {payload.recipientContact}</p>}
              {payload.recipientEmail && (
                <p className="flex items-center gap-1.5">
                  <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                  <span className="truncate">{payload.recipientEmail}</span>
                </p>
              )}
              {payload.recipientPhone && (
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                  <span>{payload.recipientPhone}</span>
                </p>
              )}
              {payload.recipientAddress && (
                <p className="flex items-start gap-1.5">
                  <MapPin className="h-3 w-3 text-slate-400 shrink-0 mt-0.5" />
                  <span>{payload.recipientAddress}</span>
                </p>
              )}
              {payload.recipientTaxId && (
                <p className="flex items-center gap-1.5 font-medium text-[#101828] pt-0.5">
                  <Hash className="h-3 w-3 text-slate-400 shrink-0" />
                  <span>ICE / TVA : {payload.recipientTaxId}</span>
                </p>
              )}
            </div>
          </div>

          <div className="sm:col-span-5 rounded-lg border border-slate-200/80 p-3.5 space-y-1.5">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase mb-1">
              Détails
            </p>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Émission</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {formatDisplayDate(payload.issueDate, dateFormat, language)}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Échéance</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {payload.dueDate
                  ? formatDisplayDate(payload.dueDate, dateFormat, language)
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Règlement</span>
              <span className="font-medium text-[#101828] truncate">
                {payload.paymentMethod || 'Virement'}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Devise</span>
              <span className="font-mono font-semibold text-[#101828]">{payload.currency}</span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">TVA</span>
              <span className="font-semibold text-[#101828] tabular-nums">{payload.taxRate}%</span>
            </div>
          </div>
        </div>

        {/* Title */}
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#2563EB] uppercase">Objet</p>
          <p className="mt-1 font-display text-sm font-bold text-[#101828]">
            {payload.title || 'Objet de la facture'}
          </p>
        </div>

        {/* Items Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-200/80">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#2563EB] text-white text-[10.5px] font-semibold">
                <th className="py-2.5 px-3">Prestation</th>
                <th className="py-2.5 px-2 text-right w-12">Qté</th>
                <th className="py-2.5 px-2 text-center w-16">Unité</th>
                <th className="py-2.5 px-2.5 text-right w-24">P.U. HT</th>
                <th className="py-2.5 px-3 text-right w-28">Total HT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payload.items.map((it, idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                  <td className="py-2.5 px-3 align-top">
                    <p className="font-medium text-[#101828]">
                      {it.description || 'Prestation sans titre'}
                    </p>
                    {it.details && (
                      <p className="mt-0.5 text-[10.5px] text-slate-500 whitespace-pre-line leading-relaxed">
                        {it.details}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right align-top tabular-nums text-slate-700">
                    {it.quantity}
                  </td>
                  <td className="py-2.5 px-2 text-center align-top text-slate-500">{it.unit}</td>
                  <td className="py-2.5 px-2.5 text-right align-top tabular-nums text-slate-700 whitespace-nowrap">
                    {formatCurrency(it.unitPrice, payload.currency)}
                  </td>
                  <td className="py-2.5 px-3 text-right align-top font-semibold tabular-nums text-[#101828] whitespace-nowrap">
                    {formatCurrency(it.lineTotal, payload.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Terms + Totals */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-1">
          <div className="sm:col-span-6 space-y-3 text-[11px] text-slate-600">
            {payload.paymentTerms && (
              <div>
                <p className="font-semibold text-[#101828] text-[10px] uppercase tracking-wider mb-0.5">
                  Conditions de paiement
                </p>
                <p className="leading-relaxed">{payload.paymentTerms}</p>
              </div>
            )}
            {payload.notes && (
              <div>
                <p className="font-semibold text-[#101828] text-[10px] uppercase tracking-wider mb-0.5">
                  Notes & Mentions
                </p>
                <p className="leading-relaxed whitespace-pre-line">{payload.notes}</p>
              </div>
            )}
            {payload.status === 'Paid' && (
              <div className="inline-block rounded-lg border border-emerald-500 bg-emerald-50 px-3 py-1.5 text-emerald-800">
                <p className="text-[10px] font-bold tracking-wider uppercase">Facture acquittée</p>
                {payload.paidAt && (
                  <p className="text-[10px] tabular-nums">
                    Le {formatDisplayDate(payload.paidAt, dateFormat, language)}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="sm:col-span-6">
            <div className="rounded-lg border border-slate-200/80 bg-[#F8FAFC] overflow-hidden">
              <div className="px-3.5 py-2.5 space-y-1.5 text-[11.5px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Sous-total HT</span>
                  <span className="font-semibold text-[#101828] tabular-nums">
                    {formatCurrency(payload.subtotal, payload.currency)}
                  </span>
                </div>
                {payload.discountAmount > 0 && (
                  <>
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>
                        Remise
                        {payload.discountType === 'percent' ? ` (${payload.discountValue}%)` : ''}
                      </span>
                      <span className="font-semibold tabular-nums">
                        − {formatCurrency(payload.discountAmount, payload.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1 border-t border-slate-200/80">
                      <span className="text-slate-600">Net HT</span>
                      <span className="font-semibold text-[#101828] tabular-nums">
                        {formatCurrency(payload.taxableAmount, payload.currency)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">TVA ({payload.taxRate}%)</span>
                  <span className="font-semibold text-[#101828] tabular-nums">
                    {formatCurrency(payload.taxAmount, payload.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1 border-t border-slate-200/80">
                  <span className="font-medium text-slate-700">Total TTC</span>
                  <span className="font-semibold text-[#101828] tabular-nums">
                    {formatCurrency(payload.totalAmount, payload.currency)}
                  </span>
                </div>
                {payload.amountPaid > 0 && payload.status !== 'Paid' && (
                  <div className="flex justify-between gap-2 text-emerald-700">
                    <span>Déjà payé</span>
                    <span className="font-semibold tabular-nums">
                      − {formatCurrency(payload.amountPaid, payload.currency)}
                    </span>
                  </div>
                )}
              </div>
              <div
                className={cn(
                  'flex items-center justify-between gap-2 px-3.5 py-2.5 text-white',
                  payload.status === 'Paid' ? 'bg-emerald-600' : 'bg-[#101828]',
                )}
              >
                <span className="text-xs font-bold tracking-wide">
                  {payload.status === 'Paid'
                    ? 'TOTAL PAYÉ'
                    : payload.amountPaid > 0
                      ? 'NET À PAYER'
                      : 'TOTAL TTC'}
                </span>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {formatCurrency(
                    payload.status === 'Paid'
                      ? payload.totalAmount
                      : payload.amountPaid > 0
                        ? payload.balanceDue
                        : payload.totalAmount,
                    payload.currency,
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InvoicesPage() {
  const { settings, currency, dateFormat, language, triggerRefresh } = useApp();

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<'list' | 'editor'>('list');
  const [mobileEditorTab, setMobileEditorTab] = useState<'form' | 'preview'>('form');
  const [form, setForm] = useState<InvoiceFormState>(() => createDefaultForm(currency));
  const [saving, setSaving] = useState(false);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InvoiceStatus>('ALL');
  const [sortBy, setSortBy] = useState<'recent' | 'amount_desc' | 'amount_asc' | 'due_date'>('recent');

  // Modals
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Record payment modal
  const [paymentTarget, setPaymentTarget] = useState<Invoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paymentMethod, setPaymentMethod] = useState('Virement bancaire');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [recordInPayments, setRecordInPayments] = useState(true);
  const [recordingPayment, setRecordingPayment] = useState(false);

  const [selectedPackId, setSelectedPackId] = useState('');
  const [selectedQuoteId, setSelectedQuoteId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, clientsRes, packsRes, quotesRes] = await Promise.all([
        authFetch('/api/invoices'),
        authFetch('/api/clients'),
        authFetch('/api/packages'),
        authFetch('/api/quotes'),
      ]);
      if (invRes.ok) {
        const d = await invRes.json();
        setInvoices(d.invoices || []);
      }
      if (clientsRes.ok) {
        const d = await clientsRes.json();
        setClients(d.clients || []);
      }
      if (packsRes.ok) {
        const d = await packsRes.json();
        setPackages(d.packages || []);
      }
      if (quotesRes.ok) {
        const d = await quotesRes.json();
        setQuotes(d.quotes || []);
      }
    } catch {
      toast.error('Impossible de charger les factures.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Dynamic KPIs
  const kpis = useMemo(() => {
    const activeInvoices = invoices.filter((i) => i.status !== 'Cancelled');
    const totalBilled = activeInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
    const totalCollected = activeInvoices.reduce((s, i) => s + Number(i.amountPaid || 0), 0);
    const totalBalance = activeInvoices.reduce((s, i) => s + Number(i.balanceDue || 0), 0);
    const overdueInvoices = invoices.filter((i) => i.status === 'Overdue');
    const overdueAmount = overdueInvoices.reduce((s, i) => s + Number(i.balanceDue || 0), 0);
    const paidCount = invoices.filter((i) => i.status === 'Paid').length;

    return {
      totalCount: invoices.length,
      totalBilled,
      totalCollected,
      totalBalance,
      paidCount,
      overdueCount: overdueInvoices.length,
      overdueAmount,
    };
  }, [invoices]);

  // Filtered & sorted list
  const filteredInvoices = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (!term) return true;
      return (
        inv.invoiceCode.toLowerCase().includes(term) ||
        inv.title.toLowerCase().includes(term) ||
        inv.recipientName.toLowerCase().includes(term) ||
        (inv.recipientEmail || '').toLowerCase().includes(term) ||
        (inv.quoteCode || '').toLowerCase().includes(term)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'amount_desc') return Number(b.totalAmount) - Number(a.totalAmount);
      if (sortBy === 'amount_asc') return Number(a.totalAmount) - Number(b.totalAmount);
      if (sortBy === 'due_date') {
        return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [invoices, search, statusFilter, sortBy]);

  // Live totals
  const liveTotals = useMemo(
    () =>
      computeTotals(
        form.items,
        form.discountType,
        form.discountValue,
        form.taxRate,
        form.amountPaid,
        form.status,
      ),
    [form.items, form.discountType, form.discountValue, form.taxRate, form.amountPaid, form.status],
  );

  const livePdfPayload = useMemo<PdfInvoicePayload>(
    () => ({
      invoiceCode: form.invoiceCode || 'AUTO (FAC-AAAA-XXXX)',
      quoteCode: form.quoteCode,
      title: form.title || 'Prestations digitales',
      recipientName: form.recipientName || 'Client / Entreprise',
      recipientContact: form.recipientContact || null,
      recipientEmail: form.recipientEmail || null,
      recipientPhone: form.recipientPhone || null,
      recipientAddress: form.recipientAddress || null,
      recipientTaxId: form.recipientTaxId || null,
      issueDate: form.issueDate || todayISO(),
      dueDate: form.dueDate || null,
      paidAt: form.paidAt || null,
      paymentMethod: form.paymentMethod || 'Virement bancaire',
      status: form.status,
      currency: form.currency || currency,
      discountType: form.discountType,
      discountValue: Math.max(0, Number(form.discountValue) || 0),
      taxRate: liveTotals.taxRate,
      subtotal: liveTotals.subtotal,
      discountAmount: liveTotals.discountAmount,
      taxableAmount: liveTotals.taxableAmount,
      taxAmount: liveTotals.taxAmount,
      totalAmount: liveTotals.totalAmount,
      amountPaid: liveTotals.amountPaid,
      balanceDue: liveTotals.balanceDue,
      paymentTerms: form.paymentTerms || null,
      notes: form.notes || null,
      items: liveTotals.computedItems.map((it) => ({
        description: it.description || 'Prestation',
        details: it.details || null,
        quantity: it.qty,
        unit: it.unit || 'Forfait',
        unitPrice: it.unitPrice,
        lineTotal: it.lineTotal,
      })),
    }),
    [form, currency, liveTotals],
  );

  // Actions
  const openCreateEditor = () => {
    setForm(createDefaultForm(currency));
    setSelectedPackId('');
    setSelectedQuoteId('');
    setMobileEditorTab('form');
    setMode('editor');
  };

  const openEditEditor = (inv: Invoice) => {
    setForm(invoiceToForm(inv));
    setSelectedPackId('');
    setSelectedQuoteId('');
    setMobileEditorTab('form');
    setMode('editor');
  };

  const handleClientSelect = (clientIdVal: string) => {
    if (!clientIdVal) {
      setForm((prev) => ({ ...prev, clientId: '' }));
      return;
    }
    const found = clients.find((c) => String(c.id) === clientIdVal);
    if (!found) return;
    const addrParts = [found.address, found.city, found.country].filter(Boolean);
    setForm((prev) => ({
      ...prev,
      clientId: clientIdVal,
      recipientName: found.companyName || prev.recipientName,
      recipientContact: found.contactPerson || prev.recipientContact,
      recipientEmail: found.email || prev.recipientEmail,
      recipientPhone: found.phone || prev.recipientPhone,
      recipientAddress: addrParts.join(', ') || prev.recipientAddress,
    }));
  };

  const importFromQuote = (quoteIdStr: string) => {
    setSelectedQuoteId('');
    if (!quoteIdStr) return;
    const q = quotes.find((qt) => String(qt.id) === quoteIdStr);
    if (!q) return;

    const today = todayISO();
    setForm((prev) => ({
      ...prev,
      quoteId: String(q.id),
      quoteCode: q.quoteCode,
      title: q.title,
      clientId: q.clientId ? String(q.clientId) : '',
      recipientName: q.recipientName,
      recipientContact: q.recipientContact || '',
      recipientEmail: q.recipientEmail || '',
      recipientPhone: q.recipientPhone || '',
      recipientAddress: q.recipientAddress || '',
      issueDate: today,
      dueDate: addDaysISO(today, 30),
      currency: q.currency || prev.currency,
      discountType: q.discountType || 'percent',
      discountValue: String(Number(q.discountValue || 0)),
      taxRate: String(Number(q.taxRate ?? 20)),
      paymentTerms: q.paymentTerms || 'Paiement à 30 jours par virement bancaire.',
      notes: q.notes || prev.notes,
      items:
        q.items && q.items.length > 0
          ? q.items.map((it) => ({
              localId: makeLocalId(),
              packageId: it.packageId ?? null,
              description: it.description,
              details: it.details || '',
              quantity: String(Number(it.quantity || 1)),
              unit: it.unit || 'Forfait',
              unitPrice: String(Number(it.unitPrice || 0)),
            }))
          : [createEmptyItem()],
    }));
    toast.success(`Données importées depuis le devis ${q.quoteCode}.`);
  };

  const updateItem = (localId: string, patch: Partial<EditableInvoiceItem>) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.localId === localId ? { ...it, ...patch } : it)),
    }));
  };

  const addFreeLine = () => {
    setForm((prev) => ({ ...prev, items: [...prev.items, createEmptyItem()] }));
  };

  const insertPackageLine = (packIdStr: string) => {
    setSelectedPackId('');
    if (!packIdStr) return;
    const pkg = packages.find((p) => String(p.id) === packIdStr);
    if (!pkg) return;

    const unit =
      pkg.billingCycle?.toLowerCase().includes('mois') ||
      pkg.billingCycle?.toLowerCase().includes('month')
        ? 'Mois'
        : 'Forfait';

    const featuresText =
      pkg.features && pkg.features.length > 0
        ? pkg.features.slice(0, 5).map((f) => `• ${f}`).join('\n')
        : pkg.subtitle || pkg.description || '';

    const newItem: EditableInvoiceItem = {
      localId: makeLocalId(),
      packageId: pkg.id,
      description: `${pkg.title} (${pkg.code})`,
      details: featuresText,
      quantity: '1',
      unit,
      unitPrice: pkg.price !== null && Number(pkg.price) > 0 ? String(Number(pkg.price)) : '0',
    };

    setForm((prev) => {
      const onlyBlank =
        prev.items.length === 1 &&
        !prev.items[0].description.trim() &&
        Number(prev.items[0].unitPrice || 0) === 0;
      return {
        ...prev,
        title: prev.title.trim() ? prev.title : `Facture — ${pkg.title}`,
        items: onlyBlank ? [newItem] : [...prev.items, newItem],
      };
    });

    if (pkg.price === null || Number(pkg.price) === 0) {
      toast.info(`Pack ${pkg.code} ajouté — saisissez le tarif unitaire HT.`);
    } else {
      toast.success(`Pack ${pkg.code} ajouté à la facture.`);
    }
  };

  const removeLine = (localId: string) => {
    setForm((prev) => {
      if (prev.items.length <= 1) return { ...prev, items: [createEmptyItem()] };
      return { ...prev, items: prev.items.filter((it) => it.localId !== localId) };
    });
  };

  const moveLine = (idx: number, dir: -1 | 1) => {
    setForm((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.items.length) return prev;
      const next = [...prev.items];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...prev, items: next };
    });
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      toast.error('Veuillez renseigner l’objet de la facture.');
      return;
    }
    if (!form.recipientName.trim()) {
      toast.error('Veuillez renseigner le client / destinataire.');
      return;
    }
    const validItems = form.items.filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      toast.error('Ajoutez au moins une ligne de facturation.');
      return;
    }
    if (validItems.some((it) => (Number(it.quantity) || 0) <= 0)) {
      toast.error('Chaque ligne doit avoir une quantité supérieure à 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        quoteId: form.quoteId ? Number(form.quoteId) : null,
        clientId: form.clientId ? Number(form.clientId) : null,
        recipientName: form.recipientName.trim(),
        recipientContact: form.recipientContact.trim() || null,
        recipientEmail: form.recipientEmail.trim() || null,
        recipientPhone: form.recipientPhone.trim() || null,
        recipientAddress: form.recipientAddress.trim() || null,
        recipientTaxId: form.recipientTaxId.trim() || null,
        issueDate: form.issueDate,
        dueDate: form.dueDate || null,
        paidAt: form.paidAt || null,
        paymentMethod: form.paymentMethod || 'Virement bancaire',
        status: form.status,
        currency: form.currency,
        discountType: form.discountType,
        discountValue: Math.max(0, Number(form.discountValue) || 0),
        taxRate: Math.min(100, Math.max(0, Number(form.taxRate) || 0)),
        amountPaid: Math.max(0, Number(form.amountPaid) || 0),
        paymentTerms: form.paymentTerms.trim() || null,
        notes: form.notes.trim() || null,
        items: validItems.map((it) => ({
          packageId: it.packageId,
          description: it.description.trim(),
          details: it.details.trim() || null,
          quantity: Number(it.quantity) || 1,
          unit: it.unit || 'Forfait',
          unitPrice: Math.max(0, Number(it.unitPrice) || 0),
        })),
      };

      const res = await authFetch(
        form.id ? `/api/invoices/${form.id}` : '/api/invoices',
        {
          method: form.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erreur lors de l’enregistrement de la facture.');
        return;
      }

      const saved: Invoice = data.invoice;
      toast.success(
        form.id
          ? `Facture ${saved.invoiceCode} mise à jour.`
          : `Facture ${saved.invoiceCode} créée automatiquement.`,
      );
      setForm({ ...invoiceToForm(saved), quoteCode: form.quoteCode });
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Impossible de joindre le serveur.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (invoiceId: number, status: InvoiceStatus) => {
    try {
      const res = await authFetch(`/api/invoices/${invoiceId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Mise à jour du statut impossible.');
        return;
      }
      const updated = data.invoice as Invoice;
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? {
                ...inv,
                status: updated.status,
                amountPaid: updated.amountPaid,
                balanceDue: updated.balanceDue,
                paidAt: updated.paidAt,
              }
            : inv,
        ),
      );
      if (previewInvoice?.id === invoiceId) {
        setPreviewInvoice((prev) =>
          prev
            ? {
                ...prev,
                status: updated.status,
                amountPaid: updated.amountPaid,
                balanceDue: updated.balanceDue,
                paidAt: updated.paidAt,
              }
            : null,
        );
      }
      toast.success('Statut de la facture mis à jour.');
      triggerRefresh();
    } catch {
      toast.error('Impossible de modifier le statut.');
    }
  };

  const openPaymentModal = (inv: Invoice) => {
    const balance = Number(inv.balanceDue || 0);
    setPaymentTarget(inv);
    setPaymentAmount(balance > 0 ? String(balance) : '');
    setPaymentDate(todayISO());
    setPaymentMethod(inv.paymentMethod || 'Virement bancaire');
    setPaymentRef(inv.invoiceCode);
    setPaymentNotes('');
    setRecordInPayments(Boolean(inv.clientId));
  };

  const submitPayment = async () => {
    if (!paymentTarget) return;
    const amt = Number(paymentAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Veuillez saisir un montant valide supérieur à 0.');
      return;
    }

    setRecordingPayment(true);
    try {
      const res = await authFetch(`/api/invoices/${paymentTarget.id}/payment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amt,
          paymentDate,
          method: paymentMethod,
          reference: paymentRef.trim() || null,
          notes: paymentNotes.trim() || null,
          recordInPayments: Boolean(paymentTarget.clientId && recordInPayments),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erreur lors de l’enregistrement du paiement.');
        return;
      }
      toast.success(`Règlement enregistré sur ${paymentTarget.invoiceCode}.`);
      setPaymentTarget(null);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur réseau.');
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleDuplicate = async (invoiceId: number) => {
    try {
      const res = await authFetch(`/api/invoices/${invoiceId}/duplicate`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Duplication impossible.');
        return;
      }
      toast.success(`Facture dupliquée : ${data.invoice.invoiceCode}`);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur lors de la duplication.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/invoices/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || 'Suppression impossible.');
        return;
      }
      toast.success(`Facture ${deleteTarget.invoiceCode} supprimée.`);
      setDeleteTarget(null);
      if (previewInvoice?.id === deleteTarget.id) setPreviewInvoice(null);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur lors de la suppression.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdfFromList = (inv: Invoice) => {
    try {
      generateInvoicePdf(invoiceToPdfPayload(inv), settings, dateFormat, language);
      toast.success(`PDF généré : ${inv.invoiceCode}`);
    } catch {
      toast.error('Erreur lors de la génération du PDF.');
    }
  };

  const handleExportPdfFromEditor = () => {
    try {
      generateInvoicePdf(livePdfPayload, settings, dateFormat, language);
      toast.success('PDF téléchargé.');
    } catch {
      toast.error('Erreur lors de la génération du PDF.');
    }
  };

  // ==================== EDITOR VIEW ====================
  if (mode === 'editor') {
    const statusInfo = STATUS_META[form.status];
    return (
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="outline" size="sm" onClick={() => setMode('list')}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="font-display text-lg font-bold tracking-tight text-[#101828] dark:text-white truncate">
                  {form.id ? `Modifier ${form.invoiceCode}` : 'Nouvelle facture'}
                </h2>
                <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', statusInfo.textClass)}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', statusInfo.dotClass)} />
                  {language === 'en' ? statusInfo.labelEn : statusInfo.labelFr}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {form.id
                  ? 'Numéro de facture séquentiel conservé automatiquement.'
                  : 'La numérotation FAC-AAAA-XXXX est attribuée automatiquement à l’enregistrement.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportPdfFromEditor}>
              <Download className="h-3.5 w-3.5" />
              Exporter PDF
            </Button>
            <Button size="sm" loading={saving} onClick={handleSave}>
              <Save className="h-3.5 w-3.5" />
              {form.id ? 'Enregistrer' : 'Créer la facture'}
            </Button>
          </div>
        </div>

        {/* Mobile/Tablet switcher */}
        <div className="flex xl:hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setMobileEditorTab('form')}
            className={cn(
              'flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer',
              mobileEditorTab === 'form'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            Éditeur de facture
          </button>
          <button
            type="button"
            onClick={() => setMobileEditorTab('preview')}
            className={cn(
              'flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer',
              mobileEditorTab === 'preview'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            Aperçu PDF
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT: FORM */}
          <div className={cn('xl:col-span-7 space-y-5', mobileEditorTab === 'preview' && 'hidden xl:block')}>
            {/* General Info */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#2563EB]" />
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    Informations de facturation
                  </h3>
                </div>
                {quotes.length > 0 && !form.id && (
                  <div className="flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
                    <Select
                      value={selectedQuoteId}
                      onChange={(e) => importFromQuote(e.target.value)}
                      className="h-8 text-xs w-56"
                    >
                      <option value="">Importer depuis un devis…</option>
                      {quotes.map((qt) => (
                        <option key={qt.id} value={String(qt.id)}>
                          {qt.quoteCode} — {qt.recipientName}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>

              <Field label="Objet de la facture" required>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ex. Développement site e-commerce & SEO (Mensualité 1)"
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <Field label="Date d’émission" required>
                  <Input
                    type="date"
                    value={form.issueDate}
                    onChange={(e) => setForm((p) => ({ ...p, issueDate: e.target.value }))}
                  />
                </Field>
                <Field label="Date d’échéance">
                  <Input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))}
                  />
                </Field>
                <Field label="Devise">
                  <Select
                    value={form.currency}
                    onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))}
                  >
                    {CURRENCY_OPTIONS.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Statut">
                  <Select
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as InvoiceStatus }))
                    }
                  >
                    {(Object.keys(STATUS_META) as InvoiceStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {STATUS_META[st].labelFr}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Field label="Mode de règlement">
                  <Select
                    value={form.paymentMethod}
                    onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Montant déjà versé / acompte" hint={`Solde restant : ${formatCurrency(liveTotals.balanceDue, form.currency)}`}>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    disabled={form.status === 'Paid'}
                    value={form.status === 'Paid' ? String(liveTotals.totalAmount) : form.amountPaid}
                    onChange={(e) => setForm((p) => ({ ...p, amountPaid: e.target.value }))}
                    className="text-right tabular-nums"
                  />
                </Field>
              </div>
            </Card>

            {/* Recipient */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#2563EB]" />
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    Client / Destinataire
                  </h3>
                </div>
                <div className="w-full sm:w-64">
                  <Select
                    value={form.clientId}
                    onChange={(e) => handleClientSelect(e.target.value)}
                    className="h-9 text-xs"
                  >
                    <option value="">Importer un client enregistré…</option>
                    {clients.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.companyName} ({c.clientCode})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Field label="Entreprise ou nom du client" required>
                  <Input
                    value={form.recipientName}
                    onChange={(e) => setForm((p) => ({ ...p, recipientName: e.target.value }))}
                    placeholder="Ex. Groupe Atlas Distribution"
                  />
                </Field>
                <Field label="Personne de contact">
                  <Input
                    value={form.recipientContact}
                    onChange={(e) => setForm((p) => ({ ...p, recipientContact: e.target.value }))}
                    placeholder="Ex. Karim Benali"
                  />
                </Field>
                <Field label="E-mail">
                  <Input
                    type="email"
                    value={form.recipientEmail}
                    onChange={(e) => setForm((p) => ({ ...p, recipientEmail: e.target.value }))}
                    placeholder="facturation@entreprise.com"
                  />
                </Field>
                <Field label="Téléphone">
                  <Input
                    value={form.recipientPhone}
                    onChange={(e) => setForm((p) => ({ ...p, recipientPhone: e.target.value }))}
                    placeholder="+212 6 00 00 00 00"
                  />
                </Field>
                <Field label="Adresse complète">
                  <Input
                    value={form.recipientAddress}
                    onChange={(e) => setForm((p) => ({ ...p, recipientAddress: e.target.value }))}
                    placeholder="Boulevard d’Anfa, Casablanca"
                  />
                </Field>
                <Field label="ICE / N° TVA / SIRET">
                  <Input
                    value={form.recipientTaxId}
                    onChange={(e) => setForm((p) => ({ ...p, recipientTaxId: e.target.value }))}
                    placeholder="Ex. 001234567000089"
                    className="font-mono text-xs"
                  />
                </Field>
              </div>
            </Card>

            {/* Items */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#7C3AED]" />
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    Lignes de facturation
                  </h3>
                  <span className="text-xs text-slate-400 tabular-nums">({form.items.length})</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {packages.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
                      <Select
                        value={selectedPackId}
                        onChange={(e) => insertPackageLine(e.target.value)}
                        className="h-8 text-xs w-48"
                      >
                        <option value="">+ Insérer un pack…</option>
                        {packages.map((pkg) => (
                          <option key={pkg.id} value={String(pkg.id)}>
                            {pkg.code} — {pkg.title}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                  <Button size="sm" variant="outline" onClick={addFreeLine}>
                    <Plus className="h-3.5 w-3.5" />
                    Ligne libre
                  </Button>
                </div>
              </div>

              <div className="space-y-3">
                {form.items.map((item, idx) => {
                  const computed = liveTotals.computedItems[idx];
                  return (
                    <div
                      key={item.localId}
                      className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-950/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-400 pt-1">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex-1 min-w-0 space-y-2">
                          <Input
                            value={item.description}
                            onChange={(e) =>
                              updateItem(item.localId, { description: e.target.value })
                            }
                            placeholder="Désignation de la prestation"
                            className="h-9 text-sm font-medium"
                          />
                          <Textarea
                            rows={2}
                            value={item.details}
                            onChange={(e) => updateItem(item.localId, { details: e.target.value })}
                            placeholder="Détails, période ou livrables (optionnel)..."
                            className="text-xs py-2"
                          />
                        </div>
                        <div className="flex flex-col items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveLine(idx, -1)}
                            disabled={idx === 0}
                            title="Monter"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 cursor-pointer dark:hover:bg-slate-800"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveLine(idx, 1)}
                            disabled={idx === form.items.length - 1}
                            title="Descendre"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 cursor-pointer dark:hover:bg-slate-800"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeLine(item.localId)}
                            title="Supprimer"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 pl-6 items-end">
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Quantité
                          </label>
                          <Input
                            type="number"
                            min="0.01"
                            step="any"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItem(item.localId, { quantity: e.target.value })
                            }
                            className="h-9 text-right tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Unité
                          </label>
                          <Select
                            value={item.unit}
                            onChange={(e) => updateItem(item.localId, { unit: e.target.value })}
                            className="h-9 text-xs"
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            P.U. HT ({form.currency})
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateItem(item.localId, { unitPrice: e.target.value })
                            }
                            className="h-9 text-right tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-3 text-right pb-1.5">
                          <p className="text-[10.5px] font-medium text-slate-400">Total HT</p>
                          <p className="font-mono text-sm font-bold text-[#101828] dark:text-white tabular-nums">
                            {formatCurrency(computed?.lineTotal ?? 0, form.currency)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Discount, Tax & Conditions */}
            <Card className="p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                  Remise, TVA & Mentions
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-6 space-y-1.5">
                  <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                    Remise commerciale
                  </label>
                  <div className="flex gap-2">
                    <Select
                      value={form.discountType}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          discountType: e.target.value as DiscountType,
                        }))
                      }
                      className="w-32 shrink-0"
                    >
                      <option value="percent">% (Pourcentage)</option>
                      <option value="fixed">{form.currency} (Fixe)</option>
                    </Select>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={form.discountValue}
                      onChange={(e) => setForm((p) => ({ ...p, discountValue: e.target.value }))}
                      className="text-right tabular-nums"
                    />
                  </div>
                </div>

                <div className="sm:col-span-6 space-y-1.5">
                  <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                    Taux de TVA (%)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      {TAX_PRESETS.map((rate) => {
                        const active = Number(form.taxRate) === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, taxRate: String(rate) }))}
                            className={cn(
                              'h-10 rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors cursor-pointer',
                              active
                                ? 'border-[#2563EB] bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
                            )}
                          >
                            {rate}%
                          </button>
                        );
                      })}
                    </div>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={form.taxRate}
                      onChange={(e) => setForm((p) => ({ ...p, taxRate: e.target.value }))}
                      className="w-20 text-right tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <Field label="Conditions de paiement">
                <Input
                  value={form.paymentTerms}
                  onChange={(e) => setForm((p) => ({ ...p, paymentTerms: e.target.value }))}
                  placeholder="Ex. Paiement à 30 jours par virement bancaire."
                />
              </Field>

              <Field label="Notes, RIB ou mentions légales">
                <Textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Coordonnées bancaires, pénalités de retard..."
                />
              </Field>

              {/* Inline Totals Strip */}
              <div className="rounded-lg bg-[#101828] p-4 text-white grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <p className="text-[11px] text-slate-400">Sous-total HT</p>
                  <p className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.subtotal, form.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">TVA ({liveTotals.taxRate}%)</p>
                  <p className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.taxAmount, form.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">TOTAL TTC</p>
                  <p className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.totalAmount, form.currency)}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[11px] text-blue-300 font-medium">RESTE À PAYER</p>
                  <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.balanceDue, form.currency)}
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* RIGHT: LIVE PREVIEW */}
          <div className={cn('xl:col-span-5 xl:sticky xl:top-20 space-y-3', mobileEditorTab === 'form' && 'hidden xl:block')}>
            <div className="flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Printer className="h-3.5 w-3.5 text-[#2563EB]" />
                Aperçu en temps réel (Format A4)
              </span>
              <button
                type="button"
                onClick={handleExportPdfFromEditor}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Télécharger PDF
              </button>
            </div>
            <InvoiceDocumentPreview
              payload={livePdfPayload}
              settings={settings}
              dateFormat={dateFormat}
              language={language}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== LIST VIEW ====================
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Invoices & Billing' : 'Facturation'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Sequential invoice numbering, VAT calculations, payment status tracking, and PDF exports.'
              : 'Numérotation automatique FAC-AAAA-XXXX, gestion de la TVA, suivi des règlements et export PDF.'}
          </p>
        </div>
        <Button onClick={openCreateEditor}>
          <Plus className="h-4 w-4" />
          Nouvelle facture
        </Button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Total facturé (TTC)
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalBilled}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.totalCount} facture{kpis.totalCount > 1 ? 's' : ''} émise{kpis.totalCount > 1 ? 's' : ''}
              </p>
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
                Montant encaissé
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalCollected}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                {kpis.paidCount} facture{kpis.paidCount > 1 ? 's' : ''} soldée{kpis.paidCount > 1 ? 's' : ''}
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
                Reste à encaisser
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalBalance}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500">En attente & partielles</p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
              <Clock className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Factures en retard
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.overdueAmount}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p
                className={cn(
                  'mt-1 text-xs tabular-nums',
                  kpis.overdueCount > 0
                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                    : 'text-slate-500',
                )}
              >
                {kpis.overdueCount} facture{kpis.overdueCount > 1 ? 's' : ''} échue{kpis.overdueCount > 1 ? 's' : ''}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par n° facture, client, réf. devis..."
              className="pl-9 h-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InvoiceStatus)}
              className="h-9 text-xs w-40"
            >
              <option value="ALL">Tous les statuts</option>
              {(Object.keys(STATUS_META) as InvoiceStatus[]).map((st) => (
                <option key={st} value={st}>
                  {STATUS_META[st].labelFr}
                </option>
              ))}
            </Select>

            <Select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="h-9 text-xs w-44"
            >
              <option value="recent">Plus récentes</option>
              <option value="amount_desc">Montant décroissant</option>
              <option value="amount_asc">Montant croissant</option>
              <option value="due_date">Échéance la plus proche</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Invoices Table */}
      {loading ? (
        <Card className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : invoices.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Aucune facture émise"
          description="Créez votre première facture avec numérotation automatique FAC-AAAA-XXXX, gestion de la TVA et export PDF — ou convertissez directement un devis existant."
          actionLabel="Créer une facture"
          onAction={openCreateEditor}
        />
      ) : filteredInvoices.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Aucun résultat"
          description="Aucune facture ne correspond à votre recherche ou filtre actuel."
          actionLabel="Réinitialiser les filtres"
          onAction={() => {
            setSearch('');
            setStatusFilter('ALL');
          }}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">N° Facture</th>
                  <th className="py-3 px-4">Objet & Client</th>
                  <th className="py-3 px-4 whitespace-nowrap">Émission</th>
                  <th className="py-3 px-4 whitespace-nowrap">Échéance</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Total TTC</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Reste dû</th>
                  <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredInvoices.map((inv) => {
                  const st = STATUS_META[inv.status] ?? STATUS_META.Draft;
                  const balance = Number(inv.balanceDue || 0);
                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-[#101828] dark:text-white">
                          {inv.invoiceCode}
                        </span>
                        {inv.quoteCode && (
                          <p className="font-mono text-[10px] text-slate-400 mt-0.5">
                            Devis {inv.quoteCode}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <p className="font-medium text-[#101828] dark:text-white truncate">
                          {inv.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {inv.recipientName}
                          {inv.taxRate ? ` • TVA ${Number(inv.taxRate)}%` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(inv.issueDate, dateFormat, language)}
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
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-[#101828] dark:text-white tabular-nums whitespace-nowrap">
                        {formatCurrency(inv.totalAmount, inv.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span
                          className={
                            balance <= 0.01
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : inv.status === 'Overdue'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-slate-700 dark:text-slate-200 font-medium'
                          }
                        >
                          {formatCurrency(balance, inv.currency)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', st.dotClass)} />
                          <select
                            value={inv.status}
                            aria-label={`Statut de la facture ${inv.invoiceCode}`}
                            onChange={(e) =>
                              handleStatusChange(inv.id, e.target.value as InvoiceStatus)
                            }
                            className={cn(
                              'bg-transparent text-xs font-medium focus:outline-none cursor-pointer pr-1',
                              st.textClass,
                            )}
                          >
                            {(Object.keys(STATUS_META) as InvoiceStatus[]).map((key) => (
                              <option
                                key={key}
                                value={key}
                                className="text-[#101828] bg-white dark:bg-slate-900 dark:text-white"
                              >
                                {STATUS_META[key].labelFr}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {balance > 0.01 && inv.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => openPaymentModal(inv)}
                              title="Enregistrer un règlement"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50 cursor-pointer"
                            >
                              <Banknote className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            title="Aperçu"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportPdfFromList(inv)}
                            title="Exporter en PDF"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 cursor-pointer"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(inv.id)}
                            title="Dupliquer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditEditor(inv)}
                            title="Modifier"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(inv)}
                            title="Supprimer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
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
      )}

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        title={previewInvoice ? `Facture ${previewInvoice.invoiceCode}` : 'Aperçu'}
        description={previewInvoice?.title}
        size="xl"
      >
        {previewInvoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Statut :</span>
                <Select
                  value={previewInvoice.status}
                  onChange={(e) =>
                    handleStatusChange(previewInvoice.id, e.target.value as InvoiceStatus)
                  }
                  className="h-8 text-xs w-36"
                >
                  {(Object.keys(STATUS_META) as InvoiceStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st].labelFr}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {Number(previewInvoice.balanceDue || 0) > 0.01 &&
                  previewInvoice.status !== 'Cancelled' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openPaymentModal(previewInvoice)}
                    >
                      <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                      Enregistrer un paiement
                    </Button>
                  )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const target = previewInvoice;
                    setPreviewInvoice(null);
                    openEditEditor(target);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Button>
                <Button size="sm" onClick={() => handleExportPdfFromList(previewInvoice)}>
                  <Download className="h-3.5 w-3.5" />
                  Télécharger PDF
                </Button>
              </div>
            </div>

            <InvoiceDocumentPreview
              payload={invoiceToPdfPayload(previewInvoice)}
              settings={settings}
              dateFormat={dateFormat}
              language={language}
            />
          </div>
        )}
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title={paymentTarget ? `Règlement — ${paymentTarget.invoiceCode}` : 'Enregistrer un règlement'}
        description={
          paymentTarget
            ? `Reste dû : ${formatCurrency(paymentTarget.balanceDue, paymentTarget.currency)} sur ${formatCurrency(paymentTarget.totalAmount, paymentTarget.currency)}`
            : undefined
        }
        size="md"
      >
        {paymentTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label={`Montant encaissé (${paymentTarget.currency})`} required>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min="0.01"
                    step="any"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="text-right tabular-nums"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 shrink-0"
                    onClick={() => setPaymentAmount(String(Number(paymentTarget.balanceDue || 0)))}
                  >
                    Solder
                  </Button>
                </div>
              </Field>
              <Field label="Date du règlement" required>
                <Input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Méthode de paiement">
                <Select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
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
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="N° virement / chèque"
                />
              </Field>
            </div>

            <Field label="Notes (optionnel)">
              <Input
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="Ex. Acompte initial / Solde final"
              />
            </Field>

            {paymentTarget.clientId && (
              <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={recordInPayments}
                  onChange={(e) => setRecordInPayments(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>
                  Ajouter automatiquement ce règlement au journal des paiements (synchronisé avec le Tableau de bord)
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button variant="outline" onClick={() => setPaymentTarget(null)} disabled={recordingPayment}>
                Annuler
              </Button>
              <Button onClick={submitPayment} loading={recordingPayment}>
                <CheckCircle2 className="h-4 w-4" />
                Valider le règlement
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Supprimer cette facture ?"
        message={
          deleteTarget
            ? `La facture ${deleteTarget.invoiceCode} (${deleteTarget.recipientName}) et toutes ses lignes seront définitivement supprimées.`
            : ''
        }
      />
    </div>
  );
}
