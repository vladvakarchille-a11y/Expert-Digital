import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Users,
  ShieldCheck,
  Briefcase,
  UserCheck,
  Search,
  Pencil,
  Trash2,
  Ban,
  CheckCircle2,
  Clock,
  Info,
  Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatDisplayDate, getInitials, safeImageUrl } from '../lib/utils.ts';
import { PERMISSION_MATRIX, ROLE_DEFINITIONS, USER_ROLES } from '../lib/permissions.ts';
import type { Employee, ManagedUser, UserRole, UserStatus } from '../types/models.ts';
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

interface UsersSummary {
  total: number;
  admins: number;
  managers: number;
  employees: number;
  active: number;
  suspended: number;
  pendingInvites: number;
}

interface UserFormState {
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  phone: string;
  jobTitle: string;
  employeeId: string;
  notes: string;
}

const emptyForm = (): UserFormState => ({
  email: '',
  fullName: '',
  role: 'employee',
  status: 'Active',
  phone: '',
  jobTitle: '',
  employeeId: '',
  notes: '',
});

export function UsersPage() {
  const { profile, settings, triggerRefresh, refreshToken } = useApp();
  const dateFormat = settings?.dateFormat || 'DD/MM/YYYY';
  const language = settings?.language || 'fr';

  const [activeTab, setActiveTab] = useState<'users' | 'roles'>('users');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [summary, setSummary] = useState<UsersSummary>({
    total: 0,
    admins: 0,
    managers: 0,
    employees: 0,
    active: 0,
    suspended: 0,
    pendingInvites: 0,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Suspended' | 'pending'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [deletingUser, setDeletingUser] = useState<ManagedUser | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [usersRes, empRes] = await Promise.all([
        authFetch('/api/users'),
        authFetch('/api/employees'),
      ]);
      if (!usersRes.ok) {
        const d = await usersRes.json().catch(() => ({}));
        throw new Error(d.error || 'Impossible de charger les utilisateurs.');
      }
      const usersData = await usersRes.json();
      setUsers(usersData.users ?? []);
      if (usersData.summary) setSummary(usersData.summary);
      if (empRes.ok) {
        const empData = await empRes.json();
        setEmployees(empData.employees ?? []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshToken]);

  const openCreateModal = () => {
    setEditingUser(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEditModal = (u: ManagedUser) => {
    setEditingUser(u);
    setForm({
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      status: u.status,
      phone: u.phone ?? '',
      jobTitle: u.jobTitle ?? '',
      employeeId: u.employeeId ? String(u.employeeId) : '',
      notes: u.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleLinkEmployee = (employeeIdStr: string) => {
    setForm((prev) => {
      const emp = employees.find((e) => String(e.id) === employeeIdStr);
      if (!emp || editingUser) return { ...prev, employeeId: employeeIdStr };
      return {
        ...prev,
        employeeId: employeeIdStr,
        fullName: prev.fullName || `${emp.firstName} ${emp.lastName}`.trim(),
        email: prev.email || emp.email,
        phone: prev.phone || emp.phone,
        jobTitle: prev.jobTitle || emp.position,
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch(
        editingUser ? `/api/users/${editingUser.id}` : '/api/users',
        {
          method: editingUser ? 'PUT' : 'POST',
          body: JSON.stringify({
            ...(editingUser ? {} : { email: form.email.trim().toLowerCase() }),
            fullName: form.fullName.trim(),
            role: form.role,
            status: form.status,
            phone: form.phone.trim() || null,
            jobTitle: form.jobTitle.trim() || null,
            employeeId: form.employeeId ? Number(form.employeeId) : null,
            notes: form.notes.trim() || null,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');

      toast.success(
        editingUser
          ? 'Utilisateur mis à jour.'
          : 'Utilisateur ajouté. Son accès s’activera à sa première connexion Google.',
      );
      setModalOpen(false);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (user: ManagedUser, nextRole: UserRole) => {
    if (nextRole === user.role) return;
    setUpdatingId(user.id);
    try {
      const res = await authFetch(`/api/users/${user.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Changement de rôle impossible.');
      toast.success(`Rôle mis à jour : ${ROLE_DEFINITIONS[nextRole].labelFr}`);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la mise à jour du rôle.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleStatus = async (user: ManagedUser) => {
    const nextStatus: UserStatus = user.status === 'Active' ? 'Suspended' : 'Active';
    setUpdatingId(user.id);
    try {
      const res = await authFetch(`/api/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Modification du statut impossible.');
      toast.success(
        nextStatus === 'Active'
          ? `Compte de ${user.fullName} réactivé.`
          : `Compte de ${user.fullName} suspendu.`,
      );
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la modification du statut.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleteLoading(true);
    try {
      const res = await authFetch(`/api/users/${deletingUser.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Suppression impossible.');
      toast.success('Compte utilisateur supprimé.');
      setDeletingUser(null);
      await loadData();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'pending' && !u.isPendingInvite) return false;
      if (statusFilter === 'Active' && u.status !== 'Active') return false;
      if (statusFilter === 'Suspended' && u.status !== 'Suspended') return false;
      if (q) {
        const hay = [
          u.fullName,
          u.email,
          u.jobTitle ?? '',
          u.employeeName ?? '',
          u.employeeCode ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
            Utilisateurs & Rôles
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Gérez les accès multi-utilisateurs et attribuez les rôles Administrateur, Gestionnaire ou Employé.
          </p>
        </div>
        <Button onClick={openCreateModal}>
          <UserPlus className="h-4 w-4" />
          Ajouter un utilisateur
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Total utilisateurs</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.total} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.active} actif{summary.active > 1 ? 's' : ''}
                {summary.suspended > 0 ? ` · ${summary.suspended} suspendu${summary.suspended > 1 ? 's' : ''}` : ''}
                {summary.pendingInvites > 0 ? ` · ${summary.pendingInvites} en attente` : ''}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#101828] dark:bg-slate-800 dark:text-slate-200">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Administrateurs</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.admins} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Accès complet & sécurité
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-blue-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Gestionnaires</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.managers} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pilotage clients & commercial
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
              <Briefcase className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Employés</p>
              <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-white">
                <AnimatedNumber value={summary.employees} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Calendrier, fichiers & suivi
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={cn(
            'relative px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer',
            activeTab === 'users'
              ? 'text-[#101828] dark:text-white'
              : 'text-slate-500 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
          )}
        >
          Utilisateurs ({summary.total})
          {activeTab === 'users' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#2563EB]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('roles')}
          className={cn(
            'relative px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer',
            activeTab === 'roles'
              ? 'text-[#101828] dark:text-white'
              : 'text-slate-500 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
          )}
        >
          Rôles & Permissions
          {activeTab === 'roles' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#2563EB]" />
          )}
        </button>
      </div>

      {activeTab === 'users' ? (
        <div className="space-y-4">
          {/* Info banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-200/70 bg-blue-50/60 px-4 py-3 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <p className="leading-relaxed">
              Ajoutez simplement l’adresse e-mail Google d’un collaborateur avec son rôle. Dès sa première connexion, son compte est automatiquement lié et soumis aux autorisations définies sur le serveur.
            </p>
          </div>

          {/* Filter bar */}
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_200px_200px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par nom, e-mail, poste ou employé..."
                  className="pl-9 h-9 text-[13px]"
                />
              </div>

              <Select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="h-9 text-[13px]"
              >
                <option value="all">Tous les rôles</option>
                <option value="admin">Administrateur</option>
                <option value="manager">Gestionnaire</option>
                <option value="employee">Employé</option>
              </Select>

              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'Active' | 'Suspended' | 'pending')}
                className="h-9 text-[13px]"
              >
                <option value="all">Tous les statuts</option>
                <option value="Active">Actif</option>
                <option value="Suspended">Suspendu</option>
                <option value="pending">En attente de connexion</option>
              </Select>
            </div>
          </Card>

          {/* Users Table */}
          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
          ) : filteredUsers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Aucun utilisateur trouvé"
              description="Ajoutez des gestionnaires ou des employés pour partager la plateforme en toute sécurité."
              actionLabel="Ajouter un utilisateur"
              onAction={openCreateModal}
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-4 py-3">Utilisateur</th>
                      <th className="px-4 py-3">Poste / Fiche RH</th>
                      <th className="px-4 py-3">Rôle</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3">Dernière connexion</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredUsers.map((u) => {
                      const isSelf = profile?.id === u.id;
                      const avatar = safeImageUrl(u.avatarUrl);
                      const roleDef = ROLE_DEFINITIONS[u.role];
                      return (
                        <tr
                          key={u.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-900 text-xs font-semibold text-white dark:bg-blue-600">
                                {avatar ? (
                                  <img src={avatar} alt={u.fullName} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                                ) : (
                                  getInitials(u.fullName)
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="font-medium text-[#101828] dark:text-white truncate">
                                    {u.fullName}
                                  </p>
                                  {isSelf && (
                                    <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                                      Vous
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  {u.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                            <div>{u.jobTitle || '—'}</div>
                            {u.employeeName && (
                              <div className="font-mono text-[11px] text-slate-400">
                                {u.employeeCode} · {u.employeeName}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Select
                                value={u.role}
                                disabled={isSelf || updatingId === u.id}
                                onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                                className="h-8 w-[150px] text-xs font-medium"
                                aria-label={`Rôle de ${u.fullName}`}
                              >
                                <option value="admin">Administrateur</option>
                                <option value="manager">Gestionnaire</option>
                                <option value="employee">Employé</option>
                              </Select>
                              <span
                                className="hidden xl:inline-block h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: roleDef.dotColor }}
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5 text-xs">
                              {u.status === 'Active' ? (
                                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  Actif
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-400">
                                  <Ban className="h-3.5 w-3.5 shrink-0" />
                                  Suspendu
                                </span>
                              )}
                              {u.isPendingInvite && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                                  <Clock className="h-3 w-3 shrink-0" />
                                  En attente de 1ère connexion
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {u.lastLoginAt
                              ? formatDisplayDate(u.lastLoginAt, dateFormat, language)
                              : 'Jamais connecté'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                title="Modifier"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isSelf || updatingId === u.id}
                                onClick={() => handleToggleStatus(u)}
                                title={u.status === 'Active' ? 'Suspendre le compte' : 'Réactiver le compte'}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/40 dark:hover:text-amber-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                {u.status === 'Active' ? (
                                  <Ban className="h-3.5 w-3.5" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isSelf}
                                onClick={() => setDeletingUser(u)}
                                title="Supprimer"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
      ) : (
        <div className="space-y-6">
          {/* 3 Role Summary Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {USER_ROLES.map((roleKey) => {
              const def = ROLE_DEFINITIONS[roleKey];
              const memberCount = users.filter((u) => u.role === roleKey).length;
              return (
                <Card key={roleKey} className="p-5 flex flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-white shrink-0"
                        style={{ backgroundColor: def.dotColor }}
                      >
                        <Shield className="h-4.5 w-4.5" />
                      </span>
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
                          {def.labelFr}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {memberCount} utilisateur{memberCount > 1 ? 's' : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {def.descriptionFr}
                  </p>
                  <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    {def.highlightsFr.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>

          {/* Permission Matrix */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
                Matrice des permissions par module
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Ces restrictions sont appliquées côté interface et vérifiées strictement côté serveur sur chaque route API.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">Module</th>
                    <th className="px-5 py-3">Administrateur</th>
                    <th className="px-5 py-3">Gestionnaire</th>
                    <th className="px-5 py-3">Employé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px] dark:divide-slate-800">
                  {PERMISSION_MATRIX.map((row) => (
                    <tr key={row.module} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-medium text-[#101828] dark:text-white">
                        {row.module}
                      </td>
                      <td className="px-5 py-3 text-emerald-700 dark:text-emerald-400 font-medium">
                        {row.admin}
                      </td>
                      <td
                        className={cn(
                          'px-5 py-3',
                          row.manager === 'Aucun'
                            ? 'text-slate-400 dark:text-slate-600'
                            : 'text-blue-700 dark:text-blue-400 font-medium',
                        )}
                      >
                        {row.manager}
                      </td>
                      <td
                        className={cn(
                          'px-5 py-3',
                          row.employee === 'Aucun'
                            ? 'text-slate-400 dark:text-slate-600'
                            : 'text-violet-700 dark:text-violet-400 font-medium',
                        )}
                      >
                        {row.employee}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Create / Edit User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingUser ? `Modifier ${editingUser.fullName}` : 'Ajouter un utilisateur'}
        description={
          editingUser
            ? 'Ajustez le rôle, le statut et les informations associées à ce compte.'
            : 'Autorisez une adresse e-mail Google et attribuez-lui un rôle d’accès.'
        }
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editingUser && employees.length > 0 && (
            <Field
              label="Pré-remplir depuis une fiche employé (optionnel)"
              hint="Lie automatiquement le compte utilisateur au membre de votre équipe."
            >
              <Select
                value={form.employeeId}
                onChange={(e) => handleLinkEmployee(e.target.value)}
              >
                <option value="">Sélectionner un employé...</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={String(emp.id)}>
                    {emp.employeeCode} — {emp.firstName} {emp.lastName} ({emp.position})
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Nom complet" required>
              <Input
                value={form.fullName}
                onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                placeholder="Ex: Sara Benali"
                required
              />
            </Field>

            <Field label="Adresse e-mail Google" required>
              <Input
                type="email"
                value={form.email}
                disabled={Boolean(editingUser)}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="sara@entreprise.com"
                required
              />
            </Field>

            <Field
              label="Rôle"
              required
              hint={ROLE_DEFINITIONS[form.role].descriptionFr}
            >
              <Select
                value={form.role}
                disabled={editingUser?.id === profile?.id}
                onChange={(e) => setForm((p) => ({ ...p, role: e.target.value as UserRole }))}
              >
                <option value="admin">Administrateur</option>
                <option value="manager">Gestionnaire</option>
                <option value="employee">Employé</option>
              </Select>
            </Field>

            <Field label="Statut du compte">
              <Select
                value={form.status}
                disabled={editingUser?.id === profile?.id}
                onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as UserStatus }))}
              >
                <option value="Active">Actif</option>
                <option value="Suspended">Suspendu</option>
              </Select>
            </Field>

            <Field label="Poste / Fonction">
              <Input
                value={form.jobTitle}
                onChange={(e) => setForm((p) => ({ ...p, jobTitle: e.target.value }))}
                placeholder="Ex: Responsable SEO"
              />
            </Field>

            <Field label="Téléphone">
              <Input
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+212 6 00 00 00 00"
              />
            </Field>

            {editingUser && (
              <div className="sm:col-span-2">
                <Field label="Fiche employé liée">
                  <Select
                    value={form.employeeId}
                    onChange={(e) => setForm((p) => ({ ...p, employeeId: e.target.value }))}
                  >
                    <option value="">Aucune fiche employé liée</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.employeeCode} — {emp.firstName} {emp.lastName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}

            <div className="sm:col-span-2">
              <Field label="Notes internes">
                <Textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Périmètre d’intervention, remarques sur les accès..."
                />
              </Field>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)} disabled={saving}>
              Annuler
            </Button>
            <Button type="submit" loading={saving}>
              {editingUser ? 'Enregistrer' : 'Autoriser l’utilisateur'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingUser)}
        onClose={() => !deleteLoading && setDeletingUser(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title="Supprimer l’utilisateur"
        message={`Voulez-vous supprimer définitivement l’accès de "${deletingUser?.fullName ?? ''}" (${deletingUser?.email ?? ''}) ?`}
      />
    </div>
  );
}
