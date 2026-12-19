import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { count, eq, sql } from 'drizzle-orm';
import type { UserRole, UserStatus } from '../types/models.ts';
import { normalizeRole } from '../lib/permissions.ts';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string | null;
  phone: string | null;
  jobTitle: string | null;
  employeeId: number | null;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: AuthUser;
}

const BOOTSTRAP_ADMIN_EMAIL = 'archillevladimir@gmail.com';
const LAST_LOGIN_THROTTLE_MS = 15 * 60 * 1000;

const toAuthUser = (row: typeof users.$inferSelect): AuthUser => ({
  id: row.id,
  uid: row.uid,
  email: row.email,
  fullName: row.fullName,
  role: normalizeRole(row.role),
  status: row.status === 'Suspended' ? 'Suspended' : 'Active',
  avatarUrl: row.avatarUrl,
  phone: row.phone ?? null,
  jobTitle: row.jobTitle ?? null,
  employeeId: row.employeeId ?? null,
});

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Jeton d’authentification invalide.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;

    const rawEmail = (decoded.email ?? '').trim();
    const emailLower = rawEmail.toLowerCase();
    const displayName =
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      (rawEmail ? rawEmail.split('@')[0] : 'Utilisateur');
    const avatarUrl = typeof decoded.picture === 'string' ? decoded.picture : null;

    if (!emailLower) {
      res.status(403).json({ error: 'Compte sans adresse e-mail vérifiée.' });
      return;
    }

    // 1. Lookup by Firebase UID
    let [row] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);

    // 2. If not bound yet, lookup pre-invited user by case-insensitive email
    if (!row) {
      const [invited] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${emailLower}`)
        .limit(1);

      if (invited) {
        const [bound] = await db
          .update(users)
          .set({
            uid: decoded.uid,
            email: emailLower,
            avatarUrl: invited.avatarUrl || avatarUrl,
            fullName: invited.fullName || displayName,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, invited.id))
          .returning();
        row = bound;
      }
    }

    // 3. First-time bootstrap admin ONLY; reject uninvited external Google accounts
    if (!row) {
      const [{ total }] = await db.select({ total: count() }).from(users);
      if (Number(total) === 0 || emailLower === BOOTSTRAP_ADMIN_EMAIL) {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            email: emailLower,
            fullName: displayName,
            role: 'admin',
            status: 'Active',
            avatarUrl,
            lastLoginAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email: emailLower, lastLoginAt: new Date(), updatedAt: new Date() },
          })
          .returning();
        row = inserted;
      } else {
        res.status(403).json({
          error:
            'Accès non autorisé. Demandez à un administrateur Expert Digital d’ajouter votre adresse e-mail.',
        });
        return;
      }
    }

    // 4. Enforce account status
    if (row.status === 'Suspended') {
      res.status(403).json({
        error: 'Votre compte a été suspendu. Contactez un administrateur Expert Digital.',
      });
      return;
    }

    // 5. Throttled lastLoginAt update for active sessions
    const lastMs = row.lastLoginAt ? new Date(row.lastLoginAt).getTime() : 0;
    if (Date.now() - lastMs > LAST_LOGIN_THROTTLE_MS) {
      db.update(users)
        .set({ lastLoginAt: new Date(), avatarUrl: row.avatarUrl || avatarUrl })
        .where(eq(users.id, row.id))
        .catch(() => {});
    }

    req.dbUser = toAuthUser(row);
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!allowedRoles.includes(req.dbUser.role)) {
      res.status(403).json({
        error: 'Accès refusé : votre rôle ne dispose pas des autorisations nécessaires.',
      });
      return;
    }
    next();
  };
};
