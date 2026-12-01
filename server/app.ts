import type { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import { securityHeaders } from './security.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createVehiclesRouter } from './routes/vehicles.ts';
import { createBookingsRouter } from './routes/bookings.ts';
import { createPaymentsRouter } from './routes/payments.ts';
import { createOperationsRouter } from './routes/operations.ts';

export function createApp(db: DatabaseSync): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'FleetBridge API', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/vehicles', createVehiclesRouter(db));
  app.use('/api/bookings', createBookingsRouter(db));
  app.use('/api/payments', createPaymentsRouter(db));
  app.use('/api', createOperationsRouter(db));

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[FleetBridge API Error]', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  return app;
}
