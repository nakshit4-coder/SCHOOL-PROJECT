import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { notifications } from '../../db/schema.ts';
import { requireAuth, type AuthenticatedRequest } from '../rbac.ts';

const router = Router();

router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, req.authUser!.id))
    .orderBy(desc(notifications.createdAt))
    .limit(40);
  const unreadCount = rows.filter((r) => !r.isRead).length;
  res.json({ notifications: rows, unreadCount });
});

router.patch('/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params['id']);
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)));
  res.json({ ok: true });
});

router.post('/read-all', requireAuth, async (req: AuthenticatedRequest, res) => {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(eq(notifications.userId, req.authUser!.id));
  res.json({ ok: true });
});

export default router;
