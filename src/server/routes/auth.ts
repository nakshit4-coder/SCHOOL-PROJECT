import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { parents, passwordResets, roles, schools, users } from '../../db/schema.ts';
import { DEFAULT_ROLE_PERMISSIONS, requireAuth, type AuthenticatedRequest } from '../rbac.ts';
import { getPublicSupabaseConfig } from '../../lib/supabase-admin.ts';
import {
  hashPassword,
  rateLimit,
  signSessionToken,
  verifyPassword,
  writeAuditLog,
} from '../security.ts';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

router.post('/login', rateLimit(25, 60_000), async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password (min 6 chars) are required.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = userRows[0];

    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ error: 'Your account is deactivated. Please contact the school administrator.' });
      return;
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

    const roleRows = await db.select().from(roles).where(eq(roles.key, user.roleKey)).limit(1);
    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      roleKey: user.roleKey,
    });

    await writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.roleKey,
      action: 'USER_LOGIN',
      entityType: 'user',
      entityId: user.id,
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        roleKey: user.roleKey,
        mfaEnabled: user.mfaEnabled,
        permissions: roleRows[0]?.permissionsJson ?? [],
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

router.post('/google', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  await writeAuditLog({
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.roleKey,
    action: 'USER_GOOGLE_LOGIN',
    entityType: 'user',
    entityId: user.id,
  });
  res.json({ user });
});

router.get('/providers', (_req, res) => {
  res.json({
    firebase: true,
    supabase: getPublicSupabaseConfig(),
  });
});

router.post('/supabase', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  await writeAuditLog({
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.roleKey,
    action: 'USER_SUPABASE_LOGIN',
    entityType: 'user',
    entityId: user.id,
  });
  res.json({ user });
});

const registerParentSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(7).max(24),
  password: z.string().min(8).max(100),
  address: z.string().max(300).optional(),
});

router.post('/register-parent', rateLimit(15, 60_000), async (req, res) => {
  try {
    const parsed = registerParentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid name, email, phone, and password (min 8 chars).' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const schoolRow = (await db.select().from(schools).limit(1))[0];
    const schoolId = schoolRow?.id ?? 1;

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          schoolId,
          email,
          passwordHash: hashPassword(parsed.data.password),
          fullName: parsed.data.fullName.trim(),
          phone: parsed.data.phone.trim(),
          roleKey: 'parent',
          isActive: true,
        })
        .returning();

      const existingParent = await tx
        .select()
        .from(parents)
        .where(eq(parents.email, email))
        .limit(1);

      if (existingParent[0] && !existingParent[0].userId) {
        await tx
          .update(parents)
          .set({
            userId: user.id,
            fullName: parsed.data.fullName.trim(),
            phone: parsed.data.phone.trim(),
            ...(parsed.data.address ? { address: parsed.data.address } : {}),
          })
          .where(eq(parents.id, existingParent[0].id));
      } else if (!existingParent[0]) {
        await tx.insert(parents).values({
          schoolId,
          userId: user.id,
          fullName: parsed.data.fullName.trim(),
          email,
          phone: parsed.data.phone.trim(),
          address: parsed.data.address ?? '',
        });
      }

      return user;
    });

    const roleRows = await db.select().from(roles).where(eq(roles.key, 'parent')).limit(1);
    const parentPerms = roleRows[0]?.permissionsJson ?? DEFAULT_ROLE_PERMISSIONS.parent;

    const token = signSessionToken({
      userId: created.id,
      email: created.email,
      roleKey: created.roleKey,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        phone: created.phone,
        roleKey: created.roleKey,
        mfaEnabled: false,
        permissions: parentPerms,
      },
    });
  } catch (error) {
    console.error('Parent registration error:', error);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  const userRows = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
  const schoolRow = (await db.select().from(schools).limit(1))[0];
  res.json({
    user: {
      ...req.authUser,
      phone: userRows[0]?.phone ?? '',
    },
    school: schoolRow
      ? {
          id: schoolRow.id,
          name: schoolRow.name,
          tagline: schoolRow.tagline,
          demoMode: schoolRow.demoMode,
          upiId: schoolRow.upiId,
          upiPaymentLink: schoolRow.upiPaymentLink,
          hasUpiQr: Boolean(schoolRow.upiQrImagePath),
        }
      : null,
  });
});

router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(8).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }

    const rows = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
    const user = rows[0];
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (user.passwordHash && !verifyPassword(parsed.data.currentPassword || '', user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword) })
      .where(eq(users.id, user.id));

    await writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.roleKey,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
    });

    res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Could not update password.' });
  }
});

router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().max(30).optional(),
      mfaEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile details.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName.trim(),
        phone: parsed.data.phone?.trim() ?? '',
        ...(parsed.data.mfaEnabled !== undefined ? { mfaEnabled: parsed.data.mfaEnabled } : {}),
      })
      .where(eq(users.id, req.authUser!.id))
      .returning();

    res.json({
      user: {
        ...req.authUser,
        fullName: updated.fullName,
        phone: updated.phone,
        mfaEnabled: updated.mfaEnabled,
      },
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

router.post('/password-reset/request', rateLimit(10, 60_000), async (req, res) => {
  try {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email is required.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (userRows[0]) {
      const rawToken = crypto.randomBytes(20).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      await db.insert(passwordResets).values({
        userId: userRows[0].id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });

      const schoolRow = (await db.select().from(schools).limit(1))[0];
      // Only return preview reset token in demo mode when SMTP is not configured
      if (schoolRow?.demoMode && !process.env['SMTP_HOST']) {
        res.json({
          message: 'Password reset token generated (Demo Mode preview — configure SMTP for email delivery).',
          demoResetToken: rawToken,
        });
        return;
      }
    }

    res.json({
      message: 'If an account matches this email, password reset instructions have been processed.',
    });
  } catch (error) {
    console.error('Password reset request error:', error);
    res.status(500).json({ error: 'Could not process password reset request.' });
  }
});

router.post('/password-reset/confirm', rateLimit(10, 60_000), async (req, res) => {
  try {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid token and password (min 8 chars) are required.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(parsed.data.token.trim()).digest('hex');
    const resetRows = await db
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.tokenHash, tokenHash))
      .limit(1);
    const resetRow = resetRows[0];

    if (!resetRow || resetRow.usedAt || resetRow.expiresAt < new Date()) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: hashPassword(parsed.data.newPassword) })
        .where(eq(users.id, resetRow.userId));
      await tx
        .update(passwordResets)
        .set({ usedAt: new Date() })
        .where(eq(passwordResets.id, resetRow.id));
    });

    res.json({ message: 'Password reset complete. You may now sign in.' });
  } catch (error) {
    console.error('Password reset confirm error:', error);
    res.status(500).json({ error: 'Could not reset password.' });
  }
});

router.get('/demo-accounts', async (_req, res) => {
  const schoolRow = (await db.select().from(schools).limit(1))[0];
  if (!schoolRow?.demoMode || process.env['ENABLE_DEV_DEMO_SEED'] === 'false') {
    res.json({ demoMode: false, accounts: [] });
    return;
  }

  res.json({
    demoMode: true,
    accounts: [
      { roleKey: 'super_admin', label: 'Super Administrator', email: 'superadmin@royalschool.demo' },
      { roleKey: 'school_admin', label: 'School Administrator', email: 'admin@royalschool.demo' },
      { roleKey: 'principal', label: 'Principal', email: 'principal@royalschool.demo' },
      { roleKey: 'accountant', label: 'Accountant', email: 'accountant@royalschool.demo' },
      { roleKey: 'teacher', label: 'Teacher', email: 'teacher@royalschool.demo' },
      { roleKey: 'parent', label: 'Parent (2 Linked Children)', email: 'parent@royalschool.demo' },
      { roleKey: 'student', label: 'Student', email: 'student@royalschool.demo' },
      { roleKey: 'employee', label: 'Employee / HR Staff', email: 'employee@royalschool.demo' },
    ],
  });
});

export default router;
