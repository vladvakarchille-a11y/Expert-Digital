import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  Package,
  BarChart3,
  Settings,
  Search,
  Bell,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  LogOut,
  Sun,
  Moon,
  User as UserIcon,
  Calendar,
  FileText,
  Receipt,
  CreditCard,
  Wallet,
  FolderOpen,
  ShieldCheck,
  Sparkles,
  PenTool,
  ArrowLeftRight,
  UserPlus,
  CalendarClock,
  CheckSquare,
  CheckCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { BrandLogo } from './ui/BrandLogo.tsx';
import { authFetch } from '../lib/firebase.ts';
import { cn, formatDisplayDate, getInitials, safeImageUrl } from '../lib/utils.ts';
import { canAccessRoute, getRoleLabel } from '../lib/permissions.ts';
import type {
  AppRoute,
  NotificationCategory,
  NotificationItem,
  NotificationsResponse,
  NotificationsSummary,
  SearchResults,
} from '../types/models.ts';

interface NavItem {
  id: AppRoute;
  labelFr: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', labelFr: 'Tableau de bord', labelEn: 'Dashboard', icon: LayoutDashboard },
  { id: 'employees', labelFr: 'Personnels Expert Digital', labelEn: 'Employees', icon: Users },
  { id: 'clients', labelFr: 'Clients', labelEn: 'Clients', icon: Briefcase },
  { id: 'quotes', labelFr: 'Devis', labelEn: 'Quotes', icon: FileText },
  { id: 'invoices', labelFr: 'Facturation', labelEn: 'Invoices', icon: Receipt },
  { id: 'payments', labelFr: 'Paiements', labelEn: 'Payments', icon: CreditCard },
  { id: 'finances', labelFr: 'Finances', labelEn: 'Finances', icon: Wallet },
  { id: 'storage', labelFr: 'Stockage', labelEn: 'Storage', icon: FolderOpen },
  { id: 'calendar', labelFr: 'Calendrier', labelEn: 'Calendar', icon: Calendar },
  { id: 'packages', labelFr: 'Nos Packs', labelEn: 'Packages', icon: Package },
  { id: 'reports', labelFr: 'Rapports', labelEn: 'Reports', icon: BarChart3 },
  { id: 'notifications', labelFr: 'Notifications', labelEn: 'Notifications', icon: Bell },
  { id: 'data', labelFr: 'Import / Export', labelEn: 'Import / Export', icon: ArrowLeftRight },
  { id: 'assistant', labelFr: 'Assistant IA', labelEn: 'AI Assistant', icon: Sparkles },
  { id: 'studio', labelFr: 'Studio IA', labelEn: 'AI Studio', icon: PenTool },
  { id: 'users', labelFr: 'Utilisateurs', labelEn: 'Users', icon: ShieldCheck },
  { id: 'settings', labelFr: 'Paramètres', labelEn: 'Settings', icon: Settings },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    profile,
    settings,
    activeRoute,
    setActiveRoute,
    setSelectedClientId,
    handleLogout,
    language,
    theme,
    toggleTheme,
    refreshToken,
    triggerRefresh,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'all' | NotificationCategory>('all');
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsList, setNotificationsList] = useState<NotificationItem[]>([]);
  const [notifSummary, setNotifSummary] = useState<NotificationsSummary>({
    total: 0,
    unread: 0,
    critical: 0,
    dismissed: 0,
    byCategory: { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 },
    unreadByCategory: { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 },
  });

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const visibleNavItems = NAV_ITEMS.filter((item) => canAccessRoute(profile?.role, item.id));
  const currentNav = visibleNavItems.find((i) => i.id === activeRoute) ?? visibleNavItems[0] ?? NAV_ITEMS[0];
  const pageTitle = language === 'en' ? currentNav.labelEn : currentNav.labelFr;
  const roleLabel = getRoleLabel(profile?.role, language);

  const formattedToday = formatDisplayDate(new Date(), 'DD MMM YYYY', language);

  // Close popovers on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Load live notifications + poll every 60s
  useEffect(() => {
    let active = true;
    const loadNotifs = () => {
      authFetch('/api/notifications?status=active')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: NotificationsResponse | null) => {
          if (active && data) {
            setNotificationsList(data.notifications ?? []);
            if (data.summary) setNotifSummary(data.summary);
          }
        })
        .catch(() => {});
    };
    loadNotifs();
    const timer = setInterval(loadNotifs, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshToken]);

  const handleOpenNotifFromPopover = (item: NotificationItem) => {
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
    setNotifOpen(false);
    const target = canAccessRoute(profile?.role, item.route) ? item.route : 'notifications';
    navigate(target);
  };

  const handleMarkAllReadFromPopover = async () => {
    try {
      const res = await authFetch('/api/notifications/mark-all-read', {
        method: 'POST',
        body: JSON.stringify(notifTab !== 'all' ? { category: notifTab } : {}),
      });
      if (res.ok) triggerRefresh();
    } catch {
      // silent
    }
  };

  // Debounced live global search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data);
          setSearchOpen(true);
        }
      } catch {
        // silent
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const navigate = (route: AppRoute) => {
    setActiveRoute(route);
    setSelectedClientId(null);
    setMobileOpen(false);
  };

  const avatar = safeImageUrl(profile?.avatarUrl);
  const companyLogo = safeImageUrl(settings?.logoUrl);
  const hasSearchHits =
    searchResults &&
    (searchResults.clients.length > 0 ||
      searchResults.employees.length > 0 ||
      searchResults.projects.length > 0 ||
      searchResults.packages.length > 0 ||
      (searchResults.events?.length ?? 0) > 0 ||
      (searchResults.quotes?.length ?? 0) > 0 ||
      (searchResults.invoices?.length ?? 0) > 0 ||
      (searchResults.documents?.length ?? 0) > 0);

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#101828] dark:bg-[#0B1120] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 border-r border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900 transition-[width] duration-200 ease-out sticky top-0 h-screen z-30',
          collapsed ? 'w-[72px]' : 'w-[256px]',
        )}
      >
        <div className={cn('flex h-16 items-center border-b border-slate-200/80 dark:border-slate-800', collapsed ? 'justify-center px-2' : 'justify-between px-5')}>
          <button type="button" onClick={() => navigate('dashboard')} className="cursor-pointer min-w-0 text-left">
            <BrandLogo
              collapsed={collapsed}
              logoUrl={companyLogo}
              companyName={settings?.companyName || 'Expert Digital'}
            />
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Réduire le menu"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center pt-3">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Déplier le menu"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            const label = language === 'en' ? item.labelEn : item.labelFr;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                title={collapsed ? label : undefined}
                className={cn(
                  'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] font-medium transition-colors duration-150 cursor-pointer',
                  collapsed && 'justify-center px-0',
                  active
                    ? 'bg-[#101828] text-white dark:bg-blue-600 dark:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white',
                )}
              >
                <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-blue-400 dark:text-white' : 'text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200')} />
                {!collapsed && <span className="truncate whitespace-nowrap flex-1 text-left">{label}</span>}
                {!collapsed && item.id === 'notifications' && notifSummary.unread > 0 && (
                  <span
                    className={cn(
                      'inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[10.5px] font-semibold tabular-nums',
                      notifSummary.critical > 0
                        ? 'bg-rose-500 text-white'
                        : active
                          ? 'bg-white/20 text-white'
                          : 'bg-blue-600 text-white',
                    )}
                  >
                    {notifSummary.unread > 99 ? '99+' : notifSummary.unread}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? (language === 'en' ? 'Sign out' : 'Déconnexion') : undefined}
            className={cn(
              'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer',
              collapsed && 'justify-center px-0',
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="whitespace-nowrap">{language === 'en' ? 'Sign out' : 'Déconnexion'}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-[#101828]/50 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-y-0 left-0 flex w-[272px] flex-col bg-white border-r border-slate-200 dark:bg-slate-900 dark:border-slate-800"
            >
              <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
                <BrandLogo logoUrl={companyLogo} companyName={settings?.companyName || 'Expert Digital'} />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Fermer le menu"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  const label = language === 'en' ? item.labelEn : item.labelFr;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                        active
                          ? 'bg-[#101828] text-white dark:bg-blue-600'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="border-t border-slate-200 p-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{language === 'en' ? 'Sign out' : 'Déconnexion'}</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold tracking-tight text-[#101828] truncate dark:text-white">
              {pageTitle}
            </h1>
          </div>

          {/* Search bar */}
          <div ref={searchRef} className="relative hidden md:block flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => searchQuery.trim().length >= 2 && setSearchOpen(true)}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'en' ? 'Search clients, staff, packs...' : 'Rechercher clients, personnel, packs...'}
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-sm text-[#101828] placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchOpen && searchResults && (
              <div className="absolute left-0 right-0 top-11 z-40 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {!hasSearchHits ? (
                  <p className="px-3 py-4 text-center text-xs text-slate-500">Aucun résultat trouvé.</p>
                ) : (
                  <div className="max-h-80 overflow-y-auto space-y-2">
                    {searchResults.clients.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Clients</p>
                        {searchResults.clients.map((item) => (
                          <button
                            key={`c-${item.id}`}
                            type="button"
                            onClick={() => {
                              setActiveRoute('clients');
                              setSelectedClientId(item.id);
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.employees.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Personnel</p>
                        {searchResults.employees.map((item) => (
                          <button
                            key={`e-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('employees');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.packages.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Packs</p>
                        {searchResults.packages.map((item) => (
                          <button
                            key={`p-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('packages');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.projects.length > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Projets</p>
                        {searchResults.projects.map((item) => (
                          <button
                            key={`pr-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('dashboard');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {(searchResults.events?.length ?? 0) > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Calendrier</p>
                        {searchResults.events.map((item) => (
                          <button
                            key={`ev-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('calendar');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {(searchResults.quotes?.length ?? 0) > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Devis</p>
                        {searchResults.quotes.map((item) => (
                          <button
                            key={`q-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('quotes');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {(searchResults.invoices?.length ?? 0) > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Facturation</p>
                        {searchResults.invoices.map((item) => (
                          <button
                            key={`inv-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('invoices');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {(searchResults.documents?.length ?? 0) > 0 && (
                      <div>
                        <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400">Stockage</p>
                        {(searchResults.documents ?? []).map((item) => (
                          <button
                            key={`doc-${item.id}`}
                            type="button"
                            onClick={() => {
                              navigate('storage');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[#101828] dark:text-white">{item.label}</span>
                            <span className="text-xs text-slate-500">{item.sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right tools */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden xl:inline-flex items-center gap-1.5 text-xs text-slate-500 pr-2 tabular-nums whitespace-nowrap dark:text-slate-400">
              <Calendar className="h-3.5 w-3.5" />
              {formattedToday}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {notifSummary.unread > 0 && (
                  <span
                    className={cn(
                      'absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white tabular-nums',
                      notifSummary.critical > 0 ? 'bg-rose-500' : 'bg-blue-600',
                    )}
                  >
                    {notifSummary.unread > 9 ? '9+' : notifSummary.unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 top-11 z-40 w-[340px] sm:w-[376px] rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#101828] dark:text-white">
                        {language === 'en' ? 'Notifications' : 'Notifications'}
                      </span>
                      {notifSummary.unread > 0 && (
                        <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                          {notifSummary.unread} non lue{notifSummary.unread > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    {notifSummary.unread > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllReadFromPopover}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Tout lire
                      </button>
                    )}
                  </div>

                  {/* Category filter tabs */}
                  <div className="flex items-center gap-1 border-b border-slate-100 px-3 py-2 overflow-x-auto dark:border-slate-800">
                    {(
                      [
                        { id: 'all', label: 'Toutes' },
                        { id: 'new_client', label: 'Clients' },
                        { id: 'deadline', label: 'Échéances' },
                        { id: 'task', label: 'Tâches' },
                        ...(profile?.role !== 'employee' ? [{ id: 'invoice_unpaid', label: 'Impayées' }] : []),
                      ] as { id: 'all' | NotificationCategory; label: string }[]
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setNotifTab(t.id)}
                        className={cn(
                          'rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer',
                          notifTab === t.id
                            ? 'bg-[#101828] text-white dark:bg-blue-600'
                            : 'text-slate-500 hover:bg-slate-100 hover:text-[#101828] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white',
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {(() => {
                      const list = notificationsList
                        .filter((n) => notifTab === 'all' || n.category === notifTab)
                        .slice(0, 8);
                      if (list.length === 0) {
                        return (
                          <p className="px-4 py-7 text-center text-xs text-slate-500">
                            {language === 'en' ? 'No alerts in this category.' : 'Aucune alerte dans cette catégorie.'}
                          </p>
                        );
                      }
                      return list.map((item) => {
                        const IconComp =
                          item.category === 'new_client'
                            ? UserPlus
                            : item.category === 'deadline'
                              ? CalendarClock
                              : item.category === 'invoice_unpaid'
                                ? Receipt
                                : CheckSquare;
                        const iconBg =
                          item.category === 'new_client'
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                            : item.category === 'deadline'
                              ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                              : item.category === 'invoice_unpaid'
                                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                                : 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400';
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => handleOpenNotifFromPopover(item)}
                            className={cn(
                              'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer',
                              !item.isRead && !item.isCompleted && 'bg-blue-50/40 dark:bg-blue-950/20',
                            )}
                          >
                            <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', iconBg)}>
                              <IconComp className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-semibold text-[#101828] dark:text-white line-clamp-1">
                                  {item.title}
                                </p>
                                {!item.isRead && !item.isCompleted && (
                                  <span
                                    className={cn(
                                      'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                                      item.severity === 'critical' ? 'bg-rose-500' : 'bg-blue-600',
                                    )}
                                  />
                                )}
                              </div>
                              <p className="mt-0.5 text-[11.5px] leading-snug text-slate-500 dark:text-slate-400 line-clamp-2">
                                {item.message}
                              </p>
                              <p className="mt-1 text-[10.5px] text-slate-400 tabular-nums">
                                {item.dueDate
                                  ? formatDisplayDate(item.dueDate, 'DD MMM YYYY', language)
                                  : formatDisplayDate(item.createdAt, 'DD MMM YYYY', language)}
                              </p>
                            </div>
                          </button>
                        );
                      });
                    })()}
                  </div>

                  <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate('notifications');
                      }}
                      className="w-full text-center text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 cursor-pointer"
                    >
                      {language === 'en' ? 'View all notifications' : 'Voir toutes les notifications'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Admin profile dropdown */}
            <div ref={profileRef} className="relative pl-1">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2.5 rounded-lg p-1 pr-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {avatar ? (
                  <img
                    src={avatar}
                    alt={profile?.fullName || 'Admin'}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#101828] text-xs font-semibold text-white dark:bg-blue-600">
                    {getInitials(profile?.fullName || profile?.email || 'AD')}
                  </div>
                )}
                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-xs font-semibold text-[#101828] dark:text-white truncate max-w-[130px]">
                    {profile?.fullName || roleLabel}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
                    {roleLabel}
                  </p>
                </div>
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-12 z-40 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="border-b border-slate-100 px-3 py-2 mb-1 dark:border-slate-800">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                      {profile?.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>
                    <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                      {roleLabel}
                    </p>
                  </div>
                  {canAccessRoute(profile?.role, 'users') && (
                    <button
                      type="button"
                      onClick={() => {
                        navigate('users');
                        setProfileOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {language === 'en' ? 'Users & Roles' : 'Utilisateurs & Rôles'}
                    </button>
                  )}
                  {canAccessRoute(profile?.role, 'settings') && (
                    <button
                      type="button"
                      onClick={() => {
                        navigate('settings');
                        setProfileOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <UserIcon className="h-3.5 w-3.5" />
                      {language === 'en' ? 'Account settings' : 'Paramètres du compte'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {language === 'en' ? 'Sign out' : 'Déconnexion'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* View Content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeRoute}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
