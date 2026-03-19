import express, { type Express, type Router } from 'express';
import cors from 'cors';
import type pino from 'pino';
import type { BankConfig } from './types.js';
import type { BankDataSet } from './data-generator.js';
import {
  correlationId,
  simulateLatency,
  simulateFailures,
  rateLimit,
  errorHandler,
  createLogger,
} from './middleware.js';

export interface BankSetup {
  config: BankConfig;
  data: BankDataSet;
  openApiSpec: Record<string, unknown>;
  setupRoutes: (router: Router, data: BankDataSet, logger: pino.Logger) => void;
  setupAuth?: (app: Express, logger: pino.Logger) => void;
}

export function createBankApp(setup: BankSetup): Express {
  const app = express();
  const logger = createLogger(setup.config.name);

  app.use(cors());
  app.use(express.json());
  app.use(express.text({ type: 'application/xml' }));
  app.use(correlationId());
  app.use(simulateLatency(setup.config));
  app.use(simulateFailures(setup.config));
  app.use(rateLimit(setup.config));

  // Health check
  app.get('/health', (_req, res) => {
    res.json({ status: 'healthy', bank: setup.config.name, timestamp: new Date().toISOString() });
  });

  // OpenAPI spec
  app.get('/openapi.json', (_req, res) => {
    res.json(setup.openApiSpec);
  });

  // Bank-specific auth setup
  if (setup.setupAuth) {
    setup.setupAuth(app, logger);
  }

  // Bank-specific routes
  const router = express.Router();
  setup.setupRoutes(router, setup.data, logger);
  app.use(router);

  app.use(errorHandler(logger));
  return app;
}

export function startBank(app: Express, config: BankConfig): void {
  const logger = createLogger(config.name);
  app.listen(config.port, () => {
    logger.info(`${config.name} running on port ${config.port}`);
  });
}
