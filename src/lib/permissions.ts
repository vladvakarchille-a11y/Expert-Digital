import type { AppRoute, UserRole } from '../types/models.ts';

export const USER_ROLES: UserRole[] = ['admin', 'manager', 'employee'];

export interface RoleDefinition {
  role: UserRole;
  labelFr: string;
  labelEn: string;
  shortLabelFr: string;
  descriptionFr: string;
  badgeClass: string;
  dotColor: string;
  allowedRoutes: AppRoute[];
  highlightsFr: string[];
}

export const ROLE_DEFINITIONS: Record<UserRole, RoleDefinition> = {
  admin: {
    role: 'admin',
    labelFr: 'Administrateur',
    labelEn: 'Administrator',
    shortLabelFr: 'Admin',
    descriptionFr:
      'Accès complet à la plateforme, aux finances, aux salaires, aux paramètres et à la gestion des utilisateurs et rôles.',
    badgeClass: 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white',
    dotColor: '#101828',
    allowedRoutes: [
      'dashboard',
      'employees',
      'clients',
      'quotes',
      'invoices',
      'payments',
      'finances',
      'storage',
      'calendar',
      'packages',
      'reports',
      'notifications',
      'data',
      'assistant',
      'studio',
      'users',
      'settings',
    ],
    highlightsFr: [
      'Gestion des utilisateurs, rôles et suspensions',
      'Paramètres de l’entreprise et audit complet',
      'Accès intégral aux finances et salaires',
      'Création, modification et suppression sur tous les modules',
    ],
  },
  manager: {
    role: 'manager',
    labelFr: 'Gestionnaire',
    labelEn: 'Manager',
    shortLabelFr: 'Gestionnaire',
    descriptionFr:
      'Pilotage commercial et opérationnel : clients, devis, facturation, paiements, finances, stockage, calendrier et rapports.',
    badgeClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    dotColor: '#2563EB',
    allowedRoutes: [
      'dashboard',
      'employees',
      'clients',
      'quotes',
      'invoices',
      'payments',
      'finances',
      'storage',
      'calendar',
      'packages',
      'reports',
      'notifications',
      'data',
      'assistant',
      'studio',
    ],
    highlightsFr: [
      'Gestion complète des clients, projets, devis et factures',
      'Suivi des paiements, dépenses, revenus et rapports',
      'Gestion du calendrier et de l’espace de stockage',
      'Pas d’accès aux paramètres globaux ni aux rôles utilisateurs',
    ],
  },
  employee: {
    role: 'employee',
    labelFr: 'Employé',
    labelEn: 'Employee',
    shortLabelFr: 'Employé',
    descriptionFr:
      'Espace d’exécution opérationnelle : calendrier, espace de stockage, consultation des clients, projets et packs.',
    badgeClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    dotColor: '#7C3AED',
    allowedRoutes: ['dashboard', 'clients', 'storage', 'calendar', 'packages', 'notifications', 'assistant', 'studio'],
    highlightsFr: [
      'Consultation des clients, projets et packs de services',
      'Calendrier partagé (création et suivi des rendez-vous)',
      'Espace de stockage (consultation et dépôt de fichiers)',
      'Données financières, salaires et facturation masqués',
    ],
  },
};

export function normalizeRole(raw: string | null | undefined): UserRole {
  if (raw === 'admin' || raw === 'manager' || raw === 'employee') return raw;
  return 'employee';
}

export function getRoleLabel(role: string | null | undefined, lang: 'fr' | 'en' = 'fr'): string {
  const def = ROLE_DEFINITIONS[normalizeRole(role)];
  return lang === 'en' ? def.labelEn : def.labelFr;
}

export function canAccessRoute(role: string | null | undefined, route: AppRoute): boolean {
  const def = ROLE_DEFINITIONS[normalizeRole(role)];
  return def.allowedRoutes.includes(route);
}

export function hasRole(role: string | null | undefined, allowed: UserRole[]): boolean {
  return allowed.includes(normalizeRole(role));
}

export interface PermissionMatrixRow {
  module: string;
  admin: string;
  manager: string;
  employee: string;
}

export const PERMISSION_MATRIX: PermissionMatrixRow[] = [
  { module: 'Tableau de bord', admin: 'Complet', manager: 'Complet', employee: 'Opérationnel (sans CA)' },
  { module: 'Personnel & Salaires', admin: 'Complet', manager: 'Lecture (hors salaires)', employee: 'Aucun' },
  { module: 'Clients & Projets', admin: 'Complet', manager: 'Lecture / Édition', employee: 'Lecture' },
  { module: 'Devis & Facturation', admin: 'Complet', manager: 'Lecture / Édition', employee: 'Aucun' },
  { module: 'Paiements clients', admin: 'Complet', manager: 'Lecture / Saisie', employee: 'Aucun' },
  { module: 'Finances & Bénéfices', admin: 'Complet', manager: 'Lecture / Saisie', employee: 'Aucun' },
  { module: 'Espace de stockage', admin: 'Complet', manager: 'Complet', employee: 'Lecture / Import' },
  { module: 'Calendrier', admin: 'Complet', manager: 'Complet', employee: 'Lecture / Édition' },
  { module: 'Nos Packs', admin: 'Complet', manager: 'Lecture / Édition', employee: 'Lecture' },
  { module: 'Rapports', admin: 'Complet', manager: 'Complet', employee: 'Aucun' },
  { module: 'Notifications & Alertes', admin: 'Complet', manager: 'Complet', employee: 'Hors factures impayées' },
  { module: 'Import / Export (Excel/CSV/PDF)', admin: 'Complet', manager: 'Sans salaires / RH', employee: 'Aucun' },
  { module: 'Assistant IA', admin: 'Données complètes', manager: 'Hors salaires', employee: 'Opérationnel (sans CA)' },
  { module: 'Studio IA (Posts, SEO, Ads)', admin: 'Complet', manager: 'Complet', employee: 'Création / Mes contenus' },
  { module: 'Utilisateurs & Rôles', admin: 'Complet', manager: 'Aucun', employee: 'Aucun' },
  { module: 'Paramètres entreprise', admin: 'Complet', manager: 'Aucun', employee: 'Aucun' },
];
