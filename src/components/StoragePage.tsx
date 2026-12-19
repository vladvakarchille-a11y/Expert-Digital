import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  FolderPlus,
  Upload,
  Search,
  Star,
  Download,
  Eye,
  Pencil,
  Trash2,
  FileText,
  FileSpreadsheet,
  FileImage,
  FileArchive,
  File as FileIcon,
  FileSignature,
  Receipt,
  LayoutGrid,
  List,
  HardDrive,
  AlertCircle,
  Loader2,
  ExternalLink,
  Paperclip,
  CalendarClock,
  Tag,
  ArrowUpRight,
  Folder,
  Files,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatCurrency, formatDisplayDate, todayISO } from '../lib/utils.ts';
import type {
  Client,
  DocumentCategory,
  DocumentFolder,
  DocumentStatus,
  FolderCategory,
  Invoice,
  Project,
  Quote,
  StorageSummary,
  StoredDocument,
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

const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB
const ACCEPTED_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'ppt',
  'pptx',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'zip',
];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const FOLDER_COLORS = [
  '#2563EB',
  '#101828',
  '#7C3AED',
  '#059669',
  '#D97706',
  '#DC2626',
  '#0891B2',
  '#475569',
];

const CATEGORY_META: Record<
  DocumentCategory,
  { label: string; labelSingular: string; color: string; bgSoft: string; textClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  contracts: {
    label: 'Contrats',
    labelSingular: 'Contrat',
    color: '#7C3AED',
    bgSoft: 'bg-violet-50 dark:bg-violet-950/40',
    textClass: 'text-violet-700 dark:text-violet-300',
    icon: FileSignature,
  },
  quotes: {
    label: 'Devis',
    labelSingular: 'Devis',
    color: '#2563EB',
    bgSoft: 'bg-blue-50 dark:bg-blue-950/40',
    textClass: 'text-blue-700 dark:text-blue-300',
    icon: FileText,
  },
  invoices: {
    label: 'Factures',
    labelSingular: 'Facture',
    color: '#059669',
    bgSoft: 'bg-emerald-50 dark:bg-emerald-950/40',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    icon: Receipt,
  },
  clients: {
    label: 'Fichiers clients',
    labelSingular: 'Fichier client',
    color: '#101828',
    bgSoft: 'bg-slate-100 dark:bg-slate-800',
    textClass: 'text-slate-700 dark:text-slate-300',
    icon: Paperclip,
  },
};

const DOC_STATUS_META: Record<DocumentStatus, { label: string; className: string }> = {
  Draft: { label: 'Brouillon', className: 'text-slate-600 dark:text-slate-400' },
  Active: { label: 'Actif', className: 'text-blue-700 dark:text-blue-400' },
  Signed: { label: 'Signé', className: 'text-emerald-700 dark:text-emerald-400' },
  Archived: { label: 'Archivé', className: 'text-slate-500 dark:text-slate-500' },
  Expired: { label: 'Expiré', className: 'text-rose-700 dark:text-rose-400' },
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 Ko';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function getFileVisual(ext: string) {
  const e = (ext || '').toLowerCase();
  if (e === 'pdf') {
    return {
      icon: FileText,
      boxClass: 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400',
      label: 'PDF',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(e)) {
    return {
      icon: FileImage,
      boxClass: 'bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400',
      label: e.toUpperCase(),
    };
  }
  if (['xls', 'xlsx', 'csv'].includes(e)) {
    return {
      icon: FileSpreadsheet,
      boxClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400',
      label: e.toUpperCase(),
    };
  }
  if (['doc', 'docx', 'txt'].includes(e)) {
    return {
      icon: FileText,
      boxClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400',
      label: e.toUpperCase(),
    };
  }
  if (['ppt', 'pptx'].includes(e)) {
    return {
      icon: FileText,
      boxClass: 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400',
      label: e.toUpperCase(),
    };
  }
  if (e === 'zip') {
    return {
      icon: FileArchive,
      boxClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      label: 'ZIP',
    };
  }
  return {
    icon: FileIcon,
    boxClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    label: (e || 'FILE').toUpperCase().slice(0, 4),
  };
}

function isPreviewable(ext: string): 'pdf' | 'image' | null {
  const e = (ext || '').toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(e)) return 'image';
  return null;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(file);
  });
}

type RailSelection =
  | { kind: 'all' }
  | { kind: 'starred' }
  | { kind: 'category'; category: DocumentCategory }
  | { kind: 'folder'; folderId: number }
  | { kind: 'registry' };

interface DocumentFormState {
  title: string;
  description: string;
  category: DocumentCategory;
  status: DocumentStatus;
  folderId: string;
  clientId: string;
  projectId: string;
  quoteId: string;
  invoiceId: string;
  tagsInput: string;
  expiresAt: string;
  isStarred: boolean;
}

const emptyDocForm = (defaults?: Partial<DocumentFormState>): DocumentFormState => ({
  title: '',
  description: '',
  category: 'clients',
  status: 'Active',
  folderId: '',
  clientId: '',
  projectId: '',
  quoteId: '',
  invoiceId: '',
  tagsInput: '',
  expiresAt: '',
  isStarred: false,
  ...defaults,
});

interface FolderFormState {
  name: string;
  category: FolderCategory;
  color: string;
  clientId: string;
  description: string;
}

const emptyFolderForm = (defaults?: Partial<FolderFormState>): FolderFormState => ({
  name: '',
  category: 'general',
  color: '#2563EB',
  clientId: '',
  description: '',
  ...defaults,
});

export function StoragePage() {
  const { profile, settings, triggerRefresh, setActiveRoute, refreshToken } = useApp();
  const canViewFinanceDocs = profile?.role === 'admin' || profile?.role === 'manager';
  const dateFormat = settings?.dateFormat || 'DD/MM/YYYY';
  const currency = settings?.currency || 'MAD';
  const language = settings?.language || 'fr';

  const [loading, setLoading] = useState(true);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [folders, setFolders] = useState<DocumentFolder[]>([]);
  const [summary, setSummary] = useState<StorageSummary>({
    totalFiles: 0,
    totalBytes: 0,
    starredCount: 0,
    activeContractsCount: 0,
    expiringSoonCount: 0,
    linkedQuotesCount: 0,
    linkedInvoicesCount: 0,
    byCategory: [],
  });
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  const [selection, setSelection] = useState<RailSelection>({ kind: 'all' });
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'size' | 'expires'>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [registryFilter, setRegistryFilter] = useState<'all' | 'quotes' | 'invoices'>('all');

  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Document modal state
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<StoredDocument | null>(null);
  const [docForm, setDocForm] = useState<DocumentFormState>(emptyDocForm());
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);

  // Folder modal state
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<DocumentFolder | null>(null);
  const [folderForm, setFolderForm] = useState<FolderFormState>(emptyFolderForm());
  const [savingFolder, setSavingFolder] = useState(false);

  // Delete dialogs
  const [deletingDoc, setDeletingDoc] = useState<StoredDocument | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<DocumentFolder | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Preview modal state
  const [previewDoc, setPreviewDoc] = useState<StoredDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [docsRes, foldersRes, clientsRes, projectsRes, quotesRes, invoicesRes] = await Promise.all([
        authFetch('/api/documents'),
        authFetch('/api/folders'),
        authFetch('/api/clients'),
        authFetch('/api/projects'),
        canViewFinanceDocs ? authFetch('/api/quotes') : Promise.resolve(null),
        canViewFinanceDocs ? authFetch('/api/invoices') : Promise.resolve(null),
      ]);

      if (!docsRes.ok) throw new Error('Erreur lors du chargement des documents.');

      const [docsData, foldersData, clientsData, projectsData, quotesData, invoicesData] = await Promise.all([
        docsRes.json(),
        foldersRes.ok ? foldersRes.json() : { folders: [] },
        clientsRes.ok ? clientsRes.json() : { clients: [] },
        projectsRes.ok ? projectsRes.json() : { projects: [] },
        quotesRes && quotesRes.ok ? quotesRes.json() : { quotes: [] },
        invoicesRes && invoicesRes.ok ? invoicesRes.json() : { invoices: [] },
      ]);

      setDocuments(docsData.documents ?? []);
      if (docsData.summary) setSummary(docsData.summary);
      setFolders(foldersData.folders ?? []);
      setClients(clientsData.clients ?? []);
      setProjects(projectsData.projects ?? []);
      setQuotes(quotesData.quotes ?? []);
      setInvoices(invoicesData.invoices ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Impossible de charger l’espace de stockage.');
    } finally {
      setLoading(false);
    }
  }, [canViewFinanceDocs]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshToken]);

  // Clean up preview blob URL on close / unmount
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const validatePickedFile = (file: File): string | null => {
    const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      return `Format ".${ext || '?'}" non autorisé. Utilisez PDF, Word, Excel, PowerPoint, CSV, TXT, PNG, JPG, WebP, GIF ou ZIP.`;
    }
    if (file.size === 0) {
      return 'Le fichier sélectionné est vide.';
    }
    if (file.size > MAX_FILE_BYTES) {
      return `Le fichier "${file.name}" dépasse la limite de 8 Mo (${formatBytes(file.size)}).`;
    }
    return null;
  };

  const openUploadModal = (file?: File, defaults?: Partial<DocumentFormState>) => {
    setEditingDoc(null);
    const derivedTitle = file
      ? file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim()
      : '';
    const autoCategory: DocumentCategory =
      defaults?.category ??
      (selection.kind === 'category'
        ? selection.category
        : selection.kind === 'folder'
          ? (() => {
              const f = folders.find((fl) => fl.id === selection.folderId);
              return f && f.category !== 'general' ? f.category : 'clients';
            })()
          : 'clients');
    const autoFolderId =
      defaults?.folderId ?? (selection.kind === 'folder' ? String(selection.folderId) : '');
    const autoClientId =
      defaults?.clientId ??
      (selection.kind === 'folder'
        ? (() => {
            const f = folders.find((fl) => fl.id === selection.folderId);
            return f?.clientId ? String(f.clientId) : '';
          })()
        : '');

    setDocForm(
      emptyDocForm({
        title: derivedTitle,
        category: autoCategory,
        folderId: autoFolderId,
        clientId: autoClientId,
        ...defaults,
      }),
    );
    setSelectedFile(file ?? null);
    setDocModalOpen(true);
  };

  const openEditDocModal = (doc: StoredDocument) => {
    setEditingDoc(doc);
    setSelectedFile(null);
    setDocForm({
      title: doc.title,
      description: doc.description ?? '',
      category: doc.category,
      status: doc.status,
      folderId: doc.folderId ? String(doc.folderId) : '',
      clientId: doc.clientId ? String(doc.clientId) : '',
      projectId: doc.projectId ? String(doc.projectId) : '',
      quoteId: doc.quoteId ? String(doc.quoteId) : '',
      invoiceId: doc.invoiceId ? String(doc.invoiceId) : '',
      tagsInput: (doc.tags ?? []).join(', '),
      expiresAt: doc.expiresAt ?? '',
      isStarred: doc.isStarred,
    });
    setDocModalOpen(true);
  };

  const handleFileChange = (file: File | undefined | null) => {
    if (!file) return;
    const error = validatePickedFile(file);
    if (error) {
      toast.error(error);
      return;
    }
    setSelectedFile(file);
    if (!docForm.title.trim()) {
      setDocForm((prev) => ({
        ...prev,
        title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim(),
      }));
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const err = validatePickedFile(file);
    if (err) {
      toast.error(err);
      return;
    }
    if (docModalOpen) {
      handleFileChange(file);
    } else {
      openUploadModal(file);
    }
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (docForm.title.trim().length < 2) {
      toast.error('Veuillez saisir un titre valide (au moins 2 caractères).');
      return;
    }
    if (!editingDoc && !selectedFile) {
      toast.error('Veuillez sélectionner un fichier à importer.');
      return;
    }

    setSavingDoc(true);
    try {
      const tags = docForm.tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);

      const payload: Record<string, unknown> = {
        title: docForm.title.trim(),
        description: docForm.description.trim() || null,
        category: docForm.category,
        status: docForm.status,
        folderId: docForm.folderId ? Number(docForm.folderId) : null,
        clientId: docForm.clientId ? Number(docForm.clientId) : null,
        projectId: docForm.projectId ? Number(docForm.projectId) : null,
        quoteId: docForm.quoteId ? Number(docForm.quoteId) : null,
        invoiceId: docForm.invoiceId ? Number(docForm.invoiceId) : null,
        tags,
        expiresAt: docForm.expiresAt || null,
        isStarred: docForm.isStarred,
      };

      if (selectedFile) {
        payload.fileName = selectedFile.name;
        payload.contentBase64 = await readFileAsBase64(selectedFile);
      }

      const res = await authFetch(editingDoc ? `/api/documents/${editingDoc.id}` : '/api/documents', {
        method: editingDoc ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Échec de l’enregistrement du document.');
      }

      toast.success(editingDoc ? 'Document mis à jour.' : 'Document importé et archivé.');
      setDocModalOpen(false);
      setSelectedFile(null);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingDoc(false);
    }
  };

  const handleToggleStar = async (doc: StoredDocument) => {
    const next = !doc.isStarred;
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, isStarred: next } : d)));
    try {
      const res = await authFetch(`/api/documents/${doc.id}/star`, {
        method: 'PATCH',
        body: JSON.stringify({ isStarred: next }),
      });
      if (!res.ok) throw new Error();
      setSummary((prev) => ({
        ...prev,
        starredCount: Math.max(0, prev.starredCount + (next ? 1 : -1)),
      }));
    } catch {
      setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, isStarred: !next } : d)));
      toast.error('Impossible de mettre à jour le favori.');
    }
  };

  const handleDownload = async (doc: StoredDocument) => {
    setDownloadingId(doc.id);
    try {
      const res = await authFetch(`/api/documents/${doc.id}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Téléchargement impossible.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors du téléchargement.');
    } finally {
      setDownloadingId(null);
    }
  };

  const openPreview = async (doc: StoredDocument) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setPreviewDoc(doc);
    const kind = isPreviewable(doc.fileExtension);
    if (!kind) {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await authFetch(`/api/documents/${doc.id}/download?inline=1`);
      if (!res.ok) throw new Error('Impossible de charger l’aperçu.');
      const blob = await res.blob();
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aperçu indisponible.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setPreviewDoc(null);
  };

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (folderForm.name.trim().length < 2) {
      toast.error('Veuillez saisir un nom de dossier.');
      return;
    }
    setSavingFolder(true);
    try {
      const res = await authFetch(editingFolder ? `/api/folders/${editingFolder.id}` : '/api/folders', {
        method: editingFolder ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: folderForm.name.trim(),
          category: folderForm.category,
          color: folderForm.color,
          clientId: folderForm.clientId ? Number(folderForm.clientId) : null,
          description: folderForm.description.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Échec de l’enregistrement du dossier.');

      toast.success(editingFolder ? 'Dossier mis à jour.' : 'Dossier créé.');
      setFolderModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du dossier.');
    } finally {
      setSavingFolder(false);
    }
  };

  const handleConfirmDeleteDoc = async () => {
    if (!deletingDoc) return;
    setDeleteLoading(true);
    try {
      const res = await authFetch(`/api/documents/${deletingDoc.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Document supprimé.');
      setDeletingDoc(null);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!deletingFolder) return;
    setDeleteLoading(true);
    try {
      const res = await authFetch(`/api/folders/${deletingFolder.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Dossier supprimé (les fichiers associés ont été conservés).');
      if (selection.kind === 'folder' && selection.folderId === deletingFolder.id) {
        setSelection({ kind: 'all' });
      }
      setDeletingFolder(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const today = todayISO();
  const in30Days = useMemo(
    () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    [],
  );

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (selection.kind === 'starred' && !d.isStarred) return false;
      if (selection.kind === 'category' && d.category !== selection.category) return false;
      if (selection.kind === 'folder' && d.folderId !== selection.folderId) return false;
      if (clientFilter !== 'all' && String(d.clientId ?? '') !== clientFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (q) {
        const hay = [
          d.title,
          d.documentCode,
          d.fileName,
          d.clientName ?? '',
          d.folderName ?? '',
          d.projectTitle ?? '',
          d.quoteCode ?? '',
          d.invoiceCode ?? '',
          ...(d.tags ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'expires') {
        if (!a.expiresAt && !b.expiresAt) return 0;
        if (!a.expiresAt) return 1;
        if (!b.expiresAt) return -1;
        return a.expiresAt.localeCompare(b.expiresAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [documents, selection, clientFilter, statusFilter, searchQuery, sortBy]);

  const attachedCountByQuote = useMemo(() => {
    const map = new Map<number, number>();
    for (const d of documents) {
      if (d.quoteId) map.set(d.quoteId, (map.get(d.quoteId) ?? 0) + 1);
    }
    return map;
  }, [documents]);

  const attachedCountByInvoice = useMemo(() => {
    const map = new Map<number, number>();
    for (const d of documents) {
      if (d.invoiceId) map.set(d.invoiceId, (map.get(d.invoiceId) ?? 0) + 1);
    }
    return map;
  }, [documents]);

  const registryItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows: {
      key: string;
      kind: 'quote' | 'invoice';
      id: number;
      code: string;
      title: string;
      clientId: number | null;
      clientName: string;
      date: string;
      totalAmount: number;
      currency: string;
      status: string;
      attachedCount: number;
    }[] = [];

    if (registryFilter === 'all' || registryFilter === 'quotes') {
      for (const qt of quotes) {
        rows.push({
          key: `q-${qt.id}`,
          kind: 'quote',
          id: qt.id,
          code: qt.quoteCode,
          title: qt.title,
          clientId: qt.clientId,
          clientName: qt.clientName || qt.recipientName,
          date: qt.issueDate,
          totalAmount: Number(qt.totalAmount || 0),
          currency: qt.currency || currency,
          status: qt.status,
          attachedCount: attachedCountByQuote.get(qt.id) ?? 0,
        });
      }
    }
    if (registryFilter === 'all' || registryFilter === 'invoices') {
      for (const inv of invoices) {
        rows.push({
          key: `i-${inv.id}`,
          kind: 'invoice',
          id: inv.id,
          code: inv.invoiceCode,
          title: inv.title,
          clientId: inv.clientId,
          clientName: inv.clientName || inv.recipientName,
          date: inv.issueDate,
          totalAmount: Number(inv.totalAmount || 0),
          currency: inv.currency || currency,
          status: inv.status,
          attachedCount: attachedCountByInvoice.get(inv.id) ?? 0,
        });
      }
    }

    return rows
      .filter((r) => {
        if (clientFilter !== 'all' && String(r.clientId ?? '') !== clientFilter) return false;
        if (q) {
          const hay = `${r.code} ${r.title} ${r.clientName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [quotes, invoices, registryFilter, clientFilter, searchQuery, currency, attachedCountByQuote, attachedCountByInvoice]);

  const currentHeading = useMemo(() => {
    if (selection.kind === 'all') return { title: 'Tous les fichiers', sub: 'Contrats, devis, factures et documents clients centralisés' };
    if (selection.kind === 'starred') return { title: 'Favoris', sub: 'Documents marqués comme importants' };
    if (selection.kind === 'category') {
      return { title: CATEGORY_META[selection.category].label, sub: 'Vue filtrée par catégorie documentaire' };
    }
    if (selection.kind === 'folder') {
      const f = folders.find((fl) => fl.id === selection.folderId);
      return {
        title: f?.name ?? 'Dossier',
        sub: f?.description || (f?.clientName ? `Dossier client · ${f.clientName}` : 'Dossier personnalisé'),
      };
    }
    return {
      title: 'Devis & Factures générés',
      sub: 'Synchronisé automatiquement avec les modules Devis et Facturation',
    };
  }, [selection, folders]);

  const filteredProjects = useMemo(() => {
    if (!docForm.clientId) return projects;
    return projects.filter((p) => String(p.clientId) === docForm.clientId);
  }, [projects, docForm.clientId]);

  const categoryCountMap = useMemo(() => {
    const map: Record<DocumentCategory, number> = { contracts: 0, quotes: 0, invoices: 0, clients: 0 };
    for (const c of summary.byCategory) {
      map[c.category] = c.count;
    }
    return map;
  }, [summary.byCategory]);

  return (
    <div
      className="relative space-y-6"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Full-page drag & drop overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#101828]/40 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-blue-500 bg-white px-10 py-8 shadow-2xl dark:bg-slate-900">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Upload className="h-6 w-6" />
            </div>
            <p className="font-display text-base font-semibold text-[#101828] dark:text-white">
              Déposez votre fichier ici
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              PDF, Word, Excel, PowerPoint, images ou ZIP (max 8 Mo)
            </p>
          </div>
        </div>
      )}

      {/* Hidden quick upload input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            const err = validatePickedFile(file);
            if (err) {
              toast.error(err);
              return;
            }
            openUploadModal(file);
          }
        }}
      />

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
            Espace de stockage
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Organisez vos contrats, devis, factures et fichiers clients dans votre base sécurisée.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            onClick={() => {
              setEditingFolder(null);
              setFolderForm(emptyFolderForm());
              setFolderModalOpen(true);
            }}
          >
            <FolderPlus className="h-4 w-4" />
            Nouveau dossier
          </Button>
          <Button onClick={() => openUploadModal()}>
            <Upload className="h-4 w-4" />
            Importer un fichier
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Fichiers stockés</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.totalFiles} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {folders.length} dossier{folders.length > 1 ? 's' : ''} · {summary.starredCount} favori{summary.starredCount > 1 ? 's' : ''}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
              <Files className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Espace utilisé</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white tabular-nums">
                {formatBytes(summary.totalBytes)}
              </p>
              <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                {summary.totalBytes > 0 &&
                  (['contracts', 'quotes', 'invoices', 'clients'] as DocumentCategory[]).map((cat) => {
                    const stat = summary.byCategory.find((s) => s.category === cat);
                    const pct = stat ? (stat.bytes / summary.totalBytes) * 100 : 0;
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={cat}
                        style={{ width: `${pct}%`, backgroundColor: CATEGORY_META[cat].color }}
                        title={`${CATEGORY_META[cat].label} : ${formatBytes(stat?.bytes ?? 0)}`}
                      />
                    );
                  })}
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#101828] dark:bg-slate-800 dark:text-slate-200">
              <HardDrive className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Contrats actifs / signés</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.activeContractsCount} />
              </p>
              <p
                className={cn(
                  'mt-1 text-xs tabular-nums',
                  summary.expiringSoonCount > 0
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-slate-500 dark:text-slate-400',
                )}
              >
                {summary.expiringSoonCount > 0
                  ? `${summary.expiringSoonCount} expire${summary.expiringSoonCount > 1 ? 'nt' : ''} sous 30 jours`
                  : 'Aucune échéance critique'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
              <FileSignature className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Devis & Factures</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.linkedQuotesCount + summary.linkedInvoicesCount} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.linkedQuotesCount} devis · {summary.linkedInvoicesCount} facture{summary.linkedInvoicesCount > 1 ? 's' : ''} (auto)
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
              <Receipt className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Rail: Categories & Folders */}
        <Card className="p-3 h-fit space-y-5">
          <div>
            <p className="px-2.5 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Catégories
            </p>
            <nav className="space-y-0.5">
              <button
                type="button"
                onClick={() => setSelection({ kind: 'all' })}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                  selection.kind === 'all'
                    ? 'bg-[#101828] text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-300 dark:hover:bg-slate-800',
                )}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <FolderOpen className="h-4 w-4 shrink-0" />
                  Tous les fichiers
                </span>
                <span className={cn('text-xs tabular-nums', selection.kind === 'all' ? 'text-slate-300' : 'text-slate-400')}>
                  {summary.totalFiles}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelection({ kind: 'starred' })}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                  selection.kind === 'starred'
                    ? 'bg-[#101828] text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-300 dark:hover:bg-slate-800',
                )}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Star className="h-4 w-4 shrink-0" />
                  Favoris
                </span>
                <span className={cn('text-xs tabular-nums', selection.kind === 'starred' ? 'text-slate-300' : 'text-slate-400')}>
                  {summary.starredCount}
                </span>
              </button>

              {(['contracts', 'quotes', 'invoices', 'clients'] as DocumentCategory[]).map((cat) => {
                const meta = CATEGORY_META[cat];
                const Icon = meta.icon;
                const active = selection.kind === 'category' && selection.category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelection({ kind: 'category', category: cat })}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-[#101828] text-white dark:bg-blue-600'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-300 dark:hover:bg-slate-800',
                    )}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      {meta.label}
                    </span>
                    <span className={cn('text-xs tabular-nums', active ? 'text-slate-300' : 'text-slate-400')}>
                      {categoryCountMap[cat]}
                    </span>
                  </button>
                );
              })}

              <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelection({ kind: 'registry' })}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                    selection.kind === 'registry'
                      ? 'bg-[#101828] text-white dark:bg-blue-600'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Receipt className="h-4 w-4 shrink-0" />
                    Registre auto
                  </span>
                  <span
                    className={cn(
                      'text-xs tabular-nums',
                      selection.kind === 'registry' ? 'text-slate-300' : 'text-slate-400',
                    )}
                  >
                    {summary.linkedQuotesCount + summary.linkedInvoicesCount}
                  </span>
                </button>
              </div>
            </nav>
          </div>

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between px-2.5 pb-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Dossiers
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingFolder(null);
                  setFolderForm(emptyFolderForm());
                  setFolderModalOpen(true);
                }}
                title="Créer un dossier"
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>
            {folders.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-400">
                Aucun dossier personnalisé. Créez-en un pour classer vos fichiers par client ou projet.
              </p>
            ) : (
              <div className="space-y-0.5 max-h-[300px] overflow-y-auto">
                {folders.map((folder) => {
                  const active = selection.kind === 'folder' && selection.folderId === folder.id;
                  return (
                    <div
                      key={folder.id}
                      className={cn(
                        'group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition-colors',
                        active
                          ? 'bg-[#101828] text-white dark:bg-blue-600'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: 'folder', folderId: folder.id })}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium cursor-pointer"
                      >
                        <Folder
                          className="h-4 w-4 shrink-0"
                          style={{ color: active ? '#93C5FD' : folder.color }}
                        />
                        <span className="truncate">{folder.name}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className={cn(
                            'text-[11px] tabular-nums group-hover:hidden',
                            active ? 'text-slate-300' : 'text-slate-400',
                          )}
                        >
                          {folder.documentCount ?? 0}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingFolder(folder);
                            setFolderForm({
                              name: folder.name,
                              category: folder.category,
                              color: folder.color,
                              clientId: folder.clientId ? String(folder.clientId) : '',
                              description: folder.description ?? '',
                            });
                            setFolderModalOpen(true);
                          }}
                          title="Modifier le dossier"
                          className={cn(
                            'hidden group-hover:flex h-5 w-5 items-center justify-center rounded cursor-pointer',
                            active ? 'text-slate-200 hover:bg-white/10' : 'text-slate-400 hover:text-slate-700 dark:hover:text-white',
                          )}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeletingFolder(folder);
                          }}
                          title="Supprimer le dossier"
                          className={cn(
                            'hidden group-hover:flex h-5 w-5 items-center justify-center rounded cursor-pointer',
                            active ? 'text-rose-200 hover:bg-white/10' : 'text-slate-400 hover:text-rose-600',
                          )}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        {/* Right Pane */}
        <div className="space-y-4 min-w-0">
          {/* Heading + Filters Card */}
          <Card className="p-4 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-[#101828] dark:text-white truncate">
                  {currentHeading.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{currentHeading.sub}</p>
              </div>
              {selection.kind !== 'registry' && (
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 dark:border-slate-700 self-start">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Vue grille"
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer',
                      viewMode === 'grid'
                        ? 'bg-[#101828] text-white dark:bg-blue-600'
                        : 'text-slate-500 hover:text-[#101828] dark:hover:text-white',
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-label="Vue liste"
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer',
                      viewMode === 'list'
                        ? 'bg-[#101828] text-white dark:bg-blue-600'
                        : 'text-slate-500 hover:text-[#101828] dark:hover:text-white',
                    )}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par titre, fichier, code, client, tag..."
                  className="pl-9 h-9 text-[13px]"
                />
              </div>

              <Select
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                className="h-9 text-[13px]"
              >
                <option value="all">Tous les clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.companyName}
                  </option>
                ))}
              </Select>

              {selection.kind === 'registry' ? (
                <Select
                  value={registryFilter}
                  onChange={(e) => setRegistryFilter(e.target.value as 'all' | 'quotes' | 'invoices')}
                  className="h-9 text-[13px]"
                >
                  <option value="all">Devis & Factures</option>
                  <option value="quotes">Devis uniquement</option>
                  <option value="invoices">Factures uniquement</option>
                </Select>
              ) : (
                <>
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="h-9 text-[13px]"
                  >
                    <option value="all">Tous les statuts</option>
                    <option value="Active">Actif</option>
                    <option value="Signed">Signé</option>
                    <option value="Draft">Brouillon</option>
                    <option value="Archived">Archivé</option>
                    <option value="Expired">Expiré</option>
                  </Select>

                  <Select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'recent' | 'name' | 'size' | 'expires')}
                    className="h-9 text-[13px]"
                  >
                    <option value="recent">Plus récents</option>
                    <option value="name">Nom (A → Z)</option>
                    <option value="size">Taille décroissante</option>
                    <option value="expires">Échéance la plus proche</option>
                  </Select>
                </>
              )}
            </div>
          </Card>

          {/* Content Body */}
          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-44 rounded-xl" />
              ))}
            </div>
          ) : selection.kind === 'registry' ? (
            registryItems.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="Aucun devis ou facture trouvé"
                description="Créez un devis ou une facture pour les retrouver automatiquement ici."
                actionLabel="Ouvrir les Devis"
                onAction={() => setActiveRoute('quotes')}
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                        <th className="px-4 py-3">Document</th>
                        <th className="px-4 py-3">Client</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3 text-right">Montant TTC</th>
                        <th className="px-4 py-3">Statut</th>
                        <th className="px-4 py-3">Pièces jointes</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {registryItems.map((item) => (
                        <tr
                          key={item.key}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={cn(
                                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                                  item.kind === 'quote'
                                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                                    : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400',
                                )}
                              >
                                {item.kind === 'quote' ? (
                                  <FileText className="h-4 w-4" />
                                ) : (
                                  <Receipt className="h-4 w-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="font-mono text-xs font-semibold text-[#101828] dark:text-white">
                                  {item.code}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                                  {item.title}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[13px] text-slate-700 dark:text-slate-300">
                            {item.clientName}
                          </td>
                          <td className="px-4 py-3 text-[13px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {formatDisplayDate(item.date, dateFormat, language)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-[#101828] dark:text-white tabular-nums whitespace-nowrap">
                            {formatCurrency(item.totalAmount, item.currency)}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-600 dark:text-slate-300">
                            {item.status}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {item.attachedCount > 0 ? (
                              <span className="font-medium text-blue-600 dark:text-blue-400">
                                {item.attachedCount} fichier{item.attachedCount > 1 ? 's' : ''}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Archiver un fichier lié (ex: PDF signé)"
                                onClick={() =>
                                  openUploadModal(undefined, {
                                    title: `${item.code} — ${item.title}`,
                                    category: item.kind === 'quote' ? 'quotes' : 'invoices',
                                    clientId: item.clientId ? String(item.clientId) : '',
                                    quoteId: item.kind === 'quote' ? String(item.id) : '',
                                    invoiceId: item.kind === 'invoice' ? String(item.id) : '',
                                    status: item.kind === 'quote' && item.status === 'Accepted' ? 'Signed' : 'Active',
                                  })
                                }
                              >
                                <Upload className="h-3.5 w-3.5" />
                                Joindre
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                title={item.kind === 'quote' ? 'Ouvrir dans Devis' : 'Ouvrir dans Facturation'}
                                onClick={() => setActiveRoute(item.kind === 'quote' ? 'quotes' : 'invoices')}
                              >
                                <ArrowUpRight className="h-4 w-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )
          ) : filteredDocuments.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={
                searchQuery || clientFilter !== 'all' || statusFilter !== 'all'
                  ? 'Aucun fichier ne correspond à vos filtres'
                  : 'Votre espace de stockage est prêt'
              }
              description={
                searchQuery || clientFilter !== 'all' || statusFilter !== 'all'
                  ? 'Essayez de réinitialiser vos critères de recherche ou de changer de dossier.'
                  : 'Glissez-déposez un contrat, devis, facture ou fichier client n’importe où sur cette page, ou importez-le manuellement.'
              }
              actionLabel="Importer un fichier"
              onAction={() => fileInputRef.current?.click()}
            />
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredDocuments.map((doc) => {
                const fileVis = getFileVisual(doc.fileExtension);
                const FileTypeIcon = fileVis.icon;
                const catMeta = CATEGORY_META[doc.category] ?? CATEGORY_META.clients;
                const statusMeta = DOC_STATUS_META[doc.status] ?? DOC_STATUS_META.Active;
                const isExpired = Boolean(doc.expiresAt && doc.expiresAt < today && doc.status !== 'Archived');
                const isExpiringSoon = Boolean(
                  doc.expiresAt && doc.expiresAt >= today && doc.expiresAt <= in30Days && doc.status !== 'Archived',
                );

                return (
                  <Card
                    key={doc.id}
                    className="group flex flex-col p-4 transition-colors duration-150 hover:border-slate-300 dark:hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => openPreview(doc)}
                        className={cn(
                          'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer transition-transform group-hover:scale-[1.03]',
                          fileVis.boxClass,
                        )}
                        title="Aperçu du fichier"
                      >
                        <FileTypeIcon className="h-5 w-5" />
                        <span className="absolute -bottom-1 -right-1 rounded bg-white px-1 text-[9px] font-bold text-[#101828] border border-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700">
                          {fileVis.label}
                        </span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleStar(doc)}
                          aria-label={doc.isStarred ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                          className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer',
                            doc.isStarred
                              ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                              : 'text-slate-300 hover:bg-slate-100 hover:text-amber-500 dark:text-slate-600 dark:hover:bg-slate-800',
                          )}
                        >
                          <Star className={cn('h-4 w-4', doc.isStarred && 'fill-current')} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                        <span>{doc.documentCode}</span>
                        <span>·</span>
                        <span className={catMeta.textClass}>{catMeta.labelSingular}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openPreview(doc)}
                        className="mt-1 block w-full truncate text-left font-display text-[14.5px] font-semibold text-[#101828] hover:text-blue-600 dark:text-white dark:hover:text-blue-400 cursor-pointer"
                        title={doc.title}
                      >
                        {doc.title}
                      </button>
                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400" title={doc.fileName}>
                        {doc.fileName}
                      </p>

                      <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {(doc.clientName || doc.folderName) && (
                          <p className="flex items-center gap-1.5 truncate">
                            <Folder
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: doc.folderColor || '#94A3B8' }}
                            />
                            <span className="truncate">
                              {[doc.clientName, doc.folderName].filter(Boolean).join(' · ')}
                            </span>
                          </p>
                        )}
                        {(doc.quoteCode || doc.invoiceCode) && (
                          <p className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <Paperclip className="h-3 w-3 shrink-0" />
                            {[doc.quoteCode, doc.invoiceCode].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {doc.expiresAt && (
                          <p
                            className={cn(
                              'flex items-center gap-1.5 text-[11.5px] tabular-nums',
                              isExpired
                                ? 'text-rose-600 dark:text-rose-400 font-medium'
                                : isExpiringSoon
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : 'text-slate-500 dark:text-slate-400',
                            )}
                          >
                            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                            {isExpired
                              ? `Expiré le ${formatDisplayDate(doc.expiresAt, dateFormat, language)}`
                              : `Échéance : ${formatDisplayDate(doc.expiresAt, dateFormat, language)}`}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-[11.5px] tabular-nums">
                        <span className={cn('font-medium', statusMeta.className)}>{statusMeta.label}</span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-500 dark:text-slate-400">{formatBytes(doc.sizeBytes)}</span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => openPreview(doc)}
                          title="Aperçu"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownload(doc)}
                          disabled={downloadingId === doc.id}
                          title="Télécharger"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400 cursor-pointer disabled:opacity-50"
                        >
                          {downloadingId === doc.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditDocModal(doc)}
                          title="Modifier / Déplacer"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingDoc(doc)}
                          title="Supprimer"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-4 py-3">Document</th>
                      <th className="px-4 py-3">Catégorie</th>
                      <th className="px-4 py-3">Client / Dossier</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3 text-right">Taille</th>
                      <th className="px-4 py-3">Ajouté le</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredDocuments.map((doc) => {
                      const fileVis = getFileVisual(doc.fileExtension);
                      const FileTypeIcon = fileVis.icon;
                      const catMeta = CATEGORY_META[doc.category] ?? CATEGORY_META.clients;
                      const statusMeta = DOC_STATUS_META[doc.status] ?? DOC_STATUS_META.Active;
                      return (
                        <tr
                          key={doc.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleToggleStar(doc)}
                                className={cn(
                                  'shrink-0 cursor-pointer',
                                  doc.isStarred ? 'text-amber-500' : 'text-slate-300 hover:text-amber-500 dark:text-slate-600',
                                )}
                              >
                                <Star className={cn('h-3.5 w-3.5', doc.isStarred && 'fill-current')} />
                              </button>
                              <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', fileVis.boxClass)}>
                                <FileTypeIcon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => openPreview(doc)}
                                  className="block truncate font-medium text-[#101828] hover:text-blue-600 dark:text-white dark:hover:text-blue-400 cursor-pointer max-w-[240px]"
                                >
                                  {doc.title}
                                </button>
                                <p className="truncate font-mono text-[11px] text-slate-400 max-w-[240px]">
                                  {doc.documentCode} · {doc.fileName}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className={cn('px-4 py-3 text-xs font-medium', catMeta.textClass)}>
                            {catMeta.labelSingular}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                            <div className="truncate max-w-[200px]">
                              {doc.clientName || '—'}
                              {doc.folderName && (
                                <span className="block text-[11px] text-slate-400 truncate">
                                  {doc.folderName}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className={cn('px-4 py-3 text-xs font-medium whitespace-nowrap', statusMeta.className)}>
                            {statusMeta.label}
                            {doc.expiresAt && doc.expiresAt < today && doc.status !== 'Archived' && (
                              <span className="ml-1.5 text-rose-600 dark:text-rose-400">
                                <AlertCircle className="inline h-3.5 w-3.5" />
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {formatBytes(doc.sizeBytes)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {formatDisplayDate(doc.createdAt, dateFormat, language)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-0.5">
                              <button
                                type="button"
                                onClick={() => openPreview(doc)}
                                title="Aperçu"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownload(doc)}
                                disabled={downloadingId === doc.id}
                                title="Télécharger"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400 cursor-pointer disabled:opacity-50"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditDocModal(doc)}
                                title="Modifier"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingDoc(doc)}
                                title="Supprimer"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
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
            </Card>
          )}
        </div>
      </div>

      {/* Upload / Edit Document Modal */}
      <Modal
        open={docModalOpen}
        onClose={() => !savingDoc && setDocModalOpen(false)}
        title={editingDoc ? `Modifier ${editingDoc.documentCode}` : 'Importer un fichier'}
        description={
          editingDoc
            ? 'Mettez à jour le classement, les métadonnées ou remplacez le fichier stocké.'
            : 'Formats acceptés : PDF, Word, Excel, PowerPoint, CSV, TXT, PNG, JPG, WebP, GIF, ZIP (max 8 Mo).'
        }
        size="lg"
      >
        <form onSubmit={handleSaveDocument} className="space-y-4">
          {/* File drop zone */}
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center transition-colors hover:border-blue-400 hover:bg-blue-50/30 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-blue-500">
            <input
              type="file"
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => {
                handleFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {selectedFile ? (
              <div className="flex items-center gap-3 text-left">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#101828] dark:text-white max-w-[320px]">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatBytes(selectedFile.size)} · Cliquer pour changer
                  </p>
                </div>
              </div>
            ) : (
              <>
                <Upload className="h-6 w-6 text-slate-400 mb-2" />
                <p className="text-sm font-medium text-[#101828] dark:text-white">
                  {editingDoc
                    ? `Fichier actuel : ${editingDoc.fileName} (${formatBytes(editingDoc.sizeBytes)})`
                    : 'Cliquez pour sélectionner un fichier ou glissez-le ici'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editingDoc ? 'Optionnel : importez un nouveau fichier pour remplacer l’existant' : 'Stockage persistant sécurisé · Max 8 Mo'}
                </p>
              </>
            )}
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Titre du document" required>
                <Input
                  value={docForm.title}
                  onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ex: Contrat de prestation SEO 2026 — Atlas Media"
                  required
                />
              </Field>
            </div>

            <Field label="Catégorie" required>
              <Select
                value={docForm.category}
                onChange={(e) =>
                  setDocForm((p) => ({ ...p, category: e.target.value as DocumentCategory }))
                }
              >
                <option value="contracts">Contrat</option>
                <option value="quotes">Devis</option>
                <option value="invoices">Facture</option>
                <option value="clients">Fichier client</option>
              </Select>
            </Field>

            <Field label="Statut">
              <Select
                value={docForm.status}
                onChange={(e) =>
                  setDocForm((p) => ({ ...p, status: e.target.value as DocumentStatus }))
                }
              >
                <option value="Active">Actif</option>
                <option value="Signed">Signé</option>
                <option value="Draft">Brouillon</option>
                <option value="Archived">Archivé</option>
                <option value="Expired">Expiré</option>
              </Select>
            </Field>

            <Field label="Dossier de classement">
              <Select
                value={docForm.folderId}
                onChange={(e) => setDocForm((p) => ({ ...p, folderId: e.target.value }))}
              >
                <option value="">Aucun dossier (racine)</option>
                {folders.map((f) => (
                  <option key={f.id} value={String(f.id)}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Client associé">
              <Select
                value={docForm.clientId}
                onChange={(e) => setDocForm((p) => ({ ...p, clientId: e.target.value, projectId: '' }))}
              >
                <option value="">Aucun client spécifique</option>
                {clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.companyName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Projet associé">
              <Select
                value={docForm.projectId}
                onChange={(e) => setDocForm((p) => ({ ...p, projectId: e.target.value }))}
              >
                <option value="">Aucun projet</option>
                {filteredProjects.map((pr) => (
                  <option key={pr.id} value={String(pr.id)}>
                    {pr.projectCode} — {pr.title}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Date d’expiration" hint="Utile pour le suivi des contrats">
              <Input
                type="date"
                value={docForm.expiresAt}
                onChange={(e) => setDocForm((p) => ({ ...p, expiresAt: e.target.value }))}
              />
            </Field>

            <Field label="Devis lié (optionnel)">
              <Select
                value={docForm.quoteId}
                onChange={(e) => setDocForm((p) => ({ ...p, quoteId: e.target.value }))}
              >
                <option value="">Aucun devis</option>
                {quotes.map((qt) => (
                  <option key={qt.id} value={String(qt.id)}>
                    {qt.quoteCode} — {qt.recipientName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Facture liée (optionnel)">
              <Select
                value={docForm.invoiceId}
                onChange={(e) => setDocForm((p) => ({ ...p, invoiceId: e.target.value }))}
              >
                <option value="">Aucune facture</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={String(inv.id)}>
                    {inv.invoiceCode} — {inv.recipientName}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="sm:col-span-2">
              <Field label="Tags (séparés par des virgules)">
                <div className="relative">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={docForm.tagsInput}
                    onChange={(e) => setDocForm((p) => ({ ...p, tagsInput: e.target.value }))}
                    placeholder="Ex: signé, annuel, SEO, urgent"
                    className="pl-9"
                  />
                </div>
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field label="Description / Notes">
                <Textarea
                  rows={2}
                  value={docForm.description}
                  onChange={(e) => setDocForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Contexte, clauses clés ou remarques internes..."
                />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docForm.isStarred}
                  onChange={(e) => setDocForm((p) => ({ ...p, isStarred: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Marquer ce document comme favori
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button variant="outline" type="button" onClick={() => setDocModalOpen(false)} disabled={savingDoc}>
              Annuler
            </Button>
            <Button type="submit" loading={savingDoc}>
              {editingDoc ? 'Enregistrer' : 'Importer et sauvegarder'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Folder Modal */}
      <Modal
        open={folderModalOpen}
        onClose={() => !savingFolder && setFolderModalOpen(false)}
        title={editingFolder ? 'Modifier le dossier' : 'Nouveau dossier'}
        description="Regroupez vos documents par client, service ou année."
        size="sm"
      >
        <form onSubmit={handleSaveFolder} className="space-y-4">
          <Field label="Nom du dossier" required>
            <Input
              value={folderForm.name}
              onChange={(e) => setFolderForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex: Contrats 2026 ou Atlas Media"
              required
            />
          </Field>

          <Field label="Catégorie par défaut">
            <Select
              value={folderForm.category}
              onChange={(e) =>
                setFolderForm((p) => ({ ...p, category: e.target.value as FolderCategory }))
              }
            >
              <option value="general">Général</option>
              <option value="contracts">Contrats</option>
              <option value="quotes">Devis</option>
              <option value="invoices">Factures</option>
              <option value="clients">Fichiers clients</option>
            </Select>
          </Field>

          <Field label="Client associé (optionnel)">
            <Select
              value={folderForm.clientId}
              onChange={(e) => setFolderForm((p) => ({ ...p, clientId: e.target.value }))}
            >
              <option value="">Aucun client spécifique</option>
              {clients.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.companyName}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Couleur du dossier">
            <div className="flex flex-wrap items-center gap-2">
              {FOLDER_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setFolderForm((p) => ({ ...p, color: hex }))}
                  className={cn(
                    'h-7 w-7 rounded-lg transition-transform cursor-pointer',
                    folderForm.color === hex && 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110',
                  )}
                  style={{ backgroundColor: hex }}
                  aria-label={`Couleur ${hex}`}
                />
              ))}
            </div>
          </Field>

          <Field label="Description">
            <Textarea
              rows={2}
              value={folderForm.description}
              onChange={(e) => setFolderForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Brève description du contenu..."
            />
          </Field>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="outline" type="button" onClick={() => setFolderModalOpen(false)} disabled={savingFolder}>
              Annuler
            </Button>
            <Button type="submit" loading={savingFolder}>
              {editingFolder ? 'Enregistrer' : 'Créer le dossier'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={closePreview}
        title={previewDoc?.title ?? 'Aperçu'}
        description={previewDoc ? `${previewDoc.documentCode} · ${previewDoc.fileName} (${formatBytes(previewDoc.sizeBytes)})` : undefined}
        size="xl"
      >
        {previewDoc && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden dark:border-slate-800 dark:bg-slate-950">
              {previewLoading ? (
                <div className="flex h-[380px] flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                  <p className="text-sm">Chargement de l’aperçu sécurisé...</p>
                </div>
              ) : isPreviewable(previewDoc.fileExtension) === 'image' && previewUrl ? (
                <div className="flex max-h-[60vh] items-center justify-center p-4">
                  <img
                    src={previewUrl}
                    alt={previewDoc.title}
                    className="max-h-[56vh] w-auto rounded-lg object-contain"
                  />
                </div>
              ) : isPreviewable(previewDoc.fileExtension) === 'pdf' && previewUrl ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.title}
                  className="h-[62vh] w-full bg-white"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                  <div className={cn('flex h-14 w-14 items-center justify-center rounded-2xl', getFileVisual(previewDoc.fileExtension).boxClass)}>
                    <FileIcon className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                      Aperçu direct non pris en charge pour les fichiers .{previewDoc.fileExtension.toUpperCase()}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Téléchargez le fichier pour l’ouvrir avec votre logiciel habituel.
                    </p>
                  </div>
                  <Button onClick={() => handleDownload(previewDoc)}>
                    <Download className="h-4 w-4" />
                    Télécharger ({formatBytes(previewDoc.sizeBytes)})
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <p className="text-slate-400">Catégorie</p>
                <p className="mt-0.5 font-medium text-[#101828] dark:text-white">
                  {CATEGORY_META[previewDoc.category]?.labelSingular ?? previewDoc.category}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <p className="text-slate-400">Client</p>
                <p className="mt-0.5 font-medium text-[#101828] dark:text-white truncate">
                  {previewDoc.clientName || '—'}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <p className="text-slate-400">Dossier</p>
                <p className="mt-0.5 font-medium text-[#101828] dark:text-white truncate">
                  {previewDoc.folderName || 'Racine'}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <p className="text-slate-400">Ajouté le</p>
                <p className="mt-0.5 font-medium text-[#101828] dark:text-white tabular-nums">
                  {formatDisplayDate(previewDoc.createdAt, dateFormat, language)}
                </p>
              </div>
            </div>

            {previewDoc.description && (
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {previewDoc.description}
              </p>
            )}

            {(previewDoc.tags ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Tag className="h-3.5 w-3.5" />
                {previewDoc.tags.map((t) => (
                  <span key={t} className="font-mono">
                    #{t}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                {previewDoc.quoteId && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      closePreview();
                      setActiveRoute('quotes');
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Voir devis {previewDoc.quoteCode}
                  </Button>
                )}
                {previewDoc.invoiceId && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      closePreview();
                      setActiveRoute('invoices');
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Voir facture {previewDoc.invoiceCode}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const d = previewDoc;
                    closePreview();
                    openEditDocModal(d);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleDownload(previewDoc)}
                  loading={downloadingId === previewDoc.id}
                >
                  <Download className="h-3.5 w-3.5" />
                  Télécharger
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Document Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingDoc)}
        onClose={() => !deleteLoading && setDeletingDoc(null)}
        onConfirm={handleConfirmDeleteDoc}
        loading={deleteLoading}
        title="Supprimer le document"
        message={`Voulez-vous supprimer définitivement "${deletingDoc?.title ?? ''}" (${deletingDoc?.fileName ?? ''}) de la base de données ? Cette action est irréversible.`}
      />

      {/* Delete Folder Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingFolder)}
        onClose={() => !deleteLoading && setDeletingFolder(null)}
        onConfirm={handleConfirmDeleteFolder}
        loading={deleteLoading}
        title="Supprimer le dossier"
        message={`Voulez-vous supprimer le dossier "${deletingFolder?.name ?? ''}" ? Les fichiers contenus à l’intérieur seront conservés dans "Tous les fichiers".`}
      />
    </div>
  );
}
