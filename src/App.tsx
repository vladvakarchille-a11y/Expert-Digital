import { Toaster } from 'sonner';
import { Loader2, ShieldAlert } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { Layout } from './components/Layout.tsx';
import { DashboardPage } from './components/DashboardPage.tsx';
import { EmployeesPage } from './components/EmployeesPage.tsx';
import { ClientsPage } from './components/ClientsPage.tsx';
import { PackagesPage } from './components/PackagesPage.tsx';
import { ReportsPage } from './components/ReportsPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { CalendarPage } from './components/CalendarPage.tsx';
import { QuotesPage } from './components/QuotesPage.tsx';
import { InvoicesPage } from './components/InvoicesPage.tsx';
import { PaymentsPage } from './components/PaymentsPage.tsx';
import { FinancesPage } from './components/FinancesPage.tsx';
import { StoragePage } from './components/StoragePage.tsx';
import { UsersPage } from './components/UsersPage.tsx';
import { AssistantPage } from './components/AssistantPage.tsx';
import { ContentStudioPage } from './components/ContentStudioPage.tsx';
import { ImportExportPage } from './components/ImportExportPage.tsx';
import { NotificationsPage } from './components/NotificationsPage.tsx';
import { Button, Card } from './components/ui/primitives.tsx';
import { canAccessRoute, getRoleLabel } from './lib/permissions.ts';

function Workspace() {
  const { profile, authLoading, activeRoute, setActiveRoute, language } = useApp();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          <p className="text-sm font-medium">Chargement de l’espace Expert Digital...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginPage />;
  }

  const allowed = canAccessRoute(profile.role, activeRoute);

  return (
    <Layout>
      {!allowed ? (
        <Card className="mx-auto max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-[#101828] dark:text-white">
            Accès restreint
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Votre rôle actuel ({getRoleLabel(profile.role, language)}) ne permet pas d’accéder à ce module.
          </p>
          <Button className="mt-5" onClick={() => setActiveRoute('dashboard')}>
            Retour au tableau de bord
          </Button>
        </Card>
      ) : (
        <>
          {activeRoute === 'dashboard' && <DashboardPage />}
          {activeRoute === 'employees' && <EmployeesPage />}
          {activeRoute === 'clients' && <ClientsPage />}
          {activeRoute === 'quotes' && <QuotesPage />}
          {activeRoute === 'invoices' && <InvoicesPage />}
          {activeRoute === 'payments' && <PaymentsPage />}
          {activeRoute === 'finances' && <FinancesPage />}
          {activeRoute === 'storage' && <StoragePage />}
          {activeRoute === 'calendar' && <CalendarPage />}
          {activeRoute === 'packages' && <PackagesPage />}
          {activeRoute === 'reports' && <ReportsPage />}
          {activeRoute === 'notifications' && <NotificationsPage />}
          {activeRoute === 'data' && <ImportExportPage />}
          {activeRoute === 'assistant' && <AssistantPage />}
          {activeRoute === 'studio' && <ContentStudioPage />}
          {activeRoute === 'users' && <UsersPage />}
          {activeRoute === 'settings' && <SettingsPage />}
        </>
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Workspace />
      <Toaster position="top-right" richColors closeButton />
    </AppProvider>
  );
}
