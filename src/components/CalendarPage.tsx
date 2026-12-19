import React, { useEffect, useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { fr, enUS } from 'date-fns/locale';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Clock,
  MapPin,
  Video,
  CheckCircle2,
  Pencil,
  Trash2,
  Users,
  Briefcase,
  FolderKanban,
  CalendarClock,
  ExternalLink,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatDisplayDate, safeExternalUrl, todayISO } from '../lib/utils.ts';
import type { CalendarEvent, Client, Employee, Project } from '../types/models.ts';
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

type ViewMode = 'month' | 'week' | 'agenda';

const TYPE_META: Record<
  CalendarEvent['eventType'],
  { labelFr: string; labelEn: string; defaultColor: string }
> = {
  appointment: { labelFr: 'Rendez-vous', labelEn: 'Appointment', defaultColor: '#2563EB' },
  meeting: { labelFr: 'Réunion', labelEn: 'Meeting', defaultColor: '#7C3AED' },
  deadline: { labelFr: 'Échéance', labelEn: 'Deadline', defaultColor: '#D97706' },
};

const COLOR_PRESETS = ['#2563EB', '#7C3AED', '#101828', '#0EA5E9', '#16A34A', '#D97706', '#DC2626'];

const STATUS_LABEL_FR: Record<CalendarEvent['status'], string> = {
  Scheduled: 'Planifié',
  Completed: 'Terminé',
  Cancelled: 'Annulé',
};

const PRIORITY_LABEL_FR: Record<CalendarEvent['priority'], string> = {
  Low: 'Basse',
  Normal: 'Normale',
  High: 'Haute',
};

function toISODate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

export function CalendarPage() {
  const { dateFormat, language, refreshToken, triggerRefresh, setActiveRoute, setSelectedClientId } =
    useApp();
  const locale = language === 'en' ? enUS : fr;

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => todayISO());

  // Filters
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | CalendarEvent['eventType']>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | CalendarEvent['status']>('all');

  // Drag & Drop state
  const [dragEventId, setDragEventId] = useState<number | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [viewing, setViewing] = useState<CalendarEvent | null>(null);
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    description: '',
    eventType: 'meeting' as CalendarEvent['eventType'],
    status: 'Scheduled' as CalendarEvent['status'],
    priority: 'Normal' as CalendarEvent['priority'],
    startDate: todayISO(),
    startTime: '10:00',
    endDate: todayISO(),
    endTime: '11:00',
    allDay: false,
    location: '',
    meetingUrl: '',
    clientId: '',
    employeeId: '',
    projectId: '',
    color: '#7C3AED',
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [evRes, cRes, eRes, pRes] = await Promise.all([
        authFetch('/api/events'),
        authFetch('/api/clients'),
        authFetch('/api/employees'),
        authFetch('/api/projects'),
      ]);
      if (!evRes.ok) {
        const body = await evRes.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de charger le calendrier.');
      }
      const evData = await evRes.json();
      setEvents(evData.events ?? []);
      if (cRes.ok) setClients((await cRes.json()).clients ?? []);
      if (eRes.ok) setEmployees((await eRes.json()).employees ?? []);
      if (pRes.ok) setProjects((await pRes.json()).projects ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [refreshToken]);

  // Filtered events
  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (filterType !== 'all' && ev.eventType !== filterType) return false;
      if (filterStatus !== 'all' && ev.status !== filterStatus) return false;
      if (q) {
        const hay = `${ev.eventCode} ${ev.title} ${ev.clientName ?? ''} ${ev.employeeName ?? ''} ${ev.projectTitle ?? ''} ${ev.location ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, search, filterType, filterStatus]);

  // Group events by ISO date
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const key = ev.startDate;
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [filteredEvents]);

  // Summary counts
  const summary = useMemo(() => {
    const today = todayISO();
    return {
      upcoming: events.filter((e) => e.status === 'Scheduled' && e.startDate >= today).length,
      appointments: events.filter((e) => e.eventType === 'appointment' && e.status !== 'Cancelled').length,
      meetings: events.filter((e) => e.eventType === 'meeting' && e.status !== 'Cancelled').length,
      deadlines: events.filter((e) => e.eventType === 'deadline' && e.status !== 'Cancelled').length,
    };
  }, [events]);

  // Calendar grid days
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursorDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursorDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursorDate, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  const weekdayHeaders = useMemo(() => {
    const base = startOfWeek(new Date(), { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) =>
      format(addDays(base, i), 'EEE', { locale }).replace('.', ''),
    );
  }, [locale]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDate) ?? [],
    [eventsByDate, selectedDate],
  );

  const upcomingEvents = useMemo(() => {
    const today = todayISO();
    return filteredEvents
      .filter((e) => e.status === 'Scheduled' && e.startDate >= today)
      .slice(0, 6);
  }, [filteredEvents]);

  // Grouping for Agenda view
  const agendaGroups = useMemo(() => {
    const groups: { date: string; items: CalendarEvent[] }[] = [];
    const seen = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      if (!seen.has(ev.startDate)) {
        const arr: CalendarEvent[] = [];
        seen.set(ev.startDate, arr);
        groups.push({ date: ev.startDate, items: arr });
      }
      seen.get(ev.startDate)!.push(ev);
    }
    return groups;
  }, [filteredEvents]);

  // Open Create modal pre-filled with chosen date
  const openCreateModal = (dateStr?: string, presetType: CalendarEvent['eventType'] = 'meeting') => {
    const targetDate = dateStr || selectedDate || todayISO();
    setEditing(null);
    setForm({
      title: '',
      description: '',
      eventType: presetType,
      status: 'Scheduled',
      priority: presetType === 'deadline' ? 'High' : 'Normal',
      startDate: targetDate,
      startTime: presetType === 'deadline' ? '' : '10:00',
      endDate: targetDate,
      endTime: presetType === 'deadline' ? '' : '11:00',
      allDay: presetType === 'deadline',
      location: '',
      meetingUrl: '',
      clientId: '',
      employeeId: '',
      projectId: '',
      color: TYPE_META[presetType].defaultColor,
    });
    setFormOpen(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    setViewing(null);
    if (ev.source === 'project') {
      // Convert a project deadline into an editable linked deadline event if desired
      setEditing(null);
      setForm({
        title: ev.title,
        description: ev.description ?? '',
        eventType: 'deadline',
        status: ev.status,
        priority: ev.priority,
        startDate: ev.startDate,
        startTime: '',
        endDate: ev.endDate ?? ev.startDate,
        endTime: '',
        allDay: true,
        location: '',
        meetingUrl: '',
        clientId: ev.clientId ? String(ev.clientId) : '',
        employeeId: ev.employeeId ? String(ev.employeeId) : '',
        projectId: ev.projectId ? String(ev.projectId) : '',
        color: '#D97706',
      });
      setFormOpen(true);
      return;
    }

    setEditing(ev);
    setForm({
      title: ev.title,
      description: ev.description ?? '',
      eventType: ev.eventType,
      status: ev.status,
      priority: ev.priority,
      startDate: ev.startDate,
      startTime: ev.startTime ?? '',
      endDate: ev.endDate ?? ev.startDate,
      endTime: ev.endTime ?? '',
      allDay: Boolean(ev.allDay),
      location: ev.location ?? '',
      meetingUrl: ev.meetingUrl ?? '',
      clientId: ev.clientId ? String(ev.clientId) : '',
      employeeId: ev.employeeId ? String(ev.employeeId) : '',
      projectId: ev.projectId ? String(ev.projectId) : '',
      color: ev.color || TYPE_META[ev.eventType].defaultColor,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Veuillez renseigner un titre.');
      return;
    }
    if (!form.allDay && form.startTime && form.endTime && form.startDate === (form.endDate || form.startDate)) {
      if (form.endTime < form.startTime) {
        toast.error('L’heure de fin doit être postérieure à l’heure de début.');
        return;
      }
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        eventType: form.eventType,
        status: form.status,
        priority: form.priority,
        startDate: form.startDate,
        startTime: form.allDay ? null : form.startTime || null,
        endDate: form.endDate || form.startDate,
        endTime: form.allDay ? null : form.endTime || null,
        allDay: form.allDay,
        location: form.location.trim() || null,
        meetingUrl: form.meetingUrl.trim() || null,
        clientId: form.clientId ? Number(form.clientId) : null,
        employeeId: form.employeeId ? Number(form.employeeId) : null,
        projectId: form.projectId ? Number(form.projectId) : null,
        color: form.color,
      };
      const url = editing ? `/api/events/${editing.id}` : '/api/events';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');

      toast.success(editing ? 'Événement mis à jour.' : 'Événement ajouté au calendrier.');
      setFormOpen(false);
      setSelectedDate(form.startDate);
      await loadAll();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (ev: CalendarEvent, nextStatus: CalendarEvent['status']) => {
    if (ev.source === 'project') {
      toast.info('Modifiez le statut du projet directement depuis le dossier client.');
      return;
    }
    try {
      const res = await authFetch(`/api/events/${ev.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Mise à jour du statut impossible.');
      }
      toast.success(`Statut mis à jour : ${STATUS_LABEL_FR[nextStatus]}`);
      setViewing((v) => (v && v.id === ev.id ? { ...v, status: nextStatus } : v));
      await loadAll();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleDropOnDate = async (targetDate: string) => {
    setDragOverDate(null);
    if (!dragEventId || dragEventId < 0) {
      setDragEventId(null);
      return;
    }
    const dragged = events.find((e) => e.id === dragEventId);
    setDragEventId(null);
    if (!dragged || dragged.startDate === targetDate || dragged.source === 'project') return;

    // Optimistic update
    const prevEvents = events;
    setEvents((curr) =>
      curr.map((e) => (e.id === dragged.id ? { ...e, startDate: targetDate, endDate: targetDate } : e)),
    );
    try {
      const res = await authFetch(`/api/events/${dragged.id}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({ startDate: targetDate }),
      });
      if (!res.ok) throw new Error('Replanification impossible.');
      setSelectedDate(targetDate);
      toast.success(`Déplacé au ${formatDisplayDate(targetDate, dateFormat, language)}.`);
      triggerRefresh();
    } catch (err) {
      setEvents(prevEvents);
      toast.error(err instanceof Error ? err.message : 'Erreur lors du déplacement.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting || deleting.source === 'project') return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/events/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Événement supprimé.');
      setDeleting(null);
      setViewing(null);
      await loadAll();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSaving(false);
    }
  };

  const stepPrev = () => {
    if (view === 'week') setCursorDate((d) => addDays(d, -7));
    else setCursorDate((d) => subMonths(d, 1));
  };

  const stepNext = () => {
    if (view === 'week') setCursorDate((d) => addDays(d, 7));
    else setCursorDate((d) => addMonths(d, 1));
  };

  const goToday = () => {
    const now = new Date();
    setCursorDate(now);
    setSelectedDate(toISODate(now));
  };

  const periodTitle = useMemo(() => {
    if (view === 'week') {
      const start = weekDays[0];
      const end = weekDays[6];
      return `${format(start, 'd MMM', { locale })} – ${format(end, 'd MMM yyyy', { locale })}`;
    }
    const raw = format(cursorDate, 'MMMM yyyy', { locale });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [cursorDate, locale, view, weekDays]);

  const typeLabel = (t: CalendarEvent['eventType']) =>
    language === 'en' ? TYPE_META[t].labelEn : TYPE_META[t].labelFr;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Calendar & Deadlines' : 'Calendrier & Échéances'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Manage appointments, team meetings, and project deadlines synced with PostgreSQL.'
              : 'Planifiez vos rendez-vous clients, réunions d’équipe et échéances projets en temps réel.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => openCreateModal(selectedDate, 'appointment')}>
            <Plus className="h-3.5 w-3.5" />
            Rendez-vous
          </Button>
          <Button size="sm" onClick={() => openCreateModal(selectedDate, 'meeting')}>
            <Plus className="h-3.5 w-3.5" />
            Nouvel événement
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">À venir</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white">
              {summary.upcoming}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <CalendarIcon className="h-4.5 w-4.5" />
          </div>
        </Card>
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Rendez-vous</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white">
              {summary.appointments}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <Briefcase className="h-4.5 w-4.5" />
          </div>
        </Card>
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Réunions</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white">
              {summary.meetings}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
            <Users className="h-4.5 w-4.5" />
          </div>
        </Card>
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Échéances</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white">
              {summary.deadlines}
            </p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <CalendarClock className="h-4.5 w-4.5" />
          </div>
        </Card>
      </div>

      {/* Main Calendar + Side Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <Card className="xl:col-span-8 2xl:col-span-9 overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={goToday}>
                  {language === 'en' ? 'Today' : 'Aujourd’hui'}
                </Button>
                <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={stepPrev}
                    aria-label="Période précédente"
                    className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 rounded-l-lg cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={stepNext}
                    aria-label="Période suivante"
                    className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 rounded-r-lg cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <h3 className="ml-1 font-display text-base font-semibold text-[#101828] dark:text-white whitespace-nowrap">
                  {periodTitle}
                </h3>
              </div>

              {/* View segmented toggle */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
                {(['month', 'week', 'agenda'] as ViewMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setView(mode)}
                    className={cn(
                      'rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                      view === mode
                        ? 'bg-white text-[#101828] shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-[#101828] dark:text-slate-400 dark:hover:text-white',
                    )}
                  >
                    {mode === 'month'
                      ? language === 'en'
                        ? 'Month'
                        : 'Mois'
                      : mode === 'week'
                        ? language === 'en'
                          ? 'Week'
                          : 'Semaine'
                        : 'Agenda'}
                  </button>
                ))}
              </div>
            </div>

            {/* Search & filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un événement..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as typeof filterType)}
                className="h-8 w-36 text-xs"
              >
                <option value="all">Tous types</option>
                <option value="appointment">Rendez-vous</option>
                <option value="meeting">Réunions</option>
                <option value="deadline">Échéances</option>
              </Select>
              <Select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
                className="h-8 w-36 text-xs"
              >
                <option value="all">Tous statuts</option>
                <option value="Scheduled">Planifiés</option>
                <option value="Completed">Terminés</option>
                <option value="Cancelled">Annulés</option>
              </Select>
            </div>
          </div>

          {/* Calendar Body */}
          {loading ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-[460px] w-full" />
            </div>
          ) : view === 'month' ? (
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                {/* Weekday headers */}
                <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60">
                  {weekdayHeaders.map((day) => (
                    <div
                      key={day}
                      className="px-2 py-2.5 text-center text-[12px] font-medium capitalize text-slate-500 dark:text-slate-400"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                {/* Day cells */}
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
                  {monthDays.map((dayObj) => {
                    const iso = toISODate(dayObj);
                    const inMonth = isSameMonth(dayObj, cursorDate);
                    const isToday = isSameDay(dayObj, new Date());
                    const isSelected = selectedDate === iso;
                    const dayItems = eventsByDate.get(iso) ?? [];
                    const isDropTarget = dragOverDate === iso;

                    return (
                      <div
                        key={iso}
                        onClick={() => setSelectedDate(iso)}
                        onDragOver={(e) => {
                          if (dragEventId && dragEventId > 0) {
                            e.preventDefault();
                            if (dragOverDate !== iso) setDragOverDate(iso);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverDate === iso) setDragOverDate(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropOnDate(iso);
                        }}
                        className={cn(
                          'group min-h-[112px] p-1.5 transition-colors cursor-pointer relative',
                          !inMonth && 'bg-slate-50/60 dark:bg-slate-950/40',
                          isSelected && 'bg-blue-50/50 dark:bg-blue-950/20',
                          isDropTarget && 'ring-2 ring-inset ring-blue-500 bg-blue-50/80 dark:bg-blue-950/40',
                        )}
                      >
                        <div className="mb-1 flex items-center justify-between px-0.5">
                          <span
                            className={cn(
                              'inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-medium tabular-nums',
                              isToday
                                ? 'bg-[#2563EB] text-white font-semibold'
                                : inMonth
                                  ? 'text-[#101828] dark:text-slate-200'
                                  : 'text-slate-400 dark:text-slate-600',
                            )}
                          >
                            {format(dayObj, 'd')}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCreateModal(iso, 'meeting');
                            }}
                            title={`Ajouter le ${iso}`}
                            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-slate-200/70 hover:text-[#101828] dark:hover:bg-slate-800 dark:hover:text-white transition-opacity cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          {dayItems.slice(0, 3).map((ev) => (
                            <button
                              key={`${ev.source}-${ev.id}`}
                              type="button"
                              draggable={ev.source !== 'project'}
                              onDragStart={(e) => {
                                if (ev.source === 'project') {
                                  e.preventDefault();
                                  return;
                                }
                                setDragEventId(ev.id);
                              }}
                              onDragEnd={() => {
                                setDragEventId(null);
                                setDragOverDate(null);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDate(iso);
                                setViewing(ev);
                              }}
                              style={{ backgroundColor: `${ev.color}14`, color: ev.color }}
                              className={cn(
                                'flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[11px] font-medium truncate transition-opacity hover:opacity-85 cursor-pointer',
                                ev.status === 'Completed' && 'line-through opacity-60',
                                ev.status === 'Cancelled' && 'line-through opacity-45',
                              )}
                            >
                              {!ev.allDay && ev.startTime && (
                                <span className="font-mono text-[10px] shrink-0 opacity-80">
                                  {ev.startTime}
                                </span>
                              )}
                              <span className="truncate">{ev.title}</span>
                            </button>
                          ))}
                          {dayItems.length > 3 && (
                            <p className="px-1 text-[10px] font-medium text-slate-500">
                              +{dayItems.length - 3} autre{dayItems.length - 3 > 1 ? 's' : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : view === 'week' ? (
            <div className="overflow-x-auto">
              <div className="grid grid-cols-7 min-w-[780px] divide-x divide-slate-100 dark:divide-slate-800">
                {weekDays.map((dayObj) => {
                  const iso = toISODate(dayObj);
                  const isToday = isSameDay(dayObj, new Date());
                  const dayItems = eventsByDate.get(iso) ?? [];
                  const isDropTarget = dragOverDate === iso;

                  return (
                    <div
                      key={iso}
                      onDragOver={(e) => {
                        if (dragEventId && dragEventId > 0) {
                          e.preventDefault();
                          if (dragOverDate !== iso) setDragOverDate(iso);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverDate === iso) setDragOverDate(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropOnDate(iso);
                      }}
                      className={cn(
                        'min-h-[420px] flex flex-col p-2.5',
                        isDropTarget && 'bg-blue-50/70 dark:bg-blue-950/30',
                      )}
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                        <div className="leading-tight">
                          <p className="text-[11px] capitalize text-slate-500">
                            {format(dayObj, 'EEE', { locale })}
                          </p>
                          <p
                            className={cn(
                              'mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md font-display text-sm font-semibold tabular-nums',
                              isToday ? 'bg-[#2563EB] text-white' : 'text-[#101828] dark:text-white',
                            )}
                          >
                            {format(dayObj, 'd')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openCreateModal(iso, 'meeting')}
                          aria-label={`Ajouter le ${iso}`}
                          className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-[#101828] dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex-1 space-y-2">
                        {dayItems.length === 0 ? (
                          <p className="py-6 text-center text-[11px] text-slate-400">—</p>
                        ) : (
                          dayItems.map((ev) => (
                            <button
                              key={`${ev.source}-${ev.id}`}
                              type="button"
                              draggable={ev.source !== 'project'}
                              onDragStart={(e) => {
                                if (ev.source === 'project') {
                                  e.preventDefault();
                                  return;
                                }
                                setDragEventId(ev.id);
                              }}
                              onDragEnd={() => {
                                setDragEventId(null);
                                setDragOverDate(null);
                              }}
                              onClick={() => {
                                setSelectedDate(iso);
                                setViewing(ev);
                              }}
                              style={{ backgroundColor: `${ev.color}12`, borderColor: `${ev.color}35` }}
                              className={cn(
                                'w-full rounded-lg border p-2 text-left transition-opacity hover:opacity-90 cursor-pointer',
                                ev.status !== 'Scheduled' && 'opacity-65',
                              )}
                            >
                              <p className="text-[11px] font-mono font-medium" style={{ color: ev.color }}>
                                {ev.allDay ? 'Journée' : ev.startTime || '—'}
                              </p>
                              <p className={cn('mt-0.5 text-xs font-semibold text-[#101828] dark:text-white line-clamp-2', ev.status === 'Completed' && 'line-through')}>
                                {ev.title}
                              </p>
                              {ev.clientName && (
                                <p className="mt-1 text-[10px] text-slate-500 truncate">{ev.clientName}</p>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Agenda View */
            <div className="p-5">
              {agendaGroups.length === 0 ? (
                <EmptyState
                  icon={CalendarIcon}
                  title="Aucun événement planifié"
                  description="Créez votre premier rendez-vous, réunion ou échéance pour organiser l’activité de l’agence."
                  actionLabel="Planifier un événement"
                  onAction={() => openCreateModal(todayISO(), 'meeting')}
                />
              ) : (
                <div className="space-y-5">
                  {agendaGroups.map((group) => (
                    <div key={group.date}>
                      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5 dark:border-slate-800">
                        <h4 className="font-display text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatDisplayDate(group.date, 'DD MMM YYYY', language)}
                        </h4>
                        <button
                          type="button"
                          onClick={() => openCreateModal(group.date, 'meeting')}
                          className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                        >
                          + Ajouter
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {group.items.map((ev) => (
                          <div
                            key={`${ev.source}-${ev.id}`}
                            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span
                                className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: ev.color }}
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setViewing(ev)}
                                  className={cn(
                                    'text-left text-sm font-semibold text-[#101828] hover:text-blue-600 dark:text-white cursor-pointer',
                                    ev.status === 'Completed' && 'line-through opacity-70',
                                  )}
                                >
                                  {ev.title}
                                </button>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                                  <span>{typeLabel(ev.eventType)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {ev.allDay
                                      ? 'Toute la journée'
                                      : `${ev.startTime || '—'}${ev.endTime ? ` - ${ev.endTime}` : ''}`}
                                  </span>
                                  {ev.clientName && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{ev.clientName}</span>
                                    </>
                                  )}
                                  {ev.source === 'project' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-amber-700 dark:text-amber-400">Synchronisé projet</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0">
                              <StatusText status={ev.status === 'Scheduled' ? 'Pending' : ev.status} label={STATUS_LABEL_FR[ev.status]} />
                              {ev.source !== 'project' && ev.status === 'Scheduled' && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(ev, 'Completed')}
                                  title="Marquer comme terminé"
                                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 cursor-pointer"
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(ev)}
                                title="Modifier"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {ev.source !== 'project' && (
                                <button
                                  type="button"
                                  onClick={() => setDeleting(ev)}
                                  title="Supprimer"
                                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Right Side Panel: Selected Day + Upcoming */}
        <div className="xl:col-span-4 2xl:col-span-3 space-y-5">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500">Journée sélectionnée</p>
                <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white tabular-nums">
                  {formatDisplayDate(selectedDate, 'DD MMM YYYY', language)}
                </h3>
              </div>
              <Button size="icon" variant="outline" onClick={() => openCreateModal(selectedDate, 'meeting')} title="Ajouter un événement ce jour">
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center dark:border-slate-800">
                <p className="text-xs text-slate-500">Aucun élément prévu ce jour.</p>
                <button
                  type="button"
                  onClick={() => openCreateModal(selectedDate, 'appointment')}
                  className="mt-2 text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                >
                  Planifier un rendez-vous
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {selectedDayEvents.map((ev) => (
                  <button
                    key={`${ev.source}-${ev.id}`}
                    type="button"
                    onClick={() => setViewing(ev)}
                    className="w-full rounded-lg border border-slate-200/80 p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: ev.color }}
                      >
                        {typeLabel(ev.eventType)}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {ev.allDay ? 'Journée' : ev.startTime || '—'}
                      </span>
                    </div>
                    <p
                      className={cn(
                        'mt-1 text-sm font-semibold text-[#101828] dark:text-white',
                        ev.status === 'Completed' && 'line-through opacity-65',
                      )}
                    >
                      {ev.title}
                    </p>
                    {(ev.clientName || ev.location) && (
                      <p className="mt-1 text-xs text-slate-500 truncate">
                        {[ev.clientName, ev.location].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 font-display text-sm font-semibold text-[#101828] dark:text-white">
              Prochains rendez-vous & échéances
            </h3>
            {upcomingEvents.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                Aucune échéance ou réunion à venir.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingEvents.map((ev) => (
                  <button
                    key={`up-${ev.source}-${ev.id}`}
                    type="button"
                    onClick={() => {
                      setSelectedDate(ev.startDate);
                      setCursorDate(parseISO(ev.startDate));
                      setViewing(ev);
                    }}
                    className="flex w-full items-start justify-between gap-2 py-2.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded px-1 -mx-1 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#101828] dark:text-white">
                        {ev.title}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {typeLabel(ev.eventType)}
                        {ev.clientName ? ` · ${ev.clientName}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {formatDisplayDate(ev.startDate, 'DD MMM YYYY', language)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {view === 'month' && (
            <p className="px-1 text-xs text-slate-400 leading-relaxed">
              Astuce : glissez-déposez un événement sur une autre case du calendrier pour le replanifier instantanément.
            </p>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Modifier : ${editing.title}` : 'Planifier un événement'}
        description="Enregistrez un rendez-vous client, une réunion interne ou une échéance."
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Field label="Titre" required>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Ex. Point stratégique SEO — Client Atlas"
                  required
                />
              </Field>
            </div>

            <Field label="Type d’événement">
              <Select
                value={form.eventType}
                onChange={(e) => {
                  const nextType = e.target.value as CalendarEvent['eventType'];
                  setForm((f) => ({
                    ...f,
                    eventType: nextType,
                    color: TYPE_META[nextType].defaultColor,
                    allDay: nextType === 'deadline' ? true : f.allDay,
                  }));
                }}
              >
                <option value="appointment">Rendez-vous client</option>
                <option value="meeting">Réunion d’équipe</option>
                <option value="deadline">Échéance</option>
              </Select>
            </Field>

            <Field label="Priorité">
              <Select
                value={form.priority}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as CalendarEvent['priority'] }))}
              >
                <option value="Low">Basse</option>
                <option value="Normal">Normale</option>
                <option value="High">Haute</option>
              </Select>
            </Field>

            <Field label="Date de début" required>
              <Input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value, endDate: f.endDate < e.target.value ? e.target.value : f.endDate }))}
                required
              />
            </Field>

            <Field label="Date de fin">
              <Input
                type="date"
                value={form.endDate}
                min={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
              />
            </Field>
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.allDay}
              onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            Journée entière
          </label>

          {!form.allDay && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Heure de début">
                <Input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                />
              </Field>
              <Field label="Heure de fin">
                <Input
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Client associé">
              <Select
                value={form.clientId}
                onChange={(e) => setForm((f) => ({ ...f, clientId: e.target.value }))}
              >
                <option value="">Aucun client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Collaborateur">
              <Select
                value={form.employeeId}
                onChange={(e) => setForm((f) => ({ ...f, employeeId: e.target.value }))}
              >
                <option value="">Non assigné</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.firstName} {emp.lastName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Projet lié">
              <Select
                value={form.projectId}
                onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value }))}
              >
                <option value="">Aucun projet</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Lieu / Salle">
              <Input
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                placeholder="Ex. Bureau Expert Digital ou Visio"
              />
            </Field>
            <Field label="Lien visioconférence">
              <Input
                value={form.meetingUrl}
                onChange={(e) => setForm((f) => ({ ...f, meetingUrl: e.target.value }))}
                placeholder="https://meet.google.com/..."
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <Field label="Statut">
              <Select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as CalendarEvent['status'] }))}
              >
                <option value="Scheduled">Planifié</option>
                <option value="Completed">Terminé</option>
                <option value="Cancelled">Annulé</option>
              </Select>
            </Field>
            <Field label="Couleur">
              <div className="flex items-center gap-2 pt-1">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, color: hex }))}
                    aria-label={hex}
                    style={{ backgroundColor: hex }}
                    className={cn(
                      'h-7 w-7 rounded-full transition-transform cursor-pointer',
                      form.color === hex && 'ring-2 ring-offset-2 ring-slate-400 scale-105',
                    )}
                  />
                ))}
              </div>
            </Field>
          </div>

          <Field label="Description / ordre du jour">
            <Textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Points à aborder, livrables attendus..."
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? 'Mettre à jour' : 'Enregistrer'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Event Details Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing?.title ?? ''}
        description={
          viewing
            ? `${viewing.eventCode} · ${typeLabel(viewing.eventType)} · Priorité ${PRIORITY_LABEL_FR[viewing.priority]}`
            : undefined
        }
        size="md"
      >
        {viewing && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusText
                status={viewing.status === 'Scheduled' ? 'Pending' : viewing.status}
                label={STATUS_LABEL_FR[viewing.status]}
              />
              {viewing.source === 'project' && (
                <span className="text-xs text-amber-700 dark:text-amber-400">
                  Échéance synchronisée automatiquement depuis le projet
                </span>
              )}
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                <span className="tabular-nums">
                  {formatDisplayDate(viewing.startDate, dateFormat, language)}
                  {viewing.allDay
                    ? ' · Toute la journée'
                    : viewing.startTime
                      ? ` · ${viewing.startTime}${viewing.endTime ? ` → ${viewing.endTime}` : ''}`
                      : ''}
                </span>
              </div>

              {viewing.location && (
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>{viewing.location}</span>
                </div>
              )}

              {safeExternalUrl(viewing.meetingUrl) && (
                <div className="flex items-center gap-2.5">
                  <Video className="h-4 w-4 text-blue-600 shrink-0" />
                  <a
                    href={safeExternalUrl(viewing.meetingUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    Rejoindre la visioconférence
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              {viewing.clientName && (
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <Briefcase className="h-4 w-4 text-slate-400 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      if (viewing.clientId) {
                        setViewing(null);
                        setActiveRoute('clients');
                        setSelectedClientId(viewing.clientId);
                      }
                    }}
                    className="font-medium hover:text-blue-600 cursor-pointer"
                  >
                    {viewing.clientName}
                  </button>
                </div>
              )}

              {viewing.employeeName && (
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <Users className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>{viewing.employeeName}</span>
                </div>
              )}

              {viewing.projectTitle && (
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200">
                  <FolderKanban className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>{viewing.projectTitle}</span>
                </div>
              )}
            </div>

            {viewing.description && (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="text-xs text-slate-400 mb-1">Description</p>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {viewing.description}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                {viewing.source !== 'project' && viewing.status === 'Scheduled' && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(viewing, 'Completed')}>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Terminer
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleStatusChange(viewing, 'Cancelled')}>
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      Annuler
                    </Button>
                  </>
                )}
                {viewing.source !== 'project' && viewing.status !== 'Scheduled' && (
                  <Button size="sm" variant="outline" onClick={() => handleStatusChange(viewing, 'Scheduled')}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Replanifier
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => openEditModal(viewing)}>
                  <Pencil className="h-3.5 w-3.5" />
                  {viewing.source === 'project' ? 'Créer un suivi' : 'Modifier'}
                </Button>
                {viewing.source !== 'project' && (
                  <Button size="sm" variant="danger" onClick={() => setDeleting(viewing)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    Supprimer
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={saving}
        title="Supprimer cet événement"
        message={
          deleting
            ? `Êtes-vous sûr de vouloir supprimer définitivement « ${deleting.title} » du calendrier ?`
            : ''
        }
      />
    </div>
  );
}
