import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  isLikelySupabaseIssuer,
  isSupabaseAuthEnabled,
  verifySupabaseAccessToken,
} from '../lib/supabase-admin.ts';
import { db } from '../db/index.ts';
import { employees, parents, parentStudents, roles, students, teacherClassAssignments, users } from '../db/schema.ts';
import { verifySessionToken } from './security.ts';

export type RoleKey =
  | 'super_admin'
  | 'school_admin'
  | 'principal'
  | 'accountant'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'employee';

export interface AuthContextUser {
  id: number;
  schoolId: number;
  uid: string | null;
  email: string;
  fullName: string;
  roleKey: RoleKey;
  permissions: string[];
  isActive: boolean;
  mfaEnabled: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthContextUser;
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  super_admin: 'Super Administrator',
  school_admin: 'School Administrator',
  principal: 'Principal',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
  employee: 'Employee',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, string[]> = {
  super_admin: ['*'],
  school_admin: [
    'dashboard.admin',
    'students.manage',
    'admissions.manage',
    'academics.manage',
    'cms.manage',
    'rfid.manage',
    'hr.manage',
    'transport.manage',
    'documents.manage',
    'announcements.manage',
    'reports.view',
    'settings.manage',
  ],
  principal: [
    'dashboard.principal',
    'students.view',
    'admissions.view',
    'academics.view',
    'exams.manage',
    'reports.view',
    'hr.approve',
    'announcements.manage',
    'documents.approve',
  ],
  accountant: [
    'dashboard.accountant',
    'fees.manage',
    'payments.verify',
    'payments.offline',
    'receipts.manage',
    'refunds.manage',
    'reconciliation.manage',
    'reports.financial',
  ],
  teacher: [
    'dashboard.teacher',
    'attendance.mark',
    'homework.manage',
    'materials.manage',
    'marks.enter',
    'announcements.class',
    'timetable.view',
  ],
  parent: [
    'dashboard.parent',
    'children.view',
    'fees.pay',
    'receipts.download',
    'results.view',
    'attendance.view',
    'communication.parent',
  ],
  student: [
    'dashboard.student',
    'timetable.view',
    'homework.submit',
    'materials.view',
    'results.view',
    'attendance.view',
  ],
  employee: [
    'dashboard.employee',
    'leave.apply',
    'tasks.view',
    'attendance.self',
  ],
};

export function hasPermission(user: AuthContextUser, permission: string): boolean {
  if (user.roleKey === 'super_admin' || user.permissions.includes('*')) return true;
  return user.permissions.includes(permission);
}

export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  try {
    let dbUser: typeof users.$inferSelect | undefined;

    if (token.startsWith('ris.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }
      const rows = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
      dbUser = rows[0];
    } else {
      let extUid = '';
      let extEmail = '';
      let extName = '';

      if (
        isSupabaseAuthEnabled() &&
        (req.headers['x-auth-provider'] === 'supabase' || isLikelySupabaseIssuer(token))
      ) {
        const verifiedSb = await verifySupabaseAccessToken(token);
        extUid = verifiedSb.uid;
        extEmail = verifiedSb.email;
        extName = verifiedSb.fullName;
      } else {
        const decoded = await adminAuth.verifyIdToken(token);
        extUid = decoded.uid;
        extEmail = (decoded.email || '').toLowerCase().trim();
        extName = decoded.name || '';
      }

      const byUid = await db.select().from(users).where(eq(users.uid, extUid)).limit(1);
      dbUser = byUid[0];

      if (!dbUser && extEmail) {
        const byEmail = await db.select().from(users).where(eq(users.email, extEmail)).limit(1);
        if (byEmail[0]) {
          const updated = await db
            .update(users)
            .set({ uid: extUid, lastLoginAt: new Date() })
            .where(eq(users.id, byEmail[0].id))
            .returning();
          dbUser = updated[0];
        }
      }

      if (!dbUser && extEmail) {
        // First-time external sign-in: default strictly to parent unless no super_admin exists yet
        const existingAdmins = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.roleKey, 'super_admin'))
          .limit(1);
        const assignedRole: RoleKey = existingAdmins.length === 0 ? 'super_admin' : 'parent';
        const schoolRow = await db.query.schools?.findFirst?.();
        const schoolId = schoolRow?.id ?? 1;
        const inserted = await db
          .insert(users)
          .values({
            schoolId,
            uid: extUid,
            email: extEmail,
            fullName: extName || extEmail.split('@')[0] || 'User',
            roleKey: assignedRole,
            isActive: true,
            lastLoginAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.email,
            set: { uid: extUid, lastLoginAt: new Date() },
          })
          .returning();
        dbUser = inserted[0];

        if (dbUser && assignedRole === 'parent') {
          const existingParent = await db
            .select()
            .from(parents)
            .where(eq(parents.email, extEmail))
            .limit(1);
          if (existingParent[0] && !existingParent[0].userId) {
            await db
              .update(parents)
              .set({ userId: dbUser.id })
              .where(eq(parents.id, existingParent[0].id));
          } else if (!existingParent[0]) {
            await db.insert(parents).values({
              schoolId,
              userId: dbUser.id,
              fullName: dbUser.fullName,
              email: extEmail,
              phone: '',
            });
          }
        }
      }
    }

    if (!dbUser) {
      res.status(401).json({ error: 'Account record not found.' });
      return;
    }

    if (!dbUser.isActive) {
      res.status(403).json({ error: 'This account has been deactivated. Contact the school administrator.' });
      return;
    }

    const roleRows = await db.select().from(roles).where(eq(roles.key, dbUser.roleKey)).limit(1);
    const rolePerms = roleRows[0]?.permissionsJson ?? DEFAULT_ROLE_PERMISSIONS[dbUser.roleKey as RoleKey] ?? [];

    req.authUser = {
      id: dbUser.id,
      schoolId: dbUser.schoolId,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      roleKey: dbUser.roleKey as RoleKey,
      permissions: rolePerms,
      isActive: dbUser.isActive,
      mfaEnabled: dbUser.mfaEnabled,
    };

    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Invalid or expired authentication credentials.' });
  }
};

export function requireRoles(...allowedRoles: RoleKey[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (req.authUser.roleKey === 'super_admin' || allowedRoles.includes(req.authUser.roleKey)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Forbidden: You do not have permission to access this resource.' });
  };
}

export async function getAuthorizedStudentIdsForParent(userId: number): Promise<number[]> {
  const parentRows = await db.select({ id: parents.id }).from(parents).where(eq(parents.userId, userId));
  if (parentRows.length === 0) return [];
  const parentId = parentRows[0].id;
  const links = await db
    .select({ studentId: parentStudents.studentId })
    .from(parentStudents)
    .where(eq(parentStudents.parentId, parentId));
  return links.map((l) => l.studentId);
}

export async function getStudentForUser(userId: number) {
  const rows = await db.select().from(students).where(eq(students.userId, userId)).limit(1);
  return rows[0] ?? null;
}

export async function getEmployeeForUser(userId: number) {
  const rows = await db.select().from(employees).where(eq(employees.userId, userId)).limit(1);
  return rows[0] ?? null;
}

export async function getTeacherAssignments(userId: number) {
  const emp = await getEmployeeForUser(userId);
  if (!emp) return [];
  return db.select().from(teacherClassAssignments).where(eq(teacherClassAssignments.employeeId, emp.id));
}
