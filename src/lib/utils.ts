import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format, isValid, parseISO } from 'date-fns';
import { fr, enUS } from 'date-fns/locale';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number | string | null | undefined, currency = 'MAD'): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: currency || 'MAD',
      minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${safe.toLocaleString('fr-FR')} ${currency}`;
  }
}

export function formatDisplayDate(
  input: string | Date | null | undefined,
  dateFormat = 'DD/MM/YYYY',
  language = 'fr',
): string {
  if (!input) return '—';
  const dateObj = input instanceof Date ? input : parseISO(input);
  if (!isValid(dateObj)) {
    const fallback = new Date(input);
    if (!isValid(fallback)) return String(input);
    return format(fallback, mapDateFormat(dateFormat), { locale: language === 'en' ? enUS : fr });
  }
  return format(dateObj, mapDateFormat(dateFormat), { locale: language === 'en' ? enUS : fr });
}

function mapDateFormat(fmt: string): string {
  switch (fmt) {
    case 'MM/DD/YYYY':
      return 'MM/dd/yyyy';
    case 'YYYY-MM-DD':
      return 'yyyy-MM-dd';
    case 'DD MMM YYYY':
      return 'dd MMM yyyy';
    default:
      return 'dd/MM/yyyy';
  }
}

export function safeImageUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return null;
  }
  return null;
}

export function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
