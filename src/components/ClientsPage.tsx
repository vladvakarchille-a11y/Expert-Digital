import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Briefcase,
  Search,
  Eye,
  Pencil,
  Trash2,
  ArrowLeft,
  Plus,
  RotateCcw,
  Save,
  ArrowUpDown,
  X,
  Mail,
  Phone,
  MapPin,
  CreditCard,
  FolderKanban,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency, formatDisplayDate, todayISO } from '../lib/utils.ts';
import type { Client, ClientDetailResponse, Employee, ServicePackage } from '../types/models.ts';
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
  StatusText,
  Textarea,
} from './ui/primitives.tsx';

const clientSchema = z.object({
  companyName: z.string().trim().min(2, 'Nom de l’entreprise ou du client requis.'),
  contactPerson: z.string().trim().min(2, 'Nom du contact principal requis.'),
  email: z.string().trim().email('Adresse e-mail invalide.'),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.'),
  whatsapp: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  clientType: z.enum(['Individual', 'Company']),
  industry: z.string().optional(),
  registrationDate: z.string().min(4, 'Date d’inscription requise.'),
  packageId: z.string().optional(),
  contractStartDate: z.string().optional(),
  contractEndDate: z.string().optional(),
  contractAmount: z.string().optional(),
  paymentStatus: z.enum(['Paid', 'Pending', 'Partially Paid']),
  status: z.enum(['Active', 'Inactive', 'Prospect']),
  notes: z.string().optional(),
});

type ClientFormValues = z.infer<typeof clientSchema>;

const EMPTY_CLIENT: ClientFormValues = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  whatsapp: '',
  address: '',
  city: '',
  country: 'Maroc',
  clientType: 'Company',
  industry: '',
  registrationDate: todayISO(),
  packageId: '',
  contractStartDate: todayISO(),
  contractEndDate: '',
  contractAmount: '',
  paymentStatus: 'Pending',
  status: 'Active',
  notes: '',
};

export function ClientsPage() {
  const {
    currency,
    dateFormat,
    language,
    triggerRefresh,
    selectedClientId,
    setSelectedClientId,
    quickCreateMode,
    setQuickCreateMode,
  } = useApp();

  const [clients, setClients] = useState<Client[]>([]);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState<Client | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Detail view state
  const [detail, setDetail] = useState<ClientDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentDate: todayISO(),
    method: 'Virement bancaire',
    status: 'Paid',
    reference: '',
    notes: '',
  });
  const [prjModalOpen, setPrjModalOpen] = useState(false);
  const [prjForm, setPrjForm] = useState({
    title: '',
    description: '',
    packageId: '',
    employeeId: '',
    status: 'Active',
    budget: '',
    startDate: todayISO(),
    deadline: '',
  });

  // Table filters
  const [search, setSearch] = useState('');
  const [filterPack, setFilterPack] = useState('all');
  const [filterPay, setFilterPay] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortField, setSortField] = useState<'registrationDate' | 'companyName' | 'contractAmount'>('registrationDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const formRef = useRef<HTMLDivElement>(null);
  const companyRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
    defaultValues: EMPTY_CLIENT,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [cRes, pRes, eRes] = await Promise.all([
        authFetch('/api/clients'),
        authFetch('/api/packages'),
        authFetch('/api/employees'),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setClients(d.clients ?? []);
      }
      if (pRes.ok) {
        const d = await pRes.json();
        setPackages(d.packages ?? []);
      }
      if (eRes.ok) {
        const d = await eRes.json();
        setEmployees(d.employees ?? []);
      }
    } catch {
      toast.error('Impossible de charger les données clients.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (quickCreateMode === 'client') {
      setSelectedClientId(null);
      setTimeout(() => companyRef.current?.focus(), 60);
      setQuickCreateMode(null);
    }
  }, [quickCreateMode, setQuickCreateMode, setSelectedClientId]);

  const loadDetail = async (id: number) => {
    setDetailLoading(true);
    try {
      const res = await authFetch(`/api/clients/${id}`);
      if (!res.ok) throw new Error('Client introuvable.');
      const data: ClientDetailResponse = await res.json();
      setDetail(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
      setSelectedClientId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (selectedClientId) {
      loadDetail(selectedClientId);
    } else {
      setDetail(null);
    }
  }, [selectedClientId]);

  const handleReset = () => {
    setEditing(null);
    reset(EMPTY_CLIENT);
  };

  const startEdit = (client: Client) => {
    setSelectedClientId(null);
    setEditing(client);
    reset({
      companyName: client.companyName,
      contactPerson: client.contactPerson,
      email: client.email,
      phone: client.phone,
      whatsapp: client.whatsapp ?? '',
      address: client.address ?? '',
      city: client.city ?? '',
      country: client.country ?? 'Maroc',
      clientType: client.clientType,
      industry: client.industry ?? '',
      registrationDate: client.registrationDate,
      packageId: client.packageId ? String(client.packageId) : '',
      contractStartDate: client.contractStartDate ?? '',
      contractEndDate: client.contractEndDate ?? '',
      contractAmount: client.contractAmount ? String(Number(client.contractAmount)) : '',
      paymentStatus: client.paymentStatus,
      status: client.status,
      notes: client.notes ?? '',
    });
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const onSubmit = async (values: ClientFormValues) => {
    try {
      const payload = {
        ...values,
        packageId: values.packageId ? Number(values.packageId) : null,
        contractAmount: values.contractAmount ? Number(values.contractAmount) : 0,
      };
      const url = editing ? `/api/clients/${editing.id}` : '/api/clients';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');

      toast.success(editing ? 'Client mis à jour.' : 'Client enregistré avec succès.');
      handleReset();
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      const res = await authFetch(`/api/clients/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Client supprimé.');
      if (selectedClientId === deleting.id) setSelectedClientId(null);
      if (editing?.id === deleting.id) handleReset();
      setDeleting(null);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !payForm.amount || Number(payForm.amount) <= 0) {
      toast.error('Veuillez saisir un montant valide.');
      return;
    }
    try {
      const res = await authFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          clientId: detail.client.id,
          amount: Number(payForm.amount),
          paymentDate: payForm.paymentDate,
          method: payForm.method,
          status: payForm.status,
          reference: payForm.reference || null,
          notes: payForm.notes || null,
        }),
      });
      if (!res.ok) throw new Error('Erreur lors de l’ajout du paiement.');
      toast.success('Paiement enregistré.');
      setPayModalOpen(false);
      await loadDetail(detail.client.id);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !prjForm.title.trim()) {
      toast.error('Veuillez saisir le titre du projet.');
      return;
    }
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          clientId: detail.client.id,
          title: prjForm.title,
          description: prjForm.description || null,
          packageId: prjForm.packageId ? Number(prjForm.packageId) : detail.client.packageId,
          employeeId: prjForm.employeeId ? Number(prjForm.employeeId) : null,
          status: prjForm.status,
          budget: prjForm.budget ? Number(prjForm.budget) : 0,
          startDate: prjForm.startDate,
          deadline: prjForm.deadline || null,
        }),
      });
      if (!res.ok) throw new Error('Erreur lors de la création du projet.');
      toast.success('Projet ajouté au client.');
      setPrjModalOpen(false);
      await loadDetail(detail.client.id);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const nextCodePreview = useMemo(() => {
    const max = clients.reduce((m, c) => {
      const match = c.clientCode.match(/(\d+)$/);
      return match ? Math.max(m, Number(match[1])) : m;
    }, 0);
    return `ED-CLT-${String(max + 1).padStart(4, '0')}`;
  }, [clients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients
      .filter((c) => {
        if (filterPack !== 'all' && String(c.packageId ?? '') !== filterPack) return false;
        if (filterPay !== 'all' && c.paymentStatus !== filterPay) return false;
        if (filterStatus !== 'all' && c.status !== filterStatus) return false;
        if (q) {
          const hay = `${c.clientCode} ${c.companyName} ${c.contactPerson} ${c.email}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'companyName') cmp = a.companyName.localeCompare(b.companyName);
        else if (sortField === 'contractAmount') cmp = Number(a.contractAmount || 0) - Number(b.contractAmount || 0);
        else cmp = (a.registrationDate || '').localeCompare(b.registrationDate || '');
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [clients, search, filterPack, filterPay, filterStatus, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (field: 'registrationDate' | 'companyName' | 'contractAmount') => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  // ============================================================================
  // CLIENT DETAIL PROFILE VIEW
  // ============================================================================
  if (selectedClientId) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" size="sm" onClick={() => setSelectedClientId(null)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour aux clients
          </Button>
          {detail && (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => startEdit(detail.client)}>
                <Pencil className="h-3.5 w-3.5" />
                Modifier la fiche
              </Button>
              <Button size="sm" variant="danger" onClick={() => setDeleting(detail.client)}>
                <Trash2 className="h-3.5 w-3.5" />
                Supprimer
              </Button>
            </div>
          )}
        </div>

        {detailLoading || !detail ? (
          <div className="space-y-4">
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ) : (
          <>
            <Card className="p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-mono text-xs text-slate-400">
                    {detail.client.clientCode} · {detail.client.clientType === 'Company' ? 'Entreprise' : 'Particulier'}
                    {detail.client.industry ? ` · ${detail.client.industry}` : ''}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#101828] dark:text-white">
                    {detail.client.companyName}
                  </h2>
                  <p className="text-sm text-slate-500">Contact : {detail.client.contactPerson}</p>
                </div>
                <div className="flex items-center gap-4">
                  <StatusText status={detail.client.status} />
                  <StatusText status={detail.client.paymentStatus} />
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 border-t border-slate-100 pt-5 dark:border-slate-800 text-sm">
                <div className="flex items-start gap-2.5">
                  <Mail className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
                  <div>
                    <p className="text-xs text-slate-400">E-mail</p>
                    <p className="font-medium text-[#101828] dark:text-white break-all">{detail.client.email}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Phone className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
                  <div>
                    <p className="text-xs text-slate-400">Téléphone / WhatsApp</p>
                    <p className="font-medium tabular-nums text-[#101828] dark:text-white">{detail.client.phone}</p>
                    {detail.client.whatsapp && (
                      <p className="text-xs tabular-nums text-slate-500">WA: {detail.client.whatsapp}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
                  <div>
                    <p className="text-xs text-slate-400">Localisation</p>
                    <p className="font-medium text-[#101828] dark:text-white">
                      {[detail.client.city, detail.client.country].filter(Boolean).join(', ') || '—'}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Montant du contrat</p>
                  <p className="font-mono text-lg font-bold tabular-nums text-[#101828] dark:text-white">
                    {formatCurrency(detail.client.contractAmount, currency)}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {detail.client.contractStartDate
                      ? `${formatDisplayDate(detail.client.contractStartDate, dateFormat, language)} → ${
                          detail.client.contractEndDate
                            ? formatDisplayDate(detail.client.contractEndDate, dateFormat, language)
                            : 'En cours'
                        }`
                      : 'Dates non définies'}
                  </p>
                </div>
              </div>

              {detail.servicePackage && (
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <p className="text-xs text-slate-400">Pack souscrit</p>
                  <p className="mt-0.5 font-medium text-[#101828] dark:text-white">
                    {detail.servicePackage.code} — {detail.servicePackage.title}
                  </p>
                </div>
              )}

              {detail.client.notes && (
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <p className="text-xs text-slate-400 mb-1">Notes internes</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{detail.client.notes}</p>
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Payments history */}
              <Card className="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-slate-400" />
                    <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                      Historique des paiements
                    </h3>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPayForm({
                        amount: '',
                        paymentDate: todayISO(),
                        method: 'Virement bancaire',
                        status: 'Paid',
                        reference: '',
                        notes: '',
                      });
                      setPayModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter
                  </Button>
                </div>

                {detail.payments.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Aucun paiement enregistré pour ce client.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detail.payments.map((pay) => (
                      <div key={pay.id} className="flex items-center justify-between py-3 text-sm">
                        <div>
                          <p className="font-mono text-xs text-slate-500">
                            {pay.paymentCode} · {formatDisplayDate(pay.paymentDate, dateFormat, language)}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{pay.method}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-semibold tabular-nums text-[#101828] dark:text-white">
                            {formatCurrency(pay.amount, currency)}
                          </p>
                          <StatusText status={pay.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Associated projects */}
              <Card className="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="h-4 w-4 text-slate-400" />
                    <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                      Projets associés
                    </h3>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPrjForm({
                        title: '',
                        description: '',
                        packageId: detail.client.packageId ? String(detail.client.packageId) : '',
                        employeeId: '',
                        status: 'Active',
                        budget: '',
                        startDate: todayISO(),
                        deadline: '',
                      });
                      setPrjModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter
                  </Button>
                </div>

                {detail.projects.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Aucun projet associé à ce client.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detail.projects.map((prj) => (
                      <div key={prj.id} className="flex items-center justify-between py-3 text-sm">
                        <div>
                          <p className="font-medium text-[#101828] dark:text-white">{prj.title}</p>
                          <p className="text-xs text-slate-500">
                            {prj.projectCode} · {prj.employeeName || 'Non assigné'}
                          </p>
                        </div>
                        <StatusText status={prj.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </>
        )}

        {/* Payment Modal */}
        <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title="Enregistrer un paiement" size="sm">
          <form onSubmit={handleAddPayment} className="space-y-4">
            <Field label={`Montant (${currency})`} required>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={payForm.amount}
                onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
                required
              />
            </Field>
            <Field label="Date de paiement" required>
              <Input
                type="date"
                value={payForm.paymentDate}
                onChange={(e) => setPayForm((f) => ({ ...f, paymentDate: e.target.value }))}
                required
              />
            </Field>
            <Field label="Méthode">
              <Select value={payForm.method} onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))}>
                <option value="Virement bancaire">Virement bancaire</option>
                <option value="Carte bancaire">Carte bancaire</option>
                <option value="Chèque">Chèque</option>
                <option value="Espèces">Espèces</option>
              </Select>
            </Field>
            <Field label="Statut">
              <Select value={payForm.status} onChange={(e) => setPayForm((f) => ({ ...f, status: e.target.value }))}>
                <option value="Paid">Payé</option>
                <option value="Pending">En attente</option>
                <option value="Partially Paid">Partiellement payé</option>
              </Select>
            </Field>
            <Field label="Référence">
              <Input
                value={payForm.reference}
                onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))}
                placeholder="Ex. VIR-2026-0042"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayModalOpen(false)}>
                Annuler
              </Button>
              <Button type="submit">Enregistrer</Button>
            </div>
          </form>
        </Modal>

        {/* Project Modal */}
        <Modal open={prjModalOpen} onClose={() => setPrjModalOpen(false)} title="Associer un projet" size="md">
          <form onSubmit={handleAddProject} className="space-y-4">
            <Field label="Titre du projet" required>
              <Input
                value={prjForm.title}
                onChange={(e) => setPrjForm((f) => ({ ...f, title: e.target.value }))}
                required
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Pack">
                <Select value={prjForm.packageId} onChange={(e) => setPrjForm((f) => ({ ...f, packageId: e.target.value }))}>
                  <option value="">Aucun</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Responsable">
                <Select value={prjForm.employeeId} onChange={(e) => setPrjForm((f) => ({ ...f, employeeId: e.target.value }))}>
                  <option value="">Non assigné</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.firstName} {e.lastName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Statut">
                <Select value={prjForm.status} onChange={(e) => setPrjForm((f) => ({ ...f, status: e.target.value }))}>
                  <option value="Active">Actif</option>
                  <option value="Pending">En attente</option>
                  <option value="Completed">Terminé</option>
                  <option value="Cancelled">Annulé</option>
                </Select>
              </Field>
              <Field label={`Budget (${currency})`}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={prjForm.budget}
                  onChange={(e) => setPrjForm((f) => ({ ...f, budget: e.target.value }))}
                />
              </Field>
              <Field label="Date de début" required>
                <Input
                  type="date"
                  value={prjForm.startDate}
                  onChange={(e) => setPrjForm((f) => ({ ...f, startDate: e.target.value }))}
                  required
                />
              </Field>
              <Field label="Échéance">
                <Input
                  type="date"
                  value={prjForm.deadline}
                  onChange={(e) => setPrjForm((f) => ({ ...f, deadline: e.target.value }))}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPrjModalOpen(false)}>
                Annuler
              </Button>
              <Button type="submit">Créer le projet</Button>
            </div>
          </form>
        </Modal>

        <ConfirmDialog
          open={Boolean(deleting)}
          onClose={() => setDeleting(null)}
          onConfirm={confirmDelete}
          loading={deleteBusy}
          title="Supprimer ce client"
          message={
            deleting
              ? `Supprimer définitivement ${deleting.companyName} ainsi que ses projets et paiements associés ?`
              : ''
          }
        />
      </div>
    );
  }

  const companyReg = register('companyName');

  // ============================================================================
  // CLIENTS FORM + TABLE VIEW
  // ============================================================================
  return (
    <div className="space-y-6" ref={formRef}>
      <Card className="p-6">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#101828] dark:text-white">
              {editing ? `Modifier : ${editing.companyName}` : 'Enregistrer un client'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identifiant client · <span className="font-mono">{editing ? editing.clientCode : nextCodePreview}</span>
            </p>
          </div>
          {editing && (
            <Button size="sm" variant="outline" onClick={handleReset}>
              <X className="h-3.5 w-3.5" />
              Annuler l’édition
            </Button>
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Entreprise / Nom complet" required error={errors.companyName?.message}>
              <Input
                {...companyReg}
                ref={(el) => {
                  companyReg.ref(el);
                  companyRef.current = el;
                }}
                placeholder="Ex. Atlas Mobility SARL"
              />
            </Field>
            <Field label="Personne de contact" required error={errors.contactPerson?.message}>
              <Input {...register('contactPerson')} placeholder="Nom du décisionnaire" />
            </Field>
            <Field label="Adresse e-mail" required error={errors.email?.message}>
              <Input type="email" {...register('email')} placeholder="contact@client.ma" />
            </Field>
            <Field label="Téléphone" required error={errors.phone?.message}>
              <Input {...register('phone')} placeholder="+212 5 22 00 00 00" />
            </Field>
            <Field label="WhatsApp">
              <Input {...register('whatsapp')} placeholder="+212 6 00 00 00 00" />
            </Field>
            <Field label="Type de client">
              <Select {...register('clientType')}>
                <option value="Company">Entreprise</option>
                <option value="Individual">Particulier</option>
              </Select>
            </Field>
            <Field label="Secteur d’activité">
              <Input {...register('industry')} placeholder="Immobilier, Retail, Santé..." />
            </Field>
            <Field label="Ville">
              <Input {...register('city')} placeholder="Casablanca, Rabat..." />
            </Field>
            <Field label="Pays">
              <Input {...register('country')} placeholder="Maroc" />
            </Field>
            <Field label="Adresse">
              <Input {...register('address')} placeholder="Rue, immeuble..." />
            </Field>
            <Field label="Date d’inscription" required error={errors.registrationDate?.message}>
              <Input type="date" {...register('registrationDate')} />
            </Field>
            <Field label="Pack de service choisi">
              <Select {...register('packageId')}>
                <option value="">Aucun pack sélectionné</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Début du contrat">
              <Input type="date" {...register('contractStartDate')} />
            </Field>
            <Field label="Fin du contrat">
              <Input type="date" {...register('contractEndDate')} />
            </Field>
            <Field label={`Montant du contrat (${currency})`}>
              <Input type="number" min="0" step="0.01" {...register('contractAmount')} placeholder="0.00" />
            </Field>
            <Field label="Statut de paiement">
              <Select {...register('paymentStatus')}>
                <option value="Pending">En attente</option>
                <option value="Partially Paid">Partiellement payé</option>
                <option value="Paid">Payé</option>
              </Select>
            </Field>
            <Field label="Statut client">
              <Select {...register('status')}>
                <option value="Active">Actif</option>
                <option value="Prospect">Prospect</option>
                <option value="Inactive">Inactif</option>
              </Select>
            </Field>
          </div>

          <Field label="Notes complémentaires">
            <Textarea rows={2} {...register('notes')} placeholder="Besoins spécifiques, objectifs, historique..." />
          </Field>

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Réinitialiser
            </Button>
            <Button type="submit" loading={isSubmitting}>
              <Save className="h-3.5 w-3.5" />
              {editing ? 'Mettre à jour' : 'Enregistrer le client'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Clients Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
              Portefeuille Clients
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {filtered.length} client{filtered.length > 1 ? 's' : ''} au total
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Nom, contact, e-mail..."
                className="h-9 w-48 pl-8 text-xs"
              />
            </div>
            <Select
              value={filterPack}
              onChange={(e) => {
                setFilterPack(e.target.value);
                setPage(1);
              }}
              className="h-9 w-44 text-xs"
            >
              <option value="all">Tous les packs</option>
              {packages.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.code} — {p.title}
                </option>
              ))}
            </Select>
            <Select
              value={filterPay}
              onChange={(e) => {
                setFilterPay(e.target.value);
                setPage(1);
              }}
              className="h-9 w-36 text-xs"
            >
              <option value="all">Tous paiements</option>
              <option value="Paid">Payé</option>
              <option value="Partially Paid">Partiel</option>
              <option value="Pending">En attente</option>
            </Select>
            <Select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 w-32 text-xs"
            >
              <option value="all">Tous statuts</option>
              <option value="Active">Actif</option>
              <option value="Prospect">Prospect</option>
              <option value="Inactive">Inactif</option>
            </Select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Briefcase}
              title={
                clients.length === 0
                  ? language === 'en'
                    ? 'No clients registered yet'
                    : 'Aucun client enregistré pour le moment'
                  : 'Aucun résultat correspondant'
              }
              description={
                clients.length === 0
                  ? language === 'en'
                    ? 'No clients registered yet. Add your first client to get started.'
                    : 'Ajoutez votre premier client via le formulaire ci-dessus pour démarrer le suivi.'
                  : 'Essayez de modifier vos filtres.'
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort('companyName')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Client / Entreprise <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Téléphone</th>
                    <th className="px-4 py-3">Pack</th>
                    <th className="px-4 py-3 text-right">
                      <button type="button" onClick={() => toggleSort('contractAmount')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Contrat <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Paiement</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort('registrationDate')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Inscription <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginated.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {c.clientCode}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#101828] dark:text-white whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedClientId(c.id)}
                          className="hover:text-blue-600 cursor-pointer text-left"
                        >
                          {c.companyName}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c.contactPerson}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{c.email}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">{c.phone}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c.packageCode || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#101828] dark:text-white whitespace-nowrap">
                        {formatCurrency(c.contractAmount, currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={c.paymentStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={c.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(c.registrationDate, dateFormat, language)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedClientId(c.id)}
                            title="Voir le profil"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(c)}
                            title="Modifier"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(c)}
                            title="Supprimer"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 cursor-pointer"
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
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
                <span className="tabular-nums">
                  Page {page} sur {totalPages}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Précédent
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    Suivant
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={deleteBusy}
        title="Supprimer ce client"
        message={
          deleting
            ? `Supprimer définitivement ${deleting.companyName} (${deleting.clientCode}) et ses projets/paiements liés ?`
            : ''
        }
      />
    </div>
  );
}
