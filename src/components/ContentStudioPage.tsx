import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Share2,
  Search,
  Megaphone,
  Copy,
  Check,
  Download,
  CalendarPlus,
  Trash2,
  RefreshCw,
  Wand2,
  Pencil,
  Eye,
  AlertCircle,
  Loader2,
  Clock,
  Target,
  Hash,
  Image as ImageIcon,
  FileText,
  X,
  FolderOpen,
  Lightbulb,
  Save,
  CopyPlus,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatDisplayDate, todayISO } from '../lib/utils.ts';
import type {
  CampaignGeneratedData,
  Client,
  MarketingContent,
  MarketingContentStatus,
  MarketingContentType,
  Project,
  SeoGeneratedData,
  SocialGeneratedData,
} from '../types/models.ts';
import {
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

// ============================================================================
// CONSTANTS & OPTIONS
// ============================================================================
const PLATFORM_OPTIONS: Record<MarketingContentType, string[]> = {
  social: [
    'LinkedIn',
    'Instagram',
    'Facebook',
    'TikTok',
    'X (Twitter)',
    'Carrousel Instagram / LinkedIn',
  ],
  seo: [
    'Article de blog',
    'Page de service',
    'Landing page',
    'Fiche produit e-commerce',
    'Guide complet',
  ],
  campaign: [
    'Google Search Ads',
    'Meta Ads (Facebook & Instagram)',
    'LinkedIn Ads',
    'TikTok Ads',
    'YouTube Ads',
  ],
};

const TONE_OPTIONS = [
  'Professionnel',
  'Persuasif',
  'Pédagogique',
  'Inspirant',
  'Dynamique',
  'Institutionnel',
];

const STATUS_META: Record<MarketingContentStatus, { label: string; colorClass: string }> = {
  Draft: { label: 'Brouillon', colorClass: 'text-slate-600 dark:text-slate-400' },
  Review: { label: 'En révision', colorClass: 'text-amber-700 dark:text-amber-400' },
  Approved: { label: 'Approuvé', colorClass: 'text-blue-700 dark:text-blue-400' },
  Published: { label: 'Publié', colorClass: 'text-emerald-700 dark:text-emerald-400' },
};

const TYPE_META: Record<
  MarketingContentType,
  { label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }>; accent: string }
> = {
  social: {
    label: 'Publication Réseaux Sociaux',
    shortLabel: 'Publication',
    icon: Share2,
    accent: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
  },
  seo: {
    label: 'Contenu SEO',
    shortLabel: 'SEO',
    icon: Search,
    accent: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
  },
  campaign: {
    label: 'Campagne Publicitaire',
    shortLabel: 'Publicité',
    icon: Megaphone,
    accent: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400',
  },
};

const SAMPLE_BRIEFS: Record<MarketingContentType, { objective: string; audience: string; keywords: string; brief: string }> = {
  social: {
    objective: 'Générer des demandes de devis qualifiées',
    audience: 'Dirigeants de PME et responsables marketing au Maroc',
    keywords: 'visibilité locale, SEO, site web, génération de leads',
    brief:
      'Expliquer les 3 erreurs les plus fréquentes des PME lorsqu’elles lancent leur site vitrine sans stratégie SEO ni suivi des conversions, et montrer comment une refonte orientée résultats peut doubler les demandes entrantes.',
  },
  seo: {
    objective: 'Se positionner dans le top 3 Google et capter du trafic qualifié',
    audience: 'Entrepreneurs et e-commerçants cherchant une agence digitale',
    keywords: 'agence SEO Maroc, référencement naturel, audit SEO technique',
    brief:
      'Rédiger un guide complet expliquant comment réussir son référencement naturel en 2026 : audit technique, contenu optimisé, netlinking local et suivi des KPIs de conversion.',
  },
  campaign: {
    objective: 'Acquisition de leads B2B (formulaires & appels)',
    audience: 'Directeurs commerciaux, fondateurs de startups et cliniques/cabinets',
    keywords: 'agence google ads, gestion réseaux sociaux, création site ecommerce',
    brief:
      'Lancer une campagne d’acquisition pour notre offre d’audit digital gratuit de 30 minutes afin de convertir des prospects chauds sur la recherche Google et le remarketing.',
  },
};

// ============================================================================
// XSS-SAFE MARKDOWN RENDERER (PURE REACT JSX — ZERO dangerouslySetInnerHTML)
// ============================================================================
function renderInline(text: string, prefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const tok = match[0];
    const key = `${prefix}-${idx++}`;
    if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#101828] dark:text-white">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code key={key} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] dark:bg-slate-800">
          {tok.slice(1, -1)}
        </code>,
      );
    }
    last = match.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function SafeMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const out: React.ReactNode[] = [];
    let i = 0;
    let k = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }
      const hm = /^(#{1,4})\s+(.*)$/.exec(line);
      if (hm) {
        const lvl = hm[1].length;
        const cls =
          lvl === 1
            ? 'mt-4 mb-2 font-display text-base font-bold text-[#101828] dark:text-white first:mt-0'
            : lvl === 2
              ? 'mt-3.5 mb-1.5 font-display text-[14.5px] font-semibold text-[#101828] dark:text-white'
              : 'mt-2.5 mb-1 text-[13.5px] font-semibold text-[#101828] dark:text-slate-100';
        out.push(
          <h3 key={`h-${k++}`} className={cls}>
            {renderInline(hm[2], `hi-${k}`)}
          </h3>,
        );
        i += 1;
        continue;
      }
      if (/^\s*[-*•]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
          i += 1;
        }
        out.push(
          <ul key={`ul-${k++}`} className="my-2 list-disc space-y-1 pl-5 marker:text-blue-500">
            {items.map((it, ii) => (
              <li key={ii} className="text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                {renderInline(it, `ul-${k}-${ii}`)}
              </li>
            ))}
          </ul>,
        );
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i += 1;
        }
        out.push(
          <ol key={`ol-${k++}`} className="my-2 list-decimal space-y-1 pl-5 marker:text-blue-600">
            {items.map((it, ii) => (
              <li key={ii} className="text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                {renderInline(it, `ol-${k}-${ii}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }
      const pLines = [line];
      i += 1;
      while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,4}\s+|\s*[-*•]\s+|\s*\d+[.)]\s+)/.test(lines[i])) {
        pLines.push(lines[i]);
        i += 1;
      }
      out.push(
        <p key={`p-${k++}`} className="my-2 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300 first:mt-0">
          {renderInline(pLines.join(' '), `pi-${k}`)}
        </p>,
      );
    }
    return out;
  }, [content]);
  return <div>{blocks}</div>;
}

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

export function ContentStudioPage() {
  const { settings, dateFormat, language, triggerRefresh } = useApp();

  const [view, setView] = useState<'generator' | 'library'>('generator');

  // Reference data from PostgreSQL
  const [clientsList, setClientsList] = useState<Client[]>([]);
  const [projectsList, setProjectsList] = useState<Project[]>([]);
  const [contents, setContents] = useState<MarketingContent[]>([]);
  const [loadingLib, setLoadingLib] = useState(true);

  // Generator form state
  const [contentType, setContentType] = useState<MarketingContentType>('social');
  const [platform, setPlatform] = useState<string>(PLATFORM_OPTIONS.social[0]);
  const [tone, setTone] = useState<string>('Professionnel');
  const [genLanguage, setGenLanguage] = useState<'fr' | 'en' | 'ar'>('fr');
  const [clientId, setClientId] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [objective, setObjective] = useState<string>('');
  const [targetAudience, setTargetAudience] = useState<string>('');
  const [keywords, setKeywords] = useState<string>('');
  const [brief, setBrief] = useState<string>('');

  // Generation & active result state
  const [generating, setGenerating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [activeContent, setActiveContent] = useState<MarketingContent | null>(null);
  const [refineInput, setRefineInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Manual edit mode
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editFullText, setEditFullText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Library filters
  const [libSearch, setLibSearch] = useState('');
  const [libType, setLibType] = useState('all');
  const [libStatus, setLibStatus] = useState('all');
  const [libClientId, setLibClientId] = useState('');

  // Schedule modal
  const [scheduleTarget, setScheduleTarget] = useState<MarketingContent | null>(null);
  const [scheduleDate, setScheduleDate] = useState(todayISO());
  const [scheduleTime, setScheduleTime] = useState('10:00');
  const [scheduling, setScheduling] = useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<MarketingContent | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRefsAndLibrary = useCallback(async () => {
    setLoadingLib(true);
    try {
      const [cRes, pRes, sRes] = await Promise.all([
        authFetch('/api/clients'),
        authFetch('/api/projects'),
        authFetch('/api/studio/contents'),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setClientsList(d.clients ?? []);
      }
      if (pRes.ok) {
        const d = await pRes.json();
        setProjectsList(d.projects ?? []);
      }
      if (sRes.ok) {
        const d = await sRes.json();
        setContents(d.contents ?? []);
      }
    } catch {
      // handled silently
    } finally {
      setLoadingLib(false);
    }
  }, []);

  useEffect(() => {
    loadRefsAndLibrary();
  }, [loadRefsAndLibrary]);

  const handleTypeChange = (nextType: MarketingContentType) => {
    setContentType(nextType);
    setPlatform(PLATFORM_OPTIONS[nextType][0]);
    setErrorBanner(null);
  };

  const filteredProjectsForClient = useMemo(() => {
    if (!clientId) return projectsList;
    return projectsList.filter((p) => String(p.clientId) === clientId);
  }, [projectsList, clientId]);

  const stats = useMemo(() => {
    return {
      total: contents.length,
      social: contents.filter((c) => c.contentType === 'social').length,
      seo: contents.filter((c) => c.contentType === 'seo').length,
      campaign: contents.filter((c) => c.contentType === 'campaign').length,
      scheduled: contents.filter((c) => Boolean(c.scheduledDate)).length,
    };
  }, [contents]);

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return contents.filter((item) => {
      if (libType !== 'all' && item.contentType !== libType) return false;
      if (libStatus !== 'all' && item.status !== libStatus) return false;
      if (libClientId && String(item.clientId ?? '') !== libClientId) return false;
      if (q) {
        const hay = `${item.title} ${item.contentCode} ${item.platform ?? ''} ${item.clientName ?? ''} ${item.brief}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contents, libType, libStatus, libClientId, libSearch]);

  const copyText = async (text: string, key: string, msg = 'Copié dans le presse-papiers.') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(msg);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      toast.error('Impossible de copier.');
    }
  };

  const handleGenerate = async (isRefinement = false) => {
    if (!isRefinement && brief.trim().length < 5) {
      setErrorBanner('Veuillez décrire votre sujet ou brief (au moins 5 caractères).');
      return;
    }
    if (isRefinement && !refineInput.trim()) {
      toast.error('Indiquez comment affiner ce contenu.');
      return;
    }

    setGenerating(true);
    setErrorBanner(null);

    try {
      const targetType = isRefinement && activeContent ? activeContent.contentType : contentType;
      const res = await authFetch('/api/studio/generate', {
        method: 'POST',
        body: JSON.stringify({
          contentType: targetType,
          platform: isRefinement && activeContent?.platform ? activeContent.platform : platform,
          tone: isRefinement && activeContent ? activeContent.tone : tone,
          language: isRefinement && activeContent ? (activeContent.language as 'fr' | 'en' | 'ar') : genLanguage,
          objective: objective.trim() || null,
          targetAudience: targetAudience.trim() || null,
          keywords: keywords.trim() || null,
          brief: isRefinement && activeContent ? activeContent.brief : brief.trim(),
          clientId: clientId ? Number(clientId) : isRefinement && activeContent ? activeContent.clientId : null,
          projectId: projectId ? Number(projectId) : isRefinement && activeContent ? activeContent.projectId : null,
          saveToLibrary: true,
          refinementInstruction: isRefinement ? refineInput.trim() : null,
          previousContentText: isRefinement && activeContent ? activeContent.fullText.slice(0, 6000) : null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorBanner(body.error || 'Échec de la génération IA.');
        return;
      }

      if (body.content) {
        setActiveContent(body.content);
        setEditMode(false);
        setRefineInput('');
        setContents((prev) => [body.content, ...prev]);
        toast.success(
          isRefinement
            ? 'Nouvelle version générée et sauvegardée dans la bibliothèque.'
            : 'Contenu généré et sauvegardé dans PostgreSQL.',
        );
        triggerRefresh();
      }
    } catch {
      setErrorBanner('Impossible de contacter le serveur. Réessayez.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveManualEdit = async () => {
    if (!activeContent) return;
    setSavingEdit(true);
    try {
      const res = await authFetch(`/api/studio/contents/${activeContent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editTitle.trim() || activeContent.title,
          fullText: editFullText.trim() || activeContent.fullText,
          platform: activeContent.platform,
          status: activeContent.status,
          scheduledDate: activeContent.scheduledDate,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Échec de la mise à jour.');
      const updated = { ...activeContent, ...body.content };
      setActiveContent(updated);
      setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditMode(false);
      toast.success('Modifications enregistrées.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (item: MarketingContent, status: MarketingContentStatus) => {
    try {
      const res = await authFetch(`/api/studio/contents/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de modifier le statut.');
      }
      setContents((prev) => prev.map((c) => (c.id === item.id ? { ...c, status } : c)));
      if (activeContent?.id === item.id) {
        setActiveContent((prev) => (prev ? { ...prev, status } : prev));
      }
      toast.success(`Statut mis à jour : ${STATUS_META[status].label}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleDuplicate = async (item: MarketingContent) => {
    try {
      const res = await authFetch(`/api/studio/contents/${item.id}/duplicate`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Duplication impossible.');
      const created: MarketingContent = {
        ...body.content,
        clientName: item.clientName ?? null,
        projectTitle: item.projectTitle ?? null,
      };
      setContents((prev) => [created, ...prev]);
      toast.success('Contenu dupliqué en brouillon.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleScheduleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget || !scheduleDate) return;
    setScheduling(true);
    try {
      const res = await authFetch(`/api/studio/contents/${scheduleTarget.id}/schedule`, {
        method: 'POST',
        body: JSON.stringify({ startDate: scheduleDate, startTime: scheduleTime || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Impossible de planifier.');
      setContents((prev) =>
        prev.map((c) => (c.id === scheduleTarget.id ? { ...c, scheduledDate: scheduleDate } : c)),
      );
      if (activeContent?.id === scheduleTarget.id) {
        setActiveContent((prev) => (prev ? { ...prev, scheduledDate: scheduleDate } : prev));
      }
      toast.success(`Ajouté au calendrier pour le ${formatDisplayDate(scheduleDate, dateFormat, language)}.`);
      setScheduleTarget(null);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setScheduling(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/studio/contents/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Suppression impossible.');
      }
      setContents((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (activeContent?.id === deleteTarget.id) {
        setActiveContent(null);
      }
      toast.success('Contenu supprimé.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setDeleting(false);
    }
  };

  const exportContentPdf = (item: MarketingContent) => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 44;
    const maxW = pageW - margin * 2;
    let y = margin;

    doc.setFillColor(16, 24, 40);
    doc.rect(0, 0, pageW, 74, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(sanitizePdfText(settings?.companyName || 'EXPERT DIGITAL'), margin, 32);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(191, 219, 254);
    doc.text(
      sanitizePdfText(`Studio IA - ${TYPE_META[item.contentType].label}${item.platform ? ` (${item.platform})` : ''}`),
      margin,
      50,
    );
    doc.setTextColor(226, 232, 240);
    doc.text(sanitizePdfText(item.contentCode), pageW - margin, 50, { align: 'right' });

    y = 102;
    doc.setTextColor(16, 24, 40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    const titleLines = doc.splitTextToSize(sanitizePdfText(item.title), maxW);
    doc.text(titleLines, margin, y);
    y += titleLines.length * 16 + 8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    const metaParts = [
      item.clientName ? `Client: ${item.clientName}` : null,
      `Ton: ${item.tone}`,
      `Statut: ${STATUS_META[item.status]?.label ?? item.status}`,
      item.scheduledDate ? `Planifie: ${item.scheduledDate}` : null,
    ].filter(Boolean);
    doc.text(sanitizePdfText(metaParts.join('  |  ')), margin, y);
    y += 14;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageW - margin, y);
    y += 18;

    const ensure = (h: number) => {
      if (y + h > pageH - 48) {
        doc.addPage();
        y = margin;
      }
    };

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    for (const raw of sanitizePdfText(item.fullText).split('\n')) {
      const line = raw.trim();
      if (!line) {
        y += 6;
        continue;
      }
      const wrapped = doc.splitTextToSize(line, maxW);
      ensure(wrapped.length * 13.5 + 3);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 13.5 + 2;
    }

    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFontSize(8.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        sanitizePdfText(`${settings?.companyName || 'Expert Digital'} - Document Studio IA`),
        margin,
        pageH - 24,
      );
      doc.text(`Page ${p} / ${totalPages}`, pageW - margin, pageH - 24, { align: 'right' });
    }

    doc.save(`expert-digital-${item.contentCode.toLowerCase()}.pdf`);
    toast.success('PDF exporté.');
  };

  const renderStructuredPreview = (item: MarketingContent) => {
    const data = item.generatedData as Record<string, unknown>;

    if (item.contentType === 'social') {
      const s = data as unknown as SocialGeneratedData;
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
              Accroche (Hook)
            </p>
            <p className="mt-1 text-sm font-semibold text-[#101828] dark:text-white leading-relaxed">
              {s.hook}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#101828] dark:text-white">Légende principale</span>
              <button
                type="button"
                onClick={() => copyText(`${s.hook}\n\n${s.caption}\n\n${s.callToAction}\n\n${(s.hashtags || []).join(' ')}`, 'social-post', 'Publication copiée.')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                {copiedKey === 'social-post' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copier le post
              </button>
            </div>
            <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
              {s.caption}
            </p>
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-[#101828] dark:text-white">
                CTA : <span className="font-normal text-slate-600 dark:text-slate-300">{s.callToAction}</span>
              </p>
              {Array.isArray(s.hashtags) && s.hashtags.length > 0 && (
                <div className="mt-2.5 flex items-start gap-1.5 text-xs text-blue-600 dark:text-blue-400">
                  <Hash className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <p className="leading-relaxed">{s.hashtags.join(' ')}</p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#101828] dark:text-white">
                <Clock className="h-3.5 w-3.5 text-blue-600" />
                Créneau & Format
              </div>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">{s.formatIdea}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Meilleur horaire : {s.bestTimeToPost}</p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#101828] dark:text-white">
                <ImageIcon className="h-3.5 w-3.5 text-purple-600" />
                Brief visuel
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{s.visualBrief}</p>
            </div>
          </div>

          {Array.isArray(s.carouselSlides) && s.carouselSlides.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 p-4 dark:border-slate-800">
              <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Structure Carrousel ({s.carouselSlides.length} slides)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {s.carouselSlides.map((sl) => (
                  <div key={sl.slide} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">
                      Slide {sl.slide} · {sl.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{sl.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(s.variations) && s.variations.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Variantes alternatives
              </h4>
              {s.variations.map((v, idx) => (
                <div key={idx} className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-[#101828] dark:text-white">{v.label}</span>
                    <button
                      type="button"
                      onClick={() => copyText(v.text, `var-${idx}`)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      {copiedKey === `var-${idx}` ? 'Copié' : 'Copier'}
                    </button>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-slate-300">{v.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (item.contentType === 'seo') {
      const seo = data as unknown as SeoGeneratedData;
      return (
        <div className="space-y-4">
          {/* Google SERP Preview */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Aperçu Google (SERP)
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 truncate">
              {settings?.website || 'https://expertdigital.ma'}/{String(seo.slug || '').replace(/^\/+/, '')}
            </p>
            <p className="mt-0.5 text-[16px] font-medium text-blue-700 dark:text-blue-400 leading-snug">
              {seo.metaTitle}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {seo.metaDescription}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
              <span>Intention : <strong className="text-[#101828] dark:text-slate-200">{seo.searchIntent}</strong></span>
              <span>Mot-clé : <strong className="text-[#101828] dark:text-slate-200">{seo.primaryKeyword}</strong></span>
              <span className="tabular-nums">~{seo.wordCountEstimate || 0} mots</span>
            </div>
          </div>

          {Array.isArray(seo.secondaryKeywords) && seo.secondaryKeywords.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">
                Mots-clés secondaires
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {seo.secondaryKeywords.join(' · ')}
              </p>
            </div>
          )}

          {Array.isArray(seo.outline) && seo.outline.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 p-4 dark:border-slate-800">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Architecture Hn
              </h4>
              <div className="space-y-1.5">
                {seo.outline.map((node, i) => (
                  <div
                    key={i}
                    className={cn(
                      'text-xs flex items-baseline gap-2',
                      node.level?.toUpperCase() === 'H3' && 'pl-5',
                      node.level?.toUpperCase() === 'H2' && 'pl-2',
                    )}
                  >
                    <span className="font-mono text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                      {node.level}
                    </span>
                    <span className="font-medium text-[#101828] dark:text-white">{node.heading}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
              <span className="text-xs font-semibold text-[#101828] dark:text-white">Article rédigé</span>
              <button
                type="button"
                onClick={() => copyText(seo.articleMarkdown, 'seo-article', 'Article copié.')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                {copiedKey === 'seo-article' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copier l’article
              </button>
            </div>
            <SafeMarkdown content={seo.articleMarkdown || ''} />
          </div>

          {Array.isArray(seo.faq) && seo.faq.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 p-4 dark:border-slate-800">
              <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                FAQ SEO (Rich Snippets)
              </h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {seo.faq.map((f, i) => (
                  <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">{f.question}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{f.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(seo.internalLinkIdeas) && seo.internalLinkIdeas.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <h4 className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">
                Pistes de maillage interne
              </h4>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {seo.internalLinkIdeas.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }

    // Campaign
    const camp = data as unknown as CampaignGeneratedData;
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-purple-200/80 bg-purple-50/40 p-4 dark:border-purple-900/50 dark:bg-purple-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-sm font-bold text-[#101828] dark:text-white">
              {camp.campaignName || camp.title}
            </h4>
            <span className="text-xs font-medium text-purple-700 dark:text-purple-400">
              {camp.platform}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700 dark:text-slate-300">
            <div>
              <span className="font-semibold text-[#101828] dark:text-white">Objectif : </span>
              {camp.objective}
            </div>
            <div>
              <span className="font-semibold text-[#101828] dark:text-white">Budget : </span>
              {camp.budgetRecommendation}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-[#101828] dark:text-white">Audience : </span>
            {camp.targetAudience}
          </p>
        </div>

        {Array.isArray(camp.keyAngles) && camp.keyAngles.length > 0 && (
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <p className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">Angles créatifs clés</p>
            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {camp.keyAngles.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
        )}

        {Array.isArray(camp.adVariations) && camp.adVariations.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Variantes d’annonces ({camp.adVariations.length})
            </h4>
            {camp.adVariations.map((ad, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-purple-700 dark:text-purple-400">{ad.variant}</span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `${ad.headlines.join('\n')}\n\n${ad.descriptions.join('\n')}\n\nCTA: ${ad.callToAction}`,
                        `ad-${idx}`,
                        'Annonce copiée.',
                      )
                    }
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    {copiedKey === `ad-${idx}` ? 'Copié' : 'Copier'}
                  </button>
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Titres</p>
                <ul className="mt-1 space-y-1">
                  {ad.headlines.map((h, hi) => (
                    <li key={hi} className="text-sm font-semibold text-[#101828] dark:text-white">
                      {h}
                    </li>
                  ))}
                </ul>
                <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Descriptions</p>
                <ul className="mt-1 space-y-1">
                  {ad.descriptions.map((d, di) => (
                    <li key={di} className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {d}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-1 text-xs dark:border-slate-800">
                  <span>
                    <strong className="text-[#101828] dark:text-white">CTA :</strong> {ad.callToAction}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    <strong className="text-slate-700 dark:text-slate-300">Visuel :</strong> {ad.visualDirection}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <p className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">Mots-clés ciblés</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {(camp.targetingKeywords || []).join(', ') || 'Aucun'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <p className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">Mots-clés négatifs</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {(camp.negativeKeywords || []).join(', ') || 'Aucun'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#101828] dark:text-white mb-1.5">
              <Target className="h-3.5 w-3.5 text-emerald-600" />
              KPIs cibles
            </div>
            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {(camp.kpiTargets || []).map((k, i) => (
                <li key={i}>{k}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <p className="text-xs font-semibold text-[#101828] dark:text-white mb-1.5">Tests A/B recommandés</p>
            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {(camp.abTestIdeas || []).map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            Studio IA — Contenus & Campagnes
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Générez des publications sociales, articles SEO et campagnes publicitaires prêts à l’emploi, enregistrés dans votre base PostgreSQL.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setView('generator')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              view === 'generator'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
            )}
          >
            <Wand2 className="h-3.5 w-3.5" />
            Générateur IA
          </button>
          <button
            type="button"
            onClick={() => setView('library')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              view === 'library'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
            )}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Bibliothèque ({contents.length})
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="px-4 py-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Total créations</span>
          <p className="mt-1 font-mono text-xl font-semibold text-[#101828] dark:text-white tabular-nums">
            {stats.total}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Publications</span>
          <p className="mt-1 font-mono text-xl font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
            {stats.social}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Contenus SEO</span>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {stats.seo}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Campagnes Ads</span>
          <p className="mt-1 font-mono text-xl font-semibold text-purple-600 dark:text-purple-400 tabular-nums">
            {stats.campaign}
          </p>
        </Card>
        <Card className="px-4 py-3 col-span-2 sm:col-span-1">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Planifiés</span>
          <p className="mt-1 font-mono text-xl font-semibold text-[#101828] dark:text-white tabular-nums">
            {stats.scheduled}
          </p>
        </Card>
      </div>

      {view === 'generator' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: BRIEF & PARAMETERS */}
          <Card className="p-5 xl:col-span-5 space-y-4">
            {/* Content Type Selector */}
            <div>
              <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300 mb-2">
                Type de contenu
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['social', 'seo', 'campaign'] as MarketingContentType[]).map((t) => {
                  const meta = TYPE_META[t];
                  const Icon = meta.icon;
                  const active = contentType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleTypeChange(t)}
                      className={cn(
                        'flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition-colors cursor-pointer',
                        active
                          ? 'border-blue-600 bg-blue-50/70 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400 dark:hover:bg-slate-800',
                      )}
                    >
                      <Icon className="h-4.5 w-4.5" />
                      <span className="text-xs font-semibold leading-tight">{meta.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Plateforme / Format" required>
                <Select value={platform} onChange={(e) => setPlatform(e.target.value)}>
                  {PLATFORM_OPTIONS[contentType].map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Langue">
                <Select value={genLanguage} onChange={(e) => setGenLanguage(e.target.value as 'fr' | 'en' | 'ar')}>
                  <option value="fr">Français</option>
                  <option value="en">Anglais</option>
                  <option value="ar">Arabe</option>
                </Select>
              </Field>

              <Field label="Ton éditorial">
                <Select value={tone} onChange={(e) => setTone(e.target.value)}>
                  {TONE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Client lié (optionnel)">
                <Select
                  value={clientId}
                  onChange={(e) => {
                    setClientId(e.target.value);
                    setProjectId('');
                  }}
                >
                  <option value="">Agence / Aucun client</option>
                  {clientsList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {filteredProjectsForClient.length > 0 && (
              <Field label="Projet associé (optionnel)">
                <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">Aucun projet spécifique</option>
                  {filteredProjectsForClient.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} — {p.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field label="Objectif principal">
              <Input
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder={
                  contentType === 'social'
                    ? 'Ex. Engagement, notoriété, génération de leads...'
                    : contentType === 'seo'
                      ? 'Ex. Trafic organique qualifié, top 3 Google...'
                      : 'Ex. Conversions, leads B2B, ventes e-commerce...'
                }
              />
            </Field>

            <Field label="Audience cible">
              <Input
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="Ex. PME, dirigeants, e-commerçants au Maroc..."
              />
            </Field>

            <Field label="Mots-clés / Thèmes à intégrer">
              <Input
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="Séparés par des virgules (ex. SEO, visibilité, devis)"
              />
            </Field>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                  Brief / Sujet <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const ex = SAMPLE_BRIEFS[contentType];
                    setObjective(ex.objective);
                    setTargetAudience(ex.audience);
                    setKeywords(ex.keywords);
                    setBrief(ex.brief);
                  }}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  <Lightbulb className="h-3 w-3" />
                  Exemple de brief
                </button>
              </div>
              <Textarea
                rows={4}
                maxLength={3000}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Décrivez le message, l’offre, le produit ou la problématique à traiter..."
              />
            </div>

            {errorBanner && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="flex-1 leading-relaxed">{errorBanner}</span>
                <button type="button" onClick={() => setErrorBanner(null)} className="cursor-pointer">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <Button
              type="button"
              onClick={() => handleGenerate(false)}
              loading={generating}
              disabled={generating}
              className="w-full"
            >
              {!generating && <Sparkles className="h-4 w-4" />}
              {generating ? 'Génération en cours...' : `Générer ${TYPE_META[contentType].shortLabel.toLowerCase()} avec l’IA`}
            </Button>
          </Card>

          {/* RIGHT: RESULT & STUDIO CANVAS */}
          <Card className="p-5 xl:col-span-7 min-h-[540px] flex flex-col">
            {generating && !activeContent ? (
              <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-blue-600 mb-3" />
                <p className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                  Rédaction structurée en cours...
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  L’IA adapte le contenu à votre plateforme, votre ton et le contexte client.
                </p>
              </div>
            ) : !activeContent ? (
              <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#101828] text-white dark:bg-blue-600">
                  <Sparkles className="h-6 w-6 text-blue-400 dark:text-white" />
                </div>
                <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                  Votre résultat apparaîtra ici
                </h3>
                <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Renseignez un brief à gauche et générez un contenu complet, prêt à publier, exporter en PDF ou planifier dans votre calendrier.
                </p>
                <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-xl text-left">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                    <Share2 className="h-4 w-4 text-blue-600 mb-1.5" />
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">Social Media</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">Accroche, légende, CTA, hashtags, brief visuel et carrousel.</p>
                  </div>
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                    <Search className="h-4 w-4 text-emerald-600 mb-1.5" />
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">SEO</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">Aperçu SERP, plan Hn, article complet, FAQ et maillage.</p>
                  </div>
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                    <Megaphone className="h-4 w-4 text-purple-600 mb-1.5" />
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">Publicité (Ads)</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">Variantes d’annonces, mots-clés, ciblage, budget et A/B.</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Active Result Header & Toolbar */}
                <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-medium text-slate-500">{activeContent.contentCode}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-medium text-blue-700 dark:text-blue-400">
                          {activeContent.platform || TYPE_META[activeContent.contentType].shortLabel}
                        </span>
                        {activeContent.clientName && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-600 dark:text-slate-300">{activeContent.clientName}</span>
                          </>
                        )}
                        {activeContent.scheduledDate && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                              Planifié le {formatDisplayDate(activeContent.scheduledDate, dateFormat, language)}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-lg font-bold text-[#101828] dark:text-white leading-snug">
                        {activeContent.title}
                      </h3>
                    </div>

                    <Select
                      value={activeContent.status}
                      onChange={(e) => handleStatusChange(activeContent, e.target.value as MarketingContentStatus)}
                      className="h-8 w-auto min-w-[130px] text-xs"
                    >
                      <option value="Draft">Brouillon</option>
                      <option value="Review">En révision</option>
                      <option value="Approved">Approuvé</option>
                      <option value="Published">Publié</option>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copyText(activeContent.fullText, 'all', 'Contenu complet copié.')}
                    >
                      {copiedKey === 'all' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      Copier tout
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (!editMode) {
                          setEditTitle(activeContent.title);
                          setEditFullText(activeContent.fullText);
                        }
                        setEditMode((v) => !v);
                      }}
                    >
                      {editMode ? <Eye className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {editMode ? 'Aperçu structuré' : 'Modifier'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setScheduleTarget(activeContent);
                        setScheduleDate(activeContent.scheduledDate || todayISO());
                      }}
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Planifier
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => exportContentPdf(activeContent)}>
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget(activeContent)}
                      className="text-red-600 hover:bg-red-50 hover:text-red-700 ml-auto dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Body */}
                {editMode ? (
                  <div className="space-y-3">
                    <Field label="Titre">
                      <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </Field>
                    <Field label="Contenu (Markdown / texte complet)">
                      <Textarea
                        rows={14}
                        value={editFullText}
                        onChange={(e) => setEditFullText(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </Field>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditMode(false)}>
                        Annuler
                      </Button>
                      <Button size="sm" loading={savingEdit} onClick={handleSaveManualEdit}>
                        <Save className="h-3.5 w-3.5" />
                        Enregistrer
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    {generating && (
                      <div className="mb-3 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Génération d’une nouvelle version affinée...
                      </div>
                    )}
                    {renderStructuredPreview(activeContent)}
                  </div>
                )}

                {/* Refinement Bar */}
                {!editMode && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleGenerate(true);
                    }}
                    className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800"
                  >
                    <Input
                      value={refineInput}
                      onChange={(e) => setRefineInput(e.target.value)}
                      placeholder="Affiner avec l’IA : ex. « Rends l’accroche plus courte et ajoute un angle urgence »"
                      disabled={generating}
                      className="h-9 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      loading={generating}
                      disabled={!refineInput.trim() || generating}
                      className="h-9 shrink-0"
                    >
                      {!generating && <RefreshCw className="h-3.5 w-3.5" />}
                      Affiner
                    </Button>
                  </form>
                )}
              </div>
            )}
          </Card>
        </div>
      ) : (
        /* LIBRARY VIEW */
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Rechercher par titre, code, client, canal..."
                className="h-9 pl-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={libType} onChange={(e) => setLibType(e.target.value)} className="h-9 w-auto text-xs">
                <option value="all">Tous les types</option>
                <option value="social">Publications</option>
                <option value="seo">Contenus SEO</option>
                <option value="campaign">Campagnes Ads</option>
              </Select>
              <Select value={libStatus} onChange={(e) => setLibStatus(e.target.value)} className="h-9 w-auto text-xs">
                <option value="all">Tous les statuts</option>
                <option value="Draft">Brouillon</option>
                <option value="Review">En révision</option>
                <option value="Approved">Approuvé</option>
                <option value="Published">Publié</option>
              </Select>
              <Select value={libClientId} onChange={(e) => setLibClientId(e.target.value)} className="h-9 w-auto text-xs">
                <option value="">Tous les clients</option>
                {clientsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {loadingLib ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
            </div>
          ) : filteredLibrary.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={FileText}
                title="Aucun contenu dans la bibliothèque"
                description="Utilisez le générateur IA pour créer votre première publication, article SEO ou campagne publicitaire."
                actionLabel="Ouvrir le générateur IA"
                onAction={() => setView('generator')}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-[11.5px] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Contenu</th>
                    <th className="px-4 py-3">Canal</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Planification</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLibrary.map((item) => {
                    const meta = TYPE_META[item.contentType];
                    const Icon = meta.icon;
                    const st = STATUS_META[item.status] ?? STATUS_META.Draft;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {item.contentCode}
                        </td>
                        <td className="px-4 py-3 max-w-[300px]">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveContent(item);
                              setEditMode(false);
                              setView('generator');
                            }}
                            className="flex items-start gap-2.5 text-left group cursor-pointer"
                          >
                            <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', meta.accent)}>
                              <Icon className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-[#101828] group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {meta.shortLabel} · {formatDisplayDate(item.createdAt, dateFormat, language)}
                              </p>
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {item.platform || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {item.clientName || <span className="text-slate-400">Interne</span>}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums whitespace-nowrap">
                          {item.scheduledDate ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {formatDisplayDate(item.scheduledDate, dateFormat, language)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', st.colorClass)}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title="Ouvrir"
                              onClick={() => {
                                setActiveContent(item);
                                setEditMode(false);
                                setView('generator');
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Planifier au calendrier"
                              onClick={() => {
                                setScheduleTarget(item);
                                setScheduleDate(item.scheduledDate || todayISO());
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/40 dark:hover:text-blue-400 cursor-pointer"
                            >
                              <CalendarPlus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Dupliquer"
                              onClick={() => handleDuplicate(item)}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <CopyPlus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Exporter PDF"
                              onClick={() => exportContentPdf(item)}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Supprimer"
                              onClick={() => setDeleteTarget(item)}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Schedule Modal */}
      <Modal
        open={Boolean(scheduleTarget)}
        onClose={() => setScheduleTarget(null)}
        title="Planifier dans le calendrier"
        description="Crée automatiquement une échéance dans le module Calendrier liée à ce contenu."
        size="sm"
      >
        <form onSubmit={handleScheduleConfirm} className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
            <p className="font-semibold text-[#101828] dark:text-white">{scheduleTarget?.title}</p>
            <p className="mt-0.5 text-slate-500">
              {scheduleTarget?.platform} · {scheduleTarget?.contentCode}
            </p>
          </div>
          <Field label="Date de publication" required>
            <Input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Heure (optionnel)">
            <Input
              type="time"
              value={scheduleTime}
              onChange={(e) => setScheduleTime(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setScheduleTarget(null)}>
              Annuler
            </Button>
            <Button type="submit" loading={scheduling}>
              <CalendarPlus className="h-3.5 w-3.5" />
              Ajouter au calendrier
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        loading={deleting}
        title="Supprimer ce contenu ?"
        message={`Le contenu « ${deleteTarget?.title ?? ''} » (${deleteTarget?.contentCode ?? ''}) sera définitivement supprimé de la bibliothèque.`}
        confirmLabel="Supprimer"
      />
    </div>
  );
}
