import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Users,
  Search,
  Eye,
  Pencil,
  Trash2,
  Upload,
  RotateCcw,
  Save,
  ArrowUpDown,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency, formatDisplayDate, getInitials, safeImageUrl, todayISO } from '../lib/utils.ts';
import type { Employee } from '../types/models.ts';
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

const formSchema = z.object({
  firstName: z.string().trim().min(2, 'Le prénom est requis (min. 2 caractères).'),
  lastName: z.string().trim().min(2, 'Le nom est requis (min. 2 caractères).'),
  email: z.string().trim().email('Adresse e-mail invalide.'),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.'),
  address: z.string().optional(),
  gender: z.string().optional(),
  dateOfBirth: z.string().optional(),
  position: z.string().trim().min(2, 'Le poste / fonction est requis.'),
  department: z.string().trim().min(2, 'Le département est requis.'),
  employmentType: z.enum(['Full-time', 'Part-time', 'Freelance', 'Internship']),
  hiringDate: z.string().min(4, 'La date d’embauche est requise.'),
  monthlySalary: z.string().optional(),
  status: z.enum(['Active', 'Inactive', 'On Leave']),
  skills: z.string().optional(),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

const DEPARTMENTS = [
  'Social Media',
  'Développement Web',
  'SEO',
  'SEA / Acquisition',
  'Design & Création',
  'Direction & Gestion',
  'Commercial',
];

const EMPTY_VALUES: FormValues = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  gender: '',
  dateOfBirth: '',
  position: '',
  department: 'Social Media',
  employmentType: 'Full-time',
  hiringDate: todayISO(),
  monthlySalary: '',
  status: 'Active',
  skills: '',
  notes: '',
};

export function EmployeesPage() {
  const { currency, dateFormat, language, triggerRefresh, quickCreateMode, setQuickCreateMode } = useApp();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [filterDept, setFilterDept] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortField, setSortField] = useState<'name' | 'hiringDate' | 'department'>('hiringDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const formTopRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_VALUES,
  });

  const loadEmployees = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/employees');
      if (!res.ok) throw new Error('Erreur lors du chargement du personnel.');
      const data = await res.json();
      setEmployees(data.employees ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEmployees();
  }, []);

  useEffect(() => {
    if (quickCreateMode === 'employee') {
      firstInputRef.current?.focus();
      setQuickCreateMode(null);
    }
  }, [quickCreateMode, setQuickCreateMode]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Format accepté : PNG, JPEG ou WebP uniquement.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('L’image ne doit pas dépasser 2 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleResetForm = () => {
    setEditing(null);
    setPhotoPreview(null);
    reset(EMPTY_VALUES);
  };

  const startEdit = (emp: Employee) => {
    setEditing(emp);
    setPhotoPreview(emp.photoUrl);
    reset({
      firstName: emp.firstName,
      lastName: emp.lastName,
      email: emp.email,
      phone: emp.phone,
      address: emp.address ?? '',
      gender: emp.gender ?? '',
      dateOfBirth: emp.dateOfBirth ?? '',
      position: emp.position,
      department: emp.department,
      employmentType: emp.employmentType,
      hiringDate: emp.hiringDate,
      monthlySalary: emp.monthlySalary ? String(Number(emp.monthlySalary)) : '',
      status: emp.status,
      skills: emp.skills ?? '',
      notes: emp.notes ?? '',
    });
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const onSubmit = async (values: FormValues) => {
    try {
      const payload = {
        ...values,
        photoUrl: photoPreview || null,
        monthlySalary: values.monthlySalary ? Number(values.monthlySalary) : null,
      };
      const url = editing ? `/api/employees/${editing.id}` : '/api/employees';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');

      toast.success(
        editing
          ? 'Fiche employé mise à jour avec succès.'
          : 'Collaborateur enregistré avec succès.',
      );
      handleResetForm();
      await loadEmployees();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      const res = await authFetch(`/api/employees/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Suppression impossible.');
      }
      toast.success('Collaborateur supprimé.');
      if (editing?.id === deleting.id) handleResetForm();
      setDeleting(null);
      await loadEmployees();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const nextCodePreview = useMemo(() => {
    const max = employees.reduce((m, e) => {
      const match = e.employeeCode.match(/(\d+)$/);
      return match ? Math.max(m, Number(match[1])) : m;
    }, 0);
    return `ED-EMP-${String(max + 1).padStart(4, '0')}`;
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => {
        if (filterDept !== 'all' && e.department !== filterDept) return false;
        if (filterStatus !== 'all' && e.status !== filterStatus) return false;
        if (q) {
          const hay = `${e.employeeCode} ${e.firstName} ${e.lastName} ${e.email} ${e.position} ${e.department}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') {
          cmp = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
        } else if (sortField === 'department') {
          cmp = a.department.localeCompare(b.department);
        } else {
          cmp = (a.hiringDate || '').localeCompare(b.hiringDate || '');
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [employees, search, filterDept, filterStatus, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (field: 'name' | 'hiringDate' | 'department') => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const firstNameReg = register('firstName');

  return (
    <div className="space-y-6" ref={formTopRef}>
      {/* Registration / Edit Form */}
      <Card className="p-6">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#101828] dark:text-white">
              {editing
                ? `Modifier : ${editing.firstName} ${editing.lastName}`
                : 'Enregistrer un collaborateur'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Matricule attribué automatiquement · <span className="font-mono">{editing ? editing.employeeCode : nextCodePreview}</span>
            </p>
          </div>
          {editing && (
            <Button size="sm" variant="outline" onClick={handleResetForm}>
              <X className="h-3.5 w-3.5" />
              Annuler l’édition
            </Button>
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {/* Photo upload row */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800">
              {safeImageUrl(photoPreview) ? (
                <img
                  src={safeImageUrl(photoPreview)!}
                  alt="Aperçu profil"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>IMG</span>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#101828] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" />
                  Importer une photo
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoUpload} />
                </label>
                {photoPreview && (
                  <button
                    type="button"
                    onClick={() => setPhotoPreview(null)}
                    className="text-xs text-red-600 hover:underline cursor-pointer"
                  >
                    Retirer
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">PNG, JPEG ou WebP (max 2 Mo)</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Prénom" required error={errors.firstName?.message}>
              <Input
                {...firstNameReg}
                ref={(el) => {
                  firstNameReg.ref(el);
                  firstInputRef.current = el;
                }}
                placeholder="Ex. Salma"
              />
            </Field>
            <Field label="Nom" required error={errors.lastName?.message}>
              <Input {...register('lastName')} placeholder="Ex. Benali" />
            </Field>
            <Field label="Adresse e-mail" required error={errors.email?.message}>
              <Input type="email" {...register('email')} placeholder="prenom@expertdigital.ma" />
            </Field>
            <Field label="Téléphone" required error={errors.phone?.message}>
              <Input {...register('phone')} placeholder="+212 6 00 00 00 00" />
            </Field>
            <Field label="Poste / Fonction" required error={errors.position?.message}>
              <Input {...register('position')} placeholder="Ex. Traffic Manager SEA" />
            </Field>
            <Field label="Département" required error={errors.department?.message}>
              <Select {...register('department')}>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Type de contrat" required>
              <Select {...register('employmentType')}>
                <option value="Full-time">Temps plein (CDI/CDD)</option>
                <option value="Part-time">Temps partiel</option>
                <option value="Freelance">Freelance</option>
                <option value="Internship">Stage</option>
              </Select>
            </Field>
            <Field label="Date d’embauche" required error={errors.hiringDate?.message}>
              <Input type="date" {...register('hiringDate')} />
            </Field>
            <Field label={`Salaire mensuel (${currency})`}>
              <Input type="number" min="0" step="0.01" {...register('monthlySalary')} placeholder="0.00" />
            </Field>
            <Field label="Statut d’emploi">
              <Select {...register('status')}>
                <option value="Active">Actif</option>
                <option value="On Leave">En congé</option>
                <option value="Inactive">Inactif</option>
              </Select>
            </Field>
            <Field label="Genre">
              <Select {...register('gender')}>
                <option value="">Non précisé</option>
                <option value="Femme">Femme</option>
                <option value="Homme">Homme</option>
              </Select>
            </Field>
            <Field label="Date de naissance">
              <Input type="date" {...register('dateOfBirth')} />
            </Field>
            <Field label="Adresse">
              <Input {...register('address')} placeholder="Quartier, ville..." />
            </Field>
            <Field label="Compétences">
              <Input {...register('skills')} placeholder="Google Ads, Meta Ads, React, SEO..." />
            </Field>
          </div>

          <Field label="Notes internes">
            <Textarea rows={2} {...register('notes')} placeholder="Observations, certifications, disponibilité..." />
          </Field>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={handleResetForm}>
              <RotateCcw className="h-3.5 w-3.5" />
              Réinitialiser
            </Button>
            <Button type="submit" loading={isSubmitting}>
              <Save className="h-3.5 w-3.5" />
              {editing ? 'Mettre à jour' : 'Enregistrer l’employé'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Employees Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 md:flex-row md:items-center md:justify-between dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
              Personnels Expert Digital
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {filtered.length} collaborateur{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''}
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
                placeholder="Rechercher..."
                className="h-9 w-48 pl-8 text-xs"
              />
            </div>
            <Select
              value={filterDept}
              onChange={(e) => {
                setFilterDept(e.target.value);
                setPage(1);
              }}
              className="h-9 w-44 text-xs"
            >
              <option value="all">Tous départements</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
            <Select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 w-36 text-xs"
            >
              <option value="all">Tous statuts</option>
              <option value="Active">Actif</option>
              <option value="On Leave">En congé</option>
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
              icon={Users}
              title={
                employees.length === 0
                  ? language === 'en'
                    ? 'No employees registered yet'
                    : 'Aucun employé enregistré pour le moment'
                  : 'Aucun résultat correspondant'
              }
              description={
                employees.length === 0
                  ? language === 'en'
                    ? 'No employees registered yet. Start by adding your first employee.'
                    : 'Commencez par ajouter votre premier collaborateur à l’aide du formulaire ci-dessus.'
                  : 'Essayez de modifier vos filtres ou votre recherche.'
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[12px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Profil</th>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort('name')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Nom complet <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Poste</th>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort('department')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Département <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Téléphone</th>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleSort('hiringDate')} className="inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer">
                        Embauche <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginated.map((emp) => {
                    const photo = safeImageUrl(emp.photoUrl);
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {emp.employeeCode}
                        </td>
                        <td className="px-4 py-3">
                          {photo ? (
                            <img
                              src={photo}
                              alt={`${emp.firstName} ${emp.lastName}`}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#101828] text-[11px] font-semibold text-white dark:bg-blue-600">
                              {getInitials(`${emp.firstName} ${emp.lastName}`)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#101828] dark:text-white whitespace-nowrap">
                          {emp.firstName} {emp.lastName}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {emp.position}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {emp.department}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">{emp.email}</td>
                        <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {emp.phone}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDisplayDate(emp.hiringDate, dateFormat, language)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={emp.status} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewing(emp)}
                              title="Voir la fiche"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(emp)}
                              title="Modifier"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(emp)}
                              title="Supprimer"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 cursor-pointer"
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

      {/* Employee Details Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.firstName} ${viewing.lastName}` : ''}
        description={viewing ? `${viewing.employeeCode} · ${viewing.position}` : undefined}
        size="lg"
      >
        {viewing && (
          <div className="space-y-5 text-sm">
            <div className="flex items-center gap-4">
              {safeImageUrl(viewing.photoUrl) ? (
                <img
                  src={safeImageUrl(viewing.photoUrl)!}
                  alt={`${viewing.firstName} ${viewing.lastName}`}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-[#101828] text-lg font-bold text-white dark:bg-blue-600">
                  {getInitials(`${viewing.firstName} ${viewing.lastName}`)}
                </div>
              )}
              <div>
                <StatusText status={viewing.status} />
                <p className="mt-1 text-xs text-slate-500">
                  {viewing.department} · {viewing.employmentType}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-400">E-mail</p>
                <p className="font-medium text-[#101828] dark:text-white">{viewing.email}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Téléphone</p>
                <p className="font-medium tabular-nums text-[#101828] dark:text-white">{viewing.phone}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Date d’embauche</p>
                <p className="font-medium tabular-nums text-[#101828] dark:text-white">
                  {formatDisplayDate(viewing.hiringDate, dateFormat, language)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Salaire mensuel</p>
                <p className="font-mono font-medium tabular-nums text-[#101828] dark:text-white">
                  {viewing.monthlySalary ? formatCurrency(viewing.monthlySalary, currency) : 'Non renseigné'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Adresse</p>
                <p className="text-[#101828] dark:text-white">{viewing.address || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Compétences</p>
                <p className="text-[#101828] dark:text-white">{viewing.skills || '—'}</p>
              </div>
            </div>
            {viewing.notes && (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="text-xs text-slate-400 mb-1">Notes</p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{viewing.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={deleteBusy}
        title="Supprimer ce collaborateur"
        message={
          deleting
            ? `Êtes-vous sûr de vouloir supprimer définitivement ${deleting.firstName} ${deleting.lastName} (${deleting.employeeCode}) ?`
            : ''
        }
      />
    </div>
  );
}
