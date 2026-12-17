import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { ensureSeeded } from './src/db/seed.ts';
import authRoutes from './src/server/routes/auth.ts';
import publicRoutes from './src/server/routes/public.ts';
import adminRoutes from './src/server/routes/admin.ts';
import accountingRoutes from './src/server/routes/accounting.ts';
import rfidRoutes from './src/server/routes/rfid.ts';
import academicsRoutes from './src/server/routes/academics.ts';
import operationsRoutes from './src/server/routes/operations.ts';
import notificationsRoutes from './src/server/routes/notifications.ts';

export async function createApp(options?: { skipVite?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  const allowedOrigins = (process.env['ALLOWED_ORIGINS'] || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type,Authorization,X-Auth-Provider,X-Device-Code,X-Device-Key'
        );
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  // Lazy database seed on first incoming API request (never runs eager DB probes at startup)
  app.use('/api', async (_req, res, next) => {
    try {
      await ensureSeeded();
      next();
    } catch (error) {
      console.error('Database initialization error:', error);
      res.status(500).json({ error: 'Database service is initializing or unavailable.' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/accounting', accountingRoutes);
  app.use('/api/rfid', rfidRoutes);
  app.use('/api/academics', academicsRoutes);
  app.use('/api/operations', operationsRoutes);
  app.use('/api/notifications', notificationsRoutes);

  if (!options?.skipVite) {
    if (process.env['NODE_ENV'] !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

const PORT = Number(process.env['PORT'] || 3000);

if (process.env['VITEST'] !== 'true') {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Royal International School ERP listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Fatal server startup error:', err);
      process.exit(1);
    });
}

