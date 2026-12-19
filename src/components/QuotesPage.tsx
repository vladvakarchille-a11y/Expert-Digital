import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  FileText,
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
  TrendingUp,
  Save,
  Building2,
  Mail,
  Phone,
  MapPin,
  Printer,
  FileCheck2,
  Sparkles,
  Receipt,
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

type QuoteStatus = Quote['status'];
type DiscountType = Quote['discountType'];

interface EditableQuoteItem {
  localId: string;
  packageId: number | null;
  description: string;
  details: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

interface QuoteFormState {
  id: number | null;
  quoteCode: string | null;
  title: string;
  clientId: string;
  recipientName: string;
  recipientContact: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientAddress: string;
  issueDate: string;
  validUntil: string;
  status: QuoteStatus;
  currency: string;
  discountType: DiscountType;
  discountValue: string;
  taxRate: string;
  paymentTerms: string;
  notes: string;
  items: EditableQuoteItem[];
}

const STATUS_META: Record<
  QuoteStatus,
  { labelFr: string; labelEn: string; textClass: string; dotClass: string; bgSoft: string }
> = {
  Draft: {
    labelFr: 'Brouillon',
    labelEn: 'Draft',
    textClass: 'text-slate-600 dark:text-slate-300',
    dotClass: 'bg-slate-400',
    bgSoft: 'bg-slate-100 dark:bg-slate-800',
  },
  Sent: {
    labelFr: 'Envoyé',
    labelEn: 'Sent',
    textClass: 'text-blue-700 dark:text-blue-400',
    dotClass: 'bg-blue-500',
    bgSoft: 'bg-blue-50 dark:bg-blue-950/50',
  },
  Accepted: {
    labelFr: 'Accepté',
    labelEn: 'Accepted',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500',
    bgSoft: 'bg-emerald-50 dark:bg-emerald-950/50',
  },
  Rejected: {
    labelFr: 'Refusé',
    labelEn: 'Rejected',
    textClass: 'text-rose-700 dark:text-rose-400',
    dotClass: 'bg-rose-500',
    bgSoft: 'bg-rose-50 dark:bg-rose-950/50',
  },
  Expired: {
    labelFr: 'Expiré',
    labelEn: 'Expired',
    textClass: 'text-amber-700 dark:text-amber-400',
    dotClass: 'bg-amber-500',
    bgSoft: 'bg-amber-50 dark:bg-amber-950/50',
  },
};

const UNIT_OPTIONS = ['Forfait', 'Mois', 'Jour', 'Heure', 'Unité', 'Campagne'];
const CURRENCY_OPTIONS = ['MAD', 'EUR', 'USD', 'XOF'];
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

function createEmptyItem(): EditableQuoteItem {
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

function createDefaultForm(defaultCurrency: string): QuoteFormState {
  const today = todayISO();
  return {
    id: null,
    quoteCode: null,
    title: '',
    clientId: '',
    recipientName: '',
    recipientContact: '',
    recipientEmail: '',
    recipientPhone: '',
    recipientAddress: '',
    issueDate: today,
    validUntil: addDaysISO(today, 30),
    status: 'Draft',
    currency: defaultCurrency || 'MAD',
    discountType: 'percent',
    discountValue: '0',
    taxRate: '20',
    paymentTerms: '50% à la commande, 50% à la livraison finale.',
    notes: 'Ce devis est valable 30 jours à compter de sa date d’émission. Les prestations débutent dès réception du devis signé et de l’acompte convenu.',
    items: [createEmptyItem()],
  };
}

function quoteToForm(q: Quote): QuoteFormState {
  return {
    id: q.id,
    quoteCode: q.quoteCode,
    title: q.title,
    clientId: q.clientId ? String(q.clientId) : '',
    recipientName: q.recipientName,
    recipientContact: q.recipientContact || '',
    recipientEmail: q.recipientEmail || '',
    recipientPhone: q.recipientPhone || '',
    recipientAddress: q.recipientAddress || '',
    issueDate: q.issueDate,
    validUntil: q.validUntil || '',
    status: q.status,
    currency: q.currency || 'MAD',
    discountType: q.discountType || 'percent',
    discountValue: String(Number(q.discountValue || 0)),
    taxRate: String(Number(q.taxRate ?? 20)),
    paymentTerms: q.paymentTerms || '',
    notes: q.notes || '',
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
  };
}

function computeTotals(
  items: EditableQuoteItem[],
  discountType: DiscountType,
  discountValueRaw: string,
  taxRateRaw: string,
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

  return {
    computedItems,
    subtotal,
    discountAmount,
    taxableAmount,
    taxRate,
    taxAmount,
    totalAmount,
  };
}

interface PdfQuotePayload {
  quoteCode: string;
  title: string;
  recipientName: string;
  recipientContact: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  issueDate: string;
  validUntil: string | null;
  status: QuoteStatus;
  currency: string;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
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

function generateQuotePdf(
  payload: PdfQuotePayload,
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

  // Header band (deep navy)
  doc.setFillColor(16, 24, 40);
  doc.rect(0, 0, pageWidth, 42, 'F');
  // Electric blue accent strip
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 42, pageWidth, 1.8, 'F');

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
    const initials = agencyName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'ED';
    doc.text(initials, margin + 7, 19.5, { align: 'center' });
    textStartX = margin + 19;
  }

  // Agency identity on left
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

  // Right header: DEVIS title + reference
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(language === 'en' ? 'QUOTE' : 'DEVIS', pageWidth - margin, 18, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(payload.quoteCode, pageWidth - margin, 25, { align: 'right' });

  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${language === 'en' ? 'Status' : 'Statut'} : ${statusLabel}`,
    pageWidth - margin,
    31.5,
    { align: 'right' },
  );

  // Meta + Recipient cards row
  let y = 52;
  const colGap = 6;
  const leftW = contentWidth * 0.56;
  const rightW = contentWidth - leftW - colGap;

  // Recipient block
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, leftW, 34, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(language === 'en' ? 'BILL TO' : 'DESTINATAIRE', margin + 5, y + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 24, 40);
  doc.text(payload.recipientName || '—', margin + 5, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  let ry = y + 18;
  if (payload.recipientContact) {
    doc.text(
      `${language === 'en' ? 'Attn' : 'À l’att. de'} : ${payload.recipientContact}`,
      margin + 5,
      ry,
    );
    ry += 4.3;
  }
  const recEmailPhone = [payload.recipientEmail, payload.recipientPhone].filter(Boolean).join('  |  ');
  if (recEmailPhone) {
    doc.text(recEmailPhone, margin + 5, ry, { maxWidth: leftW - 10 });
    ry += 4.3;
  }
  if (payload.recipientAddress) {
    doc.text(payload.recipientAddress, margin + 5, ry, { maxWidth: leftW - 10 });
  }

  // Quote dates & currency block
  const rx = margin + leftW + colGap;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rx, y, rightW, 34, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(language === 'en' ? 'QUOTE DETAILS' : 'INFORMATIONS', rx + 5, y + 6.5);

  const infoRows: [string, string][] = [
    [
      language === 'en' ? 'Issue date' : 'Date d’émission',
      formatDisplayDate(payload.issueDate, dateFormat, language),
    ],
    [
      language === 'en' ? 'Valid until' : 'Valide jusqu’au',
      payload.validUntil ? formatDisplayDate(payload.validUntil, dateFormat, language) : '—',
    ],
    [language === 'en' ? 'Currency' : 'Devise', payload.currency || 'MAD'],
    [language === 'en' ? 'VAT rate' : 'Taux TVA', `${payload.taxRate}%`],
  ];

  doc.setFontSize(8.5);
  infoRows.forEach(([label, val], idx) => {
    const rowY = y + 13 + idx * 5.2;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label, rx + 5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 24, 40);
    doc.text(val, rx + rightW - 5, rowY, { align: 'right' });
  });

  // Object / title band
  y += 42;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(37, 99, 235);
  doc.text(language === 'en' ? 'SUBJECT' : 'OBJET', margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 24, 40);
  const titleLines = doc.splitTextToSize(payload.title || 'Proposition commerciale', contentWidth);
  doc.text(titleLines, margin, y + 5.5);
  y += 6 + titleLines.length * 5;

  // Items table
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

  // Ensure enough room for totals + terms + signature block
  if (endY > pageHeight - 78) {
    doc.addPage();
    endY = 20;
  }

  // Left side: payment terms + notes
  const termsWidth = contentWidth * 0.54;
  const totalsWidth = contentWidth * 0.41;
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
      language === 'en' ? 'NOTES & CONDITIONS' : 'NOTES & CONDITIONS',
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

  // Right side: Totals summary box
  const summaryRows: { label: string; value: string; muted?: boolean }[] = [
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
      muted: true,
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

  const boxHeight = summaryRows.length * 7 + 16;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(totalsX, endY, totalsWidth, boxHeight, 2.2, 2.2, 'FD');

  summaryRows.forEach((row, idx) => {
    const ryRow = endY + 7 + idx * 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(row.muted ? 185 : 71, row.muted ? 28 : 85, row.muted ? 28 : 105);
    doc.text(row.label, totalsX + 4.5, ryRow);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(row.muted ? 185 : 16, row.muted ? 28 : 24, row.muted ? 28 : 40);
    doc.text(row.value, totalsX + totalsWidth - 4.5, ryRow, { align: 'right' });
  });

  // Total TTC highlight bar
  const totalBarY = endY + boxHeight - 11.5;
  doc.setFillColor(16, 24, 40);
  doc.roundedRect(totalsX, totalBarY, totalsWidth, 11.5, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(language === 'en' ? 'TOTAL' : 'TOTAL TTC', totalsX + 4.5, totalBarY + 7.4);
  doc.text(
    formatPdfMoney(payload.totalAmount, payload.currency),
    totalsX + totalsWidth - 4.5,
    totalBarY + 7.4,
    { align: 'right' },
  );

  // Signature block
  const sigY = Math.max(termsY, endY + boxHeight) + 12;
  const sigFinalY = sigY > pageHeight - 46 ? (doc.addPage(), 22) : sigY;
  const sigBoxW = (contentWidth - 8) / 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, sigFinalY, sigBoxW, 26, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    language === 'en' ? 'CLIENT APPROVAL' : 'BON POUR ACCORD — CLIENT',
    margin + 4,
    sigFinalY + 6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    language === 'en'
      ? 'Date, stamp & signature'
      : 'Date, mention « Bon pour accord », cachet et signature',
    margin + 4,
    sigFinalY + 11.5,
  );

  const rightSigX = margin + sigBoxW + 8;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(rightSigX, sigFinalY, sigBoxW, 26, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(agencyName.toUpperCase(), rightSigX + 4, sigFinalY + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    language === 'en' ? 'Authorized signature' : 'Signature autorisée',
    rightSigX + 4,
    sigFinalY + 11.5,
  );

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

  const safeCode = (payload.quoteCode || 'BROUILLON').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeClient = (payload.recipientName || 'client')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  doc.save(`${safeCode}_${safeClient || 'devis'}.pdf`);
}

function quoteToPdfPayload(q: Quote): PdfQuotePayload {
  return {
    quoteCode: q.quoteCode,
    title: q.title,
    recipientName: q.recipientName,
    recipientContact: q.recipientContact,
    recipientEmail: q.recipientEmail,
    recipientPhone: q.recipientPhone,
    recipientAddress: q.recipientAddress,
    issueDate: q.issueDate,
    validUntil: q.validUntil,
    status: q.status,
    currency: q.currency || 'MAD',
    discountType: q.discountType || 'percent',
    discountValue: Number(q.discountValue || 0),
    taxRate: Number(q.taxRate ?? 20),
    subtotal: Number(q.subtotal || 0),
    discountAmount: Number(q.discountAmount || 0),
    taxableAmount: Number(q.taxableAmount || 0),
    taxAmount: Number(q.taxAmount || 0),
    totalAmount: Number(q.totalAmount || 0),
    paymentTerms: q.paymentTerms,
    notes: q.notes,
    items: (q.items || []).map((it) => ({
      description: it.description,
      details: it.details,
      quantity: Number(it.quantity || 1),
      unit: it.unit || 'Forfait',
      unitPrice: Number(it.unitPrice || 0),
      lineTotal: Number(it.lineTotal || 0),
    })),
  };
}

/** Visual A4-style live preview shared by Editor Split View & Preview Modal */
function QuoteDocumentPreview({
  payload,
  settings,
  dateFormat,
  language,
}: {
  payload: PdfQuotePayload;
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
              {language === 'en' ? 'QUOTE' : 'DEVIS'}
            </p>
            <p className="font-mono text-xs text-blue-300 mt-0.5">{payload.quoteCode}</p>
            <p className="text-[11px] text-slate-300 mt-1">
              {language === 'en' ? 'Status' : 'Statut'} :{' '}
              <span className="font-medium text-white">
                {language === 'en' ? statusInfo.labelEn : statusInfo.labelFr}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="p-6 space-y-5 text-xs">
        {/* Recipient & Meta */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-7 rounded-lg bg-[#F8FAFC] border border-slate-200/80 p-3.5">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              {language === 'en' ? 'Bill to' : 'Destinataire'}
            </p>
            <p className="mt-1.5 text-sm font-bold text-[#101828]">
              {payload.recipientName || 'Nom du client / entreprise'}
            </p>
            <div className="mt-1 space-y-0.5 text-[11px] text-slate-600">
              {payload.recipientContact && (
                <p>À l’att. de : {payload.recipientContact}</p>
              )}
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
            </div>
          </div>

          <div className="sm:col-span-5 rounded-lg border border-slate-200/80 p-3.5 space-y-1.5">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase mb-1">
              {language === 'en' ? 'Details' : 'Informations'}
            </p>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Émission</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {formatDisplayDate(payload.issueDate, dateFormat, language)}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Validité</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {payload.validUntil
                  ? formatDisplayDate(payload.validUntil, dateFormat, language)
                  : '—'}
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

        {/* Title / Subject */}
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#2563EB] uppercase">
            {language === 'en' ? 'Subject' : 'Objet'}
          </p>
          <p className="mt-1 font-display text-sm font-bold text-[#101828]">
            {payload.title || 'Objet du devis'}
          </p>
        </div>

        {/* Line Items Table */}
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
                  <td className="py-2.5 px-2 text-center align-top text-slate-500">
                    {it.unit}
                  </td>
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
                  Notes & Conditions
                </p>
                <p className="leading-relaxed whitespace-pre-line">{payload.notes}</p>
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
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#101828] px-3.5 py-2.5 text-white">
                <span className="text-xs font-bold tracking-wide">TOTAL TTC</span>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {formatCurrency(payload.totalAmount, payload.currency)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Signature zone */}
        <div className="grid grid-cols-2 gap-3 pt-2">
          <div className="rounded-lg border border-dashed border-slate-300 px-3 py-3">
            <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
              Bon pour accord — Client
            </p>
            <p className="mt-1 text-[10px] text-slate-400">Date, cachet et signature</p>
          </div>
          <div className="rounded-lg border border-dashed border-slate-300 px-3 py-3">
            <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
              {agencyName}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">Signature autorisée</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuotesPage() {
  const { settings, currency, dateFormat, language, triggerRefresh, setActiveRoute } = useApp();

  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<'list' | 'editor'>('list');
  const [mobileEditorTab, setMobileEditorTab] = useState<'form' | 'preview'>('form');
  const [form, setForm] = useState<QuoteFormState>(() => createDefaultForm(currency));
  const [saving, setSaving] = useState(false);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | QuoteStatus>('ALL');
  const [sortBy, setSortBy] = useState<'recent' | 'amount_desc' | 'amount_asc' | 'valid_until'>('recent');

  // Modals
  const [previewQuote, setPreviewQuote] = useState<Quote | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Quote | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedPackId, setSelectedPackId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [quotesRes, clientsRes, packsRes] = await Promise.all([
        authFetch('/api/quotes'),
        authFetch('/api/clients'),
        authFetch('/api/packages'),
      ]);
      if (quotesRes.ok) {
        const d = await quotesRes.json();
        setQuotes(d.quotes || []);
      }
      if (clientsRes.ok) {
        const d = await clientsRes.json();
        setClients(d.clients || []);
      }
      if (packsRes.ok) {
        const d = await packsRes.json();
        setPackages(d.packages || []);
      }
    } catch {
      toast.error('Impossible de charger les devis.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Dynamic KPIs
  const kpis = useMemo(() => {
    const totalCount = quotes.length;
    const totalValue = quotes.reduce((sum, q) => sum + Number(q.totalAmount || 0), 0);
    const acceptedQuotes = quotes.filter((q) => q.status === 'Accepted');
    const acceptedValue = acceptedQuotes.reduce((sum, q) => sum + Number(q.totalAmount || 0), 0);
    const pendingQuotes = quotes.filter((q) => q.status === 'Sent' || q.status === 'Draft');
    const pendingValue = pendingQuotes.reduce((sum, q) => sum + Number(q.totalAmount || 0), 0);
    const conversionRate =
      totalCount > 0 ? Math.round((acceptedQuotes.length / totalCount) * 100) : 0;

    return {
      totalCount,
      totalValue,
      acceptedCount: acceptedQuotes.length,
      acceptedValue,
      pendingCount: pendingQuotes.length,
      pendingValue,
      conversionRate,
    };
  }, [quotes]);

  // Filtered list
  const filteredQuotes = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = quotes.filter((q) => {
      if (statusFilter !== 'ALL' && q.status !== statusFilter) return false;
      if (!term) return true;
      return (
        q.quoteCode.toLowerCase().includes(term) ||
        q.title.toLowerCase().includes(term) ||
        q.recipientName.toLowerCase().includes(term) ||
        (q.recipientEmail || '').toLowerCase().includes(term) ||
        (q.clientName || '').toLowerCase().includes(term)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'amount_desc') return Number(b.totalAmount) - Number(a.totalAmount);
      if (sortBy === 'amount_asc') return Number(a.totalAmount) - Number(b.totalAmount);
      if (sortBy === 'valid_until') {
        return (a.validUntil || '9999-12-31').localeCompare(b.validUntil || '9999-12-31');
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [quotes, search, statusFilter, sortBy]);

  // Live totals for editor
  const liveTotals = useMemo(
    () => computeTotals(form.items, form.discountType, form.discountValue, form.taxRate),
    [form.items, form.discountType, form.discountValue, form.taxRate],
  );

  const livePdfPayload = useMemo<PdfQuotePayload>(
    () => ({
      quoteCode: form.quoteCode || 'BROUILLON',
      title: form.title || 'Proposition commerciale',
      recipientName: form.recipientName || 'Client / Prospect',
      recipientContact: form.recipientContact || null,
      recipientEmail: form.recipientEmail || null,
      recipientPhone: form.recipientPhone || null,
      recipientAddress: form.recipientAddress || null,
      issueDate: form.issueDate || todayISO(),
      validUntil: form.validUntil || null,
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
    setMobileEditorTab('form');
    setMode('editor');
  };

  const openEditEditor = (q: Quote) => {
    setForm(quoteToForm(q));
    setSelectedPackId('');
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

  const updateItem = (localId: string, patch: Partial<EditableQuoteItem>) => {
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

    const newItem: EditableQuoteItem = {
      localId: makeLocalId(),
      packageId: pkg.id,
      description: `${pkg.title} (${pkg.code})`,
      details: featuresText,
      quantity: '1',
      unit,
      unitPrice: pkg.price !== null && Number(pkg.price) > 0 ? String(Number(pkg.price)) : '0',
    };

    setForm((prev) => {
      // Replace single blank default row for smoother UX
      const onlyBlank =
        prev.items.length === 1 &&
        !prev.items[0].description.trim() &&
        Number(prev.items[0].unitPrice || 0) === 0;
      return {
        ...prev,
        title: prev.title.trim() ? prev.title : `Proposition — ${pkg.title}`,
        items: onlyBlank ? [newItem] : [...prev.items, newItem],
      };
    });

    if (pkg.price === null || Number(pkg.price) === 0) {
      toast.info(`Pack ${pkg.code} ajouté — saisissez le tarif unitaire HT.`);
    } else {
      toast.success(`Pack ${pkg.code} ajouté au devis.`);
    }
  };

  const removeLine = (localId: string) => {
    setForm((prev) => {
      if (prev.items.length <= 1) {
        return { ...prev, items: [createEmptyItem()] };
      }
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

  const handleSave = async (): Promise<Quote | null> => {
    if (!form.title.trim()) {
      toast.error('Veuillez renseigner l’objet du devis.');
      return null;
    }
    if (!form.recipientName.trim()) {
      toast.error('Veuillez renseigner le client / destinataire.');
      return null;
    }
    const validItems = form.items.filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      toast.error('Ajoutez au moins une ligne de prestation avec une désignation.');
      return null;
    }
    const hasInvalidQty = validItems.some((it) => (Number(it.quantity) || 0) <= 0);
    if (hasInvalidQty) {
      toast.error('Chaque ligne doit avoir une quantité supérieure à 0.');
      return null;
    }

    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        clientId: form.clientId ? Number(form.clientId) : null,
        recipientName: form.recipientName.trim(),
        recipientContact: form.recipientContact.trim() || null,
        recipientEmail: form.recipientEmail.trim() || null,
        recipientPhone: form.recipientPhone.trim() || null,
        recipientAddress: form.recipientAddress.trim() || null,
        issueDate: form.issueDate,
        validUntil: form.validUntil || null,
        status: form.status,
        currency: form.currency,
        discountType: form.discountType,
        discountValue: Math.max(0, Number(form.discountValue) || 0),
        taxRate: Math.min(100, Math.max(0, Number(form.taxRate) || 0)),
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
        form.id ? `/api/quotes/${form.id}` : '/api/quotes',
        {
          method: form.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erreur lors de l’enregistrement du devis.');
        return null;
      }

      const savedQuote: Quote = data.quote;
      toast.success(
        form.id
          ? `Devis ${savedQuote.quoteCode} mis à jour.`
          : `Devis ${savedQuote.quoteCode} créé avec succès.`,
      );
      setForm(quoteToForm(savedQuote));
      await loadData();
      triggerRefresh();
      return savedQuote;
    } catch {
      toast.error('Impossible de joindre le serveur.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (quoteId: number, status: QuoteStatus) => {
    try {
      const res = await authFetch(`/api/quotes/${quoteId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || 'Mise à jour du statut impossible.');
        return;
      }
      setQuotes((prev) => prev.map((q) => (q.id === quoteId ? { ...q, status } : q)));
      if (previewQuote?.id === quoteId) {
        setPreviewQuote((prev) => (prev ? { ...prev, status } : null));
      }
      toast.success('Statut du devis mis à jour.');
      triggerRefresh();
    } catch {
      toast.error('Impossible de modifier le statut.');
    }
  };

  const handleConvertToInvoice = async (q: Quote) => {
    try {
      const res = await authFetch(`/api/invoices/from-quote/${q.id}`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Conversion en facture impossible.');
        return;
      }
      toast.success(`Facture ${data.invoice.invoiceCode} créée depuis ${q.quoteCode}.`);
      setPreviewQuote(null);
      await loadData();
      triggerRefresh();
      setActiveRoute('invoices');
    } catch {
      toast.error('Erreur lors de la conversion en facture.');
    }
  };

  const handleDuplicate = async (quoteId: number) => {
    try {
      const res = await authFetch(`/api/quotes/${quoteId}/duplicate`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Duplication impossible.');
        return;
      }
      toast.success(`Devis dupliqué : ${data.quote.quoteCode}`);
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
      const res = await authFetch(`/api/quotes/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || 'Suppression impossible.');
        return;
      }
      toast.success(`Devis ${deleteTarget.quoteCode} supprimé.`);
      setDeleteTarget(null);
      if (previewQuote?.id === deleteTarget.id) setPreviewQuote(null);
      await loadData();
      triggerRefresh();
    } catch {
      toast.error('Erreur lors de la suppression.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdfFromList = (q: Quote) => {
    try {
      generateQuotePdf(quoteToPdfPayload(q), settings, dateFormat, language);
      toast.success(`PDF généré : ${q.quoteCode}`);
    } catch {
      toast.error('Erreur lors de la génération du PDF.');
    }
  };

  const handleExportPdfFromEditor = () => {
    try {
      generateQuotePdf(livePdfPayload, settings, dateFormat, language);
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
        {/* Top toolbar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMode('list')}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="font-display text-lg font-bold tracking-tight text-[#101828] dark:text-white truncate">
                  {form.id ? `Modifier ${form.quoteCode}` : 'Nouveau devis'}
                </h2>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs font-medium',
                    statusInfo.textClass,
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', statusInfo.dotClass)} />
                  {language === 'en' ? statusInfo.labelEn : statusInfo.labelFr}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calcul automatique HT, remise, TVA et TTC — sauvegardé en temps réel dans PostgreSQL.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportPdfFromEditor}
            >
              <Download className="h-3.5 w-3.5" />
              Exporter PDF
            </Button>
            <Button
              size="sm"
              loading={saving}
              onClick={handleSave}
            >
              <Save className="h-3.5 w-3.5" />
              {form.id ? 'Enregistrer les modifications' : 'Enregistrer le devis'}
            </Button>
          </div>
        </div>

        {/* Mobile/Tablet tab switcher */}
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
            Éditeur de devis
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

        {/* Split Editor + Live Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT: FORM */}
          <div
            className={cn(
              'xl:col-span-7 space-y-5',
              mobileEditorTab === 'preview' && 'hidden xl:block',
            )}
          >
            {/* General Info */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <FileText className="h-4 w-4 text-[#2563EB]" />
                <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                  Informations du devis
                </h3>
              </div>

              <Field label="Objet du devis" required>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ex. Refonte site web corporate & accompagnement SEO"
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
                <Field label="Valide jusqu’au">
                  <Input
                    type="date"
                    value={form.validUntil}
                    onChange={(e) => setForm((p) => ({ ...p, validUntil: e.target.value }))}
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
                      setForm((p) => ({ ...p, status: e.target.value as QuoteStatus }))
                    }
                  >
                    {(Object.keys(STATUS_META) as QuoteStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {STATUS_META[st].labelFr}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </Card>

            {/* Recipient / Client */}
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
                    placeholder="contact@entreprise.com"
                  />
                </Field>
                <Field label="Téléphone">
                  <Input
                    value={form.recipientPhone}
                    onChange={(e) => setForm((p) => ({ ...p, recipientPhone: e.target.value }))}
                    placeholder="+212 6 00 00 00 00"
                  />
                </Field>
              </div>
              <Field label="Adresse complète">
                <Input
                  value={form.recipientAddress}
                  onChange={(e) => setForm((p) => ({ ...p, recipientAddress: e.target.value }))}
                  placeholder="Boulevard d’Anfa, Casablanca, Maroc"
                />
              </Field>
            </Card>

            {/* Line Items */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#7C3AED]" />
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    Lignes de prestation
                  </h3>
                  <span className="text-xs text-slate-400 tabular-nums">
                    ({form.items.length})
                  </span>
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
                            onChange={(e) =>
                              updateItem(item.localId, { details: e.target.value })
                            }
                            placeholder="Détails, livrables inclus (optionnel)..."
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
                            title="Supprimer la ligne"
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
                  Remise, TVA & Conditions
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
                      onChange={(e) =>
                        setForm((p) => ({ ...p, discountValue: e.target.value }))
                      }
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
                  placeholder="Ex. 50% à la commande, 50% à la livraison finale."
                />
              </Field>

              <Field label="Notes et mentions légales">
                <Textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Validité, délais d’exécution, conditions particulières..."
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
                  <p className="text-[11px] text-slate-400">Remise</p>
                  <p className="font-mono text-sm font-semibold tabular-nums mt-0.5 text-rose-300">
                    {liveTotals.discountAmount > 0
                      ? `− ${formatCurrency(liveTotals.discountAmount, form.currency)}`
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">TVA ({liveTotals.taxRate}%)</p>
                  <p className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.taxAmount, form.currency)}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[11px] text-blue-300 font-medium">TOTAL TTC</p>
                  <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                    {formatCurrency(liveTotals.totalAmount, form.currency)}
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* RIGHT: LIVE BRANDED PREVIEW */}
          <div
            className={cn(
              'xl:col-span-5 xl:sticky xl:top-20 space-y-3',
              mobileEditorTab === 'form' && 'hidden xl:block',
            )}
          >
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
            <QuoteDocumentPreview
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
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Quotes & Proposals' : 'Devis professionnels'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Generate quotes with automatic VAT & discount calculations and branded PDF exports.'
              : 'Générez des devis avec calcul automatique HT, remise, TVA, aperçu en direct et export PDF.'}
          </p>
        </div>
        <Button onClick={openCreateEditor}>
          <Plus className="h-4 w-4" />
          Nouveau devis
        </Button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Total des devis
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber value={kpis.totalCount} />
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Taux d’acceptation : {kpis.conversionRate}%
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#101828] dark:bg-slate-800 dark:text-white">
              <FileText className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Volume total devisé (TTC)
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.totalValue}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500">Tous statuts confondus</p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                Devis acceptés
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.acceptedValue}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                {kpis.acceptedCount} devis signé{kpis.acceptedCount > 1 ? 's' : ''}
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
                En cours / Envoyés
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#101828] dark:text-white">
                <AnimatedNumber
                  value={kpis.pendingValue}
                  formatFn={(v) => formatCurrency(v, currency)}
                />
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {kpis.pendingCount} devis en attente
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-[#7C3AED] dark:bg-purple-950/60 dark:text-purple-400">
              <Clock className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Filters Bar */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par n° devis, objet, client..."
              className="pl-9 h-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | QuoteStatus)}
              className="h-9 text-xs w-40"
            >
              <option value="ALL">Tous les statuts</option>
              {(Object.keys(STATUS_META) as QuoteStatus[]).map((st) => (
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
              <option value="recent">Plus récents</option>
              <option value="amount_desc">Montant décroissant</option>
              <option value="amount_asc">Montant croissant</option>
              <option value="valid_until">Échéance la plus proche</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Quotes Table */}
      {loading ? (
        <Card className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : quotes.length === 0 ? (
        <EmptyState
          icon={FileCheck2}
          title="Aucun devis créé pour le moment"
          description="Créez votre premier devis professionnel avec nos packs Expert Digital, calcul automatique HT/TVA/TTC et export PDF prêt à envoyer."
          actionLabel="Créer un devis"
          onAction={openCreateEditor}
        />
      ) : filteredQuotes.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Aucun résultat"
          description="Aucun devis ne correspond à votre recherche ou filtre actuel."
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
                  <th className="py-3 px-4 whitespace-nowrap">N° Devis</th>
                  <th className="py-3 px-4">Objet & Destinataire</th>
                  <th className="py-3 px-4 whitespace-nowrap">Émission</th>
                  <th className="py-3 px-4 whitespace-nowrap">Validité</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Total HT</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Total TTC</th>
                  <th className="py-3 px-4 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredQuotes.map((q) => {
                  const st = STATUS_META[q.status] ?? STATUS_META.Draft;
                  return (
                    <tr
                      key={q.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-[#101828] dark:text-white">
                          {q.quoteCode}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-[280px]">
                        <p className="font-medium text-[#101828] dark:text-white truncate">
                          {q.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {q.recipientName}
                          {q.recipientContact ? ` • ${q.recipientContact}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(q.issueDate, dateFormat, language)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {q.validUntil ? formatDisplayDate(q.validUntil, dateFormat, language) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(q.taxableAmount, q.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-[#101828] dark:text-white tabular-nums whitespace-nowrap">
                        {formatCurrency(q.totalAmount, q.currency)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', st.dotClass)} />
                          <select
                            value={q.status}
                            aria-label={`Statut du devis ${q.quoteCode}`}
                            onChange={(e) =>
                              handleStatusChange(q.id, e.target.value as QuoteStatus)
                            }
                            className={cn(
                              'bg-transparent text-xs font-medium focus:outline-none cursor-pointer pr-1',
                              st.textClass,
                            )}
                          >
                            {(Object.keys(STATUS_META) as QuoteStatus[]).map((key) => (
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
                          <button
                            type="button"
                            onClick={() => setPreviewQuote(q)}
                            title="Aperçu"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConvertToInvoice(q)}
                            title="Convertir en facture"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50 cursor-pointer"
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportPdfFromList(q)}
                            title="Exporter en PDF"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-400 cursor-pointer"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(q.id)}
                            title="Dupliquer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditEditor(q)}
                            title="Modifier"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(q)}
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
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        title={previewQuote ? `Devis ${previewQuote.quoteCode}` : 'Aperçu du devis'}
        description={previewQuote?.title}
        size="xl"
      >
        {previewQuote && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Statut :</span>
                <Select
                  value={previewQuote.status}
                  onChange={(e) =>
                    handleStatusChange(previewQuote.id, e.target.value as QuoteStatus)
                  }
                  className="h-8 text-xs w-36"
                >
                  {(Object.keys(STATUS_META) as QuoteStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st].labelFr}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const target = previewQuote;
                    setPreviewQuote(null);
                    openEditEditor(target);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleConvertToInvoice(previewQuote)}
                >
                  <Receipt className="h-3.5 w-3.5 text-emerald-600" />
                  Facturer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDuplicate(previewQuote.id)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Dupliquer
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleExportPdfFromList(previewQuote)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Télécharger PDF
                </Button>
              </div>
            </div>

            <QuoteDocumentPreview
              payload={quoteToPdfPayload(previewQuote)}
              settings={settings}
              dateFormat={dateFormat}
              language={language}
            />
          </div>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Supprimer ce devis ?"
        message={
          deleteTarget
            ? `Le devis ${deleteTarget.quoteCode} (${deleteTarget.recipientName}) et toutes ses lignes seront définitivement supprimés.`
            : ''
        }
      />
    </div>
  );
}
