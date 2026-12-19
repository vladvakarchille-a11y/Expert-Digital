import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowLeftRight,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  FileDown,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Briefcase,
  Users,
  FolderKanban,
  CreditCard,
  TrendingDown,
  TrendingUp,
  Receipt,
  Calendar,
  Package,
  PenTool,
  Trash2,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn } from '../lib/utils.ts';
import {
  exportMultiSheetXLSX,
  exportToCSV,
  exportToPDF,
  exportToXLSX,
  type ExportCell,
} from '../lib/dataExport.ts';
import type {
  DataOverviewItem,
  ExportEntityType,
  ImportEntityType,
  ImportResultResponse,
} from '../types/models.ts';
import { Button, Card, Input, Select, Skeleton } from './ui/primitives.tsx';

// ============================================================================
// ENTITY METADATA, FIELD DEFINITIONS & AUTO-MAPPING SYNONYMS
// ============================================================================
interface ImportFieldDef {
  key: string;
  label: string;
  required?: boolean;
  synonyms: string[];
  sample: string;
}

const IMPORT_FIELDS: Record<ImportEntityType, ImportFieldDef[]> = {
  clients: [
    { key: 'companyName', label: 'Entreprise / Client', required: true, synonyms: ['entreprise', 'company', 'client', 'nom', 'raison sociale', 'companyname', 'societe'], sample: 'Atlas Digital SARL' },
    { key: 'contactPerson', label: 'Contact', synonyms: ['contact', 'interlocuteur', 'contactperson', 'responsable'], sample: 'Karim Benali' },
    { key: 'email', label: 'E-mail', required: true, synonyms: ['email', 'e-mail', 'mail', 'courriel'], sample: 'contact@atlasdigital.ma' },
    { key: 'phone', label: 'Téléphone', required: true, synonyms: ['telephone', 'téléphone', 'phone', 'tel', 'gsm'], sample: '+212661223344' },
    { key: 'whatsapp', label: 'WhatsApp', synonyms: ['whatsapp', 'wa'], sample: '+212661223344' },
    { key: 'city', label: 'Ville', synonyms: ['ville', 'city'], sample: 'Casablanca' },
    { key: 'country', label: 'Pays', synonyms: ['pays', 'country'], sample: 'Maroc' },
    { key: 'clientType', label: 'Type (Company/Individual)', synonyms: ['type', 'clienttype', 'categorie'], sample: 'Company' },
    { key: 'industry', label: 'Secteur', synonyms: ['secteur', 'industry', 'activite'], sample: 'Immobilier' },
    { key: 'packageCode', label: 'Code Pack', synonyms: ['pack', 'package', 'packagecode', 'service'], sample: 'PACK-01' },
    { key: 'contractAmount', label: 'Montant Contrat', synonyms: ['montant', 'contrat', 'amount', 'contractamount', 'budget'], sample: '15000' },
    { key: 'paymentStatus', label: 'Statut Paiement', synonyms: ['paiement', 'paymentstatus', 'statut paiement'], sample: 'Pending' },
    { key: 'status', label: 'Statut Client', synonyms: ['statut', 'status', 'statut client'], sample: 'Active' },
    { key: 'registrationDate', label: 'Date Inscription', synonyms: ['date', 'inscription', 'registrationdate'], sample: '2026-12-01' },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'commentaire', 'remarque'], sample: 'Client importé' },
  ],
  employees: [
    { key: 'firstName', label: 'Prénom', required: true, synonyms: ['prenom', 'prénom', 'firstname'], sample: 'Sara' },
    { key: 'lastName', label: 'Nom', required: true, synonyms: ['nom', 'lastname', 'nom de famille'], sample: 'El Amrani' },
    { key: 'email', label: 'E-mail', required: true, synonyms: ['email', 'e-mail', 'mail'], sample: 'sara@expertdigital.ma' },
    { key: 'phone', label: 'Téléphone', required: true, synonyms: ['telephone', 'téléphone', 'phone', 'tel'], sample: '+212662334455' },
    { key: 'position', label: 'Poste', required: true, synonyms: ['poste', 'position', 'role', 'fonction', 'titre'], sample: 'Traffic Manager SEA' },
    { key: 'department', label: 'Département', synonyms: ['departement', 'département', 'department', 'equipe', 'service'], sample: 'Marketing' },
    { key: 'employmentType', label: 'Type Contrat', synonyms: ['contrat', 'employmenttype', 'type contrat'], sample: 'Full-time' },
    { key: 'hiringDate', label: 'Date Embauche', synonyms: ['embauche', 'hiringdate', 'date'], sample: '2026-01-15' },
    { key: 'monthlySalary', label: 'Salaire Mensuel', synonyms: ['salaire', 'salary', 'monthlysalary', 'remuneration'], sample: '12000' },
    { key: 'status', label: 'Statut', synonyms: ['statut', 'status'], sample: 'Active' },
    { key: 'skills', label: 'Compétences', synonyms: ['competences', 'compétences', 'skills'], sample: 'Google Ads, Meta Ads, GA4' },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'remarque'], sample: '' },
  ],
  projects: [
    { key: 'title', label: 'Titre du projet', required: true, synonyms: ['titre', 'title', 'projet', 'nom'], sample: 'Refonte Site E-commerce' },
    { key: 'clientRef', label: 'Client (Nom/Code/E-mail)', required: true, synonyms: ['client', 'clientref', 'entreprise', 'code client'], sample: 'Atlas Digital SARL' },
    { key: 'packageCode', label: 'Code Pack', synonyms: ['pack', 'package', 'service'], sample: 'PACK-02' },
    { key: 'employeeRef', label: 'Responsable (Nom/E-mail)', synonyms: ['responsable', 'employe', 'employee', 'assigne'], sample: '' },
    { key: 'budget', label: 'Budget', synonyms: ['budget', 'montant', 'amount'], sample: '25000' },
    { key: 'startDate', label: 'Date Début', synonyms: ['debut', 'début', 'startdate', 'date'], sample: '2026-12-01' },
    { key: 'deadline', label: 'Échéance', synonyms: ['echeance', 'échéance', 'deadline', 'fin'], sample: '2027-01-30' },
    { key: 'status', label: 'Statut', synonyms: ['statut', 'status'], sample: 'Active' },
    { key: 'description', label: 'Description', synonyms: ['description', 'details', 'notes'], sample: 'Refonte boutique WooCommerce' },
  ],
  payments: [
    { key: 'clientRef', label: 'Client (Nom/Code/E-mail)', required: true, synonyms: ['client', 'clientref', 'entreprise'], sample: 'Atlas Digital SARL' },
    { key: 'amount', label: 'Montant', required: true, synonyms: ['montant', 'amount', 'somme', 'total'], sample: '7500' },
    { key: 'paymentDate', label: 'Date Paiement', required: true, synonyms: ['date', 'paymentdate', 'date paiement'], sample: '2026-12-10' },
    { key: 'method', label: 'Méthode', synonyms: ['methode', 'méthode', 'method', 'moyen'], sample: 'Virement bancaire' },
    { key: 'invoiceCode', label: 'N° Facture (optionnel)', synonyms: ['facture', 'invoice', 'invoicecode'], sample: '' },
    { key: 'reference', label: 'Référence', synonyms: ['reference', 'référence', 'ref'], sample: 'VIR-2026-1201' },
    { key: 'status', label: 'Statut', synonyms: ['statut', 'status'], sample: 'Paid' },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'commentaire'], sample: 'Acompte 50%' },
  ],
  expenses: [
    { key: 'title', label: 'Intitulé', required: true, synonyms: ['intitule', 'intitulé', 'titre', 'title', 'libelle', 'description'], sample: 'Abonnement Adobe Creative Cloud' },
    { key: 'category', label: 'Catégorie', synonyms: ['categorie', 'catégorie', 'category', 'type'], sample: 'Logiciels & SaaS' },
    { key: 'vendor', label: 'Fournisseur', synonyms: ['fournisseur', 'vendor', 'prestataire'], sample: 'Adobe' },
    { key: 'amount', label: 'Montant', required: true, synonyms: ['montant', 'amount', 'total'], sample: '850' },
    { key: 'expenseDate', label: 'Date Dépense', required: true, synonyms: ['date', 'expensedate'], sample: '2026-12-05' },
    { key: 'paymentMethod', label: 'Méthode', synonyms: ['methode', 'méthode', 'method'], sample: 'Carte bancaire' },
    { key: 'reference', label: 'Référence', synonyms: ['reference', 'référence', 'ref'], sample: 'FAC-ADOBE-12' },
    { key: 'status', label: 'Statut', synonyms: ['statut', 'status'], sample: 'Paid' },
    { key: 'isRecurring', label: 'Récurrent (Oui/Non)', synonyms: ['recurrent', 'récurrent', 'recurring'], sample: 'Oui' },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'commentaire'], sample: 'Renouvellement mensuel' },
  ],
  revenues: [
    { key: 'title', label: 'Intitulé', required: true, synonyms: ['intitule', 'intitulé', 'titre', 'title', 'libelle'], sample: 'Commission affiliation hébergement' },
    { key: 'category', label: 'Catégorie', synonyms: ['categorie', 'catégorie', 'category'], sample: 'Commission' },
    { key: 'source', label: 'Source', synonyms: ['source', 'partenaire', 'client'], sample: 'Partenaire Cloud' },
    { key: 'amount', label: 'Montant', required: true, synonyms: ['montant', 'amount', 'total'], sample: '2400' },
    { key: 'revenueDate', label: 'Date Revenu', required: true, synonyms: ['date', 'revenuedate'], sample: '2026-12-12' },
    { key: 'paymentMethod', label: 'Méthode', synonyms: ['methode', 'méthode', 'method'], sample: 'Virement bancaire' },
    { key: 'reference', label: 'Référence', synonyms: ['reference', 'référence', 'ref'], sample: 'COM-1226' },
    { key: 'status', label: 'Statut', synonyms: ['statut', 'status'], sample: 'Received' },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'commentaire'], sample: '' },
  ],
};

const ENTITY_META: Record<
  ExportEntityType,
  { label: string; desc: string; icon: React.ComponentType<{ className?: string }>; accent: string }
> = {
  clients: {
    label: 'Clients',
    desc: 'Portefeuille, contacts, packs & contrats',
    icon: Briefcase,
    accent: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
  },
  employees: {
    label: 'Personnel',
    desc: 'Équipe, postes, départements (salaires admin)',
    icon: Users,
    accent: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
  },
  projects: {
    label: 'Projets',
    desc: 'Missions actives, budgets & échéances',
    icon: FolderKanban,
    accent: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400',
  },
  payments: {
    label: 'Paiements',
    desc: 'Encaissements clients & références',
    icon: CreditCard,
    accent: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
  },
  expenses: {
    label: 'Dépenses',
    desc: 'Charges opérationnelles & fournisseurs',
    icon: TrendingDown,
    accent: 'text-rose-600 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400',
  },
  revenues: {
    label: 'Autres revenus',
    desc: 'Commissions & entrées hors paiements',
    icon: TrendingUp,
    accent: 'text-teal-600 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-400',
  },
  invoices: {
    label: 'Factures',
    desc: 'HT, TVA, TTC, payé & soldes dus',
    icon: Receipt,
    accent: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
  },
  quotes: {
    label: 'Devis',
    desc: 'Propositions commerciales & statuts',
    icon: FileText,
    accent: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
  },
  events: {
    label: 'Calendrier',
    desc: 'Rendez-vous, réunions & échéances',
    icon: Calendar,
    accent: 'text-sky-600 bg-sky-50 dark:bg-sky-950/60 dark:text-sky-400',
  },
  packages: {
    label: 'Nos Packs',
    desc: 'Catalogue des services & tarifs',
    icon: Package,
    accent: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
  },
  marketing_contents: {
    label: 'Studio IA',
    desc: 'Publications, SEO & campagnes ads',
    icon: PenTool,
    accent: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400',
  },
};

function normalizeHeader(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function autoMapColumns(headers: string[], entity: ImportEntityType): Record<string, string> {
  const fields = IMPORT_FIELDS[entity];
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));

  for (const field of fields) {
    const candidates = [field.key, field.label, ...field.synonyms].map(normalizeHeader);
    const exact = normalizedHeaders.find((h) => candidates.includes(h.norm));
    if (exact) {
      mapping[field.key] = exact.raw;
      continue;
    }
    const partial = normalizedHeaders.find((h) => candidates.some((c) => c.length >= 4 && h.norm.includes(c)));
    if (partial) {
      mapping[field.key] = partial.raw;
    } else {
      mapping[field.key] = '';
    }
  }
  return mapping;
}

export function ImportExportPage() {
  const { profile, settings, triggerRefresh, refreshToken } = useApp();
  const isAdmin = profile?.role === 'admin';

  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [overview, setOverview] = useState<DataOverviewItem[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(true);

  // Import state
  const [importEntity, setImportEntity] = useState<ImportEntityType>('clients');
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [fileName, setFileName] = useState<string>('');
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [colMapping, setColMapping] = useState<Record<string, string>>({});
  const [dragActive, setDragActive] = useState(false);
  const [runningImport, setRunningImport] = useState(false);
  const [importResult, setImportResult] = useState<ImportResultResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Export state
  const [expStartDate, setExpStartDate] = useState('');
  const [expEndDate, setExpEndDate] = useState('');
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const allowedImportEntities: ImportEntityType[] = useMemo(
    () => (isAdmin ? ['clients', 'employees', 'projects', 'payments', 'expenses', 'revenues'] : ['clients', 'projects', 'payments', 'expenses', 'revenues']),
    [isAdmin],
  );

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await authFetch('/api/data/overview');
      if (res.ok) {
        const d = await res.json();
        setOverview(d.items ?? []);
      }
    } catch {
      // silent
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshToken]);

  const countMap = useMemo(() => new Map(overview.map((i) => [i.entity, i.count])), [overview]);

  const resetFile = () => {
    setFileName('');
    setRawHeaders([]);
    setRawRows([]);
    setColMapping({});
    setImportResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSelectEntity = (ent: ImportEntityType) => {
    setImportEntity(ent);
    setImportResult(null);
    if (rawHeaders.length > 0) {
      setColMapping(autoMapColumns(rawHeaders, ent));
    }
  };

  const parseSpreadsheetFile = async (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      toast.error('Format non pris en charge. Utilisez un fichier .xlsx, .xls ou .csv.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Fichier trop volumineux (max 5 Mo).');
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', raw: false });
      const firstSheetName = wb.SheetNames[0];
      if (!firstSheetName) {
        toast.error('Le fichier ne contient aucune feuille.');
        return;
      }
      const ws = wb.Sheets[firstSheetName];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
        defval: '',
        blankrows: false,
      });

      if (jsonRows.length === 0) {
        toast.error('Aucune ligne de données trouvée dans ce fichier.');
        return;
      }
      if (jsonRows.length > 1000) {
        toast.error(`Limite dépassée (${jsonRows.length} lignes). Maximum 1 000 lignes par importation.`);
        return;
      }

      const headers = Object.keys(jsonRows[0]).filter((h) => !h.startsWith('__EMPTY'));
      if (headers.length === 0) {
        toast.error('En-têtes de colonnes introuvables.');
        return;
      }

      setFileName(file.name);
      setRawHeaders(headers);
      setRawRows(jsonRows);
      setColMapping(autoMapColumns(headers, importEntity));
      setImportResult(null);
      toast.success(`${jsonRows.length} ligne(s) chargée(s) depuis « ${file.name} ».`);
    } catch {
      toast.error('Impossible de lire ce fichier Excel/CSV. Vérifiez qu’il n’est pas corrompu.');
    }
  };

  const mappedRows = useMemo(() => {
    const fields = IMPORT_FIELDS[importEntity];
    return rawRows.map((raw) => {
      const out: Record<string, unknown> = {};
      for (const f of fields) {
        const srcCol = colMapping[f.key];
        out[f.key] = srcCol ? raw[srcCol] ?? '' : '';
      }
      return out;
    });
  }, [rawRows, colMapping, importEntity]);

  const missingRequiredFields = useMemo(() => {
    return IMPORT_FIELDS[importEntity].filter((f) => f.required && !colMapping[f.key]);
  }, [importEntity, colMapping]);

  const runImport = async (dryRun: boolean) => {
    if (mappedRows.length === 0) return;
    if (missingRequiredFields.length > 0) {
      toast.error(`Associez les colonnes obligatoires : ${missingRequiredFields.map((f) => f.label).join(', ')}`);
      return;
    }

    setRunningImport(true);
    try {
      const res = await authFetch(`/api/data/import/${importEntity}`, {
        method: 'POST',
        body: JSON.stringify({
          rows: mappedRows,
          dryRun,
          duplicateMode,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error || 'Échec de l’importation.');
        return;
      }
      setImportResult(body as ImportResultResponse);
      if (dryRun) {
        toast.info(`Simulation terminée : ${body.valid} valide(s), ${body.failed} erreur(s).`);
      } else {
        toast.success(`Importation terminée : ${body.inserted} ajouté(s), ${body.updated} mis à jour.`);
        triggerRefresh();
        loadOverview();
      }
    } catch {
      toast.error('Erreur réseau lors de l’importation.');
    } finally {
      setRunningImport(false);
    }
  };

  const downloadTemplate = (format: 'xlsx' | 'csv') => {
    const fields = IMPORT_FIELDS[importEntity];
    const headers = fields.map((f) => f.label);
    const sampleRow = fields.map((f) => f.sample);
    if (format === 'xlsx') {
      exportToXLSX(`modele-${importEntity}-expert-digital.xlsx`, importEntity.toUpperCase(), headers, [sampleRow]);
    } else {
      exportToCSV(`modele-${importEntity}-expert-digital.csv`, headers, [sampleRow]);
    }
    toast.success(`Modèle ${format.toUpperCase()} téléchargé.`);
  };

  const downloadErrorReport = () => {
    if (!importResult?.errors.length) return;
    exportToCSV(
      `erreurs-import-${importResult.entity}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Ligne Excel', 'Erreur'],
      importResult.errors.map((e) => [e.row, e.message]),
    );
  };

  const handleExportEntity = async (entity: ExportEntityType, format: 'pdf' | 'xlsx' | 'csv') => {
    setExportingKey(`${entity}-${format}`);
    try {
      const qs = new URLSearchParams();
      if (expStartDate) qs.set('startDate', expStartDate);
      if (expEndDate) qs.set('endDate', expEndDate);
      const res = await authFetch(`/api/data/export/${entity}?${qs.toString()}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error || 'Échec de l’exportation.');
        return;
      }

      const headers: string[] = body.headers ?? [];
      const rows: ExportCell[][] = body.rows ?? [];
      const title: string = body.title ?? entity;
      const sheetName: string = body.sheetName ?? entity.toUpperCase();
      const dateSuffix = new Date().toISOString().slice(0, 10);
      const fileBase = `expert-digital-${entity}-${dateSuffix}`;

      if (rows.length === 0) {
        toast.info('Aucune donnée à exporter pour cette sélection.');
        return;
      }

      if (format === 'csv') {
        exportToCSV(fileBase, headers, rows);
      } else if (format === 'xlsx') {
        exportToXLSX(fileBase, sheetName, headers, rows, [
          ['Indicateur', 'Valeur'],
          ['Entreprise', settings?.companyName || 'Expert Digital'],
          ['Module', title],
          ['Nombre de lignes', rows.length],
          ['Date d’export', dateSuffix],
        ]);
      } else {
        exportToPDF({
          filename: fileBase,
          title,
          companyName: settings?.companyName || 'EXPERT DIGITAL',
          summaryLine: `Total : ${rows.length} enregistrement(s)${expStartDate || expEndDate ? `  |  Période : ${expStartDate || '...'} -> ${expEndDate || '...'}` : ''}`,
          headers,
          rows,
        });
      }
      toast.success(`${title} exporté en ${format.toUpperCase()}.`);
    } catch {
      toast.error('Impossible d’exporter ce module.');
    } finally {
      setExportingKey(null);
    }
  };

  const handleFullBackupXLSX = async () => {
    setExportingKey('full-xlsx');
    try {
      const qs = new URLSearchParams();
      if (expStartDate) qs.set('startDate', expStartDate);
      if (expEndDate) qs.set('endDate', expEndDate);

      const entitiesToExport = overview.map((i) => i.entity);
      const sheets: Array<{ name: string; headers: string[]; rows: ExportCell[][] }> = [];
      const summaryRows: ExportCell[][] = [
        ['Module', 'Lignes exportées', 'Période'],
      ];

      const periodLabel = expStartDate || expEndDate ? `${expStartDate || '...'} au ${expEndDate || '...'}` : 'Toutes dates';
      for (const ent of entitiesToExport) {
        const res = await authFetch(`/api/data/export/${ent}?${qs.toString()}`);
        if (!res.ok) continue;
        const body = await res.json();
        const rows: ExportCell[][] = body.rows ?? [];
        sheets.push({
          name: body.sheetName || ent.toUpperCase(),
          headers: body.headers ?? [],
          rows,
        });
        summaryRows.push([ENTITY_META[ent]?.label ?? ent, rows.length, periodLabel]);
      }

      if (sheets.length === 0) {
        toast.info('Aucune donnée exportable.');
        return;
      }

      exportMultiSheetXLSX(
        `expert-digital-export-complet-${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheets,
        summaryRows,
      );
      toast.success('Export complet Excel multi-feuilles téléchargé.');
    } catch {
      toast.error('Impossible de générer l’export complet.');
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            Import & Export de données
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Importez vos fichiers Excel/CSV en masse avec validation préalable, et exportez tous vos modules en PDF, Excel ou CSV.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab('import')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              tab === 'import'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
            )}
          >
            <Upload className="h-3.5 w-3.5" />
            Importer (Excel / CSV)
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              tab === 'export'
                ? 'bg-[#101828] text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
            )}
          >
            <Download className="h-3.5 w-3.5" />
            Exporter (PDF / Excel / CSV)
          </button>
        </div>
      </div>

      {tab === 'import' ? (
        <div className="space-y-5">
          {/* Step 1: Select Target Module */}
          <Card className="p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                  1. Choisissez le module cible
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Téléchargez le modèle prêt à remplir pour garantir un import immédiat sans erreur.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadTemplate('xlsx')}>
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  Modèle Excel (.xlsx)
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadTemplate('csv')}>
                  <FileText className="h-3.5 w-3.5 text-blue-600" />
                  Modèle CSV
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {allowedImportEntities.map((ent) => {
                const meta = ENTITY_META[ent];
                const Icon = meta.icon;
                const active = importEntity === ent;
                return (
                  <button
                    key={ent}
                    type="button"
                    onClick={() => handleSelectEntity(ent)}
                    className={cn(
                      'flex flex-col items-start rounded-xl border p-3 text-left transition-colors cursor-pointer',
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800',
                    )}
                  >
                    <div className={cn('mb-2 flex h-7 w-7 items-center justify-center rounded-lg', meta.accent)}>
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">{meta.label}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      {countMap.get(ent) ?? 0} en base
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Step 2: File Upload */}
          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                2. Chargez votre fichier Excel ou CSV
              </h3>
              {fileName && (
                <button
                  type="button"
                  onClick={resetFile}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Retirer le fichier
                </button>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) parseSpreadsheetFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors cursor-pointer',
                dragActive
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                  : 'border-slate-200 bg-slate-50/50 hover:border-blue-400 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-blue-700',
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) parseSpreadsheetFile(f);
                }}
              />
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-white border border-slate-200 text-blue-600 dark:bg-slate-900 dark:border-slate-800">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              {fileName ? (
                <>
                  <p className="text-sm font-semibold text-[#101828] dark:text-white">{fileName}</p>
                  <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {rawRows.length} ligne(s) détectée(s) · {rawHeaders.length} colonne(s)
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-[#101828] dark:text-white">
                    Glissez-déposez un fichier ici ou cliquez pour parcourir
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Formats acceptés : .xlsx, .xls, .csv (max 5 Mo · 1 000 lignes)
                  </p>
                </>
              )}
            </div>
          </Card>

          {/* Step 3: Mapping & Preview */}
          {rawRows.length > 0 && (
            <Card className="p-5 space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                    3. Correspondance des colonnes ({ENTITY_META[importEntity].label})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Les colonnes reconnues ont été associées automatiquement. Ajustez si nécessaire.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 whitespace-nowrap">Doublons :</span>
                  <Select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update')}
                    className="h-8 w-auto text-xs"
                  >
                    <option value="skip">Ignorer les doublons</option>
                    <option value="update">Mettre à jour si existant</option>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {IMPORT_FIELDS[importEntity].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {field.label}
                      {field.required && <span className="ml-0.5 text-red-500">*</span>}
                    </label>
                    <Select
                      value={colMapping[field.key] ?? ''}
                      onChange={(e) =>
                        setColMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className={cn(
                        'h-9 text-xs',
                        field.required && !colMapping[field.key] && 'border-red-400',
                      )}
                    >
                      <option value="">— Ignorer —</option>
                      {rawHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>

              {missingRequiredFields.length > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Colonnes obligatoires non associées :{' '}
                    <strong>{missingRequiredFields.map((f) => f.label).join(', ')}</strong>
                  </span>
                </div>
              )}

              {/* Preview Table */}
              <div>
                <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Aperçu des {Math.min(6, mappedRows.length)} premières lignes (sur {mappedRows.length})
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950/60">
                      <tr>
                        <th className="px-3 py-2 text-slate-400">#</th>
                        {IMPORT_FIELDS[importEntity]
                          .filter((f) => f.required || colMapping[f.key])
                          .slice(0, 7)
                          .map((f) => (
                            <th key={f.key} className="px-3 py-2 font-semibold text-[#101828] dark:text-white whitespace-nowrap">
                              {f.label}
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {mappedRows.slice(0, 6).map((row, rIdx) => (
                        <tr key={rIdx}>
                          <td className="px-3 py-2 font-mono text-slate-400">{rIdx + 2}</td>
                          {IMPORT_FIELDS[importEntity]
                            .filter((f) => f.required || colMapping[f.key])
                            .slice(0, 7)
                            .map((f) => (
                              <td key={f.key} className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                                {String(row[f.key] ?? '') || <span className="text-slate-300">—</span>}
                              </td>
                            ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={runningImport || missingRequiredFields.length > 0}
                  onClick={() => runImport(true)}
                >
                  {runningImport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                  Simuler & Vérifier
                </Button>
                <Button
                  size="sm"
                  disabled={runningImport || missingRequiredFields.length > 0}
                  loading={runningImport}
                  onClick={() => runImport(false)}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Importer en base ({mappedRows.length} lignes)
                </Button>
              </div>
            </Card>
          )}

          {/* Import Result Report */}
          {importResult && (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {importResult.failed === 0 ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                      {importResult.dryRun
                        ? 'Résultat de la simulation (aucune écriture en base)'
                        : 'Rapport d’importation PostgreSQL'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {importResult.total} ligne(s) traitée(s) dans {ENTITY_META[importResult.entity].label}
                    </p>
                  </div>
                </div>
                {importResult.errors.length > 0 && (
                  <Button size="sm" variant="outline" onClick={downloadErrorReport}>
                    <FileDown className="h-3.5 w-3.5" />
                    Rapport erreurs CSV
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-emerald-50/70 p-3 dark:bg-emerald-950/30">
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    {importResult.dryRun ? 'Prêts à ajouter' : 'Ajoutés'}
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {importResult.inserted}
                  </p>
                </div>
                <div className="rounded-lg bg-blue-50/70 p-3 dark:bg-blue-950/30">
                  <p className="text-[11px] text-blue-700 dark:text-blue-400">
                    {importResult.dryRun ? 'Mises à jour prévues' : 'Mis à jour'}
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                    {importResult.updated}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">Ignorés</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    {importResult.skipped}
                  </p>
                </div>
                <div className="rounded-lg bg-rose-50/70 p-3 dark:bg-rose-950/30">
                  <p className="text-[11px] text-rose-700 dark:text-rose-400">Erreurs</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                    {importResult.failed}
                  </p>
                </div>
              </div>

              {importResult.errors.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-rose-200/80 dark:border-rose-900/50">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-rose-50/70 dark:bg-rose-950/40 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-semibold text-rose-800 dark:text-rose-300 w-24">Ligne</th>
                        <th className="px-3 py-2 font-semibold text-rose-800 dark:text-rose-300">Motif</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rose-100 dark:divide-rose-900/40">
                      {importResult.errors.map((err, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono text-rose-700 dark:text-rose-400">#{err.row}</td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{err.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      ) : (
        /* EXPORT TAB */
        <div className="space-y-5">
          {/* Date filter & Full backup */}
          <Card className="p-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Date de début (optionnel)
                </label>
                <Input
                  type="date"
                  value={expStartDate}
                  onChange={(e) => setExpStartDate(e.target.value)}
                  className="h-9 w-[165px] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Date de fin (optionnel)
                </label>
                <Input
                  type="date"
                  value={expEndDate}
                  onChange={(e) => setExpEndDate(e.target.value)}
                  className="h-9 w-[165px] text-xs"
                />
              </div>
              {(expStartDate || expEndDate) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setExpStartDate('');
                    setExpEndDate('');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Réinitialiser
                </Button>
              )}
            </div>

            <Button
              size="sm"
              variant="secondary"
              loading={exportingKey === 'full-xlsx'}
              disabled={exportingKey !== null}
              onClick={handleFullBackupXLSX}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Export complet Excel (multi-feuilles)
            </Button>
          </Card>

          {/* Module Export Cards */}
          {overviewLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-[132px] rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {overview.map((item) => {
                const meta = ENTITY_META[item.entity];
                if (!meta) return null;
                const Icon = meta.icon;
                return (
                  <Card key={item.entity} className="p-5 flex flex-col justify-between gap-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', meta.accent)}>
                          <Icon className="h-4.5 w-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                            {meta.label}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {meta.desc}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#101828] dark:text-white tabular-nums shrink-0">
                        {item.count}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-8 text-xs"
                        loading={exportingKey === `${item.entity}-pdf`}
                        disabled={exportingKey !== null || item.count === 0}
                        onClick={() => handleExportEntity(item.entity, 'pdf')}
                      >
                        <FileDown className="h-3.5 w-3.5 text-rose-600" />
                        PDF
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-8 text-xs"
                        loading={exportingKey === `${item.entity}-xlsx`}
                        disabled={exportingKey !== null || item.count === 0}
                        onClick={() => handleExportEntity(item.entity, 'xlsx')}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                        Excel
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-8 text-xs"
                        loading={exportingKey === `${item.entity}-csv`}
                        disabled={exportingKey !== null || item.count === 0}
                        onClick={() => handleExportEntity(item.entity, 'csv')}
                      >
                        <FileText className="h-3.5 w-3.5 text-blue-600" />
                        CSV
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
