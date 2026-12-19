import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  UserPlus,
  CalendarClock,
  CheckSquare,
  Receipt,
  Check,
  CheckCheck,
  Archive,
  RotateCcw,
  Trash2,
  Plus,
  ArrowUpRight,
  Search,
  RefreshCw,
  SlidersHorizontal,
  AlertTriangle,
  CircleDot,
  Info,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatDisplayDate, todayISO } from '../lib/utils.ts';
import { canAccessRoute } from '../lib/permissions.ts';
import type {
  AppRoute,
  NotificationCategory,
  NotificationItem,
  NotificationSeverity,
  NotificationsPreferences,
  NotificationsResponse,
  NotificationsSummary,
} from '../types/models.ts';
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from './ui/primitives.tsx';

type StatusFilter = 'active' | 'unread' | 'completed' | 'dismissed';

const CATEGORY_META: Record<
  NotificationCategory,
  {
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    iconWrap: string;
  }
> = {
  new_client: {
    label: 'Nouveaux clients',
    shortLabel: 'Nouveau client',
    icon: UserPlus,
    iconWrap: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
  },
  deadline: {
    label: 'Échéances',
    shortLabel: 'Échéance',
    icon: CalendarClock,
    iconWrap: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
  },
  task: {
    label: 'Tâches & rappels',
    shortLabel: 'Tâche',
    icon: CheckSquare,
    iconWrap: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
  },
  invoice_unpaid: {
    label: 'Factures impayées',
    shortLabel: 'Facture impayée',
    icon: Receipt,
    iconWrap: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
  },
};

const SEVERITY_META: Record<
  NotificationSeverity,
  { label: string; textClass: string; dotClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  critical: {
    label: 'Critique',
    textClass: 'text-rose-600 dark:text-rose-400',
    dotClass: 'bg-rose-500',
    icon: AlertTriangle,
  },
  warning: {
    label: 'Avertissement',
    textClass: 'text-amber-600 dark:text-amber-400',
    dotClass: 'bg-amber-500',
    icon: CircleDot,
  },
  info: {
    label: 'Info',
    textClass: 'text-blue-600 dark:text-blue-400',
    dotClass: 'bg-blue-500',
    icon: Info,
  },
  success: {
    label: 'Nouveau',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    dotClass: 'bg-emerald-500',
    icon: CheckCircle2,
  },
};

export function NotificationsPage() {
  const {
    profile,
    dateFormat,
    language,
    setActiveRoute,
    setSelectedClientId,
    refreshToken,
    triggerRefresh,
    updateLocalSettings,
  } = useApp();

  const isEmployee = profile?.role === 'employee';
  const isAdmin = profile?.role === 'admin';

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [summary, setSummary] = useState<NotificationsSummary>({
    total: 0,
    unread: 0,
    critical: 0,
    dismissed: 0,
    byCategory: { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 },
    unreadByCategory: { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 },
  });
  const [prefs, setPrefs] = useState<NotificationsPreferences>({
    notifyNewClients: true,
    notifyPayments: true,
    notifyDeadlines: true,
    notifyTasks: true,
    notifyUnpaidInvoices: true,
    deadlineAlertDays: 7,
  });

  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<'all' | NotificationCategory>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [severityFilter, setSeverityFilter] = useState<'all' | NotificationSeverity>('all');
  const [search, setSearch] = useState('');

  // Create reminder / task modal
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    category: 'task' as NotificationCategory,
    severity: 'warning' as NotificationSeverity,
    title: '',
    message: '',
    dueDate: todayISO(),
    targetRole: 'all' as 'all' | 'admin_manager' | 'admin',
    route: 'notifications' as AppRoute,
  });

  // Preferences modal (admin)
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsDraft, setPrefsDraft] = useState<NotificationsPreferences>(prefs);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('status', statusFilter);
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (severityFilter !== 'all') qs.set('severity', severityFilter);

      const res = await authFetch(`/api/notifications?${qs.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de charger les notifications.');
      }
      const data: NotificationsResponse = await res.json();
      setItems(data.notifications ?? []);
      if (data.summary) setSummary(data.summary);
      if (data.preferences) {
        setPrefs(data.preferences);
        setPrefsDraft(data.preferences);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, severityFilter]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, refreshToken]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.message.toLowerCase().includes(q) ||
        CATEGORY_META[i.category].label.toLowerCase().includes(q),
    );
  }, [items, search]);

  const updateState = async (item: NotificationItem, patch: { isRead?: boolean; isDismissed?: boolean }) => {
    try {
      const res = await authFetch('/api/notifications/state', {
        method: 'PATCH',
        body: JSON.stringify({ key: item.key, ...patch }),
      });
      if (!res.ok) throw new Error('Mise à jour impossible.');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await authFetch('/api/notifications/mark-all-read', {
        method: 'POST',
        body: JSON.stringify(categoryFilter !== 'all' ? { category: categoryFilter } : {}),
      });
      if (!res.ok) throw new Error('Action impossible.');
      toast.success('Notifications marquées comme lues.');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleRestoreDismissed = async () => {
    try {
      const res = await authFetch('/api/notifications/restore-dismissed', { method: 'POST' });
      if (!res.ok) throw new Error('Action impossible.');
      toast.success('Notifications archivées restaurées.');
      setStatusFilter('active');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleToggleComplete = async (item: NotificationItem) => {
    if (!item.id) return;
    try {
      const res = await authFetch(`/api/notifications/${item.id}/complete`, { method: 'PATCH' });
      if (!res.ok) throw new Error('Impossible de mettre à jour la tâche.');
      toast.success(item.isCompleted ? 'Tâche rouverte.' : 'Tâche marquée comme terminée.');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleDeleteCustom = async (item: NotificationItem) => {
    if (!item.id) return;
    try {
      const res = await authFetch(`/api/notifications/${item.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Rappel supprimé.');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleOpenItem = async (item: NotificationItem) => {
    if (!item.isRead) {
      authFetch('/api/notifications/state', {
        method: 'PATCH',
        body: JSON.stringify({ key: item.key, isRead: true }),
      })
        .then(() => triggerRefresh())
        .catch(() => {});
    }
    if (item.entityType === 'client' && item.entityId) {
      setSelectedClientId(item.entityId);
    }
    const targetRoute = canAccessRoute(profile?.role, item.route) ? item.route : 'dashboard';
    setActiveRoute(targetRoute);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.message.trim()) {
      toast.error('Veuillez renseigner un titre et un message.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          dueDate: form.dueDate || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Création impossible.');
      toast.success('Rappel / tâche ajouté.');
      setCreateOpen(false);
      setForm({
        category: 'task',
        severity: 'warning',
        title: '',
        message: '',
        dueDate: todayISO(),
        targetRole: 'all',
        route: 'notifications',
      });
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const res = await authFetch('/api/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify(prefsDraft),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');
      if (body.settings) updateLocalSettings(body.settings);
      setPrefs(prefsDraft);
      setPrefsOpen(false);
      toast.success('Préférences de notifications mises à jour.');
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const visibleCategories: NotificationCategory[] = isEmployee
    ? ['new_client', 'deadline', 'task']
    : ['new_client', 'deadline', 'task', 'invoice_unpaid'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Notifications & Alerts' : 'Notifications & Alertes'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Suivez en direct les nouveaux clients, échéances, tâches planifiées
            {!isEmployee ? ' et factures impayées.' : '.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Button size="sm" variant="outline" onClick={() => setPrefsOpen(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Préférences
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={loadNotifications}>
            <RefreshCw className="h-3.5 w-3.5" />
            Actualiser
          </Button>
          {summary.unread > 0 && (
            <Button size="sm" variant="outline" onClick={handleMarkAllRead}>
              <CheckCheck className="h-3.5 w-3.5" />
              Tout marquer lu
            </Button>
          )}
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Nouveau rappel
          </Button>
        </div>
      </div>

      {/* Category KPI Cards */}
      <div className={cn('grid grid-cols-1 sm:grid-cols-2 gap-4', isEmployee ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
        {visibleCategories.map((cat) => {
          const meta = CATEGORY_META[cat];
          const Icon = meta.icon;
          const total = summary.byCategory[cat];
          const unread = summary.unreadByCategory[cat];
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat)}
              className="text-left cursor-pointer"
            >
              <Card
                className={cn(
                  'p-5 transition-all duration-150 hover:border-slate-300 dark:hover:border-slate-700',
                  active && 'ring-2 ring-blue-500/40 border-blue-500 dark:border-blue-500',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">{meta.label}</p>
                    <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white">
                      {total}
                    </p>
                  </div>
                  <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', meta.iconWrap)}>
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                </div>
                <p className="mt-2.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {unread > 0 ? (
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      {unread} non lue{unread > 1 ? 's' : ''}
                    </span>
                  ) : (
                    'Tout est lu'
                  )}
                </p>
              </Card>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 w-fit dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
            {(
              [
                { id: 'active', label: `Actives (${summary.total})` },
                { id: 'unread', label: `Non lues (${summary.unread})` },
                { id: 'completed', label: 'Terminées' },
                { id: 'dismissed', label: `Archivées (${summary.dismissed})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums',
                  statusFilter === tab.id
                    ? 'bg-white text-[#101828] shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher une alerte..."
                className="h-9 pl-8 text-xs"
              />
            </div>

            <Select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'all' | NotificationSeverity)}
              className="h-9 w-40 text-xs"
            >
              <option value="all">Toutes priorités</option>
              <option value="critical">Critique</option>
              <option value="warning">Avertissement</option>
              <option value="info">Information</option>
              <option value="success">Nouveau</option>
            </Select>

            {categoryFilter !== 'all' && (
              <Button size="sm" variant="ghost" onClick={() => setCategoryFilter('all')}>
                Toutes catégories
              </Button>
            )}

            {statusFilter === 'dismissed' && summary.dismissed > 0 && (
              <Button size="sm" variant="outline" onClick={handleRestoreDismissed}>
                <RotateCcw className="h-3.5 w-3.5" />
                Tout restaurer
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Notifications List */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-lg" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={Bell}
              title="Aucune notification correspondante"
              description={
                statusFilter === 'unread'
                  ? 'Vous êtes à jour : toutes vos alertes ont été consultées.'
                  : statusFilter === 'dismissed'
                    ? 'Aucune notification archivée pour le moment.'
                    : 'Les alertes automatiques et rappels apparaîtront ici dès que des éléments nécessitent votre attention.'
              }
              actionLabel={categoryFilter !== 'all' || severityFilter !== 'all' || search ? 'Réinitialiser les filtres' : 'Créer un rappel'}
              onAction={() => {
                if (categoryFilter !== 'all' || severityFilter !== 'all' || search) {
                  setCategoryFilter('all');
                  setSeverityFilter('all');
                  setSearch('');
                } else {
                  setCreateOpen(true);
                }
              }}
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredItems.map((item) => {
              const catMeta = CATEGORY_META[item.category];
              const sevMeta = SEVERITY_META[item.severity];
              const CatIcon = catMeta.icon;
              return (
                <div
                  key={item.key}
                  className={cn(
                    'flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
                    !item.isRead && !item.isCompleted && !item.isDismissed && 'bg-blue-50/35 dark:bg-blue-950/15',
                    item.isCompleted && 'opacity-70',
                  )}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className={cn('relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg mt-0.5', catMeta.iconWrap)}>
                      <CatIcon className="h-4.5 w-4.5" />
                      {!item.isRead && !item.isCompleted && !item.isDismissed && (
                        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <p
                          className={cn(
                            'text-sm font-semibold text-[#101828] dark:text-white',
                            item.isCompleted && 'line-through text-slate-500 dark:text-slate-400',
                          )}
                        >
                          {item.title}
                        </p>
                        <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium', sevMeta.textClass)}>
                          <span className={cn('h-1.5 w-1.5 rounded-full', sevMeta.dotClass)} />
                          {sevMeta.label}
                        </span>
                        <span className="text-[11px] text-slate-400">{catMeta.shortLabel}</span>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 tabular-nums">
                        {item.dueDate && (
                          <span>
                            Date cible : {formatDisplayDate(item.dueDate, dateFormat, language)}
                          </span>
                        )}
                        <span>
                          Maj : {formatDisplayDate(item.createdAt, 'DD MMM YYYY', language)}
                        </span>
                        {item.source === 'custom' && <span>Rappel personnalisé</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 sm:justify-end">
                    {item.route && item.route !== 'notifications' && canAccessRoute(profile?.role, item.route) && (
                      <Button size="sm" variant="outline" onClick={() => handleOpenItem(item)}>
                        Ouvrir
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Button>
                    )}

                    {item.source === 'custom' && item.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={item.isCompleted ? 'Rouvrir la tâche' : 'Marquer comme terminée'}
                        onClick={() => handleToggleComplete(item)}
                      >
                        <Check className={cn('h-3.5 w-3.5', item.isCompleted && 'text-emerald-600')} />
                        <span className="sr-only sm:not-sr-only sm:text-xs">
                          {item.isCompleted ? 'Rouvrir' : 'Terminer'}
                        </span>
                      </Button>
                    )}

                    {!item.isDismissed && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={item.isRead ? 'Marquer non lu' : 'Marquer lu'}
                        onClick={() => updateState(item, { isRead: !item.isRead })}
                      >
                        <CheckCheck className={cn('h-3.5 w-3.5', item.isRead && 'text-blue-600')} />
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="ghost"
                      title={item.isDismissed ? 'Restaurer' : 'Archiver'}
                      onClick={() => updateState(item, { isDismissed: !item.isDismissed })}
                    >
                      {item.isDismissed ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>

                    {item.source === 'custom' && item.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Supprimer ce rappel"
                        className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        onClick={() => handleDeleteCustom(item)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Create Task / Reminder Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouveau rappel ou tâche"
        description="Créez une notification persistante dans la base de données pour suivre une action importante."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Catégorie" required>
              <Select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as NotificationCategory }))}
              >
                <option value="task">Tâche / rappel</option>
                <option value="deadline">Échéance</option>
                <option value="new_client">Nouveau client</option>
                {!isEmployee && <option value="invoice_unpaid">Facture impayée</option>}
              </Select>
            </Field>
            <Field label="Priorité" required>
              <Select
                value={form.severity}
                onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as NotificationSeverity }))}
              >
                <option value="critical">Critique</option>
                <option value="warning">Avertissement</option>
                <option value="info">Information</option>
                <option value="success">Nouveau</option>
              </Select>
            </Field>
          </div>

          <Field label="Titre" required>
            <Input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Ex. Relancer le client pour validation du devis"
              required
            />
          </Field>

          <Field label="Message / détails" required>
            <Textarea
              rows={3}
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              placeholder="Précisez l’action attendue, le client concerné ou les prochaines étapes..."
              required
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Date d’échéance">
              <Input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
              />
            </Field>
            <Field label="Module lié">
              <Select
                value={form.route}
                onChange={(e) => setForm((f) => ({ ...f, route: e.target.value as AppRoute }))}
              >
                <option value="notifications">Notifications</option>
                <option value="clients">Clients</option>
                <option value="calendar">Calendrier</option>
                {!isEmployee && <option value="invoices">Facturation</option>}
                {!isEmployee && <option value="payments">Paiements</option>}
                {!isEmployee && <option value="quotes">Devis</option>}
                <option value="storage">Stockage</option>
                <option value="studio">Studio IA</option>
              </Select>
            </Field>
          </div>

          {!isEmployee && (
            <Field label="Destinataires">
              <Select
                value={form.targetRole}
                onChange={(e) =>
                  setForm((f) => ({ ...f, targetRole: e.target.value as 'all' | 'admin_manager' | 'admin' }))
                }
              >
                <option value="all">Toute l’équipe</option>
                <option value="admin_manager">Administrateurs & Gestionnaires</option>
                {isAdmin && <option value="admin">Administrateurs uniquement</option>}
              </Select>
            </Field>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" loading={submitting}>
              Créer le rappel
            </Button>
          </div>
        </form>
      </Modal>

      {/* Admin Notification Preferences Modal */}
      {isAdmin && (
        <Modal
          open={prefsOpen}
          onClose={() => setPrefsOpen(false)}
          title="Préférences des alertes"
          description="Activez ou désactivez les alertes automatiques de l’entreprise."
        >
          <form onSubmit={handleSavePrefs} className="space-y-4">
            <div className="space-y-3">
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefsDraft.notifyNewClients}
                  onChange={(e) => setPrefsDraft((p) => ({ ...p, notifyNewClients: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes nouveaux clients enregistrés
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefsDraft.notifyDeadlines}
                  onChange={(e) => setPrefsDraft((p) => ({ ...p, notifyDeadlines: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Rappels d’échéances (projets, calendrier et contrats)
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefsDraft.notifyTasks}
                  onChange={(e) => setPrefsDraft((p) => ({ ...p, notifyTasks: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Notifications de tâches, réunions et validations
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefsDraft.notifyUnpaidInvoices}
                  onChange={(e) => setPrefsDraft((p) => ({ ...p, notifyUnpaidInvoices: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes factures impayées et en retard
              </label>
            </div>

            <Field label="Délai d’anticipation des échéances (jours)">
              <Input
                type="number"
                min={1}
                max={60}
                value={prefsDraft.deadlineAlertDays}
                onChange={(e) =>
                  setPrefsDraft((p) => ({
                    ...p,
                    deadlineAlertDays: Math.min(60, Math.max(1, Number(e.target.value || 7))),
                  }))
                }
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPrefsOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" loading={savingPrefs}>
                Enregistrer
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
