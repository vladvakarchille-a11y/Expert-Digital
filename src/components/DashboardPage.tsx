import { useEffect, useState } from 'react';
import {
  Users,
  Briefcase,
  FolderKanban,
  Wallet,
  TrendingUp,
  TrendingDown,
  Clock,
  CheckCircle2,
  Package,
  Plus,
  BarChart3,
  CalendarClock,
  Activity as ActivityIcon,
  Info,
  CreditCard,
  FileText,
  Receipt,
  FolderOpen,
  ShieldCheck,
  Sparkles,
  PenTool,
  ArrowLeftRight,
  Bell,
} from 'lucide-react';
import { canAccessRoute } from '../lib/permissions.ts';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency, formatDisplayDate, todayISO } from '../lib/utils.ts';
import type { Client, DashboardData, Employee, ServicePackage } from '../types/models.ts';
import {
  AnimatedNumber,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusText,
  Textarea,
} from './ui/primitives.tsx';

export function DashboardPage() {
  const {
    profile,
    currency,
    dateFormat,
    language,
    refreshToken,
    triggerRefresh,
    setActiveRoute,
    setSelectedClientId,
    setQuickCreateMode,
    quickCreateMode,
  } = useApp();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Project quick-create modal state
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [clientsList, setClientsList] = useState<Client[]>([]);
  const [employeesList, setEmployeesList] = useState<Employee[]>([]);
  const [packagesList, setPackagesList] = useState<ServicePackage[]>([]);
  const [submittingProject, setSubmittingProject] = useState(false);
  const [projectForm, setProjectForm] = useState({
    title: '',
    description: '',
    clientId: '',
    packageId: '',
    employeeId: '',
    status: 'Active',
    budget: '',
    startDate: todayISO(),
    deadline: '',
  });

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    authFetch('/api/dashboard')
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Erreur de chargement du tableau de bord.');
        }
        return res.json();
      })
      .then((json: DashboardData) => {
        if (mounted) setData(json);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Erreur inattendue.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [refreshToken]);

  useEffect(() => {
    if (quickCreateMode === 'project') {
      openProjectModal();
      setQuickCreateMode(null);
    }
  }, [quickCreateMode, setQuickCreateMode]);

  const openProjectModal = async () => {
    try {
      const [cRes, eRes, pRes] = await Promise.all([
        authFetch('/api/clients'),
        authFetch('/api/employees'),
        authFetch('/api/packages'),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setClientsList(d.clients ?? []);
      }
      if (eRes.ok) {
        const d = await eRes.json();
        setEmployeesList(d.employees ?? []);
      }
      if (pRes.ok) {
        const d = await pRes.json();
        setPackagesList(d.packages ?? []);
      }
    } catch {
      // handled silently
    }
    setProjectForm({
      title: '',
      description: '',
      clientId: '',
      packageId: '',
      employeeId: '',
      status: 'Active',
      budget: '',
      startDate: todayISO(),
      deadline: '',
    });
    setProjectModalOpen(true);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectForm.title.trim() || !projectForm.clientId) {
      toast.error('Veuillez renseigner le titre et sélectionner un client.');
      return;
    }
    setSubmittingProject(true);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          ...projectForm,
          clientId: Number(projectForm.clientId),
          packageId: projectForm.packageId ? Number(projectForm.packageId) : null,
          employeeId: projectForm.employeeId ? Number(projectForm.employeeId) : null,
          budget: projectForm.budget ? Number(projectForm.budget) : 0,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de créer le projet.');
      }
      toast.success('Projet créé avec succès.');
      setProjectModalOpen(false);
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setSubmittingProject(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[116px] rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-[320px] rounded-xl" />
          <Skeleton className="h-[320px] rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <Button size="sm" variant="outline" className="mt-4" onClick={triggerRefresh}>
          Réessayer
        </Button>
      </Card>
    );
  }

  const kpis = data?.kpis ?? {
    totalClients: 0,
    clientsDelta: null,
    totalEmployees: 0,
    employeesDelta: null,
    activeProjects: 0,
    totalRevenue: 0,
    revenueDelta: null,
    monthlyRevenue: 0,
    monthlyRevenueDelta: null,
    pendingPayments: 0,
    pendingPaymentsCount: 0,
    completedProjects: 0,
    activePackages: 0,
  };

  const kpiCards = [
    {
      label: language === 'en' ? 'Total Clients' : 'Total Clients',
      value: kpis.totalClients,
      delta: kpis.clientsDelta,
      icon: Briefcase,
      tooltip: 'Nombre total de clients enregistrés dans la base de données.',
      color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
    },
    {
      label: language === 'en' ? 'Total Employees' : 'Total Employés',
      value: kpis.totalEmployees,
      delta: kpis.employeesDelta,
      icon: Users,
      tooltip: 'Effectif total du personnel enregistré chez Expert Digital.',
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
    },
    {
      label: language === 'en' ? 'Active Projects' : 'Projets Actifs',
      value: kpis.activeProjects,
      delta: null,
      icon: FolderKanban,
      tooltip: 'Projets actuellement en cours de réalisation.',
      color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400',
    },
    {
      label: language === 'en' ? 'Total Revenue' : 'Revenu Total',
      value: kpis.totalRevenue,
      delta: kpis.revenueDelta,
      isCurrency: true,
      icon: Wallet,
      tooltip: 'Somme cumulée des paiements encaissés et contrats payés.',
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
    },
    {
      label: language === 'en' ? 'Monthly Revenue' : 'Revenu Mensuel',
      value: kpis.monthlyRevenue,
      delta: kpis.monthlyRevenueDelta,
      isCurrency: true,
      icon: TrendingUp,
      tooltip: 'Revenus encaissés durant le mois en cours.',
      color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/60 dark:text-sky-400',
    },
    {
      label: language === 'en' ? 'Pending Payments' : 'Paiements en Attente',
      value: kpis.pendingPayments,
      delta: null,
      isCurrency: true,
      sub: `${kpis.pendingPaymentsCount} dossier${kpis.pendingPaymentsCount > 1 ? 's' : ''}`,
      icon: Clock,
      tooltip: 'Montant total des paiements en attente ou partiellement réglés.',
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
    },
    {
      label: language === 'en' ? 'Completed Projects' : 'Projets Terminés',
      value: kpis.completedProjects,
      delta: null,
      icon: CheckCircle2,
      tooltip: 'Nombre total de projets livrés et clôturés.',
      color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-400',
    },
    {
      label: language === 'en' ? 'Active Packs' : 'Packs Actifs',
      value: kpis.activePackages,
      delta: null,
      icon: Package,
      tooltip: 'Offres de services actuellement actives dans Nos Packs.',
      color: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
    },
  ];

  const hasRevenueData = (data?.revenueEvolution ?? []).some((d) => d.current > 0 || d.previous > 0);
  const hasClientGrowthData = (data?.clientGrowth ?? []).some((d) => d.clients > 0);
  const hasServiceDist = (data?.serviceDistribution ?? []).some((d) => d.value > 0);
  const hasProjectData = (data?.projectStatus ?? []).some((d) => d.value > 0);
  const hasPerformanceData = (data?.monthlyPerformance ?? []).some(
    (d) => d.revenue > 0 || d.expenses > 0,
  );

  return (
    <div className="space-y-6">
      {/* Intro & Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Agency Overview' : 'Vue d’ensemble'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {language === 'en'
              ? 'Live indicators synchronized with your PostgreSQL records.'
              : 'Indicateurs calculés en temps réel à partir de vos données enregistrées.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessRoute(profile?.role, 'clients') && profile?.role !== 'employee' && (
            <Button
              size="sm"
              onClick={() => {
                setQuickCreateMode('client');
                setActiveRoute('clients');
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Nouveau client
            </Button>
          )}
          {profile?.role === 'admin' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setQuickCreateMode('employee');
                setActiveRoute('employees');
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Nouvel employé
            </Button>
          )}
          {profile?.role !== 'employee' && (
            <Button size="sm" variant="outline" onClick={openProjectModal}>
              <Plus className="h-3.5 w-3.5" />
              Nouveau projet
            </Button>
          )}
          {canAccessRoute(profile?.role, 'quotes') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('quotes')}>
              <FileText className="h-3.5 w-3.5" />
              Devis
            </Button>
          )}
          {canAccessRoute(profile?.role, 'invoices') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('invoices')}>
              <Receipt className="h-3.5 w-3.5" />
              Facturation
            </Button>
          )}
          {canAccessRoute(profile?.role, 'payments') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('payments')}>
              <CreditCard className="h-3.5 w-3.5" />
              Paiements
            </Button>
          )}
          {canAccessRoute(profile?.role, 'finances') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('finances')}>
              <Wallet className="h-3.5 w-3.5" />
              Finances
            </Button>
          )}
          {canAccessRoute(profile?.role, 'storage') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('storage')}>
              <FolderOpen className="h-3.5 w-3.5" />
              Stockage
            </Button>
          )}
          {canAccessRoute(profile?.role, 'calendar') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('calendar')}>
              <CalendarClock className="h-3.5 w-3.5" />
              Calendrier
            </Button>
          )}
          {canAccessRoute(profile?.role, 'reports') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('reports')}>
              <BarChart3 className="h-3.5 w-3.5" />
              Rapports
            </Button>
          )}
          {canAccessRoute(profile?.role, 'notifications') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('notifications')}>
              <Bell className="h-3.5 w-3.5" />
              Notifications
            </Button>
          )}
          {canAccessRoute(profile?.role, 'data') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('data')}>
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Import / Export
            </Button>
          )}
          {canAccessRoute(profile?.role, 'assistant') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('assistant')}>
              <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              Assistant IA
            </Button>
          )}
          {canAccessRoute(profile?.role, 'studio') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('studio')}>
              <PenTool className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              Studio IA
            </Button>
          )}
          {canAccessRoute(profile?.role, 'users') && (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('users')}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Utilisateurs
            </Button>
          )}
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card
              key={card.label}
              title={card.tooltip}
              className="group p-5 transition-all duration-150 hover:border-slate-300 dark:hover:border-slate-700"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400 truncate">
                      {card.label}
                    </span>
                    <Info className="h-3.5 w-3.5 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </div>
                  <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
                    <AnimatedNumber
                      value={card.value}
                      formatFn={card.isCurrency ? (v) => formatCurrency(v, currency) : undefined}
                    />
                  </div>
                </div>
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.color}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2 text-xs">
                {card.delta !== null && card.delta !== undefined ? (
                  <span
                    className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                      card.delta >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {card.delta >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {card.delta >= 0 ? `+${card.delta}%` : `${card.delta}%`}
                    <span className="font-normal text-slate-400 ml-0.5">vs mois préc.</span>
                  </span>
                ) : card.sub ? (
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">{card.sub}</span>
                ) : (
                  <span className="text-slate-400">Données en direct</span>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Card className="p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                Évolution du chiffre d’affaires
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Comparaison mensuelle sur les 12 derniers mois
              </p>
            </div>
          </div>
          <div className="h-[260px] w-full">
            {hasRevenueData ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data?.revenueEvolution} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    formatter={(val) => formatCurrency(Number(val ?? 0), currency)}
                    contentStyle={{
                      borderRadius: 10,
                      border: '1px solid #E2E8F0',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="current"
                    name="Période actuelle"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="previous"
                    name="Année précédente"
                    stroke="#94A3B8"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={TrendingUp}
                title="Aucune donnée de revenu"
                description="Les courbes se rempliront automatiquement dès l’enregistrement de vos premiers paiements ou contrats payés."
              />
            )}
          </div>
        </Card>

        <Card className="p-5 xl:col-span-5">
          <div className="mb-4">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Croissance du portefeuille clients
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total cumulé et acquisitions mensuelles
            </p>
          </div>
          <div className="h-[260px] w-full">
            {hasClientGrowthData ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data?.clientGrowth} margin={{ top: 5, right: 10, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="clientGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="clients"
                    name="Clients cumulés"
                    stroke="#7C3AED"
                    strokeWidth={2.25}
                    fillOpacity={1}
                    fill="url(#clientGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={Briefcase}
                title="Portefeuille vide"
                description="Ajoutez votre premier client pour visualiser la courbe de croissance."
                actionLabel="Ajouter un client"
                onAction={() => {
                  setQuickCreateMode('client');
                  setActiveRoute('clients');
                }}
              />
            )}
          </div>
        </Card>
      </div>

      {/* Secondary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-5">
          <div className="mb-3">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Répartition des services
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Clients attribués par pack</p>
          </div>
          <div className="h-[240px]">
            {hasServiceDist ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.serviceDistribution.filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="code"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {data?.serviceDistribution
                      .filter((d) => d.value > 0)
                      .map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                  </Pie>
                  <Tooltip
                    formatter={(val, _name, item) => [
                      `${val} client(s) (${item?.payload?.percentage ?? 0}%)`,
                      item?.payload?.name ?? '',
                    ]}
                    contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={Package}
                title="Aucune répartition"
                description="Assignez un pack à vos clients pour afficher la distribution."
              />
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Statut des projets
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Actifs, terminés, en attente, annulés</p>
          </div>
          <div className="h-[240px]">
            {hasProjectData ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.projectStatus.filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {data?.projectStatus
                      .filter((d) => d.value > 0)
                      .map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={FolderKanban}
                title="Aucun projet"
                description="Créez votre premier projet client pour suivre son avancement."
                actionLabel="Créer un projet"
                onAction={openProjectModal}
              />
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Performance mensuelle
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Revenus, charges & résultat net</p>
          </div>
          <div className="h-[240px]">
            {hasPerformanceData ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(data?.monthlyPerformance ?? []).slice(-6)}
                  margin={{ top: 5, right: 5, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => formatCurrency(Number(val ?? 0), currency)}
                    contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="revenue" name="Revenus" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Charges" fill="#64748B" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name="Résultat" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={BarChart3}
                title="En attente d’opérations"
                description="Les barres revenus/charges apparaîtront dès vos premières écritures."
              />
            )}
          </div>
        </Card>
      </div>

      {/* Activity & Recent Records Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* Recent Clients */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Clients récents
            </h3>
            <button
              type="button"
              onClick={() => setActiveRoute('clients')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Voir tout
            </button>
          </div>
          {!data?.recentClients.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucun client enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentClients.map((client) => (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => {
                    setActiveRoute('clients');
                    setSelectedClientId(client.id);
                  }}
                  className="flex w-full items-center justify-between py-2.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-[#101828] dark:text-white">
                      {client.companyName}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {client.packageCode || 'Sans pack'} · {formatDisplayDate(client.registrationDate, dateFormat, language)}
                    </p>
                  </div>
                  <StatusText status={client.paymentStatus} />
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* Recent Employees */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Personnel récent
            </h3>
            <button
              type="button"
              onClick={() => setActiveRoute('employees')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Voir tout
            </button>
          </div>
          {!data?.recentEmployees.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucun employé enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentEmployees.map((emp) => (
                <div key={emp.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-[#101828] dark:text-white">
                      {emp.firstName} {emp.lastName}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {emp.position} · {emp.department}
                    </p>
                  </div>
                  <StatusText status={emp.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Latest Projects */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Derniers projets
            </h3>
            <button
              type="button"
              onClick={openProjectModal}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              + Ajouter
            </button>
          </div>
          {!data?.latestProjects.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucun projet en cours.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.latestProjects.map((prj) => (
                <div key={prj.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-[#101828] dark:text-white">
                      {prj.title}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {prj.clientName || 'Client'} · {prj.projectCode}
                    </p>
                  </div>
                  <StatusText status={prj.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Recent Payments */}
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-slate-400" />
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Paiements récents
            </h3>
          </div>
          {!data?.recentPayments.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucun paiement enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentPayments.map((pay) => (
                <div key={pay.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-[#101828] dark:text-white">
                      {pay.clientName || pay.paymentCode}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {formatDisplayDate(pay.paymentDate, dateFormat, language)} · {pay.method}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#101828] dark:text-white tabular-nums shrink-0">
                    {formatCurrency(pay.amount, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Upcoming Deadlines */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-slate-400" />
              <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
                Échéances à venir
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('calendar')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Calendrier
            </button>
          </div>
          {!data?.upcomingDeadlines.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucune échéance planifiée.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.upcomingDeadlines.map((prj) => (
                <div key={prj.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-sm font-medium text-[#101828] dark:text-white">
                      {prj.title}
                    </p>
                    <p className="truncate text-xs text-slate-500">{prj.clientName}</p>
                  </div>
                  <span className="font-mono text-xs text-amber-700 dark:text-amber-400 tabular-nums shrink-0">
                    {formatDisplayDate(prj.deadline, dateFormat, language)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Business Activities */}
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <ActivityIcon className="h-4 w-4 text-slate-400" />
            <h3 className="font-display text-sm font-semibold text-[#101828] dark:text-white">
              Activités récentes
            </h3>
          </div>
          {!data?.activities.length ? (
            <p className="py-6 text-center text-xs text-slate-500">Aucune activité enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.activities.slice(0, 5).map((act) => (
                <div key={act.id} className="py-2.5">
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">{act.description}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                    {formatDisplayDate(act.createdAt, 'DD MMM YYYY', language)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Create Project Modal */}
      <Modal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        title="Nouveau projet client"
        description="Associez un projet à un client, un pack de service et un responsable."
        size="lg"
      >
        {clientsList.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title="Aucun client disponible"
            description="Vous devez d’abord enregistrer un client avant de créer un projet."
            actionLabel="Aller vers Clients"
            onAction={() => {
              setProjectModalOpen(false);
              setQuickCreateMode('client');
              setActiveRoute('clients');
            }}
          />
        ) : (
          <form onSubmit={handleCreateProject} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Titre du projet" required>
                <Input
                  value={projectForm.title}
                  onChange={(e) => setProjectForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Ex. Refonte site e-commerce"
                  required
                />
              </Field>
              <Field label="Client" required>
                <Select
                  value={projectForm.clientId}
                  onChange={(e) => setProjectForm((f) => ({ ...f, clientId: e.target.value }))}
                  required
                >
                  <option value="">Sélectionner un client...</option>
                  {clientsList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName} ({c.clientCode})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Pack associé">
                <Select
                  value={projectForm.packageId}
                  onChange={(e) => setProjectForm((f) => ({ ...f, packageId: e.target.value }))}
                >
                  <option value="">Aucun pack</option>
                  {packagesList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Responsable interne">
                <Select
                  value={projectForm.employeeId}
                  onChange={(e) => setProjectForm((f) => ({ ...f, employeeId: e.target.value }))}
                >
                  <option value="">Non assigné</option>
                  {employeesList.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Statut">
                <Select
                  value={projectForm.status}
                  onChange={(e) => setProjectForm((f) => ({ ...f, status: e.target.value }))}
                >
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
                  value={projectForm.budget}
                  onChange={(e) => setProjectForm((f) => ({ ...f, budget: e.target.value }))}
                  placeholder="0.00"
                />
              </Field>
              <Field label="Date de début" required>
                <Input
                  type="date"
                  value={projectForm.startDate}
                  onChange={(e) => setProjectForm((f) => ({ ...f, startDate: e.target.value }))}
                  required
                />
              </Field>
              <Field label="Échéance">
                <Input
                  type="date"
                  value={projectForm.deadline}
                  onChange={(e) => setProjectForm((f) => ({ ...f, deadline: e.target.value }))}
                />
              </Field>
            </div>
            <Field label="Description">
              <Textarea
                rows={3}
                value={projectForm.description}
                onChange={(e) => setProjectForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Objectifs et livrables clés..."
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setProjectModalOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" loading={submittingProject}>
                Enregistrer le projet
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
