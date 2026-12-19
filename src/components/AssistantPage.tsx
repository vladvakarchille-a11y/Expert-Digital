import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Plus,
  Send,
  Copy,
  Check,
  Download,
  Trash2,
  Pencil,
  MessageSquare,
  AlertCircle,
  RefreshCw,
  PanelLeftOpen,
  PanelLeftClose,
  TrendingUp,
  Briefcase,
  FolderKanban,
  CalendarClock,
  FileWarning,
  Receipt,
  ShieldCheck,
  BarChart3,
  Mail,
  Layers,
  Target,
  Clock,
  Loader2,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatCurrency, formatDisplayDate } from '../lib/utils.ts';
import { getRoleLabel } from '../lib/permissions.ts';
import type { AiConversation, AiMessage, AiSnapshotSummary } from '../types/models.ts';
import { Button, Card, ConfirmDialog, Input, Skeleton } from './ui/primitives.tsx';

// ============================================================================
// XSS-SAFE MARKDOWN RENDERER (PURE REACT JSX — ZERO dangerouslySetInnerHTML)
// ============================================================================
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, *italic*, `code`
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#101828] dark:text-white">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function SafeMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const elements: React.ReactNode[] = [];
    let i = 0;
    let keyIdx = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim();
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        i += 1; // skip closing fence
        elements.push(
          <div key={`code-${keyIdx++}`} className="my-3 overflow-x-auto rounded-lg bg-[#101828] p-3.5 text-slate-100">
            {lang && (
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                {lang}
              </div>
            )}
            <pre className="font-mono text-[12px] leading-relaxed whitespace-pre-wrap">
              <code>{codeLines.join('\n')}</code>
            </pre>
          </div>,
        );
        continue;
      }

      // Skip blank lines
      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^---+$/.test(line.trim())) {
        elements.push(<hr key={`hr-${keyIdx++}`} className="my-3 border-slate-200 dark:border-slate-700" />);
        i += 1;
        continue;
      }

      // Heading
      const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const headingClass =
          level === 1
            ? 'mt-4 mb-2 font-display text-base font-bold text-[#101828] dark:text-white first:mt-0'
            : level === 2
              ? 'mt-3.5 mb-1.5 font-display text-[14.5px] font-semibold text-[#101828] dark:text-white first:mt-0'
              : 'mt-3 mb-1 text-[13.5px] font-semibold text-[#101828] dark:text-slate-100 first:mt-0';
        elements.push(
          <h3 key={`h-${keyIdx++}`} className={headingClass}>
            {renderInline(text, `hi-${keyIdx}`)}
          </h3>,
        );
        i += 1;
        continue;
      }

      // Markdown table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())
      ) {
        const parseRow = (row: string) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = parseRow(line);
        i += 2; // skip header + separator
        const bodyRows: string[][] = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          bodyRows.push(parseRow(lines[i]));
          i += 1;
        }
        elements.push(
          <div key={`tbl-${keyIdx++}`} className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-slate-50 dark:bg-slate-800/80">
                <tr>
                  {headers.map((h, hi) => (
                    <th key={hi} className="border-b border-slate-200 px-3 py-2 font-semibold text-[#101828] dark:border-slate-700 dark:text-white whitespace-nowrap">
                      {renderInline(h, `th-${keyIdx}-${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bodyRows.map((row, ri) => (
                  <tr key={ri} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {headers.map((_, ci) => (
                      <td key={ci} className="px-3 py-2 text-slate-700 dark:text-slate-300 tabular-nums">
                        {renderInline(row[ci] ?? '', `td-${keyIdx}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // Blockquote
      if (line.trim().startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        elements.push(
          <blockquote
            key={`bq-${keyIdx++}`}
            className="my-2.5 rounded-r-lg bg-blue-50/60 px-3.5 py-2 text-[13px] text-slate-700 ring-1 ring-inset ring-blue-100 dark:bg-blue-950/30 dark:text-slate-300 dark:ring-blue-900/50"
          >
            {quoteLines.map((ql, qi) => (
              <p key={qi} className="leading-relaxed">
                {renderInline(ql, `bql-${keyIdx}-${qi}`)}
              </p>
            ))}
          </blockquote>,
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
          i += 1;
        }
        elements.push(
          <ul key={`ul-${keyIdx++}`} className="my-2 space-y-1.5 pl-5 list-disc marker:text-blue-500">
            {items.map((item, li) => (
              <li key={li} className="text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                {renderInline(item, `uli-${keyIdx}-${li}`)}
              </li>
            ))}
          </ul>,
        );
        continue;
      }

      // Ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i += 1;
        }
        elements.push(
          <ol key={`ol-${keyIdx++}`} className="my-2 space-y-1.5 pl-5 list-decimal marker:text-blue-600 marker:font-medium">
            {items.map((item, li) => (
              <li key={li} className="text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                {renderInline(item, `oli-${keyIdx}-${li}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [line];
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,4}\s+|```|---+$|\s*[-*•]\s+|\s*\d+[.)]\s+|>\s?)/.test(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('---'))
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      elements.push(
        <p key={`p-${keyIdx++}`} className="my-2 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300 first:mt-0 last:mb-0">
          {renderInline(paraLines.join(' '), `pi-${keyIdx}`)}
        </p>,
      );
    }

    return elements;
  }, [content]);

  return <div className="space-y-0.5 break-words">{blocks}</div>;
}

// ============================================================================
// QUICK PROMPT TEMPLATES (ROLE-SCOPED)
// ============================================================================
interface QuickPrompt {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

const ADMIN_MANAGER_PROMPTS: QuickPrompt[] = [
  {
    id: 'global',
    title: 'Bilan global de performance',
    subtitle: 'Synthèse KPIs, CA, marges, clients et projets',
    prompt:
      'Fais-moi un bilan global complet des performances de mon agence à ce jour (chiffre d’affaires, charges, résultat net, marge, top clients, conversion des devis, projets actifs et risques majeurs). Termine par 5 actions prioritaires chiffrées.',
    icon: BarChart3,
    accent: 'text-blue-600 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-400',
  },
  {
    id: 'overdue',
    title: 'Retards & relances prioritaires',
    subtitle: 'Factures impayées, montants dus et plan de recouvrement',
    prompt:
      'Analyse toutes les factures en retard et les paiements en attente ou partiels. Classe les clients par urgence de recouvrement et propose un plan d’action concret.',
    icon: Receipt,
    accent: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-400',
  },
  {
    id: 'packs',
    title: 'Rentabilité par pack de service',
    subtitle: 'Comparatif Social Media, Web, SEO et SEA',
    prompt:
      'Compare la performance commerciale de nos packs de services (nombre de clients, contrats signés, encaissements). Quels packs devrions-nous pousser davantage et lesquels nécessitent une optimisation ?',
    icon: Layers,
    accent: 'text-purple-600 bg-purple-50 dark:bg-purple-950/50 dark:text-purple-400',
  },
  {
    id: 'forecast',
    title: 'Prévisions & plan d’action',
    subtitle: 'Tendances mensuelles et leviers de croissance',
    prompt:
      'À partir de l’évolution mensuelle de nos revenus, de nos dépenses et de notre pipeline de devis en attente, identifie les tendances clés et propose un plan d’action sur 30 et 90 jours.',
    icon: Target,
    accent: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-400',
  },
  {
    id: 'deadlines',
    title: 'Échéances & contrats critiques',
    subtitle: 'Projets urgents, agenda 14j et renouvellements',
    prompt:
      'Liste les projets en retard, les échéances critiques à venir, les événements clés des 14 prochains jours et les contrats expirant sous 30 jours avec tes recommandations d’organisation.',
    icon: CalendarClock,
    accent: 'text-rose-600 bg-rose-50 dark:bg-rose-950/50 dark:text-rose-400',
  },
  {
    id: 'email',
    title: 'E-mail de relance client',
    subtitle: 'Brouillon professionnel basé sur les factures dues',
    prompt:
      'Rédige un modèle d’e-mail de relance poli, ferme et professionnel en français pour notre facture la plus urgente (ou un modèle générique prêt à l’emploi s’il n’y a aucun retard).',
    icon: Mail,
    accent: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
  },
];

const EMPLOYEE_PROMPTS: QuickPrompt[] = [
  {
    id: 'priorities',
    title: 'Priorités & échéances',
    subtitle: 'Projets en cours et livrables urgents',
    prompt:
      'Fais-moi un récapitulatif clair de mes priorités opérationnelles : projets en retard, prochaines échéances projets et points d’attention pour cette semaine.',
    icon: Clock,
    accent: 'text-blue-600 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-400',
  },
  {
    id: 'meetings',
    title: 'Réunions des 14 prochains jours',
    subtitle: 'Synthèse de l’agenda et préparation',
    prompt:
      'Résume tous les rendez-vous, réunions et jalons planifiés dans les 14 prochains jours et suggère comment bien les préparer.',
    icon: CalendarClock,
    accent: 'text-purple-600 bg-purple-50 dark:bg-purple-950/50 dark:text-purple-400',
  },
  {
    id: 'active_projects',
    title: 'État des projets actifs',
    subtitle: 'Vue d’ensemble par pack et par client',
    prompt:
      'Dresse l’état des lieux de tous les projets actifs et en attente, regroupés par pack de service et client.',
    icon: FolderKanban,
    accent: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-400',
  },
  {
    id: 'expiring_docs',
    title: 'Documents & contrats à suivre',
    subtitle: 'Contrats expirant sous 30 jours',
    prompt:
      'Vérifie les contrats et documents qui arrivent à échéance dans les 30 prochains jours et liste les vérifications à anticiper.',
    icon: FileWarning,
    accent: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-400',
  },
];

// Clean ASCII/Latin-1 text helper for jsPDF Helvetica
function sanitizePdfText(text: string): string {
  return text
    .replace(/\u202F|\u00A0/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/•/g, '-')
    .replace(/→/g, '->')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/`/g, '')
    .replace(/^#{1,4}\s+/gm, '')
    .trim();
}

export function AssistantPage() {
  const { profile, settings, currency, dateFormat, language, refreshToken } = useApp();
  const isFinancialRole = profile?.role === 'admin' || profile?.role === 'manager';

  const [snapshot, setSnapshot] = useState<AiSnapshotSummary | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [convsLoading, setConvsLoading] = useState(true);
  const [activeConv, setActiveConv] = useState<AiConversation | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [historyOpen, setHistoryOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AiConversation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const quickPrompts = isFinancialRole ? ADMIN_MANAGER_PROMPTS : EMPLOYEE_PROMPTS;

  const loadSnapshot = useCallback(async () => {
    setSnapshotLoading(true);
    try {
      const res = await authFetch('/api/ai/snapshot');
      if (res.ok) {
        const data = await res.json();
        setSnapshot(data.snapshot ?? null);
      }
    } catch {
      // silent
    } finally {
      setSnapshotLoading(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    setConvsLoading(true);
    try {
      const res = await authFetch('/api/ai/conversations');
      if (res.ok) {
        const data = await res.json();
        setConversations(data.conversations ?? []);
      }
    } catch {
      // silent
    } finally {
      setConvsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSnapshot();
    loadConversations();
  }, [loadSnapshot, loadConversations, refreshToken]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const openConversation = async (conv: AiConversation) => {
    setActiveConv(conv);
    setErrorBanner(null);
    setMobileHistoryOpen(false);
    setMessagesLoading(true);
    try {
      const res = await authFetch(`/api/ai/conversations/${conv.id}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de charger la conversation.');
      }
      const data = await res.json();
      setActiveConv(data.conversation);
      setMessages(data.messages ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setMessagesLoading(false);
    }
  };

  const startNewConversation = () => {
    setActiveConv(null);
    setMessages([]);
    setErrorBanner(null);
    setInput('');
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleSend = async (customPrompt?: string) => {
    const text = (customPrompt ?? input).trim();
    if (!text || sending) return;

    setSending(true);
    setErrorBanner(null);
    if (!customPrompt) setInput('');

    // Optimistic preview
    const tempId = -Date.now();
    const optimisticMsg: AiMessage = {
      id: tempId,
      conversationId: activeConv?.id ?? 0,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: activeConv?.id ?? null,
          message: text,
        }),
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (body.conversation && body.userMessage) {
          setActiveConv(body.conversation);
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? body.userMessage : m)),
          );
          loadConversations();
        } else {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        }
        const msg = body.error || 'Une erreur est survenue lors de l’analyse IA.';
        setErrorBanner(msg);
        return;
      }

      if (body.conversation) setActiveConv(body.conversation);
      if (body.snapshot) setSnapshot(body.snapshot);
      setMessages((prev) => {
        const replaced = prev.map((m) => (m.id === tempId ? body.userMessage : m));
        return [...replaced, body.assistantMessage];
      });
      loadConversations();
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setErrorBanner('Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.');
    } finally {
      setSending(false);
    }
  };

  const handleRenameSubmit = async (id: number) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    try {
      const res = await authFetch(`/api/ai/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de renommer.');
      }
      const data = await res.json();
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: data.conversation.title } : c)),
      );
      if (activeConv?.id === id) {
        setActiveConv((prev) => (prev ? { ...prev, title: data.conversation.title } : prev));
      }
      toast.success('Conversation renommée.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setRenamingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/ai/conversations/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Suppression impossible.');
      }
      setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (activeConv?.id === deleteTarget.id) {
        setActiveConv(null);
        setMessages([]);
      }
      toast.success('Conversation supprimée.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de suppression.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async (msg: AiMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      toast.success('Réponse copiée.');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error('Impossible de copier le texte.');
    }
  };

  const exportPdf = (targetMessages: AiMessage[], title: string) => {
    if (targetMessages.length === 0) return;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 44;
    const maxWidth = pageWidth - margin * 2;
    let y = margin;

    // Header band
    doc.setFillColor(16, 24, 40);
    doc.rect(0, 0, pageWidth, 74, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(sanitizePdfText(settings?.companyName || 'EXPERT DIGITAL'), margin, 32);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(191, 219, 254);
    doc.text("Rapport d'analyse IA - Donnees en direct PostgreSQL", margin, 50);

    const dateLabel = formatDisplayDate(new Date(), dateFormat, language).replace(/\u202F|\u00A0/g, ' ');
    doc.setTextColor(226, 232, 240);
    doc.text(sanitizePdfText(dateLabel), pageWidth - margin, 50, { align: 'right' });

    y = 102;
    doc.setTextColor(16, 24, 40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    const titleLines = doc.splitTextToSize(sanitizePdfText(title), maxWidth);
    doc.text(titleLines, margin, y);
    y += titleLines.length * 16 + 10;

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 18;

    const ensureSpace = (needed: number) => {
      if (y + needed > pageHeight - 48) {
        doc.addPage();
        y = margin;
      }
    };

    for (const msg of targetMessages) {
      ensureSpace(36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      if (msg.role === 'user') {
        doc.setTextColor(37, 99, 235);
        doc.text('QUESTION', margin, y);
      } else {
        doc.setTextColor(124, 58, 237);
        doc.text('ANALYSE EXPERT DIGITAL IA', margin, y);
      }
      y += 14;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
      const paragraphs = sanitizePdfText(msg.content).split('\n');
      for (const p of paragraphs) {
        const line = p.trim();
        if (!line) {
          y += 6;
          continue;
        }
        const wrapped = doc.splitTextToSize(line, maxWidth);
        ensureSpace(wrapped.length * 13.5 + 4);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 13.5 + 2;
      }
      y += 14;
    }

    // Footer on every page
    const pageCount = doc.getNumberOfPages();
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        sanitizePdfText(`${settings?.companyName || 'Expert Digital'} - Document confidentiel (${getRoleLabel(profile?.role, language)})`),
        margin,
        pageHeight - 24,
      );
      doc.text(`Page ${p} / ${pageCount}`, pageWidth - margin, pageHeight - 24, { align: 'right' });
    }

    const safeName = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'analyse-ia';
    doc.save(`expert-digital-${safeName}.pdf`);
    toast.success('Rapport PDF exporté.');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const renderHistoryList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 p-3.5 dark:border-slate-800">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Historique
        </span>
        <Button size="sm" variant="primary" onClick={startNewConversation} className="h-7 px-2.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          Nouvelle analyse
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {convsLoading ? (
          <div className="space-y-2 p-2">
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <MessageSquare className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Aucune analyse enregistrée
            </p>
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              Posez votre première question pour démarrer un fil sauvegardé.
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = activeConv?.id === conv.id;
            const isRenaming = renamingId === conv.id;
            return (
              <div
                key={conv.id}
                className={cn(
                  'group relative rounded-lg px-2.5 py-2 transition-colors',
                  isActive
                    ? 'bg-blue-50 text-[#101828] dark:bg-blue-950/50 dark:text-white'
                    : 'hover:bg-slate-100 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-300',
                )}
              >
                {isRenaming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRenameSubmit(conv.id);
                    }}
                    className="flex items-center gap-1"
                  >
                    <Input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => handleRenameSubmit(conv.id)}
                      className="h-7 text-xs px-2"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => openConversation(conv)}
                    className="w-full text-left cursor-pointer pr-12"
                  >
                    <p className="truncate text-[12.5px] font-medium leading-snug">{conv.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      {formatDisplayDate(conv.updatedAt, 'DD MMM YYYY', language)}
                      {conv.messageCount ? ` · ${conv.messageCount} msg` : ''}
                    </p>
                  </button>
                )}

                {!isRenaming && (
                  <div className="absolute right-1.5 top-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingId(conv.id);
                        setRenameValue(conv.title);
                      }}
                      title="Renommer"
                      className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-[#101828] dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(conv);
                      }}
                      title="Supprimer"
                      className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
        <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate">
            Périmètre : <strong className="font-medium text-[#101828] dark:text-slate-200">{getRoleLabel(profile?.role, language)}</strong>
          </span>
        </div>
      </div>
    </div>
  );

  const cur = snapshot?.currency || currency;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
              Assistant IA
            </h2>
            <span className="text-[11px] font-medium text-purple-700 dark:text-purple-400">
              Analyse en direct
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Interrogez les données réelles de votre entreprise selon vos droits d’accès ({getRoleLabel(profile?.role, language)}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setMobileHistoryOpen(true)}
            className="lg:hidden"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Historique ({conversations.length})
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setHistoryOpen((v) => !v)}
            className="hidden lg:inline-flex"
          >
            {historyOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
            {historyOpen ? 'Masquer l’historique' : 'Afficher l’historique'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={loadSnapshot}
            title="Actualiser les chiffres en direct"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', snapshotLoading && 'animate-spin')} />
            Actualiser
          </Button>
          {messages.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportPdf(messages, activeConv?.title || 'Analyse Expert Digital')}
            >
              <Download className="h-3.5 w-3.5" />
              Exporter PDF
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={sending}
            onClick={() =>
              handleSend(
                isFinancialRole
                  ? 'Fais-moi un bilan global complet des performances de mon agence à ce jour (chiffre d’affaires, charges, résultat net, marge, top clients, factures en retard, conversion des devis, projets actifs et risques majeurs). Termine par 5 actions prioritaires.'
                  : 'Fais-moi une synthèse opérationnelle complète de l’activité : projets actifs et en retard, prochaines échéances, réunions à venir sur 14 jours et contrats arrivant à expiration.',
              )
            }
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-400" />
            Analyser les performances
          </Button>
        </div>
      </div>

      {/* Live Snapshot Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        {snapshotLoading && !snapshot ? (
          Array.from({ length: isFinancialRole ? 6 : 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[74px] rounded-xl" />
          ))
        ) : (
          <>
            <Card className="px-3.5 py-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Clients</span>
                <Briefcase className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              </div>
              <p className="mt-1 font-mono text-lg font-semibold text-[#101828] dark:text-white tabular-nums">
                {snapshot?.clientsCount ?? 0}
              </p>
            </Card>

            <Card className="px-3.5 py-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Projets actifs</span>
                <FolderKanban className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              </div>
              <p className="mt-1 font-mono text-lg font-semibold text-[#101828] dark:text-white tabular-nums">
                {snapshot?.activeProjectsCount ?? 0}
              </p>
            </Card>

            <Card className="px-3.5 py-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Agenda 14j</span>
                <CalendarClock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              </div>
              <p className="mt-1 font-mono text-lg font-semibold text-[#101828] dark:text-white tabular-nums">
                {snapshot?.upcomingEventsCount ?? 0}
              </p>
            </Card>

            <Card className="px-3.5 py-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Contrats exp. 30j</span>
                <FileWarning className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="mt-1 font-mono text-lg font-semibold text-[#101828] dark:text-white tabular-nums">
                {snapshot?.expiringContractsCount ?? 0}
              </p>
            </Card>

            {isFinancialRole && (
              <>
                <Card className="px-3.5 py-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>CA année en cours</span>
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="mt-1 font-mono text-[15px] font-semibold text-[#101828] dark:text-white tabular-nums truncate">
                    {formatCurrency(snapshot?.revenueThisYear ?? 0, cur)}
                  </p>
                </Card>

                <Card className="px-3.5 py-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Marge / Retards</span>
                    <Receipt
                      className={cn(
                        'h-3.5 w-3.5',
                        (snapshot?.overdueInvoicesCount ?? 0) > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400',
                      )}
                    />
                  </div>
                  <p className="mt-1 font-mono text-[15px] font-semibold text-[#101828] dark:text-white tabular-nums">
                    {snapshot?.profitMargin ?? 0}%{' '}
                    <span className="text-xs font-normal text-slate-400">
                      · {snapshot?.overdueInvoicesCount ?? 0} ret.
                    </span>
                  </p>
                </Card>
              </>
            )}
          </>
        )}
      </div>

      {/* Main 2-Column Workspace */}
      <Card className="flex h-[calc(100vh-300px)] min-h-[520px] overflow-hidden">
        {/* Desktop History Rail */}
        {historyOpen && (
          <aside className="hidden lg:block w-[270px] shrink-0 border-r border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60">
            {renderHistoryList()}
          </aside>
        )}

        {/* Mobile History Drawer */}
        {mobileHistoryOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div
              className="fixed inset-0 bg-[#101828]/50 backdrop-blur-[2px]"
              onClick={() => setMobileHistoryOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-[290px] bg-white dark:bg-slate-900 shadow-2xl flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <span className="text-sm font-semibold text-[#101828] dark:text-white">Conversations IA</span>
                <button
                  type="button"
                  onClick={() => setMobileHistoryOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{renderHistoryList()}</div>
            </div>
          </div>
        )}

        {/* Chat Area */}
        <div className="flex min-w-0 flex-1 flex-col bg-white dark:bg-slate-900">
          {/* Active conversation bar */}
          <div className="flex h-12 items-center justify-between border-b border-slate-200/80 px-4 dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
              <span className="truncate text-sm font-semibold text-[#101828] dark:text-white">
                {activeConv ? activeConv.title : 'Nouvelle session d’analyse'}
              </span>
            </div>
            {activeConv && (
              <button
                type="button"
                onClick={startNewConversation}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer shrink-0 ml-3"
              >
                + Nouveau fil
              </button>
            )}
          </div>

          {/* Messages viewport */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {messagesLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-12 w-2/3 ml-auto rounded-xl" />
                <Skeleton className="h-32 w-4/5 rounded-xl" />
              </div>
            ) : messages.length === 0 ? (
              <div className="mx-auto max-w-3xl py-4">
                <div className="text-center mb-7">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#101828] text-white dark:bg-blue-600">
                    <Sparkles className="h-6 w-6 text-blue-400 dark:text-white" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#101828] dark:text-white">
                    Que souhaitez-vous analyser aujourd’hui ?
                  </h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                    Chaque réponse est générée à partir de vos enregistrements PostgreSQL en direct, filtrés selon vos permissions.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {quickPrompts.map((qp) => {
                    const Icon = qp.icon;
                    return (
                      <button
                        key={qp.id}
                        type="button"
                        disabled={sending}
                        onClick={() => handleSend(qp.prompt)}
                        className="group flex items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-50/40 p-3.5 text-left transition-all hover:border-blue-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-blue-700 dark:hover:bg-slate-800/60 cursor-pointer disabled:opacity-50"
                      >
                        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', qp.accent)}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[#101828] group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400">
                            {qp.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {qp.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#101828] px-4 py-3 text-[13.5px] leading-relaxed text-white dark:bg-blue-600">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-400">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-slate-200/80 bg-slate-50/50 px-4 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                        <SafeMarkdown content={msg.content} />
                        <div className="mt-3 flex items-center gap-3 border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg)}
                            className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-[#101828] dark:hover:text-white cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                                Copié
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Copier
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => exportPdf([msg], activeConv?.title || 'Analyse IA')}
                            className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-[#101828] dark:hover:text-white cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            PDF
                          </button>
                        </div>
                      </div>
                    </div>
                  ),
                )}

                {sending && (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                    <div className="rounded-2xl rounded-tl-sm border border-slate-200/80 bg-slate-50/50 px-4 py-3 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      Analyse des données PostgreSQL en cours...
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {/* Error banner */}
          {errorBanner && (
            <div className="mx-4 mb-2 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1 leading-relaxed">{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-red-500 hover:text-red-700 cursor-pointer"
                aria-label="Fermer l’alerte"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Composer */}
          <div className="border-t border-slate-200/80 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="mx-auto flex max-w-3xl items-end gap-2"
            >
              <div className="relative flex-1">
                <textarea
                  ref={textareaRef}
                  rows={2}
                  maxLength={4000}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={sending}
                  placeholder={
                    isFinancialRole
                      ? 'Posez une question sur votre CA, vos marges, vos factures, vos packs ou vos clients...'
                      : 'Posez une question sur vos projets, échéances, réunions ou documents...'
                  }
                  className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-[#101828] placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <Button
                type="submit"
                disabled={!input.trim() || sending}
                loading={sending}
                className="h-[46px] px-4 rounded-xl"
              >
                {!sending && <Send className="h-4 w-4" />}
                <span className="hidden sm:inline">Envoyer</span>
              </Button>
            </form>
            <div className="mx-auto mt-1.5 flex max-w-3xl items-center justify-between text-[11px] text-slate-400">
              <span>Entrée pour envoyer · Maj+Entrée pour un saut de ligne</span>
              <span className="tabular-nums">{input.length} / 4000</span>
            </div>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        loading={deleting}
        title="Supprimer cette conversation ?"
        message={`La conversation « ${deleteTarget?.title ?? ''} » et l’ensemble de ses messages seront définitivement supprimés.`}
        confirmLabel="Supprimer"
      />
    </div>
  );
}
