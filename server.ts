import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import crypto from 'crypto';
import { desc, eq, asc, and, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  users,
  employees,
  clients,
  packages,
  projects,
  payments,
  expenses,
  revenues,
  activities,
  companySettings,
  events,
  quotes,
  quoteItems,
  invoices,
  invoiceItems,
  documentFolders,
  documents,
  documentBlobs,
  aiConversations,
  aiMessages,
  marketingContents,
  notifications,
  notificationReads,
} from './src/db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import { getGeminiClient, GEMINI_MODEL } from './src/lib/gemini.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
const defaultJsonParser = express.json({ limit: '5mb' });
const uploadJsonParser = express.json({ limit: '14mb' });
app.use((req, res, next) => {
  if (req.path === '/api/documents' || /^\/api\/documents\/\d+$/.test(req.path)) {
    uploadJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

// Security headers suitable for AI Studio iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Validation helpers
const safeImageSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      const trimmed = val.trim();
      if (trimmed.startsWith('/src/assets/')) return true;
      if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) {
        // Rough cap (~2.5MB binary)
        return trimmed.length <= 3_500_000;
      }
      try {
        const u = new URL(trimmed);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Format d’image non valide (PNG, JPEG, WebP ou URL HTTPS, max 2 Mo).' },
  );

const safeWebsiteSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      try {
        const u = new URL(val.trim().startsWith('http') ? val.trim() : `https://${val.trim()}`);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL de site web invalide.' },
  );

const parseId = (raw: string): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const toNumericString = (val: unknown, allowNull = true): string | null => {
  if (val === null || val === undefined || val === '') return allowNull ? null : '0';
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return allowNull ? null : '0';
  return n.toFixed(2);
};

async function logActivity(
  action: string,
  entityType: string,
  entityId: number | null,
  description: string,
  actorEmail?: string,
) {
  try {
    await db.insert(activities).values({
      action,
      entityType,
      entityId,
      description,
      actorEmail: actorEmail ?? null,
    });
  } catch (err) {
    console.error('Failed to record activity:', err);
  }
}

async function generateCode(
  prefix: string,
  table: 'employees' | 'clients' | 'projects' | 'payments' | 'events' | 'quotes' | 'invoices' | 'revenues' | 'documents',
): Promise<string> {
  let maxNum = 0;
  try {
    if (table === 'employees') {
      const rows = await db.select({ code: employees.employeeCode }).from(employees);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'clients') {
      const rows = await db.select({ code: clients.clientCode }).from(clients);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'projects') {
      const rows = await db.select({ code: projects.projectCode }).from(projects);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'payments') {
      const rows = await db.select({ code: payments.paymentCode }).from(payments);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'events') {
      const rows = await db.select({ code: events.eventCode }).from(events);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'quotes') {
      const rows = await db.select({ code: quotes.quoteCode }).from(quotes);
      for (const r of rows) {
        const m = r.code.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
      }
    } else if (table === 'invoices') {
      const rows = await db.select({ code: invoices.invoiceCode }).from(invoices);
      for (const r of rows) {
        if (r.code.startsWith(`${prefix}-`)) {
          const m = r.code.match(/(\d+)$/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
      }
    } else if (table === 'revenues') {
      const rows = await db.select({ code: revenues.revenueCode }).from(revenues);
      for (const r of rows) {
        if (r.code.startsWith(`${prefix}-`)) {
          const m = r.code.match(/(\d+)$/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
      }
    } else if (table === 'documents') {
      const rows = await db.select({ code: documents.documentCode }).from(documents);
      for (const r of rows) {
        if (r.code.startsWith(`${prefix}-`)) {
          const m = r.code.match(/(\d+)$/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
      }
    }
  } catch {
    maxNum = Date.now() % 10000;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

function handleDbError(res: Response, err: unknown, fallbackMessage: string) {
  console.error(fallbackMessage, err);
  const pgCode =
    (err as { code?: string; cause?: { code?: string } })?.code ||
    (err as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ error: 'Un enregistrement avec cette valeur unique existe déjà.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ error: 'Référence invalide vers un élément lié.' });
    return;
  }
  res.status(500).json({ error: fallbackMessage });
}

const MONTH_LABELS_FR = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function getLast12Months() {
  const now = new Date();
  const months: { key: string; label: string; year: number; month: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      key: monthKey(d),
      label: `${MONTH_LABELS_FR[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      year: d.getFullYear(),
      month: d.getMonth(),
    });
  }
  return months;
}

// ============================================================================
// PUBLIC HEALTH CHECK
// ============================================================================
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'expert-digital' });
});

// ============================================================================
// AUTH / PROFILE
// ============================================================================
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ user: req.dbUser });
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  avatarUrl: safeImageSchema,
  phone: z.string().trim().max(40).nullable().optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
});

app.patch('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName,
        avatarUrl: parsed.data.avatarUrl !== undefined ? (parsed.data.avatarUrl || null) : req.dbUser!.avatarUrl,
        phone: parsed.data.phone !== undefined ? (parsed.data.phone || null) : req.dbUser!.phone,
        jobTitle: parsed.data.jobTitle !== undefined ? (parsed.data.jobTitle || null) : req.dbUser!.jobTitle,
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.dbUser!.id))
      .returning();

    await logActivity('update', 'user', updated.id, `Profil mis à jour (${updated.fullName})`, req.dbUser?.email);

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        role: updated.role,
        status: updated.status,
        avatarUrl: updated.avatarUrl,
        phone: updated.phone,
        jobTitle: updated.jobTitle,
        employeeId: updated.employeeId,
      },
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour le profil.');
  }
});

// ============================================================================
// DASHBOARD AGGREGATION (REAL DATABASE DATA ONLY)
// ============================================================================
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [allClients, allEmployees, allPackages, allProjects, allPayments, allExpenses, allActivities] =
      await Promise.all([
        db.select().from(clients).orderBy(desc(clients.createdAt)),
        db.select().from(employees).orderBy(desc(employees.createdAt)),
        db.select().from(packages).orderBy(asc(packages.sortOrder), asc(packages.id)),
        db.select().from(projects).orderBy(desc(projects.createdAt)),
        db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.createdAt)),
        db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
        db.select().from(activities).orderBy(desc(activities.createdAt)).limit(15),
      ]);

    const packageMap = new Map(allPackages.map((p) => [p.id, p]));
    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const employeeMap = new Map(allEmployees.map((e) => [e.id, e]));
    const projectMap = new Map(allProjects.map((p) => [p.id, p]));

    const now = new Date();
    const currentMonthKey = monthKey(now);
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = monthKey(prevDate);

    // Revenue calculated from actual Paid payments; fallback to Paid client contract amounts only if no payment rows for that client
    const paidPayments = allPayments.filter((p) => p.status === 'Paid');
    const pendingPaymentRows = allPayments.filter((p) => p.status !== 'Paid');
    const totalPaidFromPayments = paidPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const clientsWithPayments = new Set(allPayments.map((p) => p.clientId));
    const totalRevenue =
      totalPaidFromPayments +
      allClients
        .filter((c) => c.paymentStatus === 'Paid' && !clientsWithPayments.has(c.id))
        .reduce((sum, c) => sum + Number(c.contractAmount || 0), 0);

    const monthlyRevenue =
      paidPayments
        .filter((p) => (p.paymentDate || '').startsWith(currentMonthKey))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0) +
      allClients
        .filter(
          (c) =>
            c.paymentStatus === 'Paid' &&
            !clientsWithPayments.has(c.id) &&
            (c.registrationDate || '').startsWith(currentMonthKey),
        )
        .reduce((sum, c) => sum + Number(c.contractAmount || 0), 0);

    const prevMonthRevenue =
      paidPayments
        .filter((p) => (p.paymentDate || '').startsWith(prevMonthKey))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0) +
      allClients
        .filter(
          (c) =>
            c.paymentStatus === 'Paid' &&
            !clientsWithPayments.has(c.id) &&
            (c.registrationDate || '').startsWith(prevMonthKey),
        )
        .reduce((sum, c) => sum + Number(c.contractAmount || 0), 0);

    const pendingFromPayments = pendingPaymentRows.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const pendingFromClients = allClients
      .filter((c) => c.paymentStatus !== 'Paid' && !clientsWithPayments.has(c.id))
      .reduce((sum, c) => sum + Number(c.contractAmount || 0), 0);
    const pendingPayments = pendingFromPayments + pendingFromClients;
    const pendingPaymentsCount =
      pendingPaymentRows.length +
      allClients.filter((c) => c.paymentStatus !== 'Paid' && !clientsWithPayments.has(c.id)).length;

    const currentClientsCount = allClients.filter((c) => (c.registrationDate || '').startsWith(currentMonthKey)).length;
    const prevClientsCount = allClients.filter((c) => (c.registrationDate || '').startsWith(prevMonthKey)).length;
    const currentEmpCount = allEmployees.filter((e) => (e.hiringDate || '').startsWith(currentMonthKey)).length;
    const prevEmpCount = allEmployees.filter((e) => (e.hiringDate || '').startsWith(prevMonthKey)).length;

    const calcDelta = (curr: number, prev: number): number | null => {
      if (prev === 0 && curr === 0) return null;
      if (prev === 0) return 100;
      return Math.round(((curr - prev) / prev) * 100);
    };

    const months = getLast12Months();
    const totalPayrollPerMonth = allEmployees
      .filter((e) => e.status === 'Active')
      .reduce((sum, e) => sum + Number(e.monthlySalary || 0), 0);

    const revenueEvolution = months.map((m) => {
      const prevYearKey = `${m.year - 1}-${String(m.month + 1).padStart(2, '0')}`;
      const currRev =
        paidPayments
          .filter((p) => (p.paymentDate || '').startsWith(m.key))
          .reduce((s, p) => s + Number(p.amount || 0), 0) +
        allClients
          .filter(
            (c) =>
              c.paymentStatus === 'Paid' &&
              !clientsWithPayments.has(c.id) &&
              (c.registrationDate || '').startsWith(m.key),
          )
          .reduce((s, c) => s + Number(c.contractAmount || 0), 0);
      const prevRev =
        paidPayments
          .filter((p) => (p.paymentDate || '').startsWith(prevYearKey))
          .reduce((s, p) => s + Number(p.amount || 0), 0) +
        allClients
          .filter(
            (c) =>
              c.paymentStatus === 'Paid' &&
              !clientsWithPayments.has(c.id) &&
              (c.registrationDate || '').startsWith(prevYearKey),
          )
          .reduce((s, c) => s + Number(c.contractAmount || 0), 0);
      return { month: m.label, current: currRev, previous: prevRev };
    });

    const clientGrowth = months.map((m) => {
      const endOfMonth = `${m.key}-31`;
      const cumulative = allClients.filter((c) => (c.registrationDate || '') <= endOfMonth).length;
      const newClients = allClients.filter((c) => (c.registrationDate || '').startsWith(m.key)).length;
      return { month: m.label, clients: cumulative, newClients };
    });

    const monthlyPerformance = months.map((m) => {
      const rev = revenueEvolution.find((r) => r.month === m.label)?.current ?? 0;
      const monthExp = allExpenses
        .filter((ex) => (ex.expenseDate || '').startsWith(m.key))
        .reduce((s, ex) => s + Number(ex.amount || 0), 0);
      const payrollApplicable = allEmployees.some((e) => e.status === 'Active' && (e.hiringDate || '') <= `${m.key}-31`)
        ? allEmployees
            .filter((e) => e.status === 'Active' && (e.hiringDate || '') <= `${m.key}-31`)
            .reduce((s, e) => s + Number(e.monthlySalary || 0), 0)
        : 0;
      const exp = monthExp + payrollApplicable;
      return { month: m.label, revenue: rev, expenses: exp, profit: rev - exp };
    });

    const palette = ['#2563EB', '#101828', '#7C3AED', '#0EA5E9', '#64748B', '#4F46E5'];
    const totalPackageAssigned = allClients.filter((c) => c.packageId !== null).length;
    const serviceDistribution = allPackages.map((pkg, idx) => {
      const val = allClients.filter((c) => c.packageId === pkg.id).length;
      return {
        name: pkg.title,
        code: pkg.code,
        value: val,
        percentage: totalPackageAssigned > 0 ? Math.round((val / totalPackageAssigned) * 100) : 0,
        color: pkg.accentColor || palette[idx % palette.length],
      };
    });

    const projectStatus = [
      {
        key: 'Active',
        name: 'Actifs',
        value: allProjects.filter((p) => p.status === 'Active').length,
        color: '#2563EB',
      },
      {
        key: 'Completed',
        name: 'Terminés',
        value: allProjects.filter((p) => p.status === 'Completed').length,
        color: '#16A34A',
      },
      {
        key: 'Pending',
        name: 'En attente',
        value: allProjects.filter((p) => p.status === 'Pending').length,
        color: '#D97706',
      },
      {
        key: 'Cancelled',
        name: 'Annulés',
        value: allProjects.filter((p) => p.status === 'Cancelled').length,
        color: '#DC2626',
      },
    ];

    const todayStr = now.toISOString().slice(0, 10);
    const upcomingDeadlines = allProjects
      .filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled' && p.deadline && p.deadline >= todayStr)
      .sort((a, b) => (a.deadline || '').localeCompare(b.deadline || ''))
      .slice(0, 5)
      .map((p) => ({
        ...p,
        clientName: clientMap.get(p.clientId)?.companyName ?? null,
        packageTitle: p.packageId ? packageMap.get(p.packageId)?.title ?? null : null,
        employeeName: p.employeeId
          ? `${employeeMap.get(p.employeeId)?.firstName ?? ''} ${employeeMap.get(p.employeeId)?.lastName ?? ''}`.trim()
          : null,
      }));

    const isEmployee = req.dbUser?.role === 'employee';
    const canSeeSalaries = req.dbUser?.role === 'admin';

    res.json({
      kpis: {
        totalClients: allClients.length,
        clientsDelta: calcDelta(currentClientsCount, prevClientsCount),
        totalEmployees: allEmployees.length,
        employeesDelta: calcDelta(currentEmpCount, prevEmpCount),
        activeProjects: allProjects.filter((p) => p.status === 'Active').length,
        totalRevenue: isEmployee ? 0 : totalRevenue,
        revenueDelta: isEmployee ? null : calcDelta(monthlyRevenue, prevMonthRevenue),
        monthlyRevenue: isEmployee ? 0 : monthlyRevenue,
        monthlyRevenueDelta: isEmployee ? null : calcDelta(monthlyRevenue, prevMonthRevenue),
        pendingPayments: isEmployee ? 0 : pendingPayments,
        pendingPaymentsCount: isEmployee ? 0 : pendingPaymentsCount,
        completedProjects: allProjects.filter((p) => p.status === 'Completed').length,
        activePackages: allPackages.filter((p) => p.isActive).length,
      },
      totalPayrollPerMonth: canSeeSalaries ? totalPayrollPerMonth : 0,
      revenueEvolution: isEmployee ? [] : revenueEvolution,
      clientGrowth,
      serviceDistribution,
      projectStatus,
      monthlyPerformance: isEmployee ? [] : monthlyPerformance,
      recentClients: allClients.slice(0, 5).map((c) => ({
        ...c,
        contractAmount: isEmployee ? null : c.contractAmount,
        packageTitle: c.packageId ? packageMap.get(c.packageId)?.title ?? null : null,
        packageCode: c.packageId ? packageMap.get(c.packageId)?.code ?? null : null,
      })),
      recentEmployees: allEmployees.slice(0, 5).map((e) => ({
        ...e,
        monthlySalary: canSeeSalaries ? e.monthlySalary : null,
      })),
      latestProjects: allProjects.slice(0, 5).map((p) => ({
        ...p,
        budget: isEmployee ? null : p.budget,
        clientName: clientMap.get(p.clientId)?.companyName ?? null,
        packageTitle: p.packageId ? packageMap.get(p.packageId)?.title ?? null : null,
        employeeName: p.employeeId
          ? `${employeeMap.get(p.employeeId)?.firstName ?? ''} ${employeeMap.get(p.employeeId)?.lastName ?? ''}`.trim()
          : null,
      })),
      recentPayments: isEmployee
        ? []
        : allPayments.slice(0, 5).map((pay) => ({
            ...pay,
            clientName: clientMap.get(pay.clientId)?.companyName ?? null,
            projectTitle: pay.projectId ? projectMap.get(pay.projectId)?.title ?? null : null,
          })),
      upcomingDeadlines,
      activities: isEmployee
        ? allActivities.filter((a) => ['event', 'document', 'project', 'client'].includes(a.entityType))
        : allActivities,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les indicateurs du tableau de bord.');
  }
});

// ============================================================================
// EMPLOYEES CRUD
// ============================================================================
const employeeSchema = z.object({
  firstName: z.string().trim().min(2, 'Le prénom est requis.').max(100),
  lastName: z.string().trim().min(2, 'Le nom est requis.').max(100),
  photoUrl: safeImageSchema,
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.').max(40),
  address: z.string().trim().max(300).nullable().optional(),
  gender: z.string().trim().max(40).nullable().optional(),
  dateOfBirth: z.string().trim().max(20).nullable().optional(),
  position: z.string().trim().min(2, 'Le poste est requis.').max(120),
  department: z.string().trim().min(2, 'Le département est requis.').max(120),
  employmentType: z.enum(['Full-time', 'Part-time', 'Freelance', 'Internship']).default('Full-time'),
  hiringDate: z.string().trim().min(4, 'La date d’embauche est requise.'),
  monthlySalary: z.union([z.number(), z.string(), z.null()]).optional(),
  status: z.enum(['Active', 'Inactive', 'On Leave']).default('Active'),
  skills: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

app.get('/api/employees', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(employees).orderBy(desc(employees.createdAt));
    const canSeeSalaries = req.dbUser?.role === 'admin';
    res.json({
      employees: canSeeSalaries ? rows : rows.map((r) => ({ ...r, monthlySalary: null })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer la liste du personnel.');
  }
});

app.post('/api/employees', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const parsed = employeeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données employé invalides.' });
    return;
  }
  try {
    const code = await generateCode('ED-EMP', 'employees');
    const [created] = await db
      .insert(employees)
      .values({
        employeeCode: code,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        photoUrl: parsed.data.photoUrl || null,
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        address: parsed.data.address || null,
        gender: parsed.data.gender || null,
        dateOfBirth: parsed.data.dateOfBirth || null,
        position: parsed.data.position,
        department: parsed.data.department,
        employmentType: parsed.data.employmentType,
        hiringDate: parsed.data.hiringDate,
        monthlySalary: toNumericString(parsed.data.monthlySalary, true),
        status: parsed.data.status,
        skills: parsed.data.skills || null,
        notes: parsed.data.notes || null,
      })
      .returning();

    await logActivity(
      'create',
      'employee',
      created.id,
      `Nouveau collaborateur ajouté : ${created.firstName} ${created.lastName} (${created.position})`,
      req.dbUser?.email,
    );

    res.status(201).json({ employee: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le collaborateur.');
  }
});

app.put('/api/employees/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = employeeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données employé invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(employees)
      .set({
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        photoUrl: parsed.data.photoUrl || null,
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        address: parsed.data.address || null,
        gender: parsed.data.gender || null,
        dateOfBirth: parsed.data.dateOfBirth || null,
        position: parsed.data.position,
        department: parsed.data.department,
        employmentType: parsed.data.employmentType,
        hiringDate: parsed.data.hiringDate,
        monthlySalary: toNumericString(parsed.data.monthlySalary, true),
        status: parsed.data.status,
        skills: parsed.data.skills || null,
        notes: parsed.data.notes || null,
        updatedAt: new Date(),
      })
      .where(eq(employees.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Collaborateur introuvable.' });
      return;
    }

    await logActivity(
      'update',
      'employee',
      updated.id,
      `Fiche collaborateur mise à jour : ${updated.firstName} ${updated.lastName}`,
      req.dbUser?.email,
    );

    res.json({ employee: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le collaborateur.');
  }
});

app.delete('/api/employees/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(employees).where(eq(employees.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Collaborateur introuvable.' });
      return;
    }
    await logActivity(
      'delete',
      'employee',
      deleted.id,
      `Collaborateur supprimé : ${deleted.firstName} ${deleted.lastName}`,
      req.dbUser?.email,
    );
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le collaborateur.');
  }
});

// ============================================================================
// CLIENTS CRUD
// ============================================================================
const clientSchema = z.object({
  companyName: z.string().trim().min(2, 'Le nom de l’entreprise ou du client est requis.').max(150),
  contactPerson: z.string().trim().min(2, 'Le contact principal est requis.').max(150),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.').max(40),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  clientType: z.enum(['Individual', 'Company']).default('Company'),
  industry: z.string().trim().max(120).nullable().optional(),
  registrationDate: z.string().trim().min(4, 'Date d’inscription requise.'),
  packageId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  contractStartDate: z.string().trim().max(20).nullable().optional(),
  contractEndDate: z.string().trim().max(20).nullable().optional(),
  contractAmount: z.union([z.number(), z.string(), z.null()]).optional(),
  paymentStatus: z.enum(['Paid', 'Pending', 'Partially Paid']).default('Pending'),
  status: z.enum(['Active', 'Inactive', 'Prospect']).default('Active'),
  notes: z.string().trim().max(1500).nullable().optional(),
});

const normalizeNullableInt = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '' || v === 'none') return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

app.get('/api/clients', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [allClients, allPackages] = await Promise.all([
      db.select().from(clients).orderBy(desc(clients.createdAt)),
      db.select().from(packages),
    ]);
    const pkgMap = new Map(allPackages.map((p) => [p.id, p]));
    const enriched = allClients.map((c) => ({
      ...c,
      packageTitle: c.packageId ? pkgMap.get(c.packageId)?.title ?? null : null,
      packageCode: c.packageId ? pkgMap.get(c.packageId)?.code ?? null : null,
    }));
    res.json({ clients: enriched });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les clients.');
  }
});

app.get('/api/clients/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant client invalide.' });
    return;
  }
  try {
    const [clientRow] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
    if (!clientRow) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }
    const [pkgRows, clientProjects, clientPayments, allEmployees, allPackages] = await Promise.all([
      clientRow.packageId ? db.select().from(packages).where(eq(packages.id, clientRow.packageId)) : Promise.resolve([]),
      db.select().from(projects).where(eq(projects.clientId, id)).orderBy(desc(projects.createdAt)),
      db.select().from(payments).where(eq(payments.clientId, id)).orderBy(desc(payments.paymentDate)),
      db.select().from(employees),
      db.select().from(packages),
    ]);

    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const pkgMap = new Map(allPackages.map((p) => [p.id, p]));
    const prjMap = new Map(clientProjects.map((p) => [p.id, p]));

    const isEmployee = req.dbUser?.role === 'employee';
    res.json({
      client: {
        ...clientRow,
        contractAmount: isEmployee ? null : clientRow.contractAmount,
        packageTitle: pkgRows[0]?.title ?? null,
        packageCode: pkgRows[0]?.code ?? null,
      },
      servicePackage: pkgRows[0] ?? null,
      projects: clientProjects.map((p) => ({
        ...p,
        budget: isEmployee ? null : p.budget,
        clientName: clientRow.companyName,
        packageTitle: p.packageId ? pkgMap.get(p.packageId)?.title ?? null : null,
        employeeName: p.employeeId
          ? `${empMap.get(p.employeeId)?.firstName ?? ''} ${empMap.get(p.employeeId)?.lastName ?? ''}`.trim()
          : null,
      })),
      payments: isEmployee
        ? []
        : clientPayments.map((pay) => ({
            ...pay,
            clientName: clientRow.companyName,
            projectTitle: pay.projectId ? prjMap.get(pay.projectId)?.title ?? null : null,
          })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger la fiche client.');
  }
});

app.post('/api/clients', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données client invalides.' });
    return;
  }
  try {
    const code = await generateCode('ED-CLT', 'clients');
    const [created] = await db
      .insert(clients)
      .values({
        clientCode: code,
        companyName: parsed.data.companyName,
        contactPerson: parsed.data.contactPerson,
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        whatsapp: parsed.data.whatsapp || null,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        country: parsed.data.country || 'Maroc',
        clientType: parsed.data.clientType,
        industry: parsed.data.industry || null,
        registrationDate: parsed.data.registrationDate,
        packageId: normalizeNullableInt(parsed.data.packageId),
        contractStartDate: parsed.data.contractStartDate || null,
        contractEndDate: parsed.data.contractEndDate || null,
        contractAmount: toNumericString(parsed.data.contractAmount, false) ?? '0.00',
        paymentStatus: parsed.data.paymentStatus,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
      })
      .returning();

    await logActivity(
      'create',
      'client',
      created.id,
      `Nouveau client enregistré : ${created.companyName}`,
      req.dbUser?.email,
    );

    await db
      .insert(notifications)
      .values({
        notifKey: `client_new:${created.id}`,
        category: 'new_client',
        severity: 'success',
        title: `Nouveau client : ${created.companyName}`,
        message: `${created.contactPerson} (${created.clientCode}) a été ajouté au portefeuille${created.city ? ` — ${created.city}` : ''}.`,
        targetRole: 'all',
        entityType: 'client',
        entityId: created.id,
        route: 'clients',
        dueDate: created.registrationDate || null,
        createdByEmail: req.dbUser?.email ?? null,
      })
      .onConflictDoNothing();

    res.status(201).json({ client: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le client.');
  }
});

app.put('/api/clients/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données client invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(clients)
      .set({
        companyName: parsed.data.companyName,
        contactPerson: parsed.data.contactPerson,
        email: parsed.data.email.toLowerCase(),
        phone: parsed.data.phone,
        whatsapp: parsed.data.whatsapp || null,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        country: parsed.data.country || 'Maroc',
        clientType: parsed.data.clientType,
        industry: parsed.data.industry || null,
        registrationDate: parsed.data.registrationDate,
        packageId: normalizeNullableInt(parsed.data.packageId),
        contractStartDate: parsed.data.contractStartDate || null,
        contractEndDate: parsed.data.contractEndDate || null,
        contractAmount: toNumericString(parsed.data.contractAmount, false) ?? '0.00',
        paymentStatus: parsed.data.paymentStatus,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
        updatedAt: new Date(),
      })
      .where(eq(clients.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }

    await logActivity(
      'update',
      'client',
      updated.id,
      `Fiche client mise à jour : ${updated.companyName}`,
      req.dbUser?.email,
    );

    res.json({ client: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le client.');
  }
});

app.delete('/api/clients/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(clients).where(eq(clients.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }
    await logActivity(
      'delete',
      'client',
      deleted.id,
      `Client supprimé : ${deleted.companyName}`,
      req.dbUser?.email,
    );
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le client.');
  }
});

// ============================================================================
// PACKAGES CRUD (NOS PACKS)
// ============================================================================
const packageSchema = z.object({
  code: z.string().trim().min(2).max(30).optional(),
  title: z.string().trim().min(3, 'Le titre du pack est requis.').max(150),
  subtitle: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().min(5, 'La description est requise.').max(1200),
  features: z.array(z.string().trim().min(1).max(160)).default([]),
  price: z.union([z.number(), z.string(), z.null()]).optional(),
  billingCycle: z.string().trim().min(2).max(60).default('Mensuel'),
  duration: z.string().trim().min(2).max(80).default('À définir'),
  imageUrl: safeImageSchema,
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563EB'),
  isActive: z.boolean().default(true),
});

app.get('/api/packages', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [allPackages, allClients, allProjects] = await Promise.all([
      db.select().from(packages).orderBy(asc(packages.sortOrder), asc(packages.id)),
      db.select({ packageId: clients.packageId }).from(clients),
      db.select({ packageId: projects.packageId }).from(projects),
    ]);
    const enriched = allPackages.map((pkg) => ({
      ...pkg,
      clientCount: allClients.filter((c) => c.packageId === pkg.id).length,
      projectCount: allProjects.filter((p) => p.packageId === pkg.id).length,
    }));
    res.json({ packages: enriched });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les packs de services.');
  }
});

app.post('/api/packages', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = packageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données du pack invalides.' });
    return;
  }
  try {
    const existing = await db.select({ id: packages.id }).from(packages);
    const num = existing.length + 1;
    const code = (parsed.data.code || `PACK-${String(num).padStart(2, '0')}`).toUpperCase();
    const slug = `${parsed.data.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')}-${Date.now().toString(36).slice(-4)}`;

    const [created] = await db
      .insert(packages)
      .values({
        code,
        slug,
        title: parsed.data.title,
        subtitle: parsed.data.subtitle || null,
        description: parsed.data.description,
        features: parsed.data.features,
        price: toNumericString(parsed.data.price, true),
        billingCycle: parsed.data.billingCycle,
        duration: parsed.data.duration,
        imageUrl: parsed.data.imageUrl || null,
        accentColor: parsed.data.accentColor,
        isActive: parsed.data.isActive,
        sortOrder: num,
      })
      .returning();

    await logActivity('create', 'package', created.id, `Nouveau pack créé : ${created.title}`, req.dbUser?.email);
    res.status(201).json({ package: { ...created, clientCount: 0, projectCount: 0 } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer le pack.');
  }
});

app.put('/api/packages/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = packageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données du pack invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(packages)
      .set({
        title: parsed.data.title,
        subtitle: parsed.data.subtitle || null,
        description: parsed.data.description,
        features: parsed.data.features,
        price: toNumericString(parsed.data.price, true),
        billingCycle: parsed.data.billingCycle,
        duration: parsed.data.duration,
        imageUrl: parsed.data.imageUrl !== undefined ? (parsed.data.imageUrl || null) : undefined,
        accentColor: parsed.data.accentColor,
        isActive: parsed.data.isActive,
        updatedAt: new Date(),
      })
      .where(eq(packages.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Pack introuvable.' });
      return;
    }

    await logActivity('update', 'package', updated.id, `Pack mis à jour : ${updated.title}`, req.dbUser?.email);
    res.json({ package: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour le pack.');
  }
});

app.patch('/api/packages/:id/toggle', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [existing] = await db.select().from(packages).where(eq(packages.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Pack introuvable.' });
      return;
    }
    const [updated] = await db
      .update(packages)
      .set({ isActive: !existing.isActive, updatedAt: new Date() })
      .where(eq(packages.id, id))
      .returning();

    await logActivity(
      'update',
      'package',
      updated.id,
      `Pack ${updated.title} ${updated.isActive ? 'activé' : 'désactivé'}`,
      req.dbUser?.email,
    );
    res.json({ package: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le statut du pack.');
  }
});

app.delete('/api/packages/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(packages).where(eq(packages.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Pack introuvable.' });
      return;
    }
    await logActivity('delete', 'package', deleted.id, `Pack supprimé : ${deleted.title}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le pack.');
  }
});

// ============================================================================
// PROJECTS CRUD
// ============================================================================
const projectSchema = z.object({
  title: z.string().trim().min(2, 'Le titre du projet est requis.').max(150),
  description: z.string().trim().max(1500).nullable().optional(),
  clientId: z.coerce.number().int().positive('Client requis.'),
  packageId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  employeeId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  status: z.enum(['Active', 'Completed', 'Pending', 'Cancelled']).default('Active'),
  budget: z.union([z.number(), z.string(), z.null()]).optional(),
  startDate: z.string().trim().min(4, 'Date de début requise.'),
  deadline: z.string().trim().max(20).nullable().optional(),
});

app.get('/api/projects', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [allProjects, allClients, allPackages, allEmployees] = await Promise.all([
      db.select().from(projects).orderBy(desc(projects.createdAt)),
      db.select().from(clients),
      db.select().from(packages),
      db.select().from(employees),
    ]);
    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const pkgMap = new Map(allPackages.map((p) => [p.id, p]));
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));

    res.json({
      projects: allProjects.map((p) => ({
        ...p,
        clientName: clientMap.get(p.clientId)?.companyName ?? null,
        packageTitle: p.packageId ? pkgMap.get(p.packageId)?.title ?? null : null,
        employeeName: p.employeeId
          ? `${empMap.get(p.employeeId)?.firstName ?? ''} ${empMap.get(p.employeeId)?.lastName ?? ''}`.trim()
          : null,
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les projets.');
  }
});

app.post('/api/projects', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = projectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données projet invalides.' });
    return;
  }
  try {
    const code = await generateCode('ED-PRJ', 'projects');
    const [created] = await db
      .insert(projects)
      .values({
        projectCode: code,
        title: parsed.data.title,
        description: parsed.data.description || null,
        clientId: parsed.data.clientId,
        packageId: normalizeNullableInt(parsed.data.packageId),
        employeeId: normalizeNullableInt(parsed.data.employeeId),
        status: parsed.data.status,
        budget: toNumericString(parsed.data.budget, false) ?? '0.00',
        startDate: parsed.data.startDate,
        deadline: parsed.data.deadline || null,
        completedAt: parsed.data.status === 'Completed' ? new Date().toISOString().slice(0, 10) : null,
      })
      .returning();

    await logActivity('create', 'project', created.id, `Nouveau projet créé : ${created.title}`, req.dbUser?.email);
    res.status(201).json({ project: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer le projet.');
  }
});

app.put('/api/projects/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = projectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données projet invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(projects)
      .set({
        title: parsed.data.title,
        description: parsed.data.description || null,
        clientId: parsed.data.clientId,
        packageId: normalizeNullableInt(parsed.data.packageId),
        employeeId: normalizeNullableInt(parsed.data.employeeId),
        status: parsed.data.status,
        budget: toNumericString(parsed.data.budget, false) ?? '0.00',
        startDate: parsed.data.startDate,
        deadline: parsed.data.deadline || null,
        completedAt: parsed.data.status === 'Completed' ? new Date().toISOString().slice(0, 10) : null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }

    await logActivity('update', 'project', updated.id, `Projet mis à jour : ${updated.title}`, req.dbUser?.email);
    res.json({ project: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le projet.');
  }
});

app.delete('/api/projects/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(projects).where(eq(projects.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    await logActivity('delete', 'project', deleted.id, `Projet supprimé : ${deleted.title}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le projet.');
  }
});

// ============================================================================
// PAYMENTS CRUD
// ============================================================================
const paymentSchema = z.object({
  clientId: z.coerce.number().int().positive('Client requis.'),
  projectId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  invoiceId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  amount: z.coerce.number().positive('Le montant doit être supérieur à 0.').max(100_000_000),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de paiement invalide.'),
  method: z.string().trim().min(2).max(60).default('Virement bancaire'),
  status: z.enum(['Paid', 'Pending', 'Partially Paid']).default('Paid'),
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(800).nullable().optional(),
});

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

async function recomputeInvoicePaymentTotals(tx: DbTx, invoiceId: number) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!inv || inv.status === 'Cancelled') return;

  const linkedPayments = await tx
    .select()
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId));

  const totalNum = round2(Number(inv.totalAmount || 0));
  const collected = linkedPayments.filter(
    (p) => p.status === 'Paid' || p.status === 'Partially Paid',
  );
  const sumPaid = round2(collected.reduce((acc, p) => acc + Number(p.amount || 0), 0));
  const cappedPaid = round2(Math.min(totalNum, Math.max(0, sumPaid)));
  const balance = round2(Math.max(0, totalNum - cappedPaid));

  const today = new Date().toISOString().slice(0, 10);
  let nextStatus = inv.status;
  let nextPaidAt = inv.paidAt;

  if (totalNum > 0 && balance <= 0.01) {
    nextStatus = 'Paid';
    const latestDate = collected.map((p) => p.paymentDate).sort().pop();
    nextPaidAt = latestDate || today;
  } else if (cappedPaid > 0) {
    nextStatus = inv.dueDate && inv.dueDate < today ? 'Overdue' : 'Partially Paid';
    nextPaidAt = null;
  } else {
    nextStatus = inv.dueDate && inv.dueDate < today ? 'Overdue' : inv.status === 'Draft' ? 'Draft' : 'Sent';
    nextPaidAt = null;
  }

  await tx
    .update(invoices)
    .set({
      amountPaid: cappedPaid.toFixed(2),
      balanceDue: balance.toFixed(2),
      status: nextStatus,
      paidAt: nextPaidAt,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId));
}

async function recomputeClientPaymentStatus(tx: DbTx, clientId: number) {
  const [client] = await tx.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  if (!client) return;

  const [clientInvoices, clientPayments] = await Promise.all([
    tx.select().from(invoices).where(eq(invoices.clientId, clientId)),
    tx.select().from(payments).where(eq(payments.clientId, clientId)),
  ]);

  const activeInvoices = clientInvoices.filter((i) => i.status !== 'Cancelled');
  const invoicedTotal = round2(
    activeInvoices.reduce((sum, i) => sum + Number(i.totalAmount || 0), 0),
  );
  const contractTotal = round2(Number(client.contractAmount || 0));
  const totalDue = invoicedTotal > 0 ? invoicedTotal : contractTotal;

  const totalPaid = round2(
    clientPayments
      .filter((p) => p.status === 'Paid' || p.status === 'Partially Paid')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0),
  );

  let nextStatus: 'Paid' | 'Partially Paid' | 'Pending' = 'Pending';
  if (totalDue > 0 && totalPaid >= totalDue - 0.01) {
    nextStatus = 'Paid';
  } else if (totalPaid > 0) {
    nextStatus = 'Partially Paid';
  } else if (totalDue === 0 && clientPayments.length > 0 && totalPaid > 0) {
    nextStatus = 'Paid';
  }

  await tx
    .update(clients)
    .set({ paymentStatus: nextStatus, updatedAt: new Date() })
    .where(eq(clients.id, clientId));
}

app.get('/api/payments', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const [allPayments, allClients, allProjects, allInvoices] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.createdAt)),
      db.select().from(clients),
      db.select().from(projects),
      db.select({ id: invoices.id, invoiceCode: invoices.invoiceCode }).from(invoices),
    ]);
    const cMap = new Map(allClients.map((c) => [c.id, c]));
    const pMap = new Map(allProjects.map((p) => [p.id, p]));
    const invMap = new Map(allInvoices.map((i) => [i.id, i.invoiceCode]));
    res.json({
      payments: allPayments.map((pay) => ({
        ...pay,
        clientName: cMap.get(pay.clientId)?.companyName ?? null,
        clientCode: cMap.get(pay.clientId)?.clientCode ?? null,
        projectTitle: pay.projectId ? pMap.get(pay.projectId)?.title ?? null : null,
        invoiceCode: pay.invoiceId ? invMap.get(pay.invoiceId) ?? null : null,
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les paiements.');
  }
});

app.get('/api/payments/summary', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const [allClients, allPayments, allInvoices] = await Promise.all([
      db.select().from(clients).orderBy(asc(clients.companyName)),
      db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.createdAt)),
      db.select().from(invoices).orderBy(asc(invoices.dueDate), desc(invoices.createdAt)),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const clientNameMap = new Map(allClients.map((c) => [c.id, c.companyName]));

    const paymentsByClient = new Map<number, typeof allPayments>();
    for (const p of allPayments) {
      const list = paymentsByClient.get(p.clientId) ?? [];
      list.push(p);
      paymentsByClient.set(p.clientId, list);
    }

    const invoicesByClient = new Map<number, typeof allInvoices>();
    for (const inv of allInvoices) {
      if (!inv.clientId) continue;
      const list = invoicesByClient.get(inv.clientId) ?? [];
      list.push(inv);
      invoicesByClient.set(inv.clientId, list);
    }

    const clientSummaries = allClients.map((c) => {
      const cPayments = paymentsByClient.get(c.id) ?? [];
      const cInvoices = (invoicesByClient.get(c.id) ?? []).filter((i) => i.status !== 'Cancelled');

      const contractAmount = round2(Number(c.contractAmount || 0));
      const invoicedAmount = round2(cInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0));
      const totalDue = round2(invoicedAmount > 0 ? invoicedAmount : contractAmount);

      const collectedPayments = cPayments.filter(
        (p) => p.status === 'Paid' || p.status === 'Partially Paid',
      );
      const pendingPaymentsList = cPayments.filter((p) => p.status === 'Pending');

      const totalPaid = round2(collectedPayments.reduce((s, p) => s + Number(p.amount || 0), 0));
      const pendingAmount = round2(pendingPaymentsList.reduce((s, p) => s + Number(p.amount || 0), 0));
      const balanceDue = round2(Math.max(0, totalDue - totalPaid));
      const collectionRate = totalDue > 0 ? Math.min(100, Math.round((totalPaid / totalDue) * 100)) : totalPaid > 0 ? 100 : 0;

      const openInvs = cInvoices.filter((i) => Number(i.balanceDue || 0) > 0.01);
      const overdueInvs = openInvs.filter(
        (i) => i.status === 'Overdue' || (Boolean(i.dueDate) && i.dueDate! < today),
      );

      let paymentStatus: 'Paid' | 'Partially Paid' | 'Pending' = 'Pending';
      if (totalDue > 0 && balanceDue <= 0.01) {
        paymentStatus = 'Paid';
      } else if (totalPaid > 0) {
        paymentStatus = 'Partially Paid';
      } else if (totalDue === 0 && totalPaid === 0 && c.paymentStatus === 'Paid') {
        paymentStatus = 'Paid';
      }

      const lastPaymentDate = collectedPayments.length > 0 ? collectedPayments[0].paymentDate : null;

      return {
        clientId: c.id,
        clientCode: c.clientCode,
        companyName: c.companyName,
        contactPerson: c.contactPerson,
        email: c.email,
        phone: c.phone,
        contractAmount,
        invoicedAmount,
        totalDue,
        totalPaid,
        pendingAmount,
        balanceDue,
        collectionRate,
        paymentStatus,
        invoiceCount: cInvoices.length,
        openInvoicesCount: openInvs.length,
        overdueInvoicesCount: overdueInvs.length,
        paymentCount: cPayments.length,
        lastPaymentDate,
      };
    });

    const openInvoices = allInvoices
      .filter((inv) => inv.status !== 'Cancelled' && Number(inv.balanceDue || 0) > 0.01)
      .map((inv) => {
        const isOverdue = Boolean(inv.dueDate) && inv.dueDate! < today;
        return {
          ...inv,
          status: isOverdue ? 'Overdue' : inv.status,
          clientName: inv.clientId ? clientNameMap.get(inv.clientId) ?? null : null,
          items: [],
        };
      });

    const totalDue = round2(clientSummaries.reduce((s, c) => s + c.totalDue, 0));
    const totalCollected = round2(
      allPayments
        .filter((p) => p.status === 'Paid' || p.status === 'Partially Paid')
        .reduce((s, p) => s + Number(p.amount || 0), 0),
    );
    const totalPending = round2(
      allPayments
        .filter((p) => p.status === 'Pending')
        .reduce((s, p) => s + Number(p.amount || 0), 0),
    );
    const totalBalance = round2(clientSummaries.reduce((s, c) => s + c.balanceDue, 0));
    const partialClientsCount = clientSummaries.filter((c) => c.paymentStatus === 'Partially Paid').length;
    const overdueInvoicesCount = openInvoices.filter((i) => i.status === 'Overdue').length;

    res.json({
      kpis: {
        totalDue,
        totalCollected,
        totalPending,
        totalBalance,
        partialClientsCount,
        overdueInvoicesCount,
        paymentsCount: allPayments.length,
      },
      clients: clientSummaries,
      openInvoices,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de calculer le récapitulatif des paiements.');
  }
});

app.post('/api/payments', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données paiement invalides.' });
    return;
  }
  try {
    const year = parsed.data.paymentDate.slice(0, 4);
    const code = await generateCode(`ED-PAY-${year}`, 'payments');
    const invoiceId = normalizeNullableInt(parsed.data.invoiceId);
    const projectId = normalizeNullableInt(parsed.data.projectId);

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(payments)
        .values({
          paymentCode: code,
          clientId: parsed.data.clientId,
          projectId,
          invoiceId,
          amount: round2(parsed.data.amount).toFixed(2),
          paymentDate: parsed.data.paymentDate,
          method: parsed.data.method,
          status: parsed.data.status,
          reference: parsed.data.reference || null,
          notes: parsed.data.notes || null,
        })
        .returning();

      if (invoiceId) {
        await recomputeInvoicePaymentTotals(tx, invoiceId);
      }
      await recomputeClientPaymentStatus(tx, parsed.data.clientId);

      return inserted;
    });

    await logActivity(
      'create',
      'payment',
      created.id,
      `Paiement enregistré (${created.paymentCode}) : ${created.amount}`,
      req.dbUser?.email,
    );
    res.status(201).json({ payment: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le paiement.');
  }
});

app.put('/api/payments/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données paiement invalides.' });
    return;
  }
  try {
    const [existing] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Paiement introuvable.' });
      return;
    }

    const nextInvoiceId = normalizeNullableInt(parsed.data.invoiceId);
    const nextProjectId = normalizeNullableInt(parsed.data.projectId);

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(payments)
        .set({
          clientId: parsed.data.clientId,
          projectId: nextProjectId,
          invoiceId: nextInvoiceId,
          amount: round2(parsed.data.amount).toFixed(2),
          paymentDate: parsed.data.paymentDate,
          method: parsed.data.method,
          status: parsed.data.status,
          reference: parsed.data.reference || null,
          notes: parsed.data.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, id))
        .returning();

      const touchedInvoices = new Set<number>();
      if (existing.invoiceId) touchedInvoices.add(existing.invoiceId);
      if (nextInvoiceId) touchedInvoices.add(nextInvoiceId);
      for (const invId of touchedInvoices) {
        await recomputeInvoicePaymentTotals(tx, invId);
      }

      await recomputeClientPaymentStatus(tx, existing.clientId);
      if (parsed.data.clientId !== existing.clientId) {
        await recomputeClientPaymentStatus(tx, parsed.data.clientId);
      }

      return row;
    });

    await logActivity(
      'update',
      'payment',
      updated.id,
      `Paiement mis à jour (${updated.paymentCode}) : ${updated.amount}`,
      req.dbUser?.email,
    );
    res.json({ payment: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le paiement.');
  }
});

app.delete('/api/payments/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const deleted = await db.transaction(async (tx) => {
      const [row] = await tx.delete(payments).where(eq(payments.id, id)).returning();
      if (!row) return null;

      if (row.invoiceId) {
        await recomputeInvoicePaymentTotals(tx, row.invoiceId);
      }
      await recomputeClientPaymentStatus(tx, row.clientId);
      return row;
    });
    if (!deleted) {
      res.status(404).json({ error: 'Paiement introuvable.' });
      return;
    }
    await logActivity('delete', 'payment', deleted.id, `Paiement supprimé : ${deleted.paymentCode}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le paiement.');
  }
});

// ============================================================================
// EXPENSES CRUD
// ============================================================================
const expenseSchema = z.object({
  title: z.string().trim().min(2, 'Intitulé requis.').max(150),
  category: z.string().trim().min(2).max(80).default('Opérations'),
  vendor: z.string().trim().max(140).nullable().optional(),
  amount: z.coerce.number().positive('Le montant doit être supérieur à 0.').max(100_000_000),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de dépense invalide.'),
  paymentMethod: z.string().trim().min(2).max(60).default('Virement bancaire'),
  reference: z.string().trim().max(120).nullable().optional(),
  status: z.enum(['Paid', 'Pending']).default('Paid'),
  isRecurring: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).nullable().optional(),
});

app.get('/api/expenses', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(expenses).orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
    res.json({ expenses: rows });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les dépenses.');
  }
});

app.post('/api/expenses', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de dépense invalides.' });
    return;
  }
  try {
    const [created] = await db
      .insert(expenses)
      .values({
        title: parsed.data.title,
        category: parsed.data.category,
        vendor: parsed.data.vendor || null,
        amount: round2(parsed.data.amount).toFixed(2),
        expenseDate: parsed.data.expenseDate,
        paymentMethod: parsed.data.paymentMethod,
        reference: parsed.data.reference || null,
        status: parsed.data.status,
        isRecurring: parsed.data.isRecurring ?? false,
        notes: parsed.data.notes || null,
      })
      .returning();

    await logActivity('create', 'expense', created.id, `Dépense ajoutée : ${created.title} (${created.amount})`, req.dbUser?.email);
    res.status(201).json({ expense: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer la dépense.');
  }
});

app.put('/api/expenses/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de dépense invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(expenses)
      .set({
        title: parsed.data.title,
        category: parsed.data.category,
        vendor: parsed.data.vendor || null,
        amount: round2(parsed.data.amount).toFixed(2),
        expenseDate: parsed.data.expenseDate,
        paymentMethod: parsed.data.paymentMethod,
        reference: parsed.data.reference || null,
        status: parsed.data.status,
        isRecurring: parsed.data.isRecurring ?? false,
        notes: parsed.data.notes || null,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Dépense introuvable.' });
      return;
    }
    await logActivity('update', 'expense', updated.id, `Dépense modifiée : ${updated.title}`, req.dbUser?.email);
    res.json({ expense: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier la dépense.');
  }
});

app.delete('/api/expenses/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(expenses).where(eq(expenses.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Dépense introuvable.' });
      return;
    }
    await logActivity('delete', 'expense', deleted.id, `Dépense supprimée : ${deleted.title}`, req.dbUser?.email);
    res.json({ deleted: true, id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer la dépense.');
  }
});

// ============================================================================
// DIRECT REVENUES CRUD & FINANCES OVERVIEW (REVENUES / EXPENSES / PROFIT)
// ============================================================================
const revenueSchema = z.object({
  title: z.string().trim().min(2, 'Intitulé requis.').max(150),
  category: z.string().trim().min(2).max(80).default('Autre revenu'),
  source: z.string().trim().max(140).nullable().optional(),
  amount: z.coerce.number().positive('Le montant doit être supérieur à 0.').max(100_000_000),
  revenueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de revenu invalide.'),
  paymentMethod: z.string().trim().min(2).max(60).default('Virement bancaire'),
  reference: z.string().trim().max(120).nullable().optional(),
  status: z.enum(['Received', 'Pending']).default('Received'),
  notes: z.string().trim().max(500).nullable().optional(),
});

app.get('/api/revenues', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(revenues).orderBy(desc(revenues.revenueDate), desc(revenues.createdAt));
    res.json({ revenues: rows });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les revenus.');
  }
});

app.post('/api/revenues', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = revenueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de revenu invalides.' });
    return;
  }
  try {
    const year = parsed.data.revenueDate.slice(0, 4);
    const code = await generateCode(`REV-${year}`, 'revenues');
    const [created] = await db
      .insert(revenues)
      .values({
        revenueCode: code,
        title: parsed.data.title,
        category: parsed.data.category,
        source: parsed.data.source || null,
        amount: round2(parsed.data.amount).toFixed(2),
        revenueDate: parsed.data.revenueDate,
        paymentMethod: parsed.data.paymentMethod,
        reference: parsed.data.reference || null,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
      })
      .returning();

    await logActivity('create', 'revenue', created.id, `Revenu ajouté : ${created.revenueCode} — ${created.title} (${created.amount})`, req.dbUser?.email);
    res.status(201).json({ revenue: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le revenu.');
  }
});

app.put('/api/revenues/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = revenueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de revenu invalides.' });
    return;
  }
  try {
    const [updated] = await db
      .update(revenues)
      .set({
        title: parsed.data.title,
        category: parsed.data.category,
        source: parsed.data.source || null,
        amount: round2(parsed.data.amount).toFixed(2),
        revenueDate: parsed.data.revenueDate,
        paymentMethod: parsed.data.paymentMethod,
        reference: parsed.data.reference || null,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
        updatedAt: new Date(),
      })
      .where(eq(revenues.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Revenu introuvable.' });
      return;
    }
    await logActivity('update', 'revenue', updated.id, `Revenu modifié : ${updated.revenueCode}`, req.dbUser?.email);
    res.json({ revenue: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le revenu.');
  }
});

app.delete('/api/revenues/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(revenues).where(eq(revenues.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Revenu introuvable.' });
      return;
    }
    await logActivity('delete', 'revenue', deleted.id, `Revenu supprimé : ${deleted.revenueCode}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le revenu.');
  }
});

app.get('/api/finances/overview', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  try {
    const currentYear = new Date().getFullYear();
    const rawYear = typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year) ? Number(req.query.year) : currentYear;
    const includePayroll = req.query.includePayroll === 'true';

    const [allPayments, allRevenues, allExpenses, allEmployees, allClients] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.paymentDate)),
      db.select().from(revenues).orderBy(desc(revenues.revenueDate)),
      db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
      db.select().from(employees),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));

    // Collect available years across records
    const yearsSet = new Set<number>([currentYear]);
    for (const p of allPayments) {
      const y = Number(p.paymentDate?.slice(0, 4));
      if (y >= 2000 && y <= 2100) yearsSet.add(y);
    }
    for (const r of allRevenues) {
      const y = Number(r.revenueDate?.slice(0, 4));
      if (y >= 2000 && y <= 2100) yearsSet.add(y);
    }
    for (const e of allExpenses) {
      const y = Number(e.expenseDate?.slice(0, 4));
      if (y >= 2000 && y <= 2100) yearsSet.add(y);
    }
    const availableYears = Array.from(yearsSet).sort((a, b) => b - a);
    const yearStr = String(rawYear);

    const yearPayments = allPayments.filter((p) => p.paymentDate?.startsWith(yearStr));
    const yearRevenues = allRevenues.filter((r) => r.revenueDate?.startsWith(yearStr));
    const yearExpenses = allExpenses.filter((e) => e.expenseDate?.startsWith(yearStr));

    const collectedPayments = yearPayments.filter(
      (p) => p.status === 'Paid' || p.status === 'Partially Paid',
    );
    const pendingPaymentsTotal = round2(
      yearPayments.filter((p) => p.status === 'Pending').reduce((s, p) => s + Number(p.amount || 0), 0),
    );
    const receivedRevenues = yearRevenues.filter((r) => r.status === 'Received');
    const pendingDirectRev = round2(
      yearRevenues.filter((r) => r.status === 'Pending').reduce((s, r) => s + Number(r.amount || 0), 0),
    );
    const paidExpenses = yearExpenses.filter((e) => e.status !== 'Pending');
    const pendingExpensesTotal = round2(
      yearExpenses.filter((e) => e.status === 'Pending').reduce((s, e) => s + Number(e.amount || 0), 0),
    );

    const clientPaymentsTotal = round2(collectedPayments.reduce((s, p) => s + Number(p.amount || 0), 0));
    const directRevenuesTotal = round2(receivedRevenues.reduce((s, r) => s + Number(r.amount || 0), 0));
    const totalRevenue = round2(clientPaymentsTotal + directRevenuesTotal);
    const pendingRevenue = round2(pendingPaymentsTotal + pendingDirectRev);

    const recordedExpensesTotal = round2(paidExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));
    const payrollMonthly = round2(
      allEmployees
        .filter((emp) => emp.status === 'Active')
        .reduce((s, emp) => s + Number(emp.monthlySalary || 0), 0),
    );

    const now = new Date();
    const monthsElapsed = rawYear < now.getFullYear() ? 12 : rawYear === now.getFullYear() ? now.getMonth() + 1 : 0;
    const payrollAnnualized = includePayroll ? round2(payrollMonthly * monthsElapsed) : 0;
    const totalExpenses = round2(recordedExpensesTotal + payrollAnnualized);
    const netProfit = round2(totalRevenue - totalExpenses);
    const profitMargin = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;

    // 12-month P&L
    const MONTH_LABELS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
    const monthly = MONTH_LABELS.map((label, idx) => {
      const mStr = `${yearStr}-${String(idx + 1).padStart(2, '0')}`;
      const mPay = round2(
        collectedPayments
          .filter((p) => p.paymentDate?.startsWith(mStr))
          .reduce((s, p) => s + Number(p.amount || 0), 0),
      );
      const mRev = round2(
        receivedRevenues
          .filter((r) => r.revenueDate?.startsWith(mStr))
          .reduce((s, r) => s + Number(r.amount || 0), 0),
      );
      const mExp = round2(
        paidExpenses
          .filter((e) => e.expenseDate?.startsWith(mStr))
          .reduce((s, e) => s + Number(e.amount || 0), 0),
      );
      const mPayroll = includePayroll && idx < monthsElapsed ? payrollMonthly : 0;
      const revenue = round2(mPay + mRev);
      const totalMExp = round2(mExp + mPayroll);
      const profit = round2(revenue - totalMExp);
      const margin = revenue > 0 ? round2((profit / revenue) * 100) : 0;
      return {
        month: mStr,
        label,
        clientPayments: mPay,
        directRevenues: mRev,
        revenue,
        recordedExpenses: mExp,
        payroll: mPayroll,
        expenses: totalMExp,
        profit,
        margin,
      };
    });

    const activeMonths = monthly.filter((m) => m.revenue > 0 || m.expenses > 0);
    const bestMonth =
      activeMonths.length > 0
        ? activeMonths.reduce((best, cur) => (cur.profit > best.profit ? cur : best), activeMonths[0])
        : null;
    const divisor = Math.max(1, monthsElapsed || 1);
    const avgMonthlyRevenue = round2(totalRevenue / divisor);
    const avgMonthlyExpenses = round2(totalExpenses / divisor);

    // Revenue breakdown
    const REV_COLORS = ['#2563EB', '#7C3AED', '#059669', '#0EA5E9', '#F59E0B', '#EC4899'];
    const revMap = new Map<string, number>();
    if (clientPaymentsTotal > 0) revMap.set('Paiements clients', clientPaymentsTotal);
    for (const r of receivedRevenues) {
      revMap.set(r.category, round2((revMap.get(r.category) ?? 0) + Number(r.amount || 0)));
    }
    const revenueBreakdown = Array.from(revMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], i) => ({
        name,
        value,
        percentage: totalRevenue > 0 ? round2((value / totalRevenue) * 100) : 0,
        color: REV_COLORS[i % REV_COLORS.length],
      }));

    // Expense breakdown
    const EXP_COLORS = ['#101828', '#2563EB', '#7C3AED', '#F59E0B', '#EF4444', '#06B6D4', '#64748B'];
    const expMap = new Map<string, { count: number; value: number }>();
    for (const e of paidExpenses) {
      const prev = expMap.get(e.category) ?? { count: 0, value: 0 };
      expMap.set(e.category, { count: prev.count + 1, value: round2(prev.value + Number(e.amount || 0)) });
    }
    if (payrollAnnualized > 0) {
      expMap.set('Masse salariale (active)', {
        count: allEmployees.filter((emp) => emp.status === 'Active').length,
        value: payrollAnnualized,
      });
    }
    const expenseBreakdown = Array.from(expMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([name, data], i) => ({
        name,
        count: data.count,
        value: data.value,
        percentage: totalExpenses > 0 ? round2((data.value / totalExpenses) * 100) : 0,
        color: EXP_COLORS[i % EXP_COLORS.length],
      }));

    // Top clients by collected payments
    const topClientMap = new Map<number, { clientId: number; clientName: string; totalPaid: number; count: number }>();
    for (const p of collectedPayments) {
      const prev = topClientMap.get(p.clientId) ?? {
        clientId: p.clientId,
        clientName: clientMap.get(p.clientId) ?? 'Client',
        totalPaid: 0,
        count: 0,
      };
      topClientMap.set(p.clientId, {
        ...prev,
        totalPaid: round2(prev.totalPaid + Number(p.amount || 0)),
        count: prev.count + 1,
      });
    }
    const topClients = Array.from(topClientMap.values())
      .sort((a, b) => b.totalPaid - a.totalPaid)
      .slice(0, 6);

    // Unified cashflow ledger
    const ledger = [
      ...yearPayments.map((p) => ({
        id: `pay-${p.id}`,
        date: p.paymentDate,
        type: 'inflow' as const,
        origin: 'payment' as const,
        code: p.paymentCode,
        title: `Paiement client${p.reference ? ` (${p.reference})` : ''}`,
        category: 'Paiements clients',
        counterparty: clientMap.get(p.clientId) ?? 'Client',
        method: p.method,
        status: p.status,
        amount: round2(Number(p.amount || 0)),
      })),
      ...yearRevenues.map((r) => ({
        id: `rev-${r.id}`,
        date: r.revenueDate,
        type: 'inflow' as const,
        origin: 'revenue' as const,
        code: r.revenueCode,
        title: r.title,
        category: r.category,
        counterparty: r.source || '—',
        method: r.paymentMethod,
        status: r.status,
        amount: round2(Number(r.amount || 0)),
      })),
      ...yearExpenses.map((e) => ({
        id: `exp-${e.id}`,
        date: e.expenseDate,
        type: 'outflow' as const,
        origin: 'expense' as const,
        code: `DEP-${String(e.id).padStart(4, '0')}`,
        title: e.title,
        category: e.category,
        counterparty: e.vendor || '—',
        method: e.paymentMethod || 'Virement bancaire',
        status: e.status || 'Paid',
        amount: round2(Number(e.amount || 0)),
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    res.json({
      year: rawYear,
      availableYears,
      includePayroll,
      kpis: {
        totalRevenue,
        clientPaymentsTotal,
        directRevenuesTotal,
        pendingRevenue,
        totalExpenses,
        recordedExpensesTotal,
        payrollAnnualized,
        payrollMonthly,
        pendingExpenses: pendingExpensesTotal,
        netProfit,
        profitMargin,
        bestMonth: bestMonth ? { label: bestMonth.label, profit: bestMonth.profit } : null,
        avgMonthlyRevenue,
        avgMonthlyExpenses,
      },
      monthly,
      revenueBreakdown,
      expenseBreakdown,
      topClients,
      ledger,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de calculer les statistiques financières.');
  }
});

// ============================================================================
// REPORTS & ANALYTICS (FILTERED)
// ============================================================================
app.get('/api/reports', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
    const year = typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year) ? req.query.year : '';
    const month = typeof req.query.month === 'string' && /^\d{2}$/.test(req.query.month) ? req.query.month : '';
    const packageId = typeof req.query.packageId === 'string' && /^\d+$/.test(req.query.packageId) ? Number(req.query.packageId) : null;
    const clientId = typeof req.query.clientId === 'string' && /^\d+$/.test(req.query.clientId) ? Number(req.query.clientId) : null;
    const paymentStatus = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : '';

    const [allClients, allEmployees, allPackages, allProjects, allPayments, allExpenses] =
      await Promise.all([
        db.select().from(clients).orderBy(desc(clients.registrationDate)),
        db.select().from(employees).orderBy(desc(employees.hiringDate)),
        db.select().from(packages).orderBy(asc(packages.sortOrder)),
        db.select().from(projects).orderBy(desc(projects.startDate)),
        db.select().from(payments).orderBy(desc(payments.paymentDate)),
        db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
      ]);

    const pkgMap = new Map(allPackages.map((p) => [p.id, p]));
    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const prjMap = new Map(allProjects.map((p) => [p.id, p]));

    const matchDate = (d: string | null | undefined) => {
      if (!d) return true;
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      if (year && !d.startsWith(year)) return false;
      if (month && d.slice(5, 7) !== month) return false;
      return true;
    };

    const filteredClients = allClients.filter((c) => {
      if (!matchDate(c.registrationDate)) return false;
      if (packageId && c.packageId !== packageId) return false;
      if (clientId && c.id !== clientId) return false;
      if (paymentStatus && paymentStatus !== 'all' && c.paymentStatus !== paymentStatus) return false;
      return true;
    });

    const filteredProjects = allProjects.filter((p) => {
      if (!matchDate(p.startDate)) return false;
      if (packageId && p.packageId !== packageId) return false;
      if (clientId && p.clientId !== clientId) return false;
      return true;
    });

    const filteredPayments = allPayments.filter((pay) => {
      if (!matchDate(pay.paymentDate)) return false;
      if (clientId && pay.clientId !== clientId) return false;
      if (paymentStatus && paymentStatus !== 'all' && pay.status !== paymentStatus) return false;
      if (packageId) {
        const cl = clientMap.get(pay.clientId);
        if (cl?.packageId !== packageId) return false;
      }
      return true;
    });

    const filteredExpenses = allExpenses.filter((e) => matchDate(e.expenseDate));
    const filteredEmployees = allEmployees.filter((e) => matchDate(e.hiringDate));

    const paidFromPayments = filteredPayments
      .filter((p) => p.status === 'Paid')
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    const clientsWithPay = new Set(allPayments.map((p) => p.clientId));
    const paidFromContracts = filteredClients
      .filter((c) => c.paymentStatus === 'Paid' && !clientsWithPay.has(c.id))
      .reduce((s, c) => s + Number(c.contractAmount || 0), 0);

    const totalRevenue = paidFromPayments + paidFromContracts;
    const pendingAmount =
      filteredPayments.filter((p) => p.status !== 'Paid').reduce((s, p) => s + Number(p.amount || 0), 0) +
      filteredClients
        .filter((c) => c.paymentStatus !== 'Paid' && !clientsWithPay.has(c.id))
        .reduce((s, c) => s + Number(c.contractAmount || 0), 0);

    const totalContracts = filteredClients.reduce((s, c) => s + Number(c.contractAmount || 0), 0);
    const activeEmployees = allEmployees.filter((e) => e.status === 'Active');
    const totalPayroll = activeEmployees.reduce((s, e) => s + Number(e.monthlySalary || 0), 0);
    const totalExpenses = filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const completedProjects = filteredProjects.filter((p) => p.status === 'Completed').length;
    const completionRate =
      filteredProjects.length > 0 ? Math.round((completedProjects / filteredProjects.length) * 100) : 0;

    const packagePerformance = allPackages.map((pkg) => {
      const pkgClients = filteredClients.filter((c) => c.packageId === pkg.id);
      const pkgProjects = filteredProjects.filter((p) => p.packageId === pkg.id);
      const rev = pkgClients.reduce((s, c) => s + Number(c.contractAmount || 0), 0);
      return {
        id: pkg.id,
        code: pkg.code,
        title: pkg.title,
        clientCount: pkgClients.length,
        projectCount: pkgProjects.length,
        revenue: rev,
        active: pkg.isActive,
      };
    });

    const months = getLast12Months();
    const monthlyRevenue = months.map((m) => {
      const rev =
        filteredPayments
          .filter((p) => p.status === 'Paid' && (p.paymentDate || '').startsWith(m.key))
          .reduce((s, p) => s + Number(p.amount || 0), 0) +
        filteredClients
          .filter(
            (c) =>
              c.paymentStatus === 'Paid' &&
              !clientsWithPay.has(c.id) &&
              (c.registrationDate || '').startsWith(m.key),
          )
          .reduce((s, c) => s + Number(c.contractAmount || 0), 0);
      const exp = filteredExpenses
        .filter((e) => (e.expenseDate || '').startsWith(m.key))
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      const newCli = filteredClients.filter((c) => (c.registrationDate || '').startsWith(m.key)).length;
      return { month: m.label, revenue: rev, expenses: exp, profit: rev - exp, clients: newCli };
    });

    res.json({
      summary: {
        totalRevenue,
        paidAmount: totalRevenue,
        pendingAmount,
        totalContracts,
        totalClients: filteredClients.length,
        totalEmployees: filteredEmployees.length > 0 ? filteredEmployees.length : allEmployees.length,
        activeEmployees: activeEmployees.length,
        totalPayroll,
        completedProjects,
        activeProjects: filteredProjects.filter((p) => p.status === 'Active').length,
        totalProjects: filteredProjects.length,
        completionRate,
        totalExpenses,
        netProfit: totalRevenue - totalExpenses,
      },
      clients: filteredClients.map((c) => ({
        ...c,
        packageTitle: c.packageId ? pkgMap.get(c.packageId)?.title ?? null : null,
        packageCode: c.packageId ? pkgMap.get(c.packageId)?.code ?? null : null,
      })),
      employees: allEmployees,
      projects: filteredProjects.map((p) => ({
        ...p,
        clientName: clientMap.get(p.clientId)?.companyName ?? null,
        packageTitle: p.packageId ? pkgMap.get(p.packageId)?.title ?? null : null,
        employeeName: p.employeeId
          ? `${empMap.get(p.employeeId)?.firstName ?? ''} ${empMap.get(p.employeeId)?.lastName ?? ''}`.trim()
          : null,
      })),
      payments: filteredPayments.map((pay) => ({
        ...pay,
        clientName: clientMap.get(pay.clientId)?.companyName ?? null,
        projectTitle: pay.projectId ? prjMap.get(pay.projectId)?.title ?? null : null,
      })),
      packagePerformance,
      monthlyRevenue,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de générer le rapport.');
  }
});

// ============================================================================
// CALENDAR EVENTS CRUD
// ============================================================================
const safeMeetingUrlSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      try {
        const u = new URL(val.trim().startsWith('http') ? val.trim() : `https://${val.trim()}`);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Lien de visioconférence invalide (http/https uniquement).' },
  );

const eventSchema = z.object({
  title: z.string().trim().min(2, 'Le titre est requis.').max(150),
  description: z.string().trim().max(1500).nullable().optional(),
  eventType: z.enum(['appointment', 'meeting', 'deadline']).default('meeting'),
  status: z.enum(['Scheduled', 'Completed', 'Cancelled']).default('Scheduled'),
  priority: z.enum(['Low', 'Normal', 'High']).default('Normal'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de début invalide.'),
  startTime: z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal(''), z.null()]).optional(),
  endDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  endTime: z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal(''), z.null()]).optional(),
  allDay: z.boolean().default(false),
  location: z.string().trim().max(240).nullable().optional(),
  meetingUrl: safeMeetingUrlSchema,
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  employeeId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  projectId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563EB'),
});

const eventTypeLabelFr = (t: string) =>
  t === 'appointment' ? 'Rendez-vous' : t === 'deadline' ? 'Échéance' : 'Réunion';

app.get('/api/events', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [allEvents, allClients, allEmployees, allProjects] = await Promise.all([
      db.select().from(events).orderBy(asc(events.startDate), asc(events.startTime)),
      db.select().from(clients),
      db.select().from(employees),
      db.select().from(projects),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const prjMap = new Map(allProjects.map((p) => [p.id, p]));

    const formattedEvents = allEvents.map((ev) => ({
      ...ev,
      clientName: ev.clientId ? clientMap.get(ev.clientId)?.companyName ?? null : null,
      employeeName: ev.employeeId
        ? `${empMap.get(ev.employeeId)?.firstName ?? ''} ${empMap.get(ev.employeeId)?.lastName ?? ''}`.trim() || null
        : null,
      projectTitle: ev.projectId ? prjMap.get(ev.projectId)?.title ?? null : null,
      source: 'event' as const,
    }));

    // Also project real project deadlines that aren't already cancelled or duplicated as events
    const linkedDeadlineProjects = new Set(
      allEvents.filter((ev) => ev.eventType === 'deadline' && ev.projectId).map((ev) => ev.projectId),
    );
    const projectDeadlines = allProjects
      .filter((p) => p.deadline && p.status !== 'Cancelled' && !linkedDeadlineProjects.has(p.id))
      .map((p) => ({
        id: -p.id,
        eventCode: p.projectCode,
        title: `Échéance : ${p.title}`,
        description: p.description ?? 'Échéance issue automatiquement du suivi de projet.',
        eventType: 'deadline' as const,
        status: p.status === 'Completed' ? ('Completed' as const) : ('Scheduled' as const),
        priority: 'High' as const,
        startDate: p.deadline!,
        startTime: null,
        endDate: p.deadline,
        endTime: null,
        allDay: true,
        location: null,
        meetingUrl: null,
        clientId: p.clientId,
        clientName: clientMap.get(p.clientId)?.companyName ?? null,
        employeeId: p.employeeId,
        employeeName: p.employeeId
          ? `${empMap.get(p.employeeId)?.firstName ?? ''} ${empMap.get(p.employeeId)?.lastName ?? ''}`.trim() || null
          : null,
        projectId: p.id,
        projectTitle: p.title,
        color: '#D97706',
        source: 'project' as const,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));

    const combined = [...formattedEvents, ...projectDeadlines].sort((a, b) => {
      const cmpDate = (a.startDate || '').localeCompare(b.startDate || '');
      if (cmpDate !== 0) return cmpDate;
      return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
    });

    res.json({ events: combined });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les événements du calendrier.');
  }
});

app.post('/api/events', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données d’événement invalides.' });
    return;
  }
  try {
    const code = await generateCode('ED-EVT', 'events');
    const cleanUrl = parsed.data.meetingUrl?.trim()
      ? parsed.data.meetingUrl.trim().startsWith('http')
        ? parsed.data.meetingUrl.trim()
        : `https://${parsed.data.meetingUrl.trim()}`
      : null;

    const [created] = await db
      .insert(events)
      .values({
        eventCode: code,
        title: parsed.data.title,
        description: parsed.data.description || null,
        eventType: parsed.data.eventType,
        status: parsed.data.status,
        priority: parsed.data.priority,
        startDate: parsed.data.startDate,
        startTime: parsed.data.allDay ? null : parsed.data.startTime || null,
        endDate: parsed.data.endDate || parsed.data.startDate,
        endTime: parsed.data.allDay ? null : parsed.data.endTime || null,
        allDay: parsed.data.allDay,
        location: parsed.data.location || null,
        meetingUrl: cleanUrl,
        clientId: normalizeNullableInt(parsed.data.clientId),
        employeeId: normalizeNullableInt(parsed.data.employeeId),
        projectId: normalizeNullableInt(parsed.data.projectId),
        color: parsed.data.color,
      })
      .returning();

    await logActivity(
      'create',
      'event',
      created.id,
      `${eventTypeLabelFr(created.eventType)} planifié : ${created.title} (${created.startDate})`,
      req.dbUser?.email,
    );

    res.status(201).json({ event: { ...created, source: 'event' } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer l’événement.');
  }
});

app.put('/api/events/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données d’événement invalides.' });
    return;
  }
  try {
    const cleanUrl = parsed.data.meetingUrl?.trim()
      ? parsed.data.meetingUrl.trim().startsWith('http')
        ? parsed.data.meetingUrl.trim()
        : `https://${parsed.data.meetingUrl.trim()}`
      : null;

    const [updated] = await db
      .update(events)
      .set({
        title: parsed.data.title,
        description: parsed.data.description || null,
        eventType: parsed.data.eventType,
        status: parsed.data.status,
        priority: parsed.data.priority,
        startDate: parsed.data.startDate,
        startTime: parsed.data.allDay ? null : parsed.data.startTime || null,
        endDate: parsed.data.endDate || parsed.data.startDate,
        endTime: parsed.data.allDay ? null : parsed.data.endTime || null,
        allDay: parsed.data.allDay,
        location: parsed.data.location || null,
        meetingUrl: cleanUrl,
        clientId: normalizeNullableInt(parsed.data.clientId),
        employeeId: normalizeNullableInt(parsed.data.employeeId),
        projectId: normalizeNullableInt(parsed.data.projectId),
        color: parsed.data.color,
        updatedAt: new Date(),
      })
      .where(eq(events.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Événement introuvable.' });
      return;
    }

    await logActivity('update', 'event', updated.id, `Événement mis à jour : ${updated.title}`, req.dbUser?.email);
    res.json({ event: { ...updated, source: 'event' } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier l’événement.');
  }
});

app.patch('/api/events/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = z.object({ status: z.enum(['Scheduled', 'Completed', 'Cancelled']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  try {
    const [updated] = await db
      .update(events)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(events.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Événement introuvable.' });
      return;
    }
    await logActivity(
      'update',
      'event',
      updated.id,
      `Statut de « ${updated.title} » passé à ${parsed.data.status}`,
      req.dbUser?.email,
    );
    res.json({ event: { ...updated, source: 'event' } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le statut.');
  }
});

app.patch('/api/events/:id/reschedule', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = z
    .object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date cible invalide.'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Date invalide.' });
    return;
  }
  try {
    const [existing] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Événement introuvable.' });
      return;
    }
    const [updated] = await db
      .update(events)
      .set({
        startDate: parsed.data.startDate,
        endDate: parsed.data.startDate,
        updatedAt: new Date(),
      })
      .where(eq(events.id, id))
      .returning();

    await logActivity(
      'update',
      'event',
      updated.id,
      `Événement déplacé : ${updated.title} → ${parsed.data.startDate}`,
      req.dbUser?.email,
    );
    res.json({ event: { ...updated, source: 'event' } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de replanifier l’événement.');
  }
});

app.delete('/api/events/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(events).where(eq(events.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Événement introuvable.' });
      return;
    }
    await logActivity('delete', 'event', deleted.id, `Événement supprimé : ${deleted.title}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer l’événement.');
  }
});

// ============================================================================
// QUOTES (DEVIS) CRUD WITH AUTHORITATIVE SERVER-SIDE TOTAL CALCULATION
// ============================================================================
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const quoteItemSchema = z.object({
  packageId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  description: z.string().trim().min(1, 'La désignation de ligne est requise.').max(240),
  details: z.string().trim().max(1000).nullable().optional(),
  quantity: z.coerce.number().positive('La quantité doit être supérieure à 0.').max(100000),
  unit: z.string().trim().min(1).max(40).default('Forfait'),
  unitPrice: z.coerce.number().min(0, 'Le prix unitaire ne peut pas être négatif.').max(100_000_000),
});

const quoteSchema = z.object({
  title: z.string().trim().min(2, 'L’objet du devis est requis.').max(180),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  recipientName: z.string().trim().min(2, 'Le nom du client/destinataire est requis.').max(160),
  recipientContact: z.string().trim().max(140).nullable().optional(),
  recipientEmail: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  recipientPhone: z.string().trim().max(40).nullable().optional(),
  recipientAddress: z.string().trim().max(300).nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date d’émission invalide.'),
  validUntil: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  status: z.enum(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired']).default('Draft'),
  currency: z.string().trim().min(3).max(6).default('MAD'),
  discountType: z.enum(['percent', 'fixed']).default('percent'),
  discountValue: z.coerce.number().min(0).max(100_000_000).default(0),
  taxRate: z.coerce.number().min(0).max(100).default(20),
  paymentTerms: z.string().trim().max(400).nullable().optional(),
  notes: z.string().trim().max(1500).nullable().optional(),
  items: z.array(quoteItemSchema).min(1, 'Ajoutez au moins une ligne de prestation.'),
});

function computeQuoteTotals(
  rawItems: z.infer<typeof quoteItemSchema>[],
  discountType: 'percent' | 'fixed',
  discountValue: number,
  taxRate: number,
) {
  const computedItems = rawItems.map((it, idx) => {
    const qty = round2(it.quantity);
    const price = round2(it.unitPrice);
    const lineTotal = round2(qty * price);
    return {
      packageId: normalizeNullableInt(it.packageId),
      description: it.description,
      details: it.details || null,
      quantity: qty.toFixed(2),
      unit: it.unit || 'Forfait',
      unitPrice: price.toFixed(2),
      lineTotal: lineTotal.toFixed(2),
      sortOrder: idx,
      _lineNum: lineTotal,
    };
  });

  const subtotal = round2(computedItems.reduce((sum, it) => sum + it._lineNum, 0));
  const safeDiscountVal = discountType === 'percent' ? Math.min(100, Math.max(0, discountValue)) : Math.max(0, discountValue);
  const discountAmount =
    discountType === 'percent'
      ? round2((subtotal * safeDiscountVal) / 100)
      : round2(Math.min(subtotal, safeDiscountVal));
  const taxableAmount = round2(Math.max(0, subtotal - discountAmount));
  const safeTaxRate = Math.min(100, Math.max(0, taxRate));
  const taxAmount = round2((taxableAmount * safeTaxRate) / 100);
  const totalAmount = round2(taxableAmount + taxAmount);

  return {
    computedItems,
    discountValue: safeDiscountVal.toFixed(2),
    taxRate: safeTaxRate.toFixed(2),
    subtotal: subtotal.toFixed(2),
    discountAmount: discountAmount.toFixed(2),
    taxableAmount: taxableAmount.toFixed(2),
    taxAmount: taxAmount.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
  };
}

app.get('/api/quotes', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const [allQuotes, allItems, allClients] = await Promise.all([
      db.select().from(quotes).orderBy(desc(quotes.createdAt)),
      db.select().from(quoteItems).orderBy(asc(quoteItems.sortOrder), asc(quoteItems.id)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
    const itemsByQuote = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsByQuote.get(item.quoteId) ?? [];
      list.push(item);
      itemsByQuote.set(item.quoteId, list);
    }

    res.json({
      quotes: allQuotes.map((q) => ({
        ...q,
        clientName: q.clientId ? clientMap.get(q.clientId) ?? null : null,
        items: itemsByQuote.get(q.id) ?? [],
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les devis.');
  }
});

app.get('/api/quotes/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  try {
    const [quoteRow] = await db.select().from(quotes).where(eq(quotes.id, id)).limit(1);
    if (!quoteRow) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }
    const items = await db
      .select()
      .from(quoteItems)
      .where(eq(quoteItems.quoteId, id))
      .orderBy(asc(quoteItems.sortOrder), asc(quoteItems.id));

    res.json({ quote: { ...quoteRow, items } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger ce devis.');
  }
});

app.post('/api/quotes', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = quoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données du devis invalides.' });
    return;
  }
  try {
    const year = parsed.data.issueDate.slice(0, 4);
    const code = await generateCode(`DEV-${year}`, 'quotes');
    const totals = computeQuoteTotals(
      parsed.data.items,
      parsed.data.discountType,
      parsed.data.discountValue,
      parsed.data.taxRate,
    );

    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(quotes)
        .values({
          quoteCode: code,
          title: parsed.data.title,
          clientId: normalizeNullableInt(parsed.data.clientId),
          recipientName: parsed.data.recipientName,
          recipientContact: parsed.data.recipientContact || null,
          recipientEmail: parsed.data.recipientEmail || null,
          recipientPhone: parsed.data.recipientPhone || null,
          recipientAddress: parsed.data.recipientAddress || null,
          issueDate: parsed.data.issueDate,
          validUntil: parsed.data.validUntil || null,
          status: parsed.data.status,
          currency: parsed.data.currency.toUpperCase(),
          discountType: parsed.data.discountType,
          discountValue: totals.discountValue,
          taxRate: totals.taxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          paymentTerms: parsed.data.paymentTerms || null,
          notes: parsed.data.notes || null,
        })
        .returning();

      const insertedItems = await tx
        .insert(quoteItems)
        .values(
          totals.computedItems.map((it) => ({
            quoteId: created.id,
            packageId: it.packageId,
            description: it.description,
            details: it.details,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            lineTotal: it.lineTotal,
            sortOrder: it.sortOrder,
          })),
        )
        .returning();

      return { ...created, items: insertedItems };
    });

    await logActivity(
      'create',
      'quote',
      result.id,
      `Nouveau devis créé : ${result.quoteCode} — ${result.recipientName} (${result.totalAmount} ${result.currency})`,
      req.dbUser?.email,
    );

    res.status(201).json({ quote: result });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer le devis.');
  }
});

app.put('/api/quotes/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  const parsed = quoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données du devis invalides.' });
    return;
  }
  try {
    const totals = computeQuoteTotals(
      parsed.data.items,
      parsed.data.discountType,
      parsed.data.discountValue,
      parsed.data.taxRate,
    );

    const result = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(quotes)
        .set({
          title: parsed.data.title,
          clientId: normalizeNullableInt(parsed.data.clientId),
          recipientName: parsed.data.recipientName,
          recipientContact: parsed.data.recipientContact || null,
          recipientEmail: parsed.data.recipientEmail || null,
          recipientPhone: parsed.data.recipientPhone || null,
          recipientAddress: parsed.data.recipientAddress || null,
          issueDate: parsed.data.issueDate,
          validUntil: parsed.data.validUntil || null,
          status: parsed.data.status,
          currency: parsed.data.currency.toUpperCase(),
          discountType: parsed.data.discountType,
          discountValue: totals.discountValue,
          taxRate: totals.taxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          paymentTerms: parsed.data.paymentTerms || null,
          notes: parsed.data.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(quotes.id, id))
        .returning();

      if (!updated) return null;

      await tx.delete(quoteItems).where(eq(quoteItems.quoteId, id));

      const insertedItems = await tx
        .insert(quoteItems)
        .values(
          totals.computedItems.map((it) => ({
            quoteId: updated.id,
            packageId: it.packageId,
            description: it.description,
            details: it.details,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            lineTotal: it.lineTotal,
            sortOrder: it.sortOrder,
          })),
        )
        .returning();

      return { ...updated, items: insertedItems };
    });

    if (!result) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }

    await logActivity(
      'update',
      'quote',
      result.id,
      `Devis mis à jour : ${result.quoteCode} (${result.totalAmount} ${result.currency})`,
      req.dbUser?.email,
    );

    res.json({ quote: result });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour le devis.');
  }
});

app.patch('/api/quotes/:id/status', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  const parsed = z.object({ status: z.enum(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut de devis invalide.' });
    return;
  }
  try {
    const [updated] = await db
      .update(quotes)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(quotes.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }
    await logActivity(
      'update',
      'quote',
      updated.id,
      `Statut du devis ${updated.quoteCode} passé à ${parsed.data.status}`,
      req.dbUser?.email,
    );
    res.json({ quote: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le statut du devis.');
  }
});

app.post('/api/quotes/:id/duplicate', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  try {
    const [source] = await db.select().from(quotes).where(eq(quotes.id, id)).limit(1);
    if (!source) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }
    const sourceItems = await db
      .select()
      .from(quoteItems)
      .where(eq(quoteItems.quoteId, id))
      .orderBy(asc(quoteItems.sortOrder));

    const today = new Date();
    const issueDate = today.toISOString().slice(0, 10);
    const validDate = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const code = await generateCode(`DEV-${issueDate.slice(0, 4)}`, 'quotes');

    const duplicated = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(quotes)
        .values({
          quoteCode: code,
          title: `${source.title} (Copie)`,
          clientId: source.clientId,
          recipientName: source.recipientName,
          recipientContact: source.recipientContact,
          recipientEmail: source.recipientEmail,
          recipientPhone: source.recipientPhone,
          recipientAddress: source.recipientAddress,
          issueDate,
          validUntil: validDate,
          status: 'Draft',
          currency: source.currency,
          discountType: source.discountType,
          discountValue: source.discountValue,
          taxRate: source.taxRate,
          subtotal: source.subtotal,
          discountAmount: source.discountAmount,
          taxableAmount: source.taxableAmount,
          taxAmount: source.taxAmount,
          totalAmount: source.totalAmount,
          paymentTerms: source.paymentTerms,
          notes: source.notes,
        })
        .returning();

      const insertedItems =
        sourceItems.length > 0
          ? await tx
              .insert(quoteItems)
              .values(
                sourceItems.map((it, idx) => ({
                  quoteId: created.id,
                  packageId: it.packageId,
                  description: it.description,
                  details: it.details,
                  quantity: it.quantity,
                  unit: it.unit,
                  unitPrice: it.unitPrice,
                  lineTotal: it.lineTotal,
                  sortOrder: idx,
                })),
              )
              .returning()
          : [];

      return { ...created, items: insertedItems };
    });

    await logActivity(
      'create',
      'quote',
      duplicated.id,
      `Devis dupliqué : ${duplicated.quoteCode} (depuis ${source.quoteCode})`,
      req.dbUser?.email,
    );
    res.status(201).json({ quote: duplicated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de dupliquer le devis.');
  }
});

app.delete('/api/quotes/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(quotes).where(eq(quotes.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }
    await logActivity('delete', 'quote', deleted.id, `Devis supprimé : ${deleted.quoteCode}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le devis.');
  }
});

// ============================================================================
// INVOICES / FACTURATION
// ============================================================================
const INVOICE_STATUSES = ['Draft', 'Sent', 'Paid', 'Partially Paid', 'Overdue', 'Cancelled'] as const;

const invoiceSchema = z.object({
  title: z.string().trim().min(2, 'L’objet de la facture est requis.').max(180),
  quoteId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  recipientName: z.string().trim().min(2, 'Le nom du client/destinataire est requis.').max(160),
  recipientContact: z.string().trim().max(140).nullable().optional(),
  recipientEmail: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  recipientPhone: z.string().trim().max(40).nullable().optional(),
  recipientAddress: z.string().trim().max(300).nullable().optional(),
  recipientTaxId: z.string().trim().max(80).nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date d’émission invalide.'),
  dueDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  paidAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  paymentMethod: z.string().trim().max(80).nullable().optional(),
  status: z.enum(INVOICE_STATUSES).default('Draft'),
  currency: z.string().trim().min(3).max(6).default('MAD'),
  discountType: z.enum(['percent', 'fixed']).default('percent'),
  discountValue: z.coerce.number().min(0).max(100_000_000).default(0),
  taxRate: z.coerce.number().min(0).max(100).default(20),
  amountPaid: z.coerce.number().min(0).max(100_000_000).default(0),
  paymentTerms: z.string().trim().max(400).nullable().optional(),
  notes: z.string().trim().max(1500).nullable().optional(),
  items: z.array(quoteItemSchema).min(1, 'Ajoutez au moins une ligne de facturation.'),
});

function resolveInvoiceAmounts(
  totals: ReturnType<typeof computeQuoteTotals>,
  requestedStatus: (typeof INVOICE_STATUSES)[number],
  requestedAmountPaid: number,
  requestedPaidAt: string | null | undefined,
  issueDate: string,
) {
  const totalNum = round2(Number(totals.totalAmount));
  let amountPaidNum = round2(Math.min(totalNum, Math.max(0, requestedAmountPaid)));
  let status = requestedStatus;
  let paidAt: string | null = requestedPaidAt ? requestedPaidAt : null;

  if (status === 'Paid') {
    amountPaidNum = totalNum;
    if (!paidAt) paidAt = new Date().toISOString().slice(0, 10);
  } else if (status === 'Cancelled') {
    // keep recorded paid amount as-is (typically 0)
  } else if (amountPaidNum >= totalNum && totalNum > 0) {
    status = 'Paid';
    if (!paidAt) paidAt = issueDate;
  } else if (amountPaidNum > 0 && amountPaidNum < totalNum && status !== 'Overdue') {
    status = 'Partially Paid';
  }

  const balanceDueNum = round2(Math.max(0, totalNum - amountPaidNum));

  return {
    status,
    paidAt,
    amountPaid: amountPaidNum.toFixed(2),
    balanceDue: balanceDueNum.toFixed(2),
  };
}

app.get('/api/invoices', requireAuth, requireRole('admin', 'manager'), async (_req: AuthRequest, res: Response) => {
  try {
    const [allInvoices, allItems, allClients, allQuotes] = await Promise.all([
      db.select().from(invoices).orderBy(desc(invoices.createdAt)),
      db.select().from(invoiceItems).orderBy(asc(invoiceItems.sortOrder), asc(invoiceItems.id)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
      db.select({ id: quotes.id, quoteCode: quotes.quoteCode }).from(quotes),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
    const quoteMap = new Map(allQuotes.map((q) => [q.id, q.quoteCode]));
    const itemsByInvoice = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsByInvoice.get(item.invoiceId) ?? [];
      list.push(item);
      itemsByInvoice.set(item.invoiceId, list);
    }

    const today = new Date().toISOString().slice(0, 10);

    res.json({
      invoices: allInvoices.map((inv) => {
        const balance = Number(inv.balanceDue || 0);
        const isOverdue =
          Boolean(inv.dueDate) &&
          inv.dueDate! < today &&
          balance > 0 &&
          (inv.status === 'Sent' || inv.status === 'Partially Paid');
        return {
          ...inv,
          status: isOverdue ? 'Overdue' : inv.status,
          clientName: inv.clientId ? clientMap.get(inv.clientId) ?? null : null,
          quoteCode: inv.quoteId ? quoteMap.get(inv.quoteId) ?? null : null,
          items: itemsByInvoice.get(inv.id) ?? [],
        };
      }),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les factures.');
  }
});

app.get('/api/invoices/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  try {
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!inv) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }
    const items = await db
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, id))
      .orderBy(asc(invoiceItems.sortOrder), asc(invoiceItems.id));
    res.json({ invoice: { ...inv, items } });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger cette facture.');
  }
});

app.post('/api/invoices', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = invoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de facture invalides.' });
    return;
  }
  try {
    const year = parsed.data.issueDate.slice(0, 4);
    const code = await generateCode(`FAC-${year}`, 'invoices');
    const totals = computeQuoteTotals(
      parsed.data.items,
      parsed.data.discountType,
      parsed.data.discountValue,
      parsed.data.taxRate,
    );
    const payState = resolveInvoiceAmounts(
      totals,
      parsed.data.status,
      parsed.data.amountPaid,
      parsed.data.paidAt,
      parsed.data.issueDate,
    );

    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(invoices)
        .values({
          invoiceCode: code,
          quoteId: normalizeNullableInt(parsed.data.quoteId),
          clientId: normalizeNullableInt(parsed.data.clientId),
          title: parsed.data.title,
          recipientName: parsed.data.recipientName,
          recipientContact: parsed.data.recipientContact || null,
          recipientEmail: parsed.data.recipientEmail || null,
          recipientPhone: parsed.data.recipientPhone || null,
          recipientAddress: parsed.data.recipientAddress || null,
          recipientTaxId: parsed.data.recipientTaxId || null,
          issueDate: parsed.data.issueDate,
          dueDate: parsed.data.dueDate || null,
          paidAt: payState.paidAt,
          paymentMethod: parsed.data.paymentMethod || 'Virement bancaire',
          status: payState.status,
          currency: parsed.data.currency.toUpperCase(),
          discountType: parsed.data.discountType,
          discountValue: totals.discountValue,
          taxRate: totals.taxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          amountPaid: payState.amountPaid,
          balanceDue: payState.balanceDue,
          paymentTerms: parsed.data.paymentTerms || null,
          notes: parsed.data.notes || null,
        })
        .returning();

      const insertedItems = await tx
        .insert(invoiceItems)
        .values(
          totals.computedItems.map((it) => ({
            invoiceId: created.id,
            packageId: it.packageId,
            description: it.description,
            details: it.details,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            lineTotal: it.lineTotal,
            sortOrder: it.sortOrder,
          })),
        )
        .returning();

      return { ...created, items: insertedItems };
    });

    await logActivity(
      'create',
      'invoice',
      result.id,
      `Nouvelle facture créée : ${result.invoiceCode} — ${result.recipientName} (${result.totalAmount} ${result.currency})`,
      req.dbUser?.email,
    );

    res.status(201).json({ invoice: result });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer la facture.');
  }
});

app.put('/api/invoices/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  const parsed = invoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de facture invalides.' });
    return;
  }
  try {
    const totals = computeQuoteTotals(
      parsed.data.items,
      parsed.data.discountType,
      parsed.data.discountValue,
      parsed.data.taxRate,
    );
    const payState = resolveInvoiceAmounts(
      totals,
      parsed.data.status,
      parsed.data.amountPaid,
      parsed.data.paidAt,
      parsed.data.issueDate,
    );

    const result = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(invoices)
        .set({
          quoteId: normalizeNullableInt(parsed.data.quoteId),
          clientId: normalizeNullableInt(parsed.data.clientId),
          title: parsed.data.title,
          recipientName: parsed.data.recipientName,
          recipientContact: parsed.data.recipientContact || null,
          recipientEmail: parsed.data.recipientEmail || null,
          recipientPhone: parsed.data.recipientPhone || null,
          recipientAddress: parsed.data.recipientAddress || null,
          recipientTaxId: parsed.data.recipientTaxId || null,
          issueDate: parsed.data.issueDate,
          dueDate: parsed.data.dueDate || null,
          paidAt: payState.paidAt,
          paymentMethod: parsed.data.paymentMethod || 'Virement bancaire',
          status: payState.status,
          currency: parsed.data.currency.toUpperCase(),
          discountType: parsed.data.discountType,
          discountValue: totals.discountValue,
          taxRate: totals.taxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          amountPaid: payState.amountPaid,
          balanceDue: payState.balanceDue,
          paymentTerms: parsed.data.paymentTerms || null,
          notes: parsed.data.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, id))
        .returning();

      if (!updated) return null;

      await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id));

      const insertedItems = await tx
        .insert(invoiceItems)
        .values(
          totals.computedItems.map((it) => ({
            invoiceId: updated.id,
            packageId: it.packageId,
            description: it.description,
            details: it.details,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            lineTotal: it.lineTotal,
            sortOrder: it.sortOrder,
          })),
        )
        .returning();

      return { ...updated, items: insertedItems };
    });

    if (!result) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }

    await logActivity(
      'update',
      'invoice',
      result.id,
      `Facture mise à jour : ${result.invoiceCode} (${result.totalAmount} ${result.currency})`,
      req.dbUser?.email,
    );

    res.json({ invoice: result });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour la facture.');
  }
});

app.patch('/api/invoices/:id/status', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  const parsed = z.object({ status: z.enum(INVOICE_STATUSES) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut de facture invalide.' });
    return;
  }
  try {
    const [existing] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }

    const totalNum = round2(Number(existing.totalAmount || 0));
    let amountPaid = existing.amountPaid;
    let balanceDue = existing.balanceDue;
    let paidAt = existing.paidAt;

    if (parsed.data.status === 'Paid') {
      amountPaid = totalNum.toFixed(2);
      balanceDue = '0.00';
      paidAt = paidAt || new Date().toISOString().slice(0, 10);
    } else if (parsed.data.status === 'Draft' || parsed.data.status === 'Sent') {
      if (Number(existing.amountPaid || 0) >= totalNum && totalNum > 0) {
        amountPaid = '0.00';
        balanceDue = totalNum.toFixed(2);
        paidAt = null;
      }
    }

    const [updated] = await db
      .update(invoices)
      .set({
        status: parsed.data.status,
        amountPaid,
        balanceDue,
        paidAt,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, id))
      .returning();

    await logActivity(
      'update',
      'invoice',
      updated.id,
      `Statut de la facture ${updated.invoiceCode} passé à ${parsed.data.status}`,
      req.dbUser?.email,
    );
    res.json({ invoice: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le statut de la facture.');
  }
});

app.patch('/api/invoices/:id/payment', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  const parsed = z
    .object({
      amount: z.coerce.number().positive('Le montant du règlement doit être supérieur à 0.').max(100_000_000),
      paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de règlement invalide.'),
      method: z.string().trim().min(2).max(80).default('Virement bancaire'),
      reference: z.string().trim().max(120).nullable().optional(),
      notes: z.string().trim().max(500).nullable().optional(),
      recordInPayments: z.boolean().optional().default(true),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données de paiement invalides.' });
    return;
  }

  try {
    const [existing] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }

    const totalNum = round2(Number(existing.totalAmount || 0));
    const currentPaid = round2(Number(existing.amountPaid || 0));
    const nextPaid = round2(Math.min(totalNum, currentPaid + parsed.data.amount));
    const nextBalance = round2(Math.max(0, totalNum - nextPaid));
    const nextStatus = nextBalance <= 0.01 ? 'Paid' : 'Partially Paid';

    const updated = await db.transaction(async (tx) => {
      const [inv] = await tx
        .update(invoices)
        .set({
          amountPaid: nextPaid.toFixed(2),
          balanceDue: nextBalance.toFixed(2),
          status: nextStatus,
          paidAt: nextStatus === 'Paid' ? parsed.data.paymentDate : existing.paidAt,
          paymentMethod: parsed.data.method,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, id))
        .returning();

      if (parsed.data.recordInPayments && existing.clientId) {
        const payCode = await generateCode(`ED-PAY-${parsed.data.paymentDate.slice(0, 4)}`, 'payments');
        await tx.insert(payments).values({
          paymentCode: payCode,
          clientId: existing.clientId,
          projectId: null,
          invoiceId: existing.id,
          amount: round2(parsed.data.amount).toFixed(2),
          paymentDate: parsed.data.paymentDate,
          method: parsed.data.method,
          status: nextStatus === 'Paid' ? 'Paid' : 'Partially Paid',
          reference: parsed.data.reference || existing.invoiceCode,
          notes: parsed.data.notes || `Règlement facture ${existing.invoiceCode}`,
        });
        await recomputeClientPaymentStatus(tx, existing.clientId);
      }

      return inv;
    });

    await logActivity(
      'payment',
      'invoice',
      updated.id,
      `Règlement enregistré sur ${updated.invoiceCode} : ${round2(parsed.data.amount).toFixed(2)} ${updated.currency} (${nextStatus})`,
      req.dbUser?.email,
    );

    res.json({ invoice: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le règlement.');
  }
});

app.post('/api/invoices/from-quote/:quoteId', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const quoteId = parseId(req.params.quoteId);
  if (!quoteId) {
    res.status(400).json({ error: 'Identifiant devis invalide.' });
    return;
  }
  try {
    const [source] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
    if (!source) {
      res.status(404).json({ error: 'Devis introuvable.' });
      return;
    }
    const sourceItems = await db
      .select()
      .from(quoteItems)
      .where(eq(quoteItems.quoteId, quoteId))
      .orderBy(asc(quoteItems.sortOrder), asc(quoteItems.id));

    const today = new Date();
    const issueDate = today.toISOString().slice(0, 10);
    const dueDate = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const code = await generateCode(`FAC-${issueDate.slice(0, 4)}`, 'invoices');

    const createdInvoice = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(invoices)
        .values({
          invoiceCode: code,
          quoteId: source.id,
          clientId: source.clientId,
          title: source.title,
          recipientName: source.recipientName,
          recipientContact: source.recipientContact,
          recipientEmail: source.recipientEmail,
          recipientPhone: source.recipientPhone,
          recipientAddress: source.recipientAddress,
          recipientTaxId: null,
          issueDate,
          dueDate,
          paidAt: null,
          paymentMethod: 'Virement bancaire',
          status: 'Draft',
          currency: source.currency,
          discountType: source.discountType,
          discountValue: source.discountValue,
          taxRate: source.taxRate,
          subtotal: source.subtotal,
          discountAmount: source.discountAmount,
          taxableAmount: source.taxableAmount,
          taxAmount: source.taxAmount,
          totalAmount: source.totalAmount,
          amountPaid: '0.00',
          balanceDue: source.totalAmount,
          paymentTerms: source.paymentTerms || 'Paiement à 30 jours par virement bancaire.',
          notes: source.notes,
        })
        .returning();

      const insertedItems =
        sourceItems.length > 0
          ? await tx
              .insert(invoiceItems)
              .values(
                sourceItems.map((it, idx) => ({
                  invoiceId: created.id,
                  packageId: it.packageId,
                  description: it.description,
                  details: it.details,
                  quantity: it.quantity,
                  unit: it.unit,
                  unitPrice: it.unitPrice,
                  lineTotal: it.lineTotal,
                  sortOrder: idx,
                })),
              )
              .returning()
          : [];

      if (source.status !== 'Accepted') {
        await tx
          .update(quotes)
          .set({ status: 'Accepted', updatedAt: new Date() })
          .where(eq(quotes.id, source.id));
      }

      return { ...created, quoteCode: source.quoteCode, items: insertedItems };
    });

    await logActivity(
      'create',
      'invoice',
      createdInvoice.id,
      `Facture ${createdInvoice.invoiceCode} générée depuis le devis ${source.quoteCode}`,
      req.dbUser?.email,
    );

    res.status(201).json({ invoice: createdInvoice });
  } catch (err) {
    handleDbError(res, err, 'Impossible de convertir le devis en facture.');
  }
});

app.post('/api/invoices/:id/duplicate', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  try {
    const [source] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!source) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }
    const sourceItems = await db
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, id))
      .orderBy(asc(invoiceItems.sortOrder));

    const today = new Date();
    const issueDate = today.toISOString().slice(0, 10);
    const dueDate = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const code = await generateCode(`FAC-${issueDate.slice(0, 4)}`, 'invoices');

    const duplicated = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(invoices)
        .values({
          invoiceCode: code,
          quoteId: source.quoteId,
          clientId: source.clientId,
          title: `${source.title} (Copie)`,
          recipientName: source.recipientName,
          recipientContact: source.recipientContact,
          recipientEmail: source.recipientEmail,
          recipientPhone: source.recipientPhone,
          recipientAddress: source.recipientAddress,
          recipientTaxId: source.recipientTaxId,
          issueDate,
          dueDate,
          paidAt: null,
          paymentMethod: source.paymentMethod,
          status: 'Draft',
          currency: source.currency,
          discountType: source.discountType,
          discountValue: source.discountValue,
          taxRate: source.taxRate,
          subtotal: source.subtotal,
          discountAmount: source.discountAmount,
          taxableAmount: source.taxableAmount,
          taxAmount: source.taxAmount,
          totalAmount: source.totalAmount,
          amountPaid: '0.00',
          balanceDue: source.totalAmount,
          paymentTerms: source.paymentTerms,
          notes: source.notes,
        })
        .returning();

      const insertedItems =
        sourceItems.length > 0
          ? await tx
              .insert(invoiceItems)
              .values(
                sourceItems.map((it, idx) => ({
                  invoiceId: created.id,
                  packageId: it.packageId,
                  description: it.description,
                  details: it.details,
                  quantity: it.quantity,
                  unit: it.unit,
                  unitPrice: it.unitPrice,
                  lineTotal: it.lineTotal,
                  sortOrder: idx,
                })),
              )
              .returning()
          : [];

      return { ...created, items: insertedItems };
    });

    await logActivity(
      'create',
      'invoice',
      duplicated.id,
      `Facture dupliquée : ${duplicated.invoiceCode} (depuis ${source.invoiceCode})`,
      req.dbUser?.email,
    );

    res.status(201).json({ invoice: duplicated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de dupliquer la facture.');
  }
});

app.delete('/api/invoices/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant facture invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(invoices).where(eq(invoices.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }
    await logActivity('delete', 'invoice', deleted.id, `Facture supprimée : ${deleted.invoiceCode}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer la facture.');
  }
});

// ============================================================================
// GLOBAL SEARCH
// ============================================================================
// DOCUMENT STORAGE & FOLDERS
// ============================================================================
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024; // 8 MB decoded binary limit

const ALLOWED_DOCUMENT_TYPES: Record<string, { ext: string; mime: string; inlineSafe: boolean }> = {
  pdf: { ext: 'pdf', mime: 'application/pdf', inlineSafe: true },
  png: { ext: 'png', mime: 'image/png', inlineSafe: true },
  jpg: { ext: 'jpg', mime: 'image/jpeg', inlineSafe: true },
  jpeg: { ext: 'jpeg', mime: 'image/jpeg', inlineSafe: true },
  webp: { ext: 'webp', mime: 'image/webp', inlineSafe: true },
  gif: { ext: 'gif', mime: 'image/gif', inlineSafe: true },
  doc: { ext: 'doc', mime: 'application/msword', inlineSafe: false },
  docx: {
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    inlineSafe: false,
  },
  xls: { ext: 'xls', mime: 'application/vnd.ms-excel', inlineSafe: false },
  xlsx: {
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    inlineSafe: false,
  },
  csv: { ext: 'csv', mime: 'text/csv', inlineSafe: false },
  ppt: { ext: 'ppt', mime: 'application/vnd.ms-powerpoint', inlineSafe: false },
  pptx: {
    ext: 'pptx',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    inlineSafe: false,
  },
  txt: { ext: 'txt', mime: 'text/plain', inlineSafe: false },
  zip: { ext: 'zip', mime: 'application/zip', inlineSafe: false },
};

const sanitizeFileName = (raw: string): string => {
  const base = path.basename(raw.replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[\r\n\t\0"]/g, '')
    .replace(/[<>:|?*]/g, '_')
    .trim();
  return cleaned.slice(0, 180) || 'document';
};

const parseNullablePositiveInt = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const extractAndValidateFile = (
  rawFileName: string,
  rawBase64: string,
): { fileName: string; fileExtension: string; mimeType: string; sizeBytes: number; contentBase64: string } | { error: string } => {
  const fileName = sanitizeFileName(rawFileName);
  const dotIdx = fileName.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? fileName.slice(dotIdx + 1).toLowerCase() : '';
  const typeInfo = ALLOWED_DOCUMENT_TYPES[rawExt];
  if (!typeInfo) {
    return {
      error:
        'Type de fichier non autorisé. Formats acceptés : PDF, Word, Excel, PowerPoint, CSV, TXT, PNG, JPG, WebP, GIF et ZIP.',
    };
  }

  let cleanBase64 = rawBase64.trim();
  const dataUriIdx = cleanBase64.indexOf(',');
  if (cleanBase64.startsWith('data:') && dataUriIdx !== -1) {
    cleanBase64 = cleanBase64.slice(dataUriIdx + 1);
  }
  cleanBase64 = cleanBase64.replace(/\s+/g, '');

  if (!cleanBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return { error: 'Contenu de fichier encodé invalide.' };
  }

  const decoded = Buffer.from(cleanBase64, 'base64');
  if (decoded.length === 0) {
    return { error: 'Le fichier est vide.' };
  }
  if (decoded.length > MAX_DOCUMENT_BYTES) {
    return { error: 'La taille du fichier dépasse la limite autorisée de 8 Mo.' };
  }

  return {
    fileName,
    fileExtension: typeInfo.ext,
    mimeType: typeInfo.mime,
    sizeBytes: decoded.length,
    contentBase64: cleanBase64,
  };
};

const folderSchema = z.object({
  name: z.string().trim().min(2, 'Le nom du dossier est requis.').max(100),
  category: z.enum(['general', 'contracts', 'quotes', 'invoices', 'clients']).default('general'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563EB'),
  parentId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

const documentMetaSchema = z.object({
  title: z.string().trim().min(2, 'Le titre est requis.').max(180),
  description: z.string().trim().max(1500).nullable().optional(),
  category: z.enum(['contracts', 'quotes', 'invoices', 'clients']).default('clients'),
  status: z.enum(['Draft', 'Active', 'Signed', 'Archived', 'Expired']).default('Active'),
  folderId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  projectId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  quoteId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  invoiceId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  expiresAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  isStarred: z.boolean().optional(),
});

const documentCreateSchema = documentMetaSchema.extend({
  fileName: z.string().trim().min(1, 'Le nom du fichier est requis.').max(200),
  contentBase64: z.string().min(1, 'Le contenu du fichier est requis.'),
});

const documentUpdateSchema = documentMetaSchema.extend({
  fileName: z.string().trim().min(1).max(200).optional(),
  contentBase64: z.string().min(1).optional(),
});

app.get('/api/folders', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [allFolders, allClients, allDocs] = await Promise.all([
      db.select().from(documentFolders).orderBy(asc(documentFolders.name)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
      db
        .select({
          id: documents.id,
          folderId: documents.folderId,
          sizeBytes: documents.sizeBytes,
        })
        .from(documents),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
    const statsMap = new Map<number, { count: number; bytes: number }>();
    for (const d of allDocs) {
      if (!d.folderId) continue;
      const prev = statsMap.get(d.folderId) ?? { count: 0, bytes: 0 };
      statsMap.set(d.folderId, { count: prev.count + 1, bytes: prev.bytes + (d.sizeBytes || 0) });
    }

    const enriched = allFolders.map((f) => ({
      ...f,
      clientName: f.clientId ? clientMap.get(f.clientId) ?? null : null,
      documentCount: statsMap.get(f.id)?.count ?? 0,
      totalBytes: statsMap.get(f.id)?.bytes ?? 0,
    }));

    res.json({ folders: enriched });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les dossiers.');
  }
});

app.post('/api/folders', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const parsed = folderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dossier invalide.' });
    return;
  }
  try {
    const clientId = parseNullablePositiveInt(parsed.data.clientId);
    const parentId = parseNullablePositiveInt(parsed.data.parentId);
    const [created] = await db
      .insert(documentFolders)
      .values({
        name: parsed.data.name,
        category: parsed.data.category,
        color: parsed.data.color,
        parentId,
        clientId,
        description: parsed.data.description || null,
      })
      .returning();

    await logActivity('create', 'folder', created.id, `Dossier créé : ${created.name}`, req.dbUser?.email);
    res.status(201).json({ folder: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer le dossier.');
  }
});

app.put('/api/folders/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de dossier invalide.' });
    return;
  }
  const parsed = folderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dossier invalide.' });
    return;
  }
  try {
    const [updated] = await db
      .update(documentFolders)
      .set({
        name: parsed.data.name,
        category: parsed.data.category,
        color: parsed.data.color,
        parentId: parseNullablePositiveInt(parsed.data.parentId),
        clientId: parseNullablePositiveInt(parsed.data.clientId),
        description: parsed.data.description || null,
        updatedAt: new Date(),
      })
      .where(eq(documentFolders.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Dossier introuvable.' });
      return;
    }

    await logActivity('update', 'folder', updated.id, `Dossier mis à jour : ${updated.name}`, req.dbUser?.email);
    res.json({ folder: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le dossier.');
  }
});

app.delete('/api/folders/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de dossier invalide.' });
    return;
  }
  try {
    const [deleted] = await db.delete(documentFolders).where(eq(documentFolders.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Dossier introuvable.' });
      return;
    }
    await logActivity('delete', 'folder', deleted.id, `Dossier supprimé : ${deleted.name}`, req.dbUser?.email);
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le dossier.');
  }
});

app.get('/api/documents', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const folderId = typeof req.query.folderId === 'string' && /^\d+$/.test(req.query.folderId) ? Number(req.query.folderId) : null;
    const clientId = typeof req.query.clientId === 'string' && /^\d+$/.test(req.query.clientId) ? Number(req.query.clientId) : null;
    const starred = req.query.starred === 'true';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const [allDocs, allFolders, allClients, allProjects, allQuotes, allInvoices] = await Promise.all([
      db.select().from(documents).orderBy(desc(documents.createdAt)),
      db.select().from(documentFolders).orderBy(asc(documentFolders.name)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
      db.select({ id: projects.id, title: projects.title }).from(projects),
      db.select({ id: quotes.id, quoteCode: quotes.quoteCode }).from(quotes),
      db.select({ id: invoices.id, invoiceCode: invoices.invoiceCode }).from(invoices),
    ]);

    const folderMap = new Map(allFolders.map((f) => [f.id, f]));
    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
    const projectMap = new Map(allProjects.map((p) => [p.id, p.title]));
    const quoteMap = new Map(allQuotes.map((q) => [q.id, q.quoteCode]));
    const invoiceMap = new Map(allInvoices.map((i) => [i.id, i.invoiceCode]));

    // Summary across all stored documents
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const catStats: Record<'contracts' | 'quotes' | 'invoices' | 'clients', { count: number; bytes: number }> = {
      contracts: { count: 0, bytes: 0 },
      quotes: { count: 0, bytes: 0 },
      invoices: { count: 0, bytes: 0 },
      clients: { count: 0, bytes: 0 },
    };

    let totalBytes = 0;
    let starredCount = 0;
    let activeContractsCount = 0;
    let expiringSoonCount = 0;

    for (const d of allDocs) {
      totalBytes += d.sizeBytes || 0;
      if (d.isStarred) starredCount += 1;
      const cat = (d.category as 'contracts' | 'quotes' | 'invoices' | 'clients') || 'clients';
      if (catStats[cat]) {
        catStats[cat].count += 1;
        catStats[cat].bytes += d.sizeBytes || 0;
      }
      if (d.category === 'contracts' && (d.status === 'Active' || d.status === 'Signed')) {
        activeContractsCount += 1;
      }
      if (d.expiresAt && d.expiresAt >= today && d.expiresAt <= in30Days && d.status !== 'Archived') {
        expiringSoonCount += 1;
      }
    }

    const enriched = allDocs.map((d) => ({
      ...d,
      folderName: d.folderId ? folderMap.get(d.folderId)?.name ?? null : null,
      folderColor: d.folderId ? folderMap.get(d.folderId)?.color ?? null : null,
      clientName: d.clientId ? clientMap.get(d.clientId) ?? null : null,
      projectTitle: d.projectId ? projectMap.get(d.projectId) ?? null : null,
      quoteCode: d.quoteId ? quoteMap.get(d.quoteId) ?? null : null,
      invoiceCode: d.invoiceId ? invoiceMap.get(d.invoiceId) ?? null : null,
      tags: Array.isArray(d.tags) ? d.tags : [],
    }));

    const filtered = enriched.filter((d) => {
      if (category && category !== 'all' && d.category !== category) return false;
      if (status && status !== 'all' && d.status !== status) return false;
      if (folderId && d.folderId !== folderId) return false;
      if (clientId && d.clientId !== clientId) return false;
      if (starred && !d.isStarred) return false;
      if (search) {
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
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({
      documents: filtered,
      summary: {
        totalFiles: allDocs.length,
        totalBytes,
        starredCount,
        activeContractsCount,
        expiringSoonCount,
        linkedQuotesCount: allQuotes.length,
        linkedInvoicesCount: allInvoices.length,
        byCategory: (['contracts', 'quotes', 'invoices', 'clients'] as const).map((c) => ({
          category: c,
          count: catStats[c].count,
          bytes: catStats[c].bytes,
        })),
      },
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les documents.');
  }
});

app.post('/api/documents', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = documentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Document invalide.' });
    return;
  }

  const fileCheck = extractAndValidateFile(parsed.data.fileName, parsed.data.contentBase64);
  if ('error' in fileCheck) {
    res.status(400).json({ error: fileCheck.error });
    return;
  }

  try {
    const year = new Date().getFullYear();
    const documentCode = await generateCode(`DOC-${year}`, 'documents');
    const folderId = parseNullablePositiveInt(parsed.data.folderId);
    const clientId = parseNullablePositiveInt(parsed.data.clientId);
    const projectId = parseNullablePositiveInt(parsed.data.projectId);
    const quoteId = parseNullablePositiveInt(parsed.data.quoteId);
    const invoiceId = parseNullablePositiveInt(parsed.data.invoiceId);
    const uniqueTags = Array.from(new Set((parsed.data.tags ?? []).map((t) => t.trim()).filter(Boolean)));

    const created = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(documents)
        .values({
          documentCode,
          title: parsed.data.title,
          description: parsed.data.description || null,
          category: parsed.data.category,
          status: parsed.data.status,
          folderId,
          clientId,
          projectId,
          quoteId,
          invoiceId,
          fileName: fileCheck.fileName,
          fileExtension: fileCheck.fileExtension,
          mimeType: fileCheck.mimeType,
          sizeBytes: fileCheck.sizeBytes,
          tags: uniqueTags,
          expiresAt: parsed.data.expiresAt || null,
          uploadedBy: req.dbUser?.email ?? null,
          isStarred: Boolean(parsed.data.isStarred),
        })
        .returning();

      await tx.insert(documentBlobs).values({
        documentId: doc.id,
        contentBase64: fileCheck.contentBase64,
      });

      return doc;
    });

    await logActivity(
      'create',
      'document',
      created.id,
      `Document importé : ${created.documentCode} — ${created.title} (${created.fileName})`,
      req.dbUser?.email,
    );
    res.status(201).json({ document: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer le document.');
  }
});

app.put('/api/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de document invalide.' });
    return;
  }
  const parsed = documentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Document invalide.' });
    return;
  }

  let replacementFile:
    | { fileName: string; fileExtension: string; mimeType: string; sizeBytes: number; contentBase64: string }
    | null = null;

  if (parsed.data.contentBase64 && parsed.data.fileName) {
    const fileCheck = extractAndValidateFile(parsed.data.fileName, parsed.data.contentBase64);
    if ('error' in fileCheck) {
      res.status(400).json({ error: fileCheck.error });
      return;
    }
    replacementFile = fileCheck;
  }

  try {
    if (req.dbUser?.role === 'employee') {
      const [existingDoc] = await db
        .select({ uploadedBy: documents.uploadedBy })
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);
      if (!existingDoc) {
        res.status(404).json({ error: 'Document introuvable.' });
        return;
      }
      if (existingDoc.uploadedBy !== req.dbUser.email) {
        res.status(403).json({
          error: 'Accès refusé : vous ne pouvez modifier que les fichiers que vous avez importés.',
        });
        return;
      }
    }
    const uniqueTags = Array.from(new Set((parsed.data.tags ?? []).map((t) => t.trim()).filter(Boolean)));
    const updated = await db.transaction(async (tx) => {
      const updatePayload: Record<string, unknown> = {
        title: parsed.data.title,
        description: parsed.data.description || null,
        category: parsed.data.category,
        status: parsed.data.status,
        folderId: parseNullablePositiveInt(parsed.data.folderId),
        clientId: parseNullablePositiveInt(parsed.data.clientId),
        projectId: parseNullablePositiveInt(parsed.data.projectId),
        quoteId: parseNullablePositiveInt(parsed.data.quoteId),
        invoiceId: parseNullablePositiveInt(parsed.data.invoiceId),
        tags: uniqueTags,
        expiresAt: parsed.data.expiresAt || null,
        updatedAt: new Date(),
      };

      if (parsed.data.isStarred !== undefined) {
        updatePayload.isStarred = parsed.data.isStarred;
      }

      if (replacementFile) {
        updatePayload.fileName = replacementFile.fileName;
        updatePayload.fileExtension = replacementFile.fileExtension;
        updatePayload.mimeType = replacementFile.mimeType;
        updatePayload.sizeBytes = replacementFile.sizeBytes;
      }

      const [doc] = await tx.update(documents).set(updatePayload).where(eq(documents.id, id)).returning();
      if (!doc) return null;

      if (replacementFile) {
        const existingBlob = await tx
          .select({ id: documentBlobs.id })
          .from(documentBlobs)
          .where(eq(documentBlobs.documentId, id))
          .limit(1);
        if (existingBlob.length > 0) {
          await tx
            .update(documentBlobs)
            .set({ contentBase64: replacementFile.contentBase64 })
            .where(eq(documentBlobs.documentId, id));
        } else {
          await tx.insert(documentBlobs).values({
            documentId: id,
            contentBase64: replacementFile.contentBase64,
          });
        }
      }

      return doc;
    });

    if (!updated) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }

    await logActivity('update', 'document', updated.id, `Document mis à jour : ${updated.documentCode} — ${updated.title}`, req.dbUser?.email);
    res.json({ document: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le document.');
  }
});

app.patch('/api/documents/:id/star', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de document invalide.' });
    return;
  }
  const starSchema = z.object({ isStarred: z.boolean() });
  const parsed = starSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valeur de favori invalide.' });
    return;
  }
  try {
    const [updated] = await db
      .update(documents)
      .set({ isStarred: parsed.data.isStarred, updatedAt: new Date() })
      .where(eq(documents.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    res.json({ document: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour le favori.');
  }
});

app.get('/api/documents/:id/download', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de document invalide.' });
    return;
  }
  try {
    const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    const [blob] = await db
      .select({ contentBase64: documentBlobs.contentBase64 })
      .from(documentBlobs)
      .where(eq(documentBlobs.documentId, id))
      .limit(1);
    if (!blob) {
      res.status(404).json({ error: 'Contenu du fichier introuvable.' });
      return;
    }

    const typeInfo = ALLOWED_DOCUMENT_TYPES[doc.fileExtension.toLowerCase()];
    const safeMime = typeInfo ? typeInfo.mime : 'application/octet-stream';
    const wantInline = req.query.inline === '1' && Boolean(typeInfo?.inlineSafe);
    const asciiSafeName = sanitizeFileName(doc.fileName).replace(/[^\x20-\x7E]/g, '_');
    const encodedName = encodeURIComponent(sanitizeFileName(doc.fileName));
    const buffer = Buffer.from(blob.contentBase64, 'base64');

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', safeMime);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader(
      'Content-Disposition',
      `${wantInline ? 'inline' : 'attachment'}; filename="${asciiSafeName}"; filename*=UTF-8''${encodedName}`,
    );
    res.send(buffer);
  } catch (err) {
    handleDbError(res, err, 'Impossible de télécharger le fichier.');
  }
});

app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de document invalide.' });
    return;
  }
  try {
    if (req.dbUser?.role === 'employee') {
      const [existingDoc] = await db
        .select({ uploadedBy: documents.uploadedBy })
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);
      if (!existingDoc) {
        res.status(404).json({ error: 'Document introuvable.' });
        return;
      }
      if (existingDoc.uploadedBy !== req.dbUser.email) {
        res.status(403).json({
          error: 'Accès refusé : vous ne pouvez supprimer que les fichiers que vous avez importés.',
        });
        return;
      }
    }
    const [deleted] = await db.delete(documents).where(eq(documents.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    await logActivity(
      'delete',
      'document',
      deleted.id,
      `Document supprimé : ${deleted.documentCode} — ${deleted.title}`,
      req.dbUser?.email,
    );
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer le document.');
  }
});

// ============================================================================
// GLOBAL SEARCH
// ============================================================================
app.get('/api/search', requireAuth, async (req: AuthRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  if (!q) {
    res.json({ clients: [], employees: [], projects: [], packages: [], events: [], quotes: [], invoices: [], documents: [] });
    return;
  }
  try {
    const [allClients, allEmployees, allProjects, allPackages, allEvents, allQuotes, allInvoices, allDocs] = await Promise.all([
      db.select().from(clients).limit(50),
      db.select().from(employees).limit(50),
      db.select().from(projects).limit(50),
      db.select().from(packages).limit(50),
      db.select().from(events).limit(50),
      db.select().from(quotes).limit(50),
      db.select().from(invoices).limit(50),
      db
        .select({
          id: documents.id,
          documentCode: documents.documentCode,
          title: documents.title,
          fileName: documents.fileName,
          category: documents.category,
        })
        .from(documents)
        .limit(50),
    ]);
    const role = req.dbUser?.role ?? 'employee';
    const canSeeFinanceDocs = role === 'admin' || role === 'manager';

    res.json({
      clients: allClients
        .filter(
          (c) =>
            c.companyName.toLowerCase().includes(q) ||
            c.contactPerson.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            c.clientCode.toLowerCase().includes(q),
        )
        .slice(0, 5)
        .map((c) => ({ id: c.id, label: c.companyName, sub: `${c.clientCode} · ${c.email}` })),
      employees: canSeeFinanceDocs
        ? allEmployees
            .filter(
              (e) =>
                `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
                e.email.toLowerCase().includes(q) ||
                e.position.toLowerCase().includes(q) ||
                e.employeeCode.toLowerCase().includes(q),
            )
            .slice(0, 5)
            .map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName}`, sub: `${e.employeeCode} · ${e.position}` }))
        : [],
      projects: allProjects
        .filter((p) => p.title.toLowerCase().includes(q) || p.projectCode.toLowerCase().includes(q))
        .slice(0, 5)
        .map((p) => ({ id: p.id, label: p.title, sub: `${p.projectCode} · ${p.status}` })),
      packages: allPackages
        .filter((p) => p.title.toLowerCase().includes(q) || p.code.toLowerCase().includes(q))
        .slice(0, 4)
        .map((p) => ({ id: p.id, label: p.title, sub: p.code })),
      events: allEvents
        .filter((ev) => ev.title.toLowerCase().includes(q) || ev.eventCode.toLowerCase().includes(q))
        .slice(0, 5)
        .map((ev) => ({
          id: ev.id,
          label: ev.title,
          sub: `${ev.eventCode} · ${ev.startDate}${ev.startTime ? ` ${ev.startTime}` : ''}`,
        })),
      quotes: canSeeFinanceDocs
        ? allQuotes
            .filter(
              (qt) =>
                qt.quoteCode.toLowerCase().includes(q) ||
                qt.title.toLowerCase().includes(q) ||
                qt.recipientName.toLowerCase().includes(q),
            )
            .slice(0, 5)
            .map((qt) => ({
              id: qt.id,
              label: `${qt.quoteCode} — ${qt.title}`,
              sub: `${qt.recipientName} · ${qt.totalAmount} ${qt.currency}`,
            }))
        : [],
      invoices: canSeeFinanceDocs
        ? allInvoices
            .filter(
              (inv) =>
                inv.invoiceCode.toLowerCase().includes(q) ||
                inv.title.toLowerCase().includes(q) ||
                inv.recipientName.toLowerCase().includes(q),
            )
            .slice(0, 5)
            .map((inv) => ({
              id: inv.id,
              label: `${inv.invoiceCode} — ${inv.title}`,
              sub: `${inv.recipientName} · ${inv.totalAmount} ${inv.currency}`,
            }))
        : [],
      documents: allDocs
        .filter(
          (doc) =>
            doc.documentCode.toLowerCase().includes(q) ||
            doc.title.toLowerCase().includes(q) ||
            doc.fileName.toLowerCase().includes(q),
        )
        .slice(0, 5)
        .map((doc) => ({
          id: doc.id,
          label: `${doc.documentCode} — ${doc.title}`,
          sub: doc.fileName,
        })),
    });
  } catch (err) {
    handleDbError(res, err, 'Erreur lors de la recherche.');
  }
});

// ============================================================================
// ACTIVITIES
// ============================================================================
app.get('/api/activities', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(activities).orderBy(desc(activities.createdAt)).limit(30);
    if (req.dbUser?.role === 'employee') {
      res.json({
        activities: rows.filter((a) => ['event', 'document', 'project', 'client'].includes(a.entityType)),
      });
      return;
    }
    res.json({ activities: rows });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les activités.');
  }
});

// ============================================================================
// MULTI-USER & ROLE MANAGEMENT (ADMIN ONLY)
// ============================================================================
const managedUserCreateSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  fullName: z.string().trim().min(2, 'Le nom complet est requis.').max(120),
  role: z.enum(['admin', 'manager', 'employee']).default('employee'),
  status: z.enum(['Active', 'Suspended']).default('Active'),
  phone: z.string().trim().max(40).nullable().optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  employeeId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const managedUserUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'Le nom complet est requis.').max(120),
  role: z.enum(['admin', 'manager', 'employee']),
  status: z.enum(['Active', 'Suspended']),
  phone: z.string().trim().max(40).nullable().optional(),
  jobTitle: z.string().trim().max(120).nullable().optional(),
  employeeId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const roleLabelFr = (role: string) =>
  role === 'admin' ? 'Administrateur' : role === 'manager' ? 'Gestionnaire' : 'Employé';

async function countActiveAdmins(): Promise<number> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.role} = 'admin' AND ${users.status} = 'Active'`);
  return rows.length;
}

app.get('/api/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res: Response) => {
  try {
    const [allUsers, allEmployees] = await Promise.all([
      db.select().from(users).orderBy(asc(users.createdAt)),
      db
        .select({
          id: employees.id,
          firstName: employees.firstName,
          lastName: employees.lastName,
          employeeCode: employees.employeeCode,
        })
        .from(employees),
    ]);

    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const enriched = allUsers.map((u) => {
      const emp = u.employeeId ? empMap.get(u.employeeId) : null;
      return {
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        role: u.role === 'admin' || u.role === 'manager' || u.role === 'employee' ? u.role : 'employee',
        status: u.status === 'Suspended' ? 'Suspended' : 'Active',
        avatarUrl: u.avatarUrl,
        phone: u.phone,
        jobTitle: u.jobTitle,
        employeeId: u.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}`.trim() : null,
        employeeCode: emp?.employeeCode ?? null,
        notes: u.notes,
        invitedBy: u.invitedBy,
        isPendingInvite: u.uid.startsWith('pending:'),
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      };
    });

    res.json({
      users: enriched,
      summary: {
        total: enriched.length,
        admins: enriched.filter((u) => u.role === 'admin').length,
        managers: enriched.filter((u) => u.role === 'manager').length,
        employees: enriched.filter((u) => u.role === 'employee').length,
        active: enriched.filter((u) => u.status === 'Active').length,
        suspended: enriched.filter((u) => u.status === 'Suspended').length,
        pendingInvites: enriched.filter((u) => u.isPendingInvite).length,
      },
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les utilisateurs.');
  }
});

app.post('/api/users', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const parsed = managedUserCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données utilisateur invalides.' });
    return;
  }

  try {
    const emailLower = parsed.data.email.toLowerCase();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${emailLower}`)
      .limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'Un compte utilisateur existe déjà avec cette adresse e-mail.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: `pending:${crypto.randomUUID()}`,
        email: emailLower,
        fullName: parsed.data.fullName,
        role: parsed.data.role,
        status: parsed.data.status,
        phone: parsed.data.phone || null,
        jobTitle: parsed.data.jobTitle || null,
        employeeId: parseNullablePositiveInt(parsed.data.employeeId),
        notes: parsed.data.notes || null,
        invitedBy: req.dbUser?.email ?? null,
      })
      .returning();

    await logActivity(
      'create',
      'user',
      created.id,
      `Utilisateur ajouté : ${created.fullName} (${created.email}) — Rôle : ${roleLabelFr(created.role)}`,
      req.dbUser?.email,
    );
    res.status(201).json({ user: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’ajouter l’utilisateur.');
  }
});

app.put('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    return;
  }
  const parsed = managedUserUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données utilisateur invalides.' });
    return;
  }

  try {
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const isSelf = req.dbUser?.id === id;
    if (isSelf && parsed.data.role !== 'admin') {
      res.status(400).json({ error: 'Vous ne pouvez pas retirer votre propre rôle Administrateur.' });
      return;
    }
    if (isSelf && parsed.data.status !== 'Active') {
      res.status(400).json({ error: 'Vous ne pouvez pas suspendre votre propre compte.' });
      return;
    }

    if (
      target.role === 'admin' &&
      target.status === 'Active' &&
      (parsed.data.role !== 'admin' || parsed.data.status !== 'Active')
    ) {
      const activeAdmins = await countActiveAdmins();
      if (activeAdmins <= 1) {
        res.status(400).json({
          error: 'Impossible de modifier : au moins un administrateur actif est requis.',
        });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName,
        role: parsed.data.role,
        status: parsed.data.status,
        phone: parsed.data.phone || null,
        jobTitle: parsed.data.jobTitle || null,
        employeeId: parseNullablePositiveInt(parsed.data.employeeId),
        notes: parsed.data.notes || null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();

    await logActivity(
      'update',
      'user',
      updated.id,
      `Utilisateur modifié : ${updated.fullName} — ${roleLabelFr(updated.role)} (${updated.status === 'Active' ? 'Actif' : 'Suspendu'})`,
      req.dbUser?.email,
    );
    res.json({ user: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier l’utilisateur.');
  }
});

app.patch('/api/users/:id/role', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    return;
  }
  const roleSchema = z.object({ role: z.enum(['admin', 'manager', 'employee']) });
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Rôle invalide.' });
    return;
  }
  try {
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    if (req.dbUser?.id === id && parsed.data.role !== 'admin') {
      res.status(400).json({ error: 'Vous ne pouvez pas retirer votre propre rôle Administrateur.' });
      return;
    }
    if (target.role === 'admin' && target.status === 'Active' && parsed.data.role !== 'admin') {
      const activeAdmins = await countActiveAdmins();
      if (activeAdmins <= 1) {
        res.status(400).json({ error: 'Au moins un administrateur actif est requis.' });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    await logActivity(
      'update',
      'user',
      updated.id,
      `Rôle changé pour ${updated.fullName} : ${roleLabelFr(updated.role)}`,
      req.dbUser?.email,
    );
    res.json({ user: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de changer le rôle.');
  }
});

app.patch('/api/users/:id/status', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    return;
  }
  const statusSchema = z.object({ status: z.enum(['Active', 'Suspended']) });
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  try {
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    if (req.dbUser?.id === id && parsed.data.status !== 'Active') {
      res.status(400).json({ error: 'Vous ne pouvez pas suspendre votre propre compte.' });
      return;
    }
    if (target.role === 'admin' && target.status === 'Active' && parsed.data.status !== 'Active') {
      const activeAdmins = await countActiveAdmins();
      if (activeAdmins <= 1) {
        res.status(400).json({ error: 'Au moins un administrateur actif est requis.' });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    await logActivity(
      'update',
      'user',
      updated.id,
      `Compte ${updated.status === 'Active' ? 'réactivé' : 'suspendu'} : ${updated.fullName}`,
      req.dbUser?.email,
    );
    res.json({ user: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de modifier le statut.');
  }
});

app.delete('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
    return;
  }
  try {
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    if (req.dbUser?.id === id) {
      res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
      return;
    }
    if (target.role === 'admin' && target.status === 'Active') {
      const activeAdmins = await countActiveAdmins();
      if (activeAdmins <= 1) {
        res.status(400).json({ error: 'Impossible de supprimer le dernier administrateur actif.' });
        return;
      }
    }

    await db.delete(users).where(eq(users.id, id));
    await logActivity(
      'delete',
      'user',
      id,
      `Utilisateur supprimé : ${target.fullName} (${target.email})`,
      req.dbUser?.email,
    );
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer l’utilisateur.');
  }
});

// ============================================================================
// COMPANY SETTINGS
// ============================================================================
const settingsSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  logoUrl: safeImageSchema,
  email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  website: safeWebsiteSchema,
  description: z.string().trim().max(1000).nullable().optional(),
  currency: z.string().trim().min(3).max(6).default('MAD'),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']).default('DD/MM/YYYY'),
  language: z.enum(['fr', 'en']).default('fr'),
  theme: z.enum(['light', 'dark']).default('light'),
  notifyNewClients: z.boolean().default(true),
  notifyPayments: z.boolean().default(true),
  notifyDeadlines: z.boolean().default(true),
  notifyTasks: z.boolean().optional(),
  notifyUnpaidInvoices: z.boolean().optional(),
  deadlineAlertDays: z.number().int().min(1).max(60).optional(),
});

app.get('/api/settings', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(companySettings).limit(1);
    if (rows.length === 0) {
      const [created] = await db
        .insert(companySettings)
        .values({ companyName: 'Expert Digital', currency: 'MAD', dateFormat: 'DD/MM/YYYY', language: 'fr', theme: 'light' })
        .returning();
      res.json({ settings: created });
      return;
    }
    res.json({ settings: rows[0] });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les paramètres.');
  }
});

app.put('/api/settings', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Paramètres invalides.' });
    return;
  }
  try {
    const rows = await db.select().from(companySettings).limit(1);
    const payload = {
      companyName: parsed.data.companyName,
      logoUrl: parsed.data.logoUrl !== undefined ? (parsed.data.logoUrl || null) : (rows[0]?.logoUrl ?? null),
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      website: parsed.data.website || null,
      description: parsed.data.description || null,
      currency: parsed.data.currency.toUpperCase(),
      dateFormat: parsed.data.dateFormat,
      language: parsed.data.language,
      theme: parsed.data.theme,
      notifyNewClients: parsed.data.notifyNewClients,
      notifyPayments: parsed.data.notifyPayments,
      notifyDeadlines: parsed.data.notifyDeadlines,
      notifyTasks: parsed.data.notifyTasks ?? rows[0]?.notifyTasks ?? true,
      notifyUnpaidInvoices: parsed.data.notifyUnpaidInvoices ?? rows[0]?.notifyUnpaidInvoices ?? true,
      deadlineAlertDays: parsed.data.deadlineAlertDays ?? rows[0]?.deadlineAlertDays ?? 7,
      updatedAt: new Date(),
    };

    let saved;
    if (rows.length === 0) {
      [saved] = await db.insert(companySettings).values(payload).returning();
    } else {
      [saved] = await db.update(companySettings).set(payload).where(eq(companySettings.id, rows[0].id)).returning();
    }

    await logActivity('update', 'settings', saved.id, 'Paramètres de l’entreprise mis à jour', req.dbUser?.email);
    res.json({ settings: saved });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’enregistrer les paramètres.');
  }
});

// ============================================================================
// AI BUSINESS ANALYTICS ASSISTANT (ROLE-SCOPED + POSTGRESQL CONVERSATIONS)
// ============================================================================
const aiChatSchema = z.object({
  conversationId: z.number().int().positive().nullable().optional(),
  message: z
    .string()
    .trim()
    .min(1, 'Veuillez saisir une question.')
    .max(4000, 'Votre message ne peut pas dépasser 4 000 caractères.'),
});

const aiRenameSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Le titre est requis.')
    .max(120, 'Le titre est trop long (max 120 caractères).'),
});

interface AiSnapshotResult {
  summary: {
    generatedAt: string;
    currency: string;
    role: 'admin' | 'manager' | 'employee';
    clientsCount: number;
    activeProjectsCount: number;
    upcomingEventsCount: number;
    expiringContractsCount: number;
    documentsCount: number;
    revenueThisYear?: number;
    expensesThisYear?: number;
    netProfitThisYear?: number;
    profitMargin?: number;
    pendingPayments?: number;
    overdueInvoicesCount?: number;
    activeEmployeesCount?: number;
    monthlyPayroll?: number;
  };
  promptContext: string;
}

const fmtNum = (val: unknown): number => {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const roundTwo = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

async function buildBusinessContextSnapshot(roleRaw: string | undefined): Promise<AiSnapshotResult> {
  const role: 'admin' | 'manager' | 'employee' =
    roleRaw === 'admin' ? 'admin' : roleRaw === 'manager' ? 'manager' : 'employee';

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const currentYear = now.getFullYear();
  const currentYearPrefix = `${currentYear}-`;
  const in14DaysStr = new Date(now.getTime() + 14 * 86400000).toISOString().slice(0, 10);
  const in30DaysStr = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);

  const [
    settingsRows,
    allClients,
    allPackages,
    allProjects,
    allEvents,
    allDocuments,
  ] = await Promise.all([
    db.select().from(companySettings).limit(1),
    db.select().from(clients).orderBy(desc(clients.createdAt)),
    db.select().from(packages).orderBy(asc(packages.sortOrder)),
    db.select().from(projects).orderBy(desc(projects.createdAt)),
    db.select().from(events).orderBy(asc(events.startDate)),
    db.select({
      id: documents.id,
      title: documents.title,
      category: documents.category,
      status: documents.status,
      expiresAt: documents.expiresAt,
      clientId: documents.clientId,
    }).from(documents),
  ]);

  const company = settingsRows[0];
  const currency = company?.currency || 'MAD';
  const companyName = company?.companyName || 'Expert Digital';

  const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
  const pkgMap = new Map(allPackages.map((p) => [p.id, `${p.code} — ${p.title}`]));

  const activeProjects = allProjects.filter((p) => p.status === 'Active');
  const completedProjects = allProjects.filter((p) => p.status === 'Completed');
  const pendingProjects = allProjects.filter((p) => p.status === 'Pending');
  const upcomingProjectDeadlines = allProjects
    .filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled' && p.deadline && p.deadline >= todayStr)
    .sort((a, b) => (a.deadline || '').localeCompare(b.deadline || ''))
    .slice(0, 15);
  const overdueProjects = allProjects
    .filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled' && p.deadline && p.deadline < todayStr)
    .slice(0, 10);

  const upcomingEvents = allEvents
    .filter((e) => e.status === 'Scheduled' && e.startDate >= todayStr && e.startDate <= in14DaysStr)
    .slice(0, 20);

  const expiringContracts = allDocuments.filter(
    (d) =>
      d.category === 'contracts' &&
      d.status !== 'Archived' &&
      d.expiresAt &&
      d.expiresAt >= todayStr &&
      d.expiresAt <= in30DaysStr,
  );

  // Operational data safe for ALL roles (including employee)
  const baseOperationalLines: string[] = [
    `Entreprise: ${companyName}`,
    `Date du jour: ${todayStr}`,
    `Devise: ${currency}`,
    `Rôle de l'utilisateur demandeur: ${role}`,
    ``,
    `=== PORTFEUILLE CLIENTS (VUE OPÉRATIONNELLE) ===`,
    `Total clients: ${allClients.length} (Actifs: ${allClients.filter((c) => c.status === 'Active').length}, Prospects: ${allClients.filter((c) => c.status === 'Prospect').length}, Inactifs: ${allClients.filter((c) => c.status === 'Inactive').length})`,
    ...allClients.slice(0, 25).map((c) => {
      const pack = c.packageId ? pkgMap.get(c.packageId) ?? 'Pack inconnu' : 'Sans pack';
      return `- ${c.companyName} (${c.clientCode}) | Statut: ${c.status} | Secteur: ${c.industry || 'N/R'} | Pack: ${pack}`;
    }),
    ``,
    `=== PACKS DE SERVICES ===`,
    ...allPackages.map((p) => {
      const cCount = allClients.filter((c) => c.packageId === p.id).length;
      const pCount = allProjects.filter((pr) => pr.packageId === p.id).length;
      return `- ${p.code}: ${p.title} | Actif: ${p.isActive ? 'Oui' : 'Non'} | Clients: ${cCount} | Projets: ${pCount} | Durée: ${p.duration}`;
    }),
    ``,
    `=== PROJETS ===`,
    `Total: ${allProjects.length} (Actifs: ${activeProjects.length}, Terminés: ${completedProjects.length}, En attente: ${pendingProjects.length}, Annulés: ${allProjects.filter((p) => p.status === 'Cancelled').length})`,
    overdueProjects.length > 0
      ? `Projets en retard (${overdueProjects.length}):\n` +
        overdueProjects.map((p) => `- ${p.projectCode} ${p.title} | Client: ${clientMap.get(p.clientId) ?? 'Client'} | Échéance dépassée: ${p.deadline} | Statut: ${p.status}`).join('\n')
      : `Projets en retard: aucun`,
    upcomingProjectDeadlines.length > 0
      ? `Prochaines échéances projets:\n` +
        upcomingProjectDeadlines.map((p) => `- ${p.projectCode} ${p.title} | Client: ${clientMap.get(p.clientId) ?? 'Client'} | Échéance: ${p.deadline} | Statut: ${p.status}`).join('\n')
      : `Prochaines échéances projets: aucune`,
    ``,
    `=== CALENDRIER (14 PROCHAINS JOURS) ===`,
    `Événements planifiés: ${upcomingEvents.length}`,
    ...upcomingEvents.map((e) => `- ${e.startDate}${e.startTime ? ` ${e.startTime}` : ''} | ${e.eventType} | ${e.title}${e.clientId ? ` (Client: ${clientMap.get(e.clientId) ?? ''})` : ''} | Priorité: ${e.priority}`),
    ``,
    `=== DOCUMENTS & CONTRATS ===`,
    `Total fichiers stockés: ${allDocuments.length}`,
    `Contrats expirant sous 30 jours (${expiringContracts.length}):`,
    ...(expiringContracts.length > 0
      ? expiringContracts.map((d) => `- ${d.title} | Expire le: ${d.expiresAt}${d.clientId ? ` | Client: ${clientMap.get(d.clientId) ?? ''}` : ''}`)
      : ['- Aucun contrat expirant dans les 30 prochains jours.']),
  ];

  // Employee receives strictly operational data — NO financial, invoice, quote, payment, expense, profit, or salary data
  if (role === 'employee') {
    return {
      summary: {
        generatedAt: now.toISOString(),
        currency,
        role,
        clientsCount: allClients.length,
        activeProjectsCount: activeProjects.length,
        upcomingEventsCount: upcomingEvents.length,
        expiringContractsCount: expiringContracts.length,
        documentsCount: allDocuments.length,
      },
      promptContext: [
        ...baseOperationalLines,
        ``,
        `NOTE DE CONFIDENTIALITÉ: Cet utilisateur a le rôle "employee". Aucune donnée financière (CA, paiements, factures, devis, bénéfices, dépenses, salaires) n'est transmise et tu dois poliment refuser d'estimer ou d'inventer des chiffres financiers.`,
      ].join('\n'),
    };
  }

  // Manager & Admin financial and commercial data
  const [
    allPayments,
    allExpenses,
    allRevenues,
    allQuotes,
    allInvoices,
    allEmployees,
  ] = await Promise.all([
    db.select().from(payments).orderBy(desc(payments.paymentDate)),
    db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
    db.select().from(revenues).orderBy(desc(revenues.revenueDate)),
    db.select().from(quotes).orderBy(desc(quotes.issueDate)),
    db.select().from(invoices).orderBy(desc(invoices.issueDate)),
    role === 'admin'
      ? db.select().from(employees).orderBy(asc(employees.firstName))
      : db.select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          firstName: employees.firstName,
          lastName: employees.lastName,
          position: employees.position,
          department: employees.department,
          employmentType: employees.employmentType,
          status: employees.status,
          hiringDate: employees.hiringDate,
        }).from(employees).orderBy(asc(employees.firstName)),
  ]);

  const paidPaymentsYear = allPayments
    .filter((p) => p.status === 'Paid' && (p.paymentDate || '').startsWith(currentYearPrefix))
    .reduce((acc, p) => acc + fmtNum(p.amount), 0);

  const directRevenuesYear = allRevenues
    .filter((r) => r.status === 'Received' && (r.revenueDate || '').startsWith(currentYearPrefix))
    .reduce((acc, r) => acc + fmtNum(r.amount), 0);

  const revenueThisYear = roundTwo(paidPaymentsYear + directRevenuesYear);

  const recordedExpensesYear = allExpenses
    .filter((e) => e.status === 'Paid' && (e.expenseDate || '').startsWith(currentYearPrefix))
    .reduce((acc, e) => acc + fmtNum(e.amount), 0);

  const pendingPaymentsTotal = roundTwo(
    allPayments
      .filter((p) => p.status === 'Pending' || p.status === 'Partially Paid')
      .reduce((acc, p) => acc + fmtNum(p.amount), 0),
  );

  // Invoices breakdown & overdue detection
  const openInvoices = allInvoices.filter(
    (inv) => inv.status !== 'Paid' && inv.status !== 'Cancelled' && inv.status !== 'Draft',
  );
  const overdueInvoices = openInvoices.filter(
    (inv) => inv.status === 'Overdue' || (inv.dueDate && inv.dueDate < todayStr && fmtNum(inv.balanceDue) > 0),
  );
  const totalInvoicedYear = roundTwo(
    allInvoices
      .filter((inv) => inv.status !== 'Cancelled' && (inv.issueDate || '').startsWith(currentYearPrefix))
      .reduce((acc, inv) => acc + fmtNum(inv.totalAmount), 0),
  );
  const totalInvoicesBalanceDue = roundTwo(
    openInvoices.reduce((acc, inv) => acc + fmtNum(inv.balanceDue), 0),
  );

  // Monthly breakdown for current year
  const monthNames = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  const monthlyStats = monthNames.map((label, idx) => {
    const prefix = `${currentYear}-${String(idx + 1).padStart(2, '0')}`;
    const rev =
      allPayments.filter((p) => p.status === 'Paid' && (p.paymentDate || '').startsWith(prefix)).reduce((a, p) => a + fmtNum(p.amount), 0) +
      allRevenues.filter((r) => r.status === 'Received' && (r.revenueDate || '').startsWith(prefix)).reduce((a, r) => a + fmtNum(r.amount), 0);
    const exp = allExpenses
      .filter((e) => e.status === 'Paid' && (e.expenseDate || '').startsWith(prefix))
      .reduce((a, e) => a + fmtNum(e.amount), 0);
    return { label, rev: roundTwo(rev), exp: roundTwo(exp), profit: roundTwo(rev - exp) };
  });

  // Top clients by paid payments
  const clientPaidMap = new Map<number, number>();
  for (const p of allPayments) {
    if (p.status === 'Paid') {
      clientPaidMap.set(p.clientId, (clientPaidMap.get(p.clientId) ?? 0) + fmtNum(p.amount));
    }
  }
  const topClients = Array.from(clientPaidMap.entries())
    .map(([clientId, total]) => ({
      name: clientMap.get(clientId) ?? `Client #${clientId}`,
      total: roundTwo(total),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  // Revenue by package (based on linked client contracts and payments)
  const packRevenueLines = allPackages.map((pkg) => {
    const clientsInPkg = allClients.filter((c) => c.packageId === pkg.id);
    const clientIdsInPkg = new Set(clientsInPkg.map((c) => c.id));
    const paidForPkg = roundTwo(
      allPayments
        .filter((p) => p.status === 'Paid' && clientIdsInPkg.has(p.clientId))
        .reduce((a, p) => a + fmtNum(p.amount), 0),
    );
    const contractTotal = roundTwo(
      clientsInPkg.reduce((a, c) => a + fmtNum(c.contractAmount), 0),
    );
    return `- ${pkg.code} ${pkg.title}: ${clientsInPkg.length} clients | Contrats signés: ${contractTotal} ${currency} | Encaissé: ${paidForPkg} ${currency}`;
  });

  // Expense categories
  const expCatMap = new Map<string, number>();
  for (const e of allExpenses) {
    if ((e.expenseDate || '').startsWith(currentYearPrefix)) {
      expCatMap.set(e.category, (expCatMap.get(e.category) ?? 0) + fmtNum(e.amount));
    }
  }
  const expenseCatLines = Array.from(expCatMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat, val]) => `- ${cat}: ${roundTwo(val)} ${currency}`);

  // Quotes funnel
  const quotesByStatus = {
    Draft: allQuotes.filter((q) => q.status === 'Draft'),
    Sent: allQuotes.filter((q) => q.status === 'Sent'),
    Accepted: allQuotes.filter((q) => q.status === 'Accepted'),
    Rejected: allQuotes.filter((q) => q.status === 'Rejected'),
    Expired: allQuotes.filter((q) => q.status === 'Expired'),
  };
  const acceptedQuotesVal = roundTwo(quotesByStatus.Accepted.reduce((a, q) => a + fmtNum(q.totalAmount), 0));
  const sentQuotesVal = roundTwo(quotesByStatus.Sent.reduce((a, q) => a + fmtNum(q.totalAmount), 0));
  const decidedQuotesCount = quotesByStatus.Accepted.length + quotesByStatus.Rejected.length;
  const quoteConversionRate = decidedQuotesCount > 0
    ? roundTwo((quotesByStatus.Accepted.length / decidedQuotesCount) * 100)
    : 0;

  // Payroll (ADMIN ONLY)
  const activeEmployees = allEmployees.filter((e) => e.status === 'Active');
  let monthlyPayroll: number | undefined;
  let payrollLines: string[] = [];
  let effectiveExpensesYear = recordedExpensesYear;

  if (role === 'admin') {
    const adminEmployees = allEmployees as Array<typeof employees.$inferSelect>;
    monthlyPayroll = roundTwo(
      adminEmployees
        .filter((e) => e.status === 'Active')
        .reduce((a, e) => a + fmtNum(e.monthlySalary), 0),
    );
    const monthsElapsed = now.getMonth() + 1;
    effectiveExpensesYear = roundTwo(recordedExpensesYear + monthlyPayroll * monthsElapsed);
    payrollLines = [
      `=== RESSOURCES HUMAINES & MASSE SALARIALE (ADMIN UNIQUEMENT) ===`,
      `Effectif total: ${adminEmployees.length} (Actifs: ${activeEmployees.length})`,
      `Masse salariale mensuelle active: ${monthlyPayroll} ${currency}`,
      `Masse salariale cumulée estimée (${monthsElapsed} mois): ${roundTwo(monthlyPayroll * monthsElapsed)} ${currency}`,
      ...adminEmployees.slice(0, 20).map((e) => `- ${e.firstName} ${e.lastName} (${e.employeeCode}) | ${e.position} (${e.department}) | ${e.employmentType} | Statut: ${e.status} | Salaire mensuel: ${fmtNum(e.monthlySalary)} ${currency}`),
    ];
  } else {
    payrollLines = [
      `=== ÉQUIPE (SANS DONNÉES SALARIALES — RÔLE GESTIONNAIRE) ===`,
      `Effectif total: ${allEmployees.length} (Actifs: ${activeEmployees.length})`,
      ...allEmployees.slice(0, 20).map((e) => `- ${e.firstName} ${e.lastName} | ${e.position} (${e.department}) | Statut: ${e.status}`),
      `NOTE: Cet utilisateur a le rôle "manager". Aucune donnée de salaire ou masse salariale n'est accessible.`,
    ];
  }

  const netProfitThisYear = roundTwo(revenueThisYear - effectiveExpensesYear);
  const profitMargin = revenueThisYear > 0 ? roundTwo((netProfitThisYear / revenueThisYear) * 100) : 0;

  const financialLines: string[] = [
    ``,
    `=== SYNTHÈSE FINANCIÈRE (${currentYear}) ===`,
    `Revenus encaissés YTD: ${revenueThisYear} ${currency} (Paiements clients: ${roundTwo(paidPaymentsYear)}, Revenus directs: ${roundTwo(directRevenuesYear)})`,
    `Dépenses enregistrées payées YTD: ${roundTwo(recordedExpensesYear)} ${currency}`,
    role === 'admin'
      ? `Charges totales YTD (dépenses + masse salariale estimée): ${effectiveExpensesYear} ${currency}`
      : `Charges enregistrées YTD (hors salaires): ${effectiveExpensesYear} ${currency}`,
    `Résultat net YTD: ${netProfitThisYear} ${currency} | Marge: ${profitMargin}%`,
    `Paiements en attente / partiels: ${pendingPaymentsTotal} ${currency}`,
    `Total facturé (non annulé) YTD: ${totalInvoicedYear} ${currency}`,
    `Solde total restant dû sur factures ouvertes: ${totalInvoicesBalanceDue} ${currency}`,
    ``,
    `=== DÉTAIL MENSUEL (${currentYear}, HORS SALAIRES) ===`,
    ...monthlyStats.map((m) => `- ${m.label}: Revenus ${m.rev} | Dépenses ${m.exp} | Résultat ${m.profit} ${currency}`),
    ``,
    `=== PERFORMANCE PAR PACK ===`,
    ...packRevenueLines,
    ``,
    `=== TOP CLIENTS (ENCAISSEMENTS CUMULÉS) ===`,
    ...(topClients.length > 0
      ? topClients.map((c, idx) => `${idx + 1}. ${c.name}: ${c.total} ${currency}`)
      : ['- Aucun encaissement enregistré.']),
    ``,
    `=== FACTURES EN RETARD (${overdueInvoices.length}) ===`,
    ...(overdueInvoices.length > 0
      ? overdueInvoices.slice(0, 15).map((inv) => `- ${inv.invoiceCode} | ${inv.recipientName} | Total: ${fmtNum(inv.totalAmount)} ${inv.currency} | Payé: ${fmtNum(inv.amountPaid)} | Solde dû: ${fmtNum(inv.balanceDue)} | Échéance: ${inv.dueDate || 'N/R'} | Statut: ${inv.status}`)
      : ['- Aucune facture en retard actuellement.']),
    ``,
    `=== PIPELINE DEVIS ===`,
    `Total devis: ${allQuotes.length} | Brouillons: ${quotesByStatus.Draft.length} | Envoyés: ${quotesByStatus.Sent.length} (${sentQuotesVal} ${currency}) | Acceptés: ${quotesByStatus.Accepted.length} (${acceptedQuotesVal} ${currency}) | Refusés: ${quotesByStatus.Rejected.length} | Expirés: ${quotesByStatus.Expired.length} | Taux de conversion (Acceptés / Décidés): ${quoteConversionRate}%`,
    ``,
    `=== DÉPENSES PAR CATÉGORIE (${currentYear}) ===`,
    ...(expenseCatLines.length > 0 ? expenseCatLines : ['- Aucune dépense enregistrée cette année.']),
    ``,
    ...payrollLines,
  ];

  return {
    summary: {
      generatedAt: now.toISOString(),
      currency,
      role,
      clientsCount: allClients.length,
      activeProjectsCount: activeProjects.length,
      upcomingEventsCount: upcomingEvents.length,
      expiringContractsCount: expiringContracts.length,
      documentsCount: allDocuments.length,
      revenueThisYear,
      expensesThisYear: effectiveExpensesYear,
      netProfitThisYear,
      profitMargin,
      pendingPayments: pendingPaymentsTotal,
      overdueInvoicesCount: overdueInvoices.length,
      ...(role === 'admin' ? { activeEmployeesCount: activeEmployees.length, monthlyPayroll } : {}),
    },
    promptContext: [...baseOperationalLines, ...financialLines].join('\n'),
  };
}

function buildSystemInstruction(role: 'admin' | 'manager' | 'employee', promptContext: string): string {
  const roleDesc =
    role === 'admin'
      ? 'Administrateur (accès complet : finances, salaires, clients, projets, devis, factures, documents).'
      : role === 'manager'
        ? 'Gestionnaire (accès commercial, opérationnel et financier hors salaires et masse salariale).'
        : 'Employé (accès strictement opérationnel : clients, projets, échéances, calendrier, packs et documents — aucune donnée financière ni salariale).';

  return [
    `Tu es l'Assistant IA d'analyse stratégique intégré à la plateforme de gestion d'agence **Expert Digital** (spécialisée en Social Media Management, Création de Sites Web, SEO et SEA).`,
    `Rôle de l'interlocuteur actuel : ${roleDesc}`,
    ``,
    `RÈGLES STRICTES :`,
    `1. Réponds TOUJOURS en français professionnel, clair, structuré (titres Markdown courts, listes à puces, tableaux synthétiques si pertinent).`,
    `2. Appuie-toi EXCLUSIVEMENT sur les données réelles ci-dessous issues de PostgreSQL. N'invente jamais de chiffres, de clients, de dates ou de factures absents du contexte.`,
    `3. Si une donnée est à zéro ou vide, signale-le honnêtement et propose des actions concrètes.`,
    `4. Respecte strictement le périmètre de confidentialité du rôle de l'utilisateur (${role}). Ne devine ni ne révèle jamais de données hors périmètre.`,
    `5. Formate les montants clairement avec leur devise (ex: 45 000 MAD) et donne des recommandations concrètes, chiffrées et priorisées.`,
    ``,
    `DONNÉES EN DIRECT DE L'ENTREPRISE :`,
    promptContext,
  ].join('\n');
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  if (err instanceof Error && err.message === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message:
        'La clé API Gemini (GEMINI_API_KEY) n’est pas configurée sur le serveur. Veuillez l’ajouter dans Settings > Secrets pour activer l’Assistant IA.',
    };
  }
  const e = err as { status?: number; message?: string; code?: string };
  const status = typeof e?.status === 'number' ? e.status : 0;
  const raw = String(e?.message || '').toLowerCase();

  if (status === 401 || status === 403 || raw.includes('api key') || raw.includes('permission_denied')) {
    return {
      status: 503,
      message:
        'Clé API Gemini invalide ou accès refusé. Vérifiez la variable GEMINI_API_KEY dans Settings > Secrets.',
    };
  }
  if (status === 429 || raw.includes('resource_exhausted') || raw.includes('quota')) {
    return {
      status: 429,
      message:
        'Quota Gemini temporairement atteint (RESOURCE_EXHAUSTED). Veuillez patienter un instant ou vérifier votre quota dans Settings > Secrets.',
    };
  }
  if (status === 404 || raw.includes('not found')) {
    return {
      status: 502,
      message: `Le modèle IA configuré (${GEMINI_MODEL}) est temporairement indisponible.`,
    };
  }
  if (status === 400) {
    return {
      status: 400,
      message: 'La requête envoyée à l’Assistant IA a été rejetée. Reformulez votre question et réessayez.',
    };
  }
  return {
    status: 502,
    message: 'L’Assistant IA est momentanément indisponible. Veuillez réessayer dans quelques secondes.',
  };
}

async function callGeminiWithRetry(
  systemInstruction: string,
  inputTurns: Array<{ type: 'user_input' | 'model_output'; content: Array<{ type: 'text'; text: string }> }>,
): Promise<string> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: inputTurns,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const text = (interaction.output_text || '').trim();
      if (!text) {
        throw new Error('EMPTY_MODEL_OUTPUT');
      }
      return text;
    } catch (err) {
      const e = err as { status?: number };
      const retryable = e?.status === 500 || e?.status === 503;
      if (retryable && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw new Error('GEMINI_RETRY_EXHAUSTED');
}

app.get('/api/ai/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { summary } = await buildBusinessContextSnapshot(req.dbUser?.role);
    res.json({ snapshot: summary });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les indicateurs en direct.');
  }
});

app.get('/api/ai/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  try {
    const convs = await db
      .select()
      .from(aiConversations)
      .where(eq(aiConversations.userId, req.dbUser.id))
      .orderBy(desc(aiConversations.updatedAt));

    if (convs.length === 0) {
      res.json({ conversations: [] });
      return;
    }

    const msgs = await db
      .select({
        conversationId: aiMessages.conversationId,
        role: aiMessages.role,
        content: aiMessages.content,
        createdAt: aiMessages.createdAt,
      })
      .from(aiMessages)
      .orderBy(desc(aiMessages.createdAt));

    const statsMap = new Map<number, { count: number; preview: string | null }>();
    const ownedIds = new Set(convs.map((c) => c.id));
    for (const m of msgs) {
      if (!ownedIds.has(m.conversationId)) continue;
      const cur = statsMap.get(m.conversationId) ?? { count: 0, preview: null };
      cur.count += 1;
      if (!cur.preview) {
        cur.preview = m.content.replace(/\s+/g, ' ').slice(0, 90);
      }
      statsMap.set(m.conversationId, cur);
    }

    res.json({
      conversations: convs.map((c) => ({
        ...c,
        messageCount: statsMap.get(c.id)?.count ?? 0,
        lastMessagePreview: statsMap.get(c.id)?.preview ?? null,
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer les conversations IA.');
  }
});

app.get('/api/ai/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de conversation invalide.' });
    return;
  }
  try {
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, req.dbUser.id)))
      .limit(1);

    if (!conv) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }

    const messages = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, conv.id))
      .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));

    res.json({ conversation: conv, messages });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger cette conversation.');
  }
});

app.patch('/api/ai/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de conversation invalide.' });
    return;
  }
  const parsed = aiRenameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Titre invalide.' });
    return;
  }
  try {
    const [updated] = await db
      .update(aiConversations)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, req.dbUser.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }
    res.json({ conversation: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de renommer la conversation.');
  }
});

app.delete('/api/ai/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant de conversation invalide.' });
    return;
  }
  try {
    const [deleted] = await db
      .delete(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, req.dbUser.id)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer la conversation.');
  }
});

app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const parsed = aiChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Message invalide.' });
    return;
  }

  try {
    let conversation;
    if (parsed.data.conversationId) {
      const [existing] = await db
        .select()
        .from(aiConversations)
        .where(and(eq(aiConversations.id, parsed.data.conversationId), eq(aiConversations.userId, req.dbUser.id)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }
      conversation = existing;
    } else {
      const cleanTitle = parsed.data.message.replace(/\s+/g, ' ').trim();
      const autoTitle = cleanTitle.length > 60 ? `${cleanTitle.slice(0, 57)}...` : cleanTitle;
      const [created] = await db
        .insert(aiConversations)
        .values({
          userId: req.dbUser.id,
          title: autoTitle || 'Nouvelle analyse',
        })
        .returning();
      conversation = created;
    }

    // Load last 8 prior messages for context continuity
    const priorDesc = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, conversation.id))
      .orderBy(desc(aiMessages.createdAt), desc(aiMessages.id))
      .limit(8);
    const priorChrono = priorDesc.reverse();

    // Compute fresh role-scoped business data snapshot
    const snapshotResult = await buildBusinessContextSnapshot(req.dbUser.role);
    const systemInstruction = buildSystemInstruction(snapshotResult.summary.role, snapshotResult.promptContext);

    const inputTurns: Array<{ type: 'user_input' | 'model_output'; content: Array<{ type: 'text'; text: string }> }> = [
      ...priorChrono.map((m) => ({
        type: (m.role === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
        content: [{ type: 'text' as const, text: m.content }],
      })),
      {
        type: 'user_input',
        content: [{ type: 'text', text: parsed.data.message }],
      },
    ];

    // Save user message first so conversation history is preserved even if model fails transiently
    const [savedUserMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: conversation.id,
        role: 'user',
        content: parsed.data.message,
      })
      .returning();

    let assistantText: string;
    try {
      assistantText = await callGeminiWithRetry(systemInstruction, inputTurns);
    } catch (geminiErr) {
      const mapped = mapGeminiError(geminiErr);
      console.error('Gemini API error:', geminiErr instanceof Error ? geminiErr.message : geminiErr);
      res.status(mapped.status).json({
        error: mapped.message,
        conversation,
        userMessage: savedUserMsg,
      });
      return;
    }

    const [savedAssistantMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: conversation.id,
        role: 'assistant',
        content: assistantText,
        metadata: {
          model: GEMINI_MODEL,
          role: snapshotResult.summary.role,
          generatedAt: snapshotResult.summary.generatedAt,
        },
      })
      .returning();

    const [updatedConv] = await db
      .update(aiConversations)
      .set({ updatedAt: new Date() })
      .where(eq(aiConversations.id, conversation.id))
      .returning();

    res.json({
      conversation: updatedConv ?? conversation,
      userMessage: savedUserMsg,
      assistantMessage: savedAssistantMsg,
      snapshot: snapshotResult.summary,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de traiter votre demande IA.');
  }
});

// ============================================================================
// STUDIO IA — SOCIAL POSTS, SEO CONTENT & AD CAMPAIGNS GENERATOR + LIBRARY
// ============================================================================
const studioTypeSchema = z.enum(['social', 'seo', 'campaign']);
const studioStatusSchema = z.enum(['Draft', 'Review', 'Approved', 'Published']);

const studioGenerateSchema = z.object({
  contentType: studioTypeSchema,
  platform: z.string().trim().min(1).max(80),
  tone: z.string().trim().min(1).max(60).default('Professionnel'),
  language: z.enum(['fr', 'en', 'ar']).default('fr'),
  objective: z.string().trim().max(180).optional().nullable(),
  targetAudience: z.string().trim().max(240).optional().nullable(),
  brief: z.string().trim().min(5, 'Décrivez votre sujet ou brief (au moins 5 caractères).').max(3000),
  keywords: z.string().trim().max(500).optional().nullable(),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  projectId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  saveToLibrary: z.boolean().default(true),
  refinementInstruction: z.string().trim().max(800).optional().nullable(),
  previousContentText: z.string().trim().max(8000).optional().nullable(),
});

const studioUpdateSchema = z.object({
  title: z.string().trim().min(2).max(200),
  platform: z.string().trim().max(80).nullable().optional(),
  status: studioStatusSchema.optional(),
  scheduledDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
  fullText: z.string().trim().min(1).max(30000),
  generatedData: z.record(z.string(), z.unknown()).optional(),
  clientId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
  projectId: z.union([z.number().int().positive(), z.string(), z.null()]).optional(),
});

const STUDIO_SCHEMAS: Record<'social' | 'seo' | 'campaign', Record<string, unknown>> = {
  social: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      hook: { type: 'string' },
      caption: { type: 'string' },
      callToAction: { type: 'string' },
      hashtags: { type: 'array', items: { type: 'string' } },
      visualBrief: { type: 'string' },
      bestTimeToPost: { type: 'string' },
      formatIdea: { type: 'string' },
      carouselSlides: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            slide: { type: 'integer' },
            title: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['slide', 'title', 'text'],
        },
      },
      variations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['label', 'text'],
        },
      },
    },
    required: ['title', 'hook', 'caption', 'callToAction', 'hashtags', 'visualBrief', 'bestTimeToPost', 'formatIdea', 'variations'],
  },
  seo: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      metaTitle: { type: 'string' },
      metaDescription: { type: 'string' },
      slug: { type: 'string' },
      searchIntent: { type: 'string' },
      primaryKeyword: { type: 'string' },
      secondaryKeywords: { type: 'array', items: { type: 'string' } },
      outline: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            level: { type: 'string' },
            heading: { type: 'string' },
            notes: { type: 'string' },
          },
          required: ['level', 'heading', 'notes'],
        },
      },
      articleMarkdown: { type: 'string' },
      faq: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            answer: { type: 'string' },
          },
          required: ['question', 'answer'],
        },
      },
      internalLinkIdeas: { type: 'array', items: { type: 'string' } },
      wordCountEstimate: { type: 'integer' },
    },
    required: [
      'title',
      'metaTitle',
      'metaDescription',
      'slug',
      'searchIntent',
      'primaryKeyword',
      'secondaryKeywords',
      'outline',
      'articleMarkdown',
      'faq',
      'internalLinkIdeas',
      'wordCountEstimate',
    ],
  },
  campaign: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      campaignName: { type: 'string' },
      platform: { type: 'string' },
      objective: { type: 'string' },
      targetAudience: { type: 'string' },
      keyAngles: { type: 'array', items: { type: 'string' } },
      adVariations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            variant: { type: 'string' },
            headlines: { type: 'array', items: { type: 'string' } },
            descriptions: { type: 'array', items: { type: 'string' } },
            callToAction: { type: 'string' },
            visualDirection: { type: 'string' },
          },
          required: ['variant', 'headlines', 'descriptions', 'callToAction', 'visualDirection'],
        },
      },
      targetingKeywords: { type: 'array', items: { type: 'string' } },
      negativeKeywords: { type: 'array', items: { type: 'string' } },
      budgetRecommendation: { type: 'string' },
      kpiTargets: { type: 'array', items: { type: 'string' } },
      abTestIdeas: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'title',
      'campaignName',
      'platform',
      'objective',
      'targetAudience',
      'keyAngles',
      'adVariations',
      'targetingKeywords',
      'negativeKeywords',
      'budgetRecommendation',
      'kpiTargets',
      'abTestIdeas',
    ],
  },
};

function formatStudioFullText(type: 'social' | 'seo' | 'campaign', data: Record<string, unknown>): string {
  if (type === 'social') {
    const hashtags = Array.isArray(data.hashtags) ? (data.hashtags as string[]).join(' ') : '';
    const slides = Array.isArray(data.carouselSlides)
      ? (data.carouselSlides as Array<{ slide: number; title: string; text: string }>)
          .map((s) => `Slide ${s.slide} — ${s.title}: ${s.text}`)
          .join('\n')
      : '';
    const vars = Array.isArray(data.variations)
      ? (data.variations as Array<{ label: string; text: string }>)
          .map((v) => `### ${v.label}\n${v.text}`)
          .join('\n\n')
      : '';
    return [
      `# ${String(data.title ?? '')}`,
      `**Accroche :** ${String(data.hook ?? '')}`,
      '',
      String(data.caption ?? ''),
      '',
      `**CTA :** ${String(data.callToAction ?? '')}`,
      hashtags ? `\n${hashtags}` : '',
      '',
      `**Format recommandé :** ${String(data.formatIdea ?? '')}`,
      `**Meilleur créneau :** ${String(data.bestTimeToPost ?? '')}`,
      `**Brief visuel :** ${String(data.visualBrief ?? '')}`,
      slides ? `\n## Idées de carrousel\n${slides}` : '',
      vars ? `\n## Variantes\n${vars}` : '',
    ]
      .filter((l) => l !== undefined)
      .join('\n')
      .trim();
  }

  if (type === 'seo') {
    const sec = Array.isArray(data.secondaryKeywords) ? (data.secondaryKeywords as string[]).join(', ') : '';
    const faq = Array.isArray(data.faq)
      ? (data.faq as Array<{ question: string; answer: string }>)
          .map((f) => `**Q : ${f.question}**\n${f.answer}`)
          .join('\n\n')
      : '';
    const links = Array.isArray(data.internalLinkIdeas)
      ? (data.internalLinkIdeas as string[]).map((l) => `- ${l}`).join('\n')
      : '';
    return [
      `# ${String(data.title ?? '')}`,
      `- **Meta Title :** ${String(data.metaTitle ?? '')}`,
      `- **Meta Description :** ${String(data.metaDescription ?? '')}`,
      `- **Slug :** /${String(data.slug ?? '').replace(/^\/+/, '')}`,
      `- **Intention :** ${String(data.searchIntent ?? '')}`,
      `- **Mot-clé principal :** ${String(data.primaryKeyword ?? '')}`,
      sec ? `- **Mots-clés secondaires :** ${sec}` : '',
      '',
      String(data.articleMarkdown ?? ''),
      faq ? `\n## FAQ\n${faq}` : '',
      links ? `\n## Pistes de maillage interne\n${links}` : '',
    ]
      .join('\n')
      .trim();
  }

  // campaign
  const angles = Array.isArray(data.keyAngles) ? (data.keyAngles as string[]).map((a) => `- ${a}`).join('\n') : '';
  const ads = Array.isArray(data.adVariations)
    ? (data.adVariations as Array<{
        variant: string;
        headlines: string[];
        descriptions: string[];
        callToAction: string;
        visualDirection: string;
      }>)
        .map(
          (ad) =>
            `### ${ad.variant}\n- **Titres :** ${ad.headlines.join(' | ')}\n- **Descriptions :** ${ad.descriptions.join(' / ')}\n- **CTA :** ${ad.callToAction}\n- **Direction créative :** ${ad.visualDirection}`,
        )
        .join('\n\n')
    : '';
  const kws = Array.isArray(data.targetingKeywords) ? (data.targetingKeywords as string[]).join(', ') : '';
  const neg = Array.isArray(data.negativeKeywords) ? (data.negativeKeywords as string[]).join(', ') : '';
  const kpis = Array.isArray(data.kpiTargets) ? (data.kpiTargets as string[]).map((k) => `- ${k}`).join('\n') : '';
  const ab = Array.isArray(data.abTestIdeas) ? (data.abTestIdeas as string[]).map((t) => `- ${t}`).join('\n') : '';
  return [
    `# ${String(data.campaignName || data.title || '')}`,
    `- **Plateforme :** ${String(data.platform ?? '')}`,
    `- **Objectif :** ${String(data.objective ?? '')}`,
    `- **Audience cible :** ${String(data.targetAudience ?? '')}`,
    `- **Recommandation budget :** ${String(data.budgetRecommendation ?? '')}`,
    angles ? `\n## Angles créatifs\n${angles}` : '',
    ads ? `\n## Variantes d'annonces\n${ads}` : '',
    kws ? `\n## Mots-clés / Ciblage\n${kws}` : '',
    neg ? `\n## Mots-clés négatifs\n${neg}` : '',
    kpis ? `\n## KPIs cibles\n${kpis}` : '',
    ab ? `\n## Tests A/B recommandés\n${ab}` : '',
  ]
    .join('\n')
    .trim();
}

async function generateStudioCode(type: 'social' | 'seo' | 'campaign'): Promise<string> {
  const prefix = type === 'social' ? 'SOC' : type === 'seo' ? 'SEO' : 'ADS';
  const year = new Date().getFullYear();
  const fullPrefix = `${prefix}-${year}`;
  const rows = await db.select({ code: marketingContents.contentCode }).from(marketingContents);
  let maxNum = 0;
  for (const r of rows) {
    if (r.code.startsWith(`${fullPrefix}-`)) {
      const m = r.code.match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
  }
  return `${fullPrefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

function canModifyStudioItem(user: { id: number; role: string } | undefined, item: { createdByUserId: number | null }): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'manager') return true;
  return item.createdByUserId === user.id;
}

app.get('/api/studio/contents', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  try {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const clientIdFilter = typeof req.query.clientId === 'string' && /^\d+$/.test(req.query.clientId) ? Number(req.query.clientId) : null;
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const [rows, allClients, allProjects] = await Promise.all([
      req.dbUser.role === 'employee'
        ? db
            .select()
            .from(marketingContents)
            .where(eq(marketingContents.createdByUserId, req.dbUser.id))
            .orderBy(desc(marketingContents.updatedAt))
        : db.select().from(marketingContents).orderBy(desc(marketingContents.updatedAt)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
      db.select({ id: projects.id, title: projects.title }).from(projects),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c.companyName]));
    const projectMap = new Map(allProjects.map((p) => [p.id, p.title]));

    const filtered = rows
      .filter((r) => (!typeFilter || typeFilter === 'all' ? true : r.contentType === typeFilter))
      .filter((r) => (!statusFilter || statusFilter === 'all' ? true : r.status === statusFilter))
      .filter((r) => (clientIdFilter ? r.clientId === clientIdFilter : true))
      .filter((r) => {
        if (!search) return true;
        const cName = r.clientId ? (clientMap.get(r.clientId) ?? '').toLowerCase() : '';
        return (
          r.title.toLowerCase().includes(search) ||
          r.contentCode.toLowerCase().includes(search) ||
          (r.platform ?? '').toLowerCase().includes(search) ||
          r.brief.toLowerCase().includes(search) ||
          cName.includes(search)
        );
      })
      .map((r) => ({
        ...r,
        clientName: r.clientId ? clientMap.get(r.clientId) ?? null : null,
        projectTitle: r.projectId ? projectMap.get(r.projectId) ?? null : null,
      }));

    res.json({ contents: filtered });
  } catch (err) {
    handleDbError(res, err, 'Impossible de récupérer la bibliothèque Studio IA.');
  }
});

app.get('/api/studio/contents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [item] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!item || !canModifyStudioItem(req.dbUser, item)) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }
    res.json({ content: item });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger ce contenu.');
  }
});

app.post('/api/studio/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const parsed = studioGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Paramètres de génération invalides.' });
    return;
  }

  try {
    const {
      contentType,
      platform,
      tone,
      language,
      objective,
      targetAudience,
      brief,
      keywords,
      saveToLibrary,
      refinementInstruction,
      previousContentText,
    } = parsed.data;

    const clientId = normalizeNullableInt(parsed.data.clientId);
    const projectId = normalizeNullableInt(parsed.data.projectId);

    // Enrich prompt with non-financial agency & client/project context from PostgreSQL
    const [settingsRows, clientRow, projectRow] = await Promise.all([
      db.select().from(companySettings).limit(1),
      clientId
        ? db
            .select({
              companyName: clients.companyName,
              industry: clients.industry,
              city: clients.city,
              country: clients.country,
              packageId: clients.packageId,
            })
            .from(clients)
            .where(eq(clients.id, clientId))
            .limit(1)
        : Promise.resolve([]),
      projectId
        ? db
            .select({ title: projects.title, description: projects.description })
            .from(projects)
            .where(eq(projects.id, projectId))
            .limit(1)
        : Promise.resolve([]),
    ]);

    const agencyName = settingsRows[0]?.companyName || 'Expert Digital';
    const langLabel = language === 'en' ? 'anglais' : language === 'ar' ? 'arabe professionnel' : 'français';
    const clientInfo = clientRow[0]
      ? `Client: ${clientRow[0].companyName}${clientRow[0].industry ? ` | Secteur: ${clientRow[0].industry}` : ''}${clientRow[0].city ? ` | Ville: ${clientRow[0].city}` : ''}${clientRow[0].country ? ` (${clientRow[0].country})` : ''}`
      : `Client: Non spécifié (utiliser la voix de l'agence ${agencyName})`;
    const projectInfo = projectRow[0]
      ? `Projet lié: ${projectRow[0].title}${projectRow[0].description ? ` — ${projectRow[0].description.slice(0, 300)}` : ''}`
      : '';

    const typeRole =
      contentType === 'social'
        ? `Tu es un Social Media Strategist senior chez ${agencyName}. Génère une publication prête à publier pour **${platform}** avec une accroche percutante, une légende engageante et aérée, un appel à l'action clair, des hashtags pertinents, des idées de slides si carrousel, un brief visuel précis, le meilleur créneau de publication et 2 variantes prêtes à tester.`
        : contentType === 'seo'
          ? `Tu es un Consultant SEO & Rédacteur Web senior chez ${agencyName}. Génère un contenu SEO complet et prêt à publier (format : **${platform}**), avec meta title optimisé (<60 car.), meta description persuasive (<155 car.), slug propre, intention de recherche, mot-clé principal et secondaires, plan H1/H2/H3 détaillé, article rédigé complet en Markdown (riche, naturel, sans bourrage de mots-clés, environ 700 à 1 000 mots), FAQ pertinente et pistes de maillage interne.`
          : `Tu es un Traffic Manager SEA & Paid Social senior chez ${agencyName}. Génère un plan de campagne publicitaire opérationnel pour **${platform}** comprenant le nom de la campagne, l'objectif, le ciblage audience précis, 3 angles créatifs, 3 variantes d'annonces prêtes à lancer (titres percutants respectant les limites usuelles, descriptions persuasives, CTA, direction visuelle), mots-clés ciblés, mots-clés négatifs, recommandation budgétaire (sans inventer de prix client), KPIs cibles et idées de tests A/B.`;

    const systemInstruction = [
      typeRole,
      `Langue de rédaction IMPÉRATIVE : ${langLabel}.`,
      `Ton souhaité : ${tone}.`,
      `Retourne EXCLUSIVEMENT un objet JSON strictement conforme au schéma fourni.`,
    ].join('\n');

    const promptLines = [
      clientInfo,
      projectInfo,
      `Type: ${contentType} | Plateforme/Format: ${platform}`,
      objective ? `Objectif: ${objective}` : '',
      targetAudience ? `Audience cible: ${targetAudience}` : '',
      keywords ? `Mots-clés / thèmes à intégrer: ${keywords}` : '',
      `Brief / Sujet: ${brief}`,
      refinementInstruction
        ? `\nINSTRUCTION D'AFFINAGE / RÉÉCRITURE: ${refinementInstruction}\nContenu précédent à améliorer:\n${previousContentText || ''}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const ai = getGeminiClient();
    const maxAttempts = 3;
    let rawJsonText = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model: GEMINI_MODEL,
          input: promptLines,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: STUDIO_SCHEMAS[contentType],
          },
          store: false,
        });
        rawJsonText = (interaction.output_text || '').trim();
        if (!rawJsonText) throw new Error('EMPTY_MODEL_OUTPUT');
        break;
      } catch (err) {
        const e = err as { status?: number };
        if ((e?.status === 500 || e?.status === 503) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 600 * attempt));
          continue;
        }
        const mapped = mapGeminiError(err);
        console.error('Studio Gemini error:', err instanceof Error ? err.message : err);
        res.status(mapped.status).json({ error: mapped.message });
        return;
      }
    }

    let generatedData: Record<string, unknown>;
    try {
      const cleaned = rawJsonText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      generatedData = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      res.status(502).json({
        error: 'La réponse structurée de l’IA n’a pas pu être interprétée. Veuillez relancer la génération.',
      });
      return;
    }

    const title = String(generatedData.title || generatedData.campaignName || brief.slice(0, 80)).slice(0, 180);
    const fullText = formatStudioFullText(contentType, generatedData);

    if (!saveToLibrary) {
      res.json({
        content: null,
        generatedData,
        fullText,
        title,
      });
      return;
    }

    const contentCode = await generateStudioCode(contentType);
    const [saved] = await db
      .insert(marketingContents)
      .values({
        contentCode,
        contentType,
        title,
        platform,
        tone,
        language,
        objective: objective || null,
        targetAudience: targetAudience || null,
        brief,
        keywords: keywords || null,
        status: 'Draft',
        clientId,
        projectId,
        createdByUserId: req.dbUser.id,
        createdByEmail: req.dbUser.email,
        generatedData,
        fullText,
        modelUsed: GEMINI_MODEL,
      })
      .returning();

    await logActivity(
      'create',
      'studio',
      saved.id,
      `Contenu IA généré (${contentType.toUpperCase()}) : ${saved.title}`,
      req.dbUser.email,
    );

    res.status(201).json({
      content: {
        ...saved,
        clientName: clientRow[0]?.companyName ?? null,
        projectTitle: projectRow[0]?.title ?? null,
      },
      generatedData,
      fullText,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de générer le contenu IA.');
  }
});

app.put('/api/studio/contents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = studioUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }
  try {
    const [existing] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!existing || !canModifyStudioItem(req.dbUser, existing)) {
      res.status(404).json({ error: 'Contenu introuvable ou accès refusé.' });
      return;
    }

    const [updated] = await db
      .update(marketingContents)
      .set({
        title: parsed.data.title,
        platform: parsed.data.platform !== undefined ? parsed.data.platform : existing.platform,
        status: parsed.data.status ?? existing.status,
        scheduledDate: parsed.data.scheduledDate !== undefined ? (parsed.data.scheduledDate || null) : existing.scheduledDate,
        fullText: parsed.data.fullText,
        generatedData: parsed.data.generatedData ?? existing.generatedData,
        clientId: parsed.data.clientId !== undefined ? normalizeNullableInt(parsed.data.clientId) : existing.clientId,
        projectId: parsed.data.projectId !== undefined ? normalizeNullableInt(parsed.data.projectId) : existing.projectId,
        updatedAt: new Date(),
      })
      .where(eq(marketingContents.id, id))
      .returning();

    res.json({ content: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour ce contenu.');
  }
});

app.patch('/api/studio/contents/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = z.object({ status: studioStatusSchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  try {
    const [existing] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!existing || !canModifyStudioItem(req.dbUser, existing)) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }
    const [updated] = await db
      .update(marketingContents)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(marketingContents.id, id))
      .returning();
    res.json({ content: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de changer le statut.');
  }
});

app.post('/api/studio/contents/:id/duplicate', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [source] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!source || !canModifyStudioItem(req.dbUser, source)) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }
    const contentCode = await generateStudioCode(source.contentType as 'social' | 'seo' | 'campaign');
    const [duplicated] = await db
      .insert(marketingContents)
      .values({
        contentCode,
        contentType: source.contentType,
        title: `${source.title} (Copie)`,
        platform: source.platform,
        tone: source.tone,
        language: source.language,
        objective: source.objective,
        targetAudience: source.targetAudience,
        brief: source.brief,
        keywords: source.keywords,
        status: 'Draft',
        clientId: source.clientId,
        projectId: source.projectId,
        createdByUserId: req.dbUser.id,
        createdByEmail: req.dbUser.email,
        generatedData: source.generatedData,
        fullText: source.fullText,
        modelUsed: source.modelUsed,
      })
      .returning();
    res.status(201).json({ content: duplicated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de dupliquer ce contenu.');
  }
});

app.post('/api/studio/contents/:id/schedule', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  const parsed = z
    .object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de publication invalide.'),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Date invalide.' });
    return;
  }
  try {
    const [item] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!item || !canModifyStudioItem(req.dbUser, item)) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }

    const eventCode = await generateCode('ED-EVT', 'events');
    const typeLabel =
      item.contentType === 'social' ? 'Publication' : item.contentType === 'seo' ? 'Contenu SEO' : 'Campagne Ads';
    const color =
      item.contentType === 'social' ? '#2563EB' : item.contentType === 'seo' ? '#10B981' : '#7C3AED';

    const [createdEvent] = await db
      .insert(events)
      .values({
        eventCode,
        title: `[${typeLabel}] ${item.title}`.slice(0, 140),
        description: `${item.platform ? `Canal: ${item.platform}\n` : ''}Réf Studio IA: ${item.contentCode}\n\n${item.fullText.slice(0, 600)}`,
        eventType: 'deadline',
        status: 'Scheduled',
        priority: 'Normal',
        startDate: parsed.data.startDate,
        startTime: parsed.data.startTime || null,
        endDate: parsed.data.startDate,
        endTime: null,
        allDay: !parsed.data.startTime,
        clientId: item.clientId,
        projectId: item.projectId,
        color,
      })
      .returning();

    const [updated] = await db
      .update(marketingContents)
      .set({ scheduledDate: parsed.data.startDate, updatedAt: new Date() })
      .where(eq(marketingContents.id, id))
      .returning();

    await logActivity(
      'create',
      'event',
      createdEvent.id,
      `${typeLabel} planifié dans le calendrier : ${item.title} (${parsed.data.startDate})`,
      req.dbUser?.email,
    );

    res.json({ content: updated, event: createdEvent });
  } catch (err) {
    handleDbError(res, err, 'Impossible de planifier ce contenu dans le calendrier.');
  }
});

app.delete('/api/studio/contents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const [existing] = await db.select().from(marketingContents).where(eq(marketingContents.id, id)).limit(1);
    if (!existing || !canModifyStudioItem(req.dbUser, existing)) {
      res.status(404).json({ error: 'Contenu introuvable ou accès refusé.' });
      return;
    }
    const [deleted] = await db.delete(marketingContents).where(eq(marketingContents.id, id)).returning();
    await logActivity('delete', 'studio', deleted.id, `Contenu IA supprimé : ${deleted.title}`, req.dbUser?.email);
    res.json({ deleted: true, id: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer ce contenu.');
  }
});

// ============================================================================
// IMPORT / EXPORT EXCEL & CSV + STRUCTURED EXPORT API (POSTGRESQL)
// ============================================================================
const IMPORT_ENTITIES = ['clients', 'employees', 'projects', 'payments', 'expenses', 'revenues'] as const;
const EXPORT_ENTITIES = [
  'clients',
  'employees',
  'projects',
  'payments',
  'expenses',
  'revenues',
  'quotes',
  'invoices',
  'events',
  'packages',
  'marketing_contents',
] as const;

const importPayloadSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1, 'Aucune ligne à importer.').max(1000, 'Maximum 1 000 lignes par importation.'),
  dryRun: z.boolean().default(false),
  duplicateMode: z.enum(['skip', 'update']).default('skip'),
});

const normStr = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  return String(v).trim();
};

const normDate = (v: unknown, fallback = ''): string => {
  const s = normStr(v);
  if (!s) return fallback;
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // ISO with time
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoMatch) return isoMatch[1];
  // DD/MM/YYYY or DD-MM-YYYY
  const frMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (frMatch) {
    const [, d, m, y] = frMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Excel serial number
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    const epoch = new Date(Date.UTC(1899, 11, 30));
    epoch.setUTCDate(epoch.getUTCDate() + serial);
    if (!Number.isNaN(epoch.getTime())) {
      return epoch.toISOString().slice(0, 10);
    }
  }
  return '';
};

const normAmount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
  const cleaned = String(v)
    .replace(/\u202F|\u00A0|\s/g, '')
    .replace(/MAD|EUR|USD|DH|€/gi, '')
    .replace(',', '.');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
};

const emailCheck = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function mapClientStatus(raw: string): 'Active' | 'Inactive' | 'Prospect' {
  const s = raw.toLowerCase();
  if (s.includes('inact') || s === 'closed' || s === 'fermé') return 'Inactive';
  if (s.includes('prosp') || s.includes('lead')) return 'Prospect';
  return 'Active';
}

function mapPaymentStatus(raw: string): 'Paid' | 'Pending' | 'Partially Paid' {
  const s = raw.toLowerCase();
  if (s.includes('part')) return 'Partially Paid';
  if (s.includes('paid') || s.includes('payé') || s.includes('paye') || s.includes('régl') || s.includes('regl')) return 'Paid';
  return 'Pending';
}

function mapClientType(raw: string): 'Individual' | 'Company' {
  const s = raw.toLowerCase();
  if (s.includes('indiv') || s.includes('particulier') || s.includes('perso')) return 'Individual';
  return 'Company';
}

function mapEmploymentType(raw: string): 'Full-time' | 'Part-time' | 'Freelance' | 'Internship' {
  const s = raw.toLowerCase();
  if (s.includes('part') || s.includes('mi-temps')) return 'Part-time';
  if (s.includes('free') || s.includes('indép') || s.includes('indep')) return 'Freelance';
  if (s.includes('intern') || s.includes('stage') || s.includes('stagiaire')) return 'Internship';
  return 'Full-time';
}

function mapEmployeeStatus(raw: string): 'Active' | 'Inactive' | 'On Leave' {
  const s = raw.toLowerCase();
  if (s.includes('cong') || s.includes('leave')) return 'On Leave';
  if (s.includes('inact')) return 'Inactive';
  return 'Active';
}

function mapProjectStatus(raw: string): 'Active' | 'Completed' | 'Pending' | 'Cancelled' {
  const s = raw.toLowerCase();
  if (s.includes('comp') || s.includes('term') || s.includes('fini') || s.includes('done')) return 'Completed';
  if (s.includes('pend') || s.includes('att')) return 'Pending';
  if (s.includes('canc') || s.includes('annul')) return 'Cancelled';
  return 'Active';
}

function mapExpenseStatus(raw: string): 'Paid' | 'Pending' {
  const s = raw.toLowerCase();
  if (s.includes('pend') || s.includes('att')) return 'Pending';
  return 'Paid';
}

function mapRevenueStatus(raw: string): 'Received' | 'Pending' {
  const s = raw.toLowerCase();
  if (s.includes('pend') || s.includes('att')) return 'Pending';
  return 'Received';
}

function extractMaxSeq(codes: string[]): number {
  let max = 0;
  for (const c of codes) {
    const m = c.match(/(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

app.get('/api/data/overview', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const role = req.dbUser?.role;
  try {
    const [
      cRows,
      eRows,
      pRows,
      payRows,
      expRows,
      revRows,
      qRows,
      invRows,
      evtRows,
      pkgRows,
      mcRows,
    ] = await Promise.all([
      db.select({ id: clients.id }).from(clients),
      db.select({ id: employees.id }).from(employees),
      db.select({ id: projects.id }).from(projects),
      db.select({ id: payments.id }).from(payments),
      db.select({ id: expenses.id }).from(expenses),
      db.select({ id: revenues.id }).from(revenues),
      db.select({ id: quotes.id }).from(quotes),
      db.select({ id: invoices.id }).from(invoices),
      db.select({ id: events.id }).from(events),
      db.select({ id: packages.id }).from(packages),
      db.select({ id: marketingContents.id }).from(marketingContents),
    ]);

    const items = [
      { entity: 'clients', count: cRows.length, canImport: true },
      ...(role === 'admin' ? [{ entity: 'employees', count: eRows.length, canImport: true }] : [{ entity: 'employees', count: eRows.length, canImport: false }]),
      { entity: 'projects', count: pRows.length, canImport: true },
      { entity: 'payments', count: payRows.length, canImport: true },
      { entity: 'expenses', count: expRows.length, canImport: true },
      { entity: 'revenues', count: revRows.length, canImport: true },
      { entity: 'invoices', count: invRows.length, canImport: false },
      { entity: 'quotes', count: qRows.length, canImport: false },
      { entity: 'events', count: evtRows.length, canImport: false },
      { entity: 'packages', count: pkgRows.length, canImport: false },
      { entity: 'marketing_contents', count: mcRows.length, canImport: false },
    ];

    res.json({ items });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger la synthèse des données.');
  }
});

app.get('/api/data/export/:entity', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res: Response) => {
  const entity = req.params.entity as (typeof EXPORT_ENTITIES)[number];
  if (!EXPORT_ENTITIES.includes(entity)) {
    res.status(400).json({ error: 'Type de données non pris en charge.' });
    return;
  }
  const role = req.dbUser?.role;
  const startDate = typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate) ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate) ? req.query.endDate : '';
  const inRange = (d: string | null | undefined) => {
    if (!startDate && !endDate) return true;
    if (!d) return false;
    const day = d.slice(0, 10);
    if (startDate && day < startDate) return false;
    if (endDate && day > endDate) return false;
    return true;
  };

  try {
    if (entity === 'clients') {
      const [rows, pkgs] = await Promise.all([
        db.select().from(clients).orderBy(desc(clients.createdAt)),
        db.select({ id: packages.id, code: packages.code, title: packages.title }).from(packages),
      ]);
      const pkgMap = new Map(pkgs.map((p) => [p.id, `${p.code}`]));
      const filtered = rows.filter((r) => inRange(r.registrationDate));
      res.json({
        title: 'Clients Expert Digital',
        sheetName: 'CLIENTS',
        headers: ['Code', 'Entreprise / Client', 'Contact', 'E-mail', 'Téléphone', 'WhatsApp', 'Ville', 'Pays', 'Type', 'Secteur', 'Pack', 'Montant Contrat', 'Statut Paiement', 'Statut Client', 'Inscription', 'Notes'],
        rows: filtered.map((c) => [
          c.clientCode,
          c.companyName,
          c.contactPerson,
          c.email,
          c.phone,
          c.whatsapp ?? '',
          c.city ?? '',
          c.country ?? '',
          c.clientType,
          c.industry ?? '',
          c.packageId ? pkgMap.get(c.packageId) ?? '' : '',
          Number(c.contractAmount ?? 0),
          c.paymentStatus,
          c.status,
          c.registrationDate,
          c.notes ?? '',
        ]),
      });
      return;
    }

    if (entity === 'employees') {
      const rows = await db.select().from(employees).orderBy(asc(employees.firstName));
      const filtered = rows.filter((r) => inRange(r.hiringDate));
      const includeSalary = role === 'admin';
      res.json({
        title: 'Personnel Expert Digital',
        sheetName: 'PERSONNEL',
        headers: [
          'Code',
          'Prénom',
          'Nom',
          'E-mail',
          'Téléphone',
          'Poste',
          'Département',
          'Type Contrat',
          'Date Embauche',
          ...(includeSalary ? ['Salaire Mensuel'] : []),
          'Statut',
          'Compétences',
        ],
        rows: filtered.map((e) => [
          e.employeeCode,
          e.firstName,
          e.lastName,
          e.email,
          e.phone,
          e.position,
          e.department,
          e.employmentType,
          e.hiringDate,
          ...(includeSalary ? [Number(e.monthlySalary ?? 0)] : []),
          e.status,
          e.skills ?? '',
        ]),
      });
      return;
    }

    if (entity === 'projects') {
      const [rows, cls, pkgs, emps] = await Promise.all([
        db.select().from(projects).orderBy(desc(projects.createdAt)),
        db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
        db.select({ id: packages.id, code: packages.code }).from(packages),
        db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees),
      ]);
      const cMap = new Map(cls.map((c) => [c.id, c.companyName]));
      const pMap = new Map(pkgs.map((p) => [p.id, p.code]));
      const eMap = new Map(emps.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
      const filtered = rows.filter((r) => inRange(r.startDate));
      res.json({
        title: 'Projets Clients',
        sheetName: 'PROJETS',
        headers: ['Code', 'Titre', 'Client', 'Pack', 'Responsable', 'Budget', 'Début', 'Échéance', 'Statut', 'Description'],
        rows: filtered.map((p) => [
          p.projectCode,
          p.title,
          cMap.get(p.clientId) ?? '',
          p.packageId ? pMap.get(p.packageId) ?? '' : '',
          p.employeeId ? eMap.get(p.employeeId) ?? '' : '',
          Number(p.budget ?? 0),
          p.startDate,
          p.deadline ?? '',
          p.status,
          p.description ?? '',
        ]),
      });
      return;
    }

    if (entity === 'payments') {
      const [rows, cls, invs] = await Promise.all([
        db.select().from(payments).orderBy(desc(payments.paymentDate)),
        db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
        db.select({ id: invoices.id, invoiceCode: invoices.invoiceCode }).from(invoices),
      ]);
      const cMap = new Map(cls.map((c) => [c.id, c.companyName]));
      const iMap = new Map(invs.map((i) => [i.id, i.invoiceCode]));
      const filtered = rows.filter((r) => inRange(r.paymentDate));
      res.json({
        title: 'Paiements Clients',
        sheetName: 'PAIEMENTS',
        headers: ['Code', 'Client', 'Facture', 'Montant', 'Date', 'Méthode', 'Référence', 'Statut', 'Notes'],
        rows: filtered.map((p) => [
          p.paymentCode,
          cMap.get(p.clientId) ?? '',
          p.invoiceId ? iMap.get(p.invoiceId) ?? '' : '',
          Number(p.amount ?? 0),
          p.paymentDate,
          p.method,
          p.reference ?? '',
          p.status,
          p.notes ?? '',
        ]),
      });
      return;
    }

    if (entity === 'expenses') {
      const rows = await db.select().from(expenses).orderBy(desc(expenses.expenseDate));
      const filtered = rows.filter((r) => inRange(r.expenseDate));
      res.json({
        title: 'Dépenses & Charges',
        sheetName: 'DEPENSES',
        headers: ['ID', 'Intitulé', 'Catégorie', 'Fournisseur', 'Montant', 'Date', 'Méthode', 'Référence', 'Statut', 'Récurrent', 'Notes'],
        rows: filtered.map((e) => [
          e.id,
          e.title,
          e.category,
          e.vendor ?? '',
          Number(e.amount ?? 0),
          e.expenseDate,
          e.paymentMethod,
          e.reference ?? '',
          e.status,
          e.isRecurring ? 'Oui' : 'Non',
          e.notes ?? '',
        ]),
      });
      return;
    }

    if (entity === 'revenues') {
      const rows = await db.select().from(revenues).orderBy(desc(revenues.revenueDate));
      const filtered = rows.filter((r) => inRange(r.revenueDate));
      res.json({
        title: 'Autres Revenus',
        sheetName: 'REVENUS',
        headers: ['Code', 'Intitulé', 'Catégorie', 'Source', 'Montant', 'Date', 'Méthode', 'Référence', 'Statut', 'Notes'],
        rows: filtered.map((r) => [
          r.revenueCode,
          r.title,
          r.category,
          r.source ?? '',
          Number(r.amount ?? 0),
          r.revenueDate,
          r.paymentMethod,
          r.reference ?? '',
          r.status,
          r.notes ?? '',
        ]),
      });
      return;
    }

    if (entity === 'invoices') {
      const rows = await db.select().from(invoices).orderBy(desc(invoices.issueDate));
      const filtered = rows.filter((r) => inRange(r.issueDate));
      res.json({
        title: 'Factures',
        sheetName: 'FACTURES',
        headers: ['N° Facture', 'Client / Destinataire', 'Objet', 'Émission', 'Échéance', 'Devise', 'HT', 'TVA', 'TTC', 'Payé', 'Solde Dû', 'Statut'],
        rows: filtered.map((inv) => [
          inv.invoiceCode,
          inv.recipientName,
          inv.title,
          inv.issueDate,
          inv.dueDate ?? '',
          inv.currency,
          Number(inv.taxableAmount ?? 0),
          Number(inv.taxAmount ?? 0),
          Number(inv.totalAmount ?? 0),
          Number(inv.amountPaid ?? 0),
          Number(inv.balanceDue ?? 0),
          inv.status,
        ]),
      });
      return;
    }

    if (entity === 'quotes') {
      const rows = await db.select().from(quotes).orderBy(desc(quotes.issueDate));
      const filtered = rows.filter((r) => inRange(r.issueDate));
      res.json({
        title: 'Devis',
        sheetName: 'DEVIS',
        headers: ['N° Devis', 'Client / Destinataire', 'Objet', 'Émission', 'Validité', 'Devise', 'HT', 'TVA', 'TTC', 'Statut'],
        rows: filtered.map((q) => [
          q.quoteCode,
          q.recipientName,
          q.title,
          q.issueDate,
          q.validUntil ?? '',
          q.currency,
          Number(q.taxableAmount ?? 0),
          Number(q.taxAmount ?? 0),
          Number(q.totalAmount ?? 0),
          q.status,
        ]),
      });
      return;
    }

    if (entity === 'events') {
      const [rows, cls] = await Promise.all([
        db.select().from(events).orderBy(desc(events.startDate)),
        db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
      ]);
      const cMap = new Map(cls.map((c) => [c.id, c.companyName]));
      const filtered = rows.filter((r) => inRange(r.startDate));
      res.json({
        title: 'Calendrier & Événements',
        sheetName: 'CALENDRIER',
        headers: ['Code', 'Titre', 'Type', 'Date Début', 'Heure', 'Client', 'Priorité', 'Statut', 'Lieu'],
        rows: filtered.map((e) => [
          e.eventCode,
          e.title,
          e.eventType,
          e.startDate,
          e.startTime ?? '',
          e.clientId ? cMap.get(e.clientId) ?? '' : '',
          e.priority,
          e.status,
          e.location ?? '',
        ]),
      });
      return;
    }

    if (entity === 'packages') {
      const rows = await db.select().from(packages).orderBy(asc(packages.sortOrder));
      res.json({
        title: 'Nos Packs de Services',
        sheetName: 'PACKS',
        headers: ['Code', 'Titre', 'Prix', 'Cycle', 'Durée', 'Actif', 'Description'],
        rows: rows.map((p) => [
          p.code,
          p.title,
          Number(p.price ?? 0),
          p.billingCycle,
          p.duration,
          p.isActive ? 'Oui' : 'Non',
          p.description,
        ]),
      });
      return;
    }

    // marketing_contents
    const [rows, cls] = await Promise.all([
      db.select().from(marketingContents).orderBy(desc(marketingContents.createdAt)),
      db.select({ id: clients.id, companyName: clients.companyName }).from(clients),
    ]);
    const cMap = new Map(cls.map((c) => [c.id, c.companyName]));
    const filtered = rows.filter((r) => inRange(r.createdAt?.toISOString().slice(0, 10)));
    res.json({
      title: 'Contenus Studio IA',
      sheetName: 'STUDIO_IA',
      headers: ['Code', 'Type', 'Titre', 'Plateforme', 'Client', 'Ton', 'Statut', 'Planifié le', 'Langue'],
      rows: filtered.map((m) => [
        m.contentCode,
        m.contentType,
        m.title,
        m.platform ?? '',
        m.clientId ? cMap.get(m.clientId) ?? '' : '',
        m.tone,
        m.status,
        m.scheduledDate ?? '',
        m.language,
      ]),
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible d’exporter ces données.');
  }
});

app.post('/api/data/import/:entity', requireAuth, async (req: AuthRequest, res: Response) => {
  const entity = req.params.entity as (typeof IMPORT_ENTITIES)[number];
  if (!IMPORT_ENTITIES.includes(entity)) {
    res.status(400).json({ error: 'Type d’importation non pris en charge.' });
    return;
  }

  // Strict RBAC matching module permissions
  const role = req.dbUser?.role;
  if (entity === 'employees' && role !== 'admin') {
    res.status(403).json({ error: 'Seul un administrateur peut importer le personnel.' });
    return;
  }
  if (role !== 'admin' && role !== 'manager') {
    res.status(403).json({ error: 'Accès refusé. Rôle administrateur ou gestionnaire requis.' });
    return;
  }

  const parsed = importPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Charge utile d’import invalide.' });
    return;
  }

  const { rows, dryRun, duplicateMode } = parsed.data;
  const errors: Array<{ row: number; message: string }> = [];
  let valid = 0;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const today = new Date().toISOString().slice(0, 10);

  try {
    if (entity === 'clients') {
      const [existingClients, allPkgs] = await Promise.all([
        db.select().from(clients),
        db.select().from(packages),
      ]);
      let nextSeq = extractMaxSeq(existingClients.map((c) => c.clientCode));
      const byEmail = new Map(existingClients.map((c) => [c.email.toLowerCase(), c]));
      const byCode = new Map(existingClients.map((c) => [c.clientCode.toLowerCase(), c]));
      const pkgLookup = new Map<string, number>();
      for (const p of allPkgs) {
        pkgLookup.set(p.code.toLowerCase(), p.id);
        pkgLookup.set(p.title.toLowerCase(), p.id);
      }

      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2; // Excel row (1 = header)
        const r = rows[idx];
        const companyName = normStr(r.companyName);
        const contactPerson = normStr(r.contactPerson) || companyName;
        const email = normStr(r.email).toLowerCase();
        const phone = normStr(r.phone);
        const amount = normAmount(r.contractAmount);

        if (!companyName || companyName.length < 2) {
          errors.push({ row: rowNum, message: 'Nom d’entreprise / client manquant ou trop court.' });
          continue;
        }
        if (!email || !emailCheck(email)) {
          errors.push({ row: rowNum, message: `Adresse e-mail invalide (${email || 'vide'}).` });
          continue;
        }
        if (!phone || phone.length < 6) {
          errors.push({ row: rowNum, message: 'Numéro de téléphone manquant ou invalide.' });
          continue;
        }
        if (amount === null) {
          errors.push({ row: rowNum, message: `Montant de contrat invalide (${normStr(r.contractAmount)}).` });
          continue;
        }

        const pkgRaw = normStr(r.packageCode).toLowerCase();
        const packageId = pkgRaw ? pkgLookup.get(pkgRaw) ?? null : null;
        const regDate = normDate(r.registrationDate, today) || today;
        const payload = {
          companyName,
          contactPerson,
          email,
          phone,
          whatsapp: normStr(r.whatsapp) || null,
          city: normStr(r.city) || null,
          country: normStr(r.country) || 'Maroc',
          clientType: mapClientType(normStr(r.clientType)),
          industry: normStr(r.industry) || null,
          packageId,
          contractAmount: amount.toFixed(2),
          paymentStatus: mapPaymentStatus(normStr(r.paymentStatus)),
          status: mapClientStatus(normStr(r.status)),
          registrationDate: regDate,
          notes: normStr(r.notes) || null,
        };

        const codeKey = normStr(r.clientCode).toLowerCase();
        const existing = (codeKey && byCode.get(codeKey)) || byEmail.get(email);
        valid += 1;

        if (existing) {
          if (duplicateMode === 'skip') {
            skipped += 1;
          } else {
            updated += 1;
            if (!dryRun) {
              await db.update(clients).set({ ...payload, updatedAt: new Date() }).where(eq(clients.id, existing.id));
            }
          }
        } else {
          inserted += 1;
          if (!dryRun) {
            nextSeq += 1;
            const code = `ED-CLI-${String(nextSeq).padStart(4, '0')}`;
            const [created] = await db.insert(clients).values({ clientCode: code, ...payload }).returning();
            byEmail.set(email, created);
            byCode.set(code.toLowerCase(), created);
          }
        }
      }
    } else if (entity === 'employees') {
      const existingEmps = await db.select().from(employees);
      let nextSeq = extractMaxSeq(existingEmps.map((e) => e.employeeCode));
      const byEmail = new Map(existingEmps.map((e) => [e.email.toLowerCase(), e]));

      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2;
        const r = rows[idx];
        const firstName = normStr(r.firstName);
        const lastName = normStr(r.lastName);
        const email = normStr(r.email).toLowerCase();
        const phone = normStr(r.phone);
        const position = normStr(r.position);
        const department = normStr(r.department) || 'Opérations';
        const salary = normAmount(r.monthlySalary);

        if (!firstName || !lastName) {
          errors.push({ row: rowNum, message: 'Prénom et nom requis.' });
          continue;
        }
        if (!email || !emailCheck(email)) {
          errors.push({ row: rowNum, message: `Adresse e-mail invalide (${email || 'vide'}).` });
          continue;
        }
        if (!phone || phone.length < 6) {
          errors.push({ row: rowNum, message: 'Téléphone manquant ou invalide.' });
          continue;
        }
        if (!position) {
          errors.push({ row: rowNum, message: 'Poste / fonction manquant.' });
          continue;
        }
        if (salary === null) {
          errors.push({ row: rowNum, message: 'Salaire mensuel invalide.' });
          continue;
        }

        const hiringDate = normDate(r.hiringDate, today) || today;
        const payload = {
          firstName,
          lastName,
          email,
          phone,
          position,
          department,
          employmentType: mapEmploymentType(normStr(r.employmentType)),
          hiringDate,
          monthlySalary: salary.toFixed(2),
          status: mapEmployeeStatus(normStr(r.status)),
          skills: normStr(r.skills) || null,
          notes: normStr(r.notes) || null,
        };

        const existing = byEmail.get(email);
        valid += 1;

        if (existing) {
          if (duplicateMode === 'skip') {
            skipped += 1;
          } else {
            updated += 1;
            if (!dryRun) {
              await db.update(employees).set({ ...payload, updatedAt: new Date() }).where(eq(employees.id, existing.id));
            }
          }
        } else {
          inserted += 1;
          if (!dryRun) {
            nextSeq += 1;
            const code = `ED-EMP-${String(nextSeq).padStart(4, '0')}`;
            const [created] = await db.insert(employees).values({ employeeCode: code, ...payload }).returning();
            byEmail.set(email, created);
          }
        }
      }
    } else if (entity === 'projects') {
      const [existingProjects, allClients, allPkgs, allEmps] = await Promise.all([
        db.select().from(projects),
        db.select().from(clients),
        db.select().from(packages),
        db.select().from(employees),
      ]);
      let nextSeq = extractMaxSeq(existingProjects.map((p) => p.projectCode));
      const clientLookup = new Map<string, number>();
      for (const c of allClients) {
        clientLookup.set(c.companyName.toLowerCase(), c.id);
        clientLookup.set(c.clientCode.toLowerCase(), c.id);
        clientLookup.set(c.email.toLowerCase(), c.id);
      }
      const pkgLookup = new Map<string, number>();
      for (const p of allPkgs) {
        pkgLookup.set(p.code.toLowerCase(), p.id);
        pkgLookup.set(p.title.toLowerCase(), p.id);
      }
      const empLookup = new Map<string, number>();
      for (const e of allEmps) {
        empLookup.set(e.email.toLowerCase(), e.id);
        empLookup.set(`${e.firstName} ${e.lastName}`.toLowerCase(), e.id);
      }

      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2;
        const r = rows[idx];
        const title = normStr(r.title);
        const clientKey = normStr(r.clientRef).toLowerCase();
        const clientId = clientLookup.get(clientKey);
        const budget = normAmount(r.budget);

        if (!title || title.length < 2) {
          errors.push({ row: rowNum, message: 'Titre du projet requis.' });
          continue;
        }
        if (!clientId) {
          errors.push({ row: rowNum, message: `Client introuvable (${normStr(r.clientRef) || 'vide'}). Utilisez le nom, code ou e-mail d’un client existant.` });
          continue;
        }
        if (budget === null) {
          errors.push({ row: rowNum, message: 'Budget invalide.' });
          continue;
        }

        const startDate = normDate(r.startDate, today) || today;
        const deadline = normDate(r.deadline, '') || null;
        const packageId = normStr(r.packageCode) ? pkgLookup.get(normStr(r.packageCode).toLowerCase()) ?? null : null;
        const employeeId = normStr(r.employeeRef) ? empLookup.get(normStr(r.employeeRef).toLowerCase()) ?? null : null;

        valid += 1;
        inserted += 1;
        if (!dryRun) {
          nextSeq += 1;
          await db.insert(projects).values({
            projectCode: `ED-PRJ-${String(nextSeq).padStart(4, '0')}`,
            title,
            description: normStr(r.description) || null,
            clientId,
            packageId,
            employeeId,
            status: mapProjectStatus(normStr(r.status)),
            budget: budget.toFixed(2),
            startDate,
            deadline,
          });
        }
      }
    } else if (entity === 'payments') {
      const [existingPays, allClients, allInvs] = await Promise.all([
        db.select().from(payments),
        db.select().from(clients),
        db.select().from(invoices),
      ]);
      let nextSeq = extractMaxSeq(existingPays.map((p) => p.paymentCode));
      const clientLookup = new Map<string, number>();
      for (const c of allClients) {
        clientLookup.set(c.companyName.toLowerCase(), c.id);
        clientLookup.set(c.clientCode.toLowerCase(), c.id);
        clientLookup.set(c.email.toLowerCase(), c.id);
      }
      const invLookup = new Map(allInvs.map((i) => [i.invoiceCode.toLowerCase(), i]));

      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2;
        const r = rows[idx];
        const clientKey = normStr(r.clientRef).toLowerCase();
        const clientId = clientLookup.get(clientKey);
        const amount = normAmount(r.amount);
        const payDate = normDate(r.paymentDate, today);

        if (!clientId) {
          errors.push({ row: rowNum, message: `Client introuvable (${normStr(r.clientRef) || 'vide'}).` });
          continue;
        }
        if (amount === null || amount <= 0) {
          errors.push({ row: rowNum, message: 'Le montant du paiement doit être supérieur à 0.' });
          continue;
        }
        if (!payDate) {
          errors.push({ row: rowNum, message: 'Date de paiement invalide.' });
          continue;
        }

        const invRaw = normStr(r.invoiceCode).toLowerCase();
        const linkedInv = invRaw ? invLookup.get(invRaw) : undefined;
        const status = mapPaymentStatus(normStr(r.status) || 'Paid');

        valid += 1;
        inserted += 1;
        if (!dryRun) {
          nextSeq += 1;
          const code = `ED-PAY-${String(nextSeq).padStart(4, '0')}`;
          await db.insert(payments).values({
            paymentCode: code,
            clientId,
            invoiceId: linkedInv?.id ?? null,
            amount: amount.toFixed(2),
            paymentDate: payDate,
            method: normStr(r.method) || 'Virement bancaire',
            status,
            reference: normStr(r.reference) || null,
            notes: normStr(r.notes) || null,
          });
        }
      }
    } else if (entity === 'expenses') {
      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2;
        const r = rows[idx];
        const title = normStr(r.title);
        const amount = normAmount(r.amount);
        const expDate = normDate(r.expenseDate, today);

        if (!title || title.length < 2) {
          errors.push({ row: rowNum, message: 'Intitulé de la dépense requis.' });
          continue;
        }
        if (amount === null || amount <= 0) {
          errors.push({ row: rowNum, message: 'Montant invalide (doit être > 0).' });
          continue;
        }
        if (!expDate) {
          errors.push({ row: rowNum, message: 'Date de dépense invalide.' });
          continue;
        }

        valid += 1;
        inserted += 1;
        if (!dryRun) {
          await db.insert(expenses).values({
            title,
            category: normStr(r.category) || 'Opérations',
            vendor: normStr(r.vendor) || null,
            amount: amount.toFixed(2),
            expenseDate: expDate,
            paymentMethod: normStr(r.paymentMethod) || 'Virement bancaire',
            reference: normStr(r.reference) || null,
            status: mapExpenseStatus(normStr(r.status)),
            isRecurring: /^(oui|yes|true|1)$/i.test(normStr(r.isRecurring)),
            notes: normStr(r.notes) || null,
          });
        }
      }
    } else if (entity === 'revenues') {
      const existingRevs = await db.select({ code: revenues.revenueCode }).from(revenues);
      let nextSeq = extractMaxSeq(existingRevs.map((r) => r.code));

      for (let idx = 0; idx < rows.length; idx++) {
        const rowNum = idx + 2;
        const r = rows[idx];
        const title = normStr(r.title);
        const amount = normAmount(r.amount);
        const revDate = normDate(r.revenueDate, today);

        if (!title || title.length < 2) {
          errors.push({ row: rowNum, message: 'Intitulé du revenu requis.' });
          continue;
        }
        if (amount === null || amount <= 0) {
          errors.push({ row: rowNum, message: 'Montant invalide (doit être > 0).' });
          continue;
        }
        if (!revDate) {
          errors.push({ row: rowNum, message: 'Date de revenu invalide.' });
          continue;
        }

        valid += 1;
        inserted += 1;
        if (!dryRun) {
          nextSeq += 1;
          await db.insert(revenues).values({
            revenueCode: `ED-REV-${String(nextSeq).padStart(4, '0')}`,
            title,
            category: normStr(r.category) || 'Autre revenu',
            source: normStr(r.source) || null,
            amount: amount.toFixed(2),
            revenueDate: revDate,
            paymentMethod: normStr(r.paymentMethod) || 'Virement bancaire',
            reference: normStr(r.reference) || null,
            status: mapRevenueStatus(normStr(r.status)),
            notes: normStr(r.notes) || null,
          });
        }
      }
    }

    if (!dryRun && (inserted > 0 || updated > 0)) {
      await logActivity(
        'import',
        entity,
        null,
        `Importation ${entity} : ${inserted} ajout(s), ${updated} mise(s) à jour, ${skipped} ignoré(s), ${errors.length} erreur(s)`,
        req.dbUser?.email,
      );
    }

    res.json({
      dryRun,
      entity,
      total: rows.length,
      valid,
      inserted,
      updated,
      skipped,
      failed: errors.length,
      errors: errors.slice(0, 100),
    });
  } catch (err) {
    handleDbError(res, err, 'Erreur lors de l’importation en base de données.');
  }
});

// ============================================================================
// NOTIFICATIONS CENTER (LIVE ALERTS + PERSISTED TASKS & READ STATES)
// ============================================================================
const notifCategoryEnum = z.enum(['new_client', 'deadline', 'task', 'invoice_unpaid']);
const notifSeverityEnum = z.enum(['info', 'warning', 'critical', 'success']);

const createNotificationSchema = z.object({
  category: notifCategoryEnum.default('task'),
  severity: notifSeverityEnum.default('info'),
  title: z.string().trim().min(2, 'Le titre est requis.').max(140),
  message: z.string().trim().min(2, 'Le message est requis.').max(600),
  dueDate: z.string().trim().max(20).nullable().optional(),
  targetRole: z.enum(['all', 'admin_manager', 'admin']).optional(),
  assignedUserId: z.number().int().positive().nullable().optional(),
  route: z
    .enum([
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
    ])
    .optional(),
});

const updateNotificationStateSchema = z.object({
  key: z.string().trim().min(1).max(200),
  isRead: z.boolean().optional(),
  isDismissed: z.boolean().optional(),
});

const markAllNotificationsReadSchema = z.object({
  keys: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
  category: notifCategoryEnum.optional(),
});

const notificationPrefsSchema = z.object({
  notifyNewClients: z.boolean().optional(),
  notifyPayments: z.boolean().optional(),
  notifyDeadlines: z.boolean().optional(),
  notifyTasks: z.boolean().optional(),
  notifyUnpaidInvoices: z.boolean().optional(),
  deadlineAlertDays: z.number().int().min(1).max(60).optional(),
});

function diffDaysFromToday(dateStr: string | null | undefined, todayIso: string): number | null {
  if (!dateStr) return null;
  const clean = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const targetMs = new Date(`${clean}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((targetMs - todayMs) / 86_400_000);
}

function formatShortFrDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

interface SynthesizedNotif {
  key: string;
  id?: number;
  source: 'auto' | 'custom';
  category: 'new_client' | 'deadline' | 'task' | 'invoice_unpaid';
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  message: string;
  entityType: string | null;
  entityId: number | null;
  route: string;
  dueDate: string | null;
  amount: number | null;
  isRead: boolean;
  isDismissed: boolean;
  isCompleted: boolean;
  createdAt: string;
}

async function buildUserNotifications(user: {
  id: number;
  role: string;
  email: string;
  employeeId: number | null;
}) {
  const isEmployee = user.role === 'employee';
  const isAdmin = user.role === 'admin';
  const canSeeFinancial = !isEmployee;

  const todayIso = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgoMs = Date.now() - 30 * 86_400_000;

  const [
    settingsRows,
    readRows,
    customRows,
    clientRows,
    projectRows,
    eventRows,
    invoiceRows,
    docRows,
    contentRows,
  ] = await Promise.all([
    db.select().from(companySettings).limit(1),
    db.select().from(notificationReads).where(eq(notificationReads.userId, user.id)),
    db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(200),
    db.select().from(clients).orderBy(desc(clients.createdAt)).limit(100),
    db.select().from(projects).orderBy(desc(projects.updatedAt)).limit(200),
    db.select().from(events).orderBy(asc(events.startDate)).limit(250),
    canSeeFinancial ? db.select().from(invoices).orderBy(desc(invoices.createdAt)).limit(200) : Promise.resolve([]),
    db.select().from(documents).orderBy(desc(documents.createdAt)).limit(200),
    db.select().from(marketingContents).orderBy(desc(marketingContents.updatedAt)).limit(100),
  ]);

  const s = settingsRows[0];
  const preferences = {
    notifyNewClients: s?.notifyNewClients ?? true,
    notifyPayments: s?.notifyPayments ?? true,
    notifyDeadlines: s?.notifyDeadlines ?? true,
    notifyTasks: s?.notifyTasks ?? true,
    notifyUnpaidInvoices: s?.notifyUnpaidInvoices ?? true,
    deadlineAlertDays: Math.min(60, Math.max(1, Number(s?.deadlineAlertDays ?? 7))),
  };
  const currency = s?.currency || 'MAD';

  const readMap = new Map<string, { isRead: boolean; isDismissed: boolean }>();
  for (const r of readRows) {
    readMap.set(r.notifKey, { isRead: Boolean(r.isRead), isDismissed: Boolean(r.isDismissed) });
  }

  const clientNameMap = new Map<number, string>();
  for (const c of clientRows) {
    clientNameMap.set(c.id, c.companyName);
  }

  const items: SynthesizedNotif[] = [];
  const seenKeys = new Set<string>();

  const pushItem = (item: Omit<SynthesizedNotif, 'isRead' | 'isDismissed'>) => {
    if (seenKeys.has(item.key)) return;
    seenKeys.add(item.key);
    const state = readMap.get(item.key);
    items.push({
      ...item,
      isRead: state?.isRead ?? false,
      isDismissed: state?.isDismissed ?? false,
    });
  };

  // 1. Custom / persisted DB notifications
  for (const n of customRows) {
    if (n.targetRole === 'admin' && !isAdmin) continue;
    if (n.targetRole === 'admin_manager' && isEmployee) continue;
    if (n.assignedUserId && n.assignedUserId !== user.id && !isAdmin) continue;
    if (n.category === 'invoice_unpaid' && !canSeeFinancial) continue;

    if (n.category === 'new_client' && !preferences.notifyNewClients) continue;
    if (n.category === 'deadline' && !preferences.notifyDeadlines) continue;
    if (n.category === 'task' && !preferences.notifyTasks) continue;
    if (n.category === 'invoice_unpaid' && !preferences.notifyUnpaidInvoices) continue;

    const key = n.notifKey || `custom:${n.id}`;
    const diff = diffDaysFromToday(n.dueDate, todayIso);
    let computedSeverity = (n.severity as SynthesizedNotif['severity']) || 'info';
    if (!n.isCompleted && n.category !== 'new_client' && diff !== null && diff < 0) {
      computedSeverity = 'critical';
    }

    pushItem({
      key,
      id: n.id,
      source: 'custom',
      category: n.category as SynthesizedNotif['category'],
      severity: computedSeverity,
      title: n.title,
      message: n.message,
      entityType: n.entityType,
      entityId: n.entityId,
      route: n.route || 'dashboard',
      dueDate: n.dueDate,
      amount: null,
      isCompleted: Boolean(n.isCompleted),
      createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : String(n.createdAt),
    });
  }

  // 2. Live New Clients (last 30 days, deduplicated against custom client_new:<id>)
  if (preferences.notifyNewClients) {
    for (const c of clientRows) {
      const createdMs = c.createdAt instanceof Date ? c.createdAt.getTime() : Date.parse(String(c.createdAt));
      if (!Number.isFinite(createdMs) || createdMs < thirtyDaysAgoMs) continue;
      pushItem({
        key: `client_new:${c.id}`,
        source: 'auto',
        category: 'new_client',
        severity: 'success',
        title: `Nouveau client : ${c.companyName}`,
        message: `${c.contactPerson} (${c.clientCode})${c.city ? ` — ${c.city}` : ''}. Statut : ${c.status}.`,
        entityType: 'client',
        entityId: c.id,
        route: 'clients',
        dueDate: c.registrationDate || null,
        amount: null,
        isCompleted: false,
        createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt),
      });
    }
  }

  // 3. Live Deadlines (projects, calendar deadlines, expiring contracts/docs)
  if (preferences.notifyDeadlines) {
    const windowDays = preferences.deadlineAlertDays;

    for (const p of projectRows) {
      if (p.status !== 'Active' && p.status !== 'Pending') continue;
      if (!p.deadline) continue;
      const diff = diffDaysFromToday(p.deadline, todayIso);
      if (diff === null || diff > windowDays) continue;

      const cName = clientNameMap.get(p.clientId) || 'Client';
      const severity: SynthesizedNotif['severity'] = diff <= 0 ? 'critical' : diff <= 3 ? 'warning' : 'info';
      const timing =
        diff < 0
          ? `en retard de ${Math.abs(diff)} j`
          : diff === 0
            ? 'échéance aujourd’hui'
            : `dans ${diff} j`;

      pushItem({
        key: `project_deadline:${p.id}:${p.deadline}`,
        source: 'auto',
        category: 'deadline',
        severity,
        title: `Échéance projet : ${p.title}`,
        message: `${cName} (${p.projectCode}) — ${timing} (${formatShortFrDate(p.deadline)}).`,
        entityType: 'project',
        entityId: p.id,
        route: 'calendar',
        dueDate: p.deadline,
        amount: null,
        isCompleted: false,
        createdAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt),
      });
    }

    for (const ev of eventRows) {
      if (ev.eventType !== 'deadline' || ev.status !== 'Scheduled') continue;
      const diff = diffDaysFromToday(ev.startDate, todayIso);
      if (diff === null || diff > windowDays) continue;

      const severity: SynthesizedNotif['severity'] = diff <= 0 ? 'critical' : diff <= 3 ? 'warning' : 'info';
      const timing =
        diff < 0
          ? `en retard de ${Math.abs(diff)} j`
          : diff === 0
            ? 'aujourd’hui'
            : `dans ${diff} j`;

      pushItem({
        key: `event_deadline:${ev.id}:${ev.startDate}`,
        source: 'auto',
        category: 'deadline',
        severity,
        title: `Échéance : ${ev.title}`,
        message: `Calendrier (${ev.eventCode}) — ${timing}${ev.startTime ? ` à ${ev.startTime}` : ''} (${formatShortFrDate(ev.startDate)}).`,
        entityType: 'event',
        entityId: ev.id,
        route: 'calendar',
        dueDate: ev.startDate,
        amount: null,
        isCompleted: false,
        createdAt: ev.updatedAt instanceof Date ? ev.updatedAt.toISOString() : String(ev.updatedAt),
      });
    }

    const docWindow = Math.max(windowDays, 14);
    for (const d of docRows) {
      if (d.status === 'Archived' || !d.expiresAt) continue;
      const diff = diffDaysFromToday(d.expiresAt, todayIso);
      if (diff === null || diff > docWindow) continue;

      const severity: SynthesizedNotif['severity'] = diff <= 0 ? 'critical' : diff <= 5 ? 'warning' : 'info';
      const timing =
        diff < 0
          ? `expiré depuis ${Math.abs(diff)} j`
          : diff === 0
            ? 'expire aujourd’hui'
            : `expire dans ${diff} j`;

      pushItem({
        key: `doc_expiry:${d.id}:${d.expiresAt}`,
        source: 'auto',
        category: 'deadline',
        severity,
        title: `Expiration document : ${d.title}`,
        message: `${d.fileName} (${d.documentCode}) — ${timing} (${formatShortFrDate(d.expiresAt)}).`,
        entityType: 'document',
        entityId: d.id,
        route: 'storage',
        dueDate: d.expiresAt,
        amount: null,
        isCompleted: false,
        createdAt: d.updatedAt instanceof Date ? d.updatedAt.toISOString() : String(d.updatedAt),
      });
    }
  }

  // 4. Live Tasks (appointments/meetings due soon, pending projects, review contents, assigned projects)
  if (preferences.notifyTasks) {
    for (const ev of eventRows) {
      if (ev.status !== 'Scheduled' || ev.eventType === 'deadline') continue;
      const diff = diffDaysFromToday(ev.startDate, todayIso);
      if (diff === null || diff > 3) continue;

      const typeLabel = ev.eventType === 'meeting' ? 'Réunion' : 'Rendez-vous';
      const severity: SynthesizedNotif['severity'] =
        diff < 0 ? 'warning' : diff === 0 ? (ev.priority === 'High' ? 'critical' : 'info') : 'info';
      const timing =
        diff < 0
          ? `non clôturé (${formatShortFrDate(ev.startDate)})`
          : diff === 0
            ? `aujourd’hui${ev.startTime ? ` à ${ev.startTime}` : ''}`
            : `le ${formatShortFrDate(ev.startDate)}${ev.startTime ? ` à ${ev.startTime}` : ''}`;

      pushItem({
        key: `event_task:${ev.id}:${ev.startDate}`,
        source: 'auto',
        category: 'task',
        severity,
        title: `${typeLabel} : ${ev.title}`,
        message: `${timing}${ev.location ? ` — ${ev.location}` : ''}.`,
        entityType: 'event',
        entityId: ev.id,
        route: 'calendar',
        dueDate: ev.startDate,
        amount: null,
        isCompleted: false,
        createdAt: ev.updatedAt instanceof Date ? ev.updatedAt.toISOString() : String(ev.updatedAt),
      });
    }

    for (const p of projectRows) {
      const isAssignedToMe = Boolean(user.employeeId && p.employeeId === user.employeeId);
      if (p.status === 'Pending' || (isEmployee && isAssignedToMe && p.status === 'Active')) {
        const cName = clientNameMap.get(p.clientId) || 'Client';
        pushItem({
          key: `project_task:${p.id}:${p.status}`,
          source: 'auto',
          category: 'task',
          severity: p.status === 'Pending' ? 'warning' : 'info',
          title: p.status === 'Pending' ? `Projet en attente : ${p.title}` : `Projet assigné : ${p.title}`,
          message:
            p.status === 'Pending'
              ? `${cName} (${p.projectCode}) nécessite un suivi ou un lancement.`
              : `${cName} (${p.projectCode})${p.deadline ? ` — échéance ${formatShortFrDate(p.deadline)}` : ''}.`,
          entityType: 'project',
          entityId: p.id,
          route: 'clients',
          dueDate: p.deadline || null,
          amount: null,
          isCompleted: false,
          createdAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt),
        });
      }
    }

    for (const mc of contentRows) {
      if (mc.status !== 'Review') continue;
      pushItem({
        key: `content_review:${mc.id}`,
        source: 'auto',
        category: 'task',
        severity: 'info',
        title: `Contenu à valider : ${mc.title}`,
        message: `${mc.platform || mc.contentType} (${mc.contentCode}) est en attente de relecture.`,
        entityType: 'marketing_content',
        entityId: mc.id,
        route: 'studio',
        dueDate: mc.scheduledDate || null,
        amount: null,
        isCompleted: false,
        createdAt: mc.updatedAt instanceof Date ? mc.updatedAt.toISOString() : String(mc.updatedAt),
      });
    }
  }

  // 5. Live Unpaid Invoices (strictly admin & manager only)
  if (canSeeFinancial && preferences.notifyUnpaidInvoices) {
    for (const inv of invoiceRows) {
      if (inv.status !== 'Sent' && inv.status !== 'Partially Paid' && inv.status !== 'Overdue') continue;
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid || 0);
      const rawBalance = Number(inv.balanceDue ?? Math.max(0, total - paid));
      const balance = rawBalance > 0 ? rawBalance : Math.max(0, total - paid);
      if (balance <= 0.009) continue;

      const diff = diffDaysFromToday(inv.dueDate, todayIso);
      const isOverdue = inv.status === 'Overdue' || (diff !== null && diff < 0);
      const severity: SynthesizedNotif['severity'] = isOverdue
        ? 'critical'
        : inv.status === 'Partially Paid' || (diff !== null && diff <= 7)
          ? 'warning'
          : 'info';

      const statusLabel = isOverdue
        ? diff !== null && diff < 0
          ? `en retard de ${Math.abs(diff)} j`
          : 'en retard'
        : inv.status === 'Partially Paid'
          ? 'paiement partiel'
          : inv.dueDate
            ? `échéance le ${formatShortFrDate(inv.dueDate)}`
            : 'en attente de règlement';

      const formattedBalance = `${balance.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${inv.currency || currency}`;

      pushItem({
        key: `invoice_unpaid:${inv.id}:${inv.status}:${inv.dueDate || 'none'}`,
        source: 'auto',
        category: 'invoice_unpaid',
        severity,
        title: `Facture impayée : ${inv.invoiceCode}`,
        message: `${inv.recipientName} — Solde restant : ${formattedBalance} (${statusLabel}).`,
        entityType: 'invoice',
        entityId: inv.id,
        route: 'invoices',
        dueDate: inv.dueDate || null,
        amount: balance,
        isCompleted: false,
        createdAt: inv.updatedAt instanceof Date ? inv.updatedAt.toISOString() : String(inv.updatedAt),
      });
    }
  }

  // Sort: unread first, then severity (critical > warning > info > success), then newest
  const severityRank: Record<SynthesizedNotif['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
    success: 3,
  };
  items.sort((a, b) => {
    if (a.isDismissed !== b.isDismissed) return a.isDismissed ? 1 : -1;
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    const sDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sDiff !== 0) return sDiff;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });

  const activeItems = items.filter((i) => !i.isDismissed);
  const byCategory = { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 };
  const unreadByCategory = { new_client: 0, deadline: 0, task: 0, invoice_unpaid: 0 };
  let unread = 0;
  let critical = 0;

  for (const item of activeItems) {
    byCategory[item.category] += 1;
    if (!item.isRead && !item.isCompleted) {
      unread += 1;
      unreadByCategory[item.category] += 1;
      if (item.severity === 'critical') critical += 1;
    }
  }

  return {
    items,
    summary: {
      total: activeItems.length,
      unread,
      critical,
      dismissed: items.length - activeItems.length,
      byCategory,
      unreadByCategory,
    },
    preferences,
  };
}

app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  try {
    const result = await buildUserNotifications({
      id: req.dbUser.id,
      role: req.dbUser.role,
      email: req.dbUser.email,
      employeeId: req.dbUser.employeeId ?? null,
    });

    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status : 'active';
    const severity = typeof req.query.severity === 'string' ? req.query.severity : 'all';

    let filtered = result.items;
    if (status === 'dismissed') {
      filtered = filtered.filter((i) => i.isDismissed);
    } else if (status === 'unread') {
      filtered = filtered.filter((i) => !i.isDismissed && !i.isRead && !i.isCompleted);
    } else if (status === 'completed') {
      filtered = filtered.filter((i) => !i.isDismissed && i.isCompleted);
    } else if (status === 'active') {
      filtered = filtered.filter((i) => !i.isDismissed);
    }

    if (category !== 'all') {
      filtered = filtered.filter((i) => i.category === category);
    }
    if (severity !== 'all') {
      filtered = filtered.filter((i) => i.severity === severity);
    }

    res.json({
      notifications: filtered,
      summary: result.summary,
      preferences: result.preferences,
    });
  } catch (err) {
    handleDbError(res, err, 'Impossible de charger les notifications.');
  }
});

app.post('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  const parsed = createNotificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const isEmployee = req.dbUser.role === 'employee';
  if (isEmployee && parsed.data.category === 'invoice_unpaid') {
    res.status(403).json({ error: 'Action non autorisée pour votre rôle.' });
    return;
  }

  const defaultRoute =
    parsed.data.category === 'new_client'
      ? 'clients'
      : parsed.data.category === 'invoice_unpaid'
        ? 'invoices'
        : parsed.data.category === 'deadline'
          ? 'calendar'
          : 'notifications';

  try {
    const uniqueKey = `custom:${crypto.randomUUID()}`;
    const [created] = await db
      .insert(notifications)
      .values({
        notifKey: uniqueKey,
        category: parsed.data.category,
        severity: parsed.data.severity,
        title: parsed.data.title,
        message: parsed.data.message,
        targetRole: isEmployee
          ? 'all'
          : parsed.data.category === 'invoice_unpaid'
            ? 'admin_manager'
            : parsed.data.targetRole ?? 'all',
        assignedUserId: isEmployee ? req.dbUser.id : (parsed.data.assignedUserId ?? null),
        entityType: parsed.data.category === 'task' ? 'task' : null,
        route: parsed.data.route ?? defaultRoute,
        dueDate: parsed.data.dueDate || null,
        createdByEmail: req.dbUser.email,
      })
      .returning();

    await logActivity(
      'create',
      'notification',
      created.id,
      `Rappel / tâche créé : ${created.title}`,
      req.dbUser.email,
    );

    res.status(201).json({ notification: created });
  } catch (err) {
    handleDbError(res, err, 'Impossible de créer la notification.');
  }
});

app.patch('/api/notifications/state', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  const parsed = updateNotificationStateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }

  try {
    const existing = await db
      .select()
      .from(notificationReads)
      .where(and(eq(notificationReads.userId, req.dbUser.id), eq(notificationReads.notifKey, parsed.data.key)))
      .limit(1);

    const nextRead = parsed.data.isRead !== undefined ? parsed.data.isRead : (existing[0]?.isRead ?? false);
    const nextDismissed =
      parsed.data.isDismissed !== undefined ? parsed.data.isDismissed : (existing[0]?.isDismissed ?? false);

    if (existing.length === 0) {
      await db.insert(notificationReads).values({
        userId: req.dbUser.id,
        notifKey: parsed.data.key,
        isRead: nextRead,
        isDismissed: nextDismissed,
        readAt: nextRead ? new Date() : null,
      });
    } else {
      await db
        .update(notificationReads)
        .set({
          isRead: nextRead,
          isDismissed: nextDismissed,
          readAt: nextRead ? new Date() : existing[0].readAt,
          updatedAt: new Date(),
        })
        .where(eq(notificationReads.id, existing[0].id));
    }

    res.json({ ok: true, key: parsed.data.key, isRead: nextRead, isDismissed: nextDismissed });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour la notification.');
  }
});

app.post('/api/notifications/mark-all-read', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  const parsed = markAllNotificationsReadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }

  try {
    let keys = parsed.data.keys ?? [];
    if (keys.length === 0) {
      const result = await buildUserNotifications({
        id: req.dbUser.id,
        role: req.dbUser.role,
        email: req.dbUser.email,
        employeeId: req.dbUser.employeeId ?? null,
      });
      keys = result.items
        .filter((i) => !i.isDismissed && !i.isRead && (!parsed.data.category || i.category === parsed.data.category))
        .map((i) => i.key);
    }

    for (const key of keys) {
      await db
        .insert(notificationReads)
        .values({
          userId: req.dbUser.id,
          notifKey: key,
          isRead: true,
          isDismissed: false,
          readAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [notificationReads.userId, notificationReads.notifKey],
          set: { isRead: true, readAt: new Date(), updatedAt: new Date() },
        });
    }

    res.json({ ok: true, count: keys.length });
  } catch (err) {
    handleDbError(res, err, 'Impossible de marquer les notifications comme lues.');
  }
});

app.post('/api/notifications/restore-dismissed', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  try {
    await db
      .update(notificationReads)
      .set({ isDismissed: false, updatedAt: new Date() })
      .where(and(eq(notificationReads.userId, req.dbUser.id), eq(notificationReads.isDismissed, true)));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Impossible de restaurer les notifications.');
  }
});

app.patch('/api/notifications/preferences', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  const parsed = notificationPrefsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Préférences invalides.' });
    return;
  }
  try {
    const rows = await db.select().from(companySettings).limit(1);
    if (rows.length === 0) {
      const [created] = await db
        .insert(companySettings)
        .values({
          companyName: 'Expert Digital',
          notifyNewClients: parsed.data.notifyNewClients ?? true,
          notifyPayments: parsed.data.notifyPayments ?? true,
          notifyDeadlines: parsed.data.notifyDeadlines ?? true,
          notifyTasks: parsed.data.notifyTasks ?? true,
          notifyUnpaidInvoices: parsed.data.notifyUnpaidInvoices ?? true,
          deadlineAlertDays: parsed.data.deadlineAlertDays ?? 7,
        })
        .returning();
      res.json({ settings: created });
      return;
    }

    const [updated] = await db
      .update(companySettings)
      .set({
        notifyNewClients: parsed.data.notifyNewClients ?? rows[0].notifyNewClients,
        notifyPayments: parsed.data.notifyPayments ?? rows[0].notifyPayments,
        notifyDeadlines: parsed.data.notifyDeadlines ?? rows[0].notifyDeadlines,
        notifyTasks: parsed.data.notifyTasks ?? rows[0].notifyTasks,
        notifyUnpaidInvoices: parsed.data.notifyUnpaidInvoices ?? rows[0].notifyUnpaidInvoices,
        deadlineAlertDays: parsed.data.deadlineAlertDays ?? rows[0].deadlineAlertDays,
        updatedAt: new Date(),
      })
      .where(eq(companySettings.id, rows[0].id))
      .returning();

    res.json({ settings: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de sauvegarder les préférences de notification.');
  }
});

app.patch('/api/notifications/:id/complete', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const existing = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Notification introuvable.' });
      return;
    }
    const row = existing[0];
    if (
      req.dbUser.role === 'employee' &&
      row.assignedUserId !== req.dbUser.id &&
      row.createdByEmail !== req.dbUser.email
    ) {
      res.status(403).json({ error: 'Action non autorisée.' });
      return;
    }
    const [updated] = await db
      .update(notifications)
      .set({ isCompleted: !row.isCompleted })
      .where(eq(notifications.id, id))
      .returning();
    res.json({ notification: updated });
  } catch (err) {
    handleDbError(res, err, 'Impossible de mettre à jour la tâche.');
  }
});

app.delete('/api/notifications/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }
  try {
    const existing = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Notification introuvable.' });
      return;
    }
    const row = existing[0];
    if (req.dbUser.role === 'employee' && row.createdByEmail !== req.dbUser.email) {
      res.status(403).json({ error: 'Action non autorisée.' });
      return;
    }
    await db.delete(notifications).where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Impossible de supprimer la notification.');
  }
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ============================================================================
async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Expert Digital server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
