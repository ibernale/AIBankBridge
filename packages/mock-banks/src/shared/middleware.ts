import type { Request, Response, NextFunction, RequestHandler } from 'express';
import pino from 'pino';
import { v4 as uuid } from 'uuid';
import type { BankConfig } from './types.js';

export function createLogger(bankName: string): pino.Logger {
  return pino({
    name: bankName,
    level: process.env['LOG_LEVEL'] ?? 'info',
    transport: process.env['NODE_ENV'] !== 'production'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  });
}

export function correlationId(): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const id = (req.headers['x-correlation-id'] as string) ?? uuid();
    req.headers['x-correlation-id'] = id;
    next();
  };
}

export function simulateLatency(config: BankConfig): RequestHandler {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    const delay = Math.random() * (config.latencyMax - config.latencyMin) + config.latencyMin;
    setTimeout(() => next(), delay);
  };
}

export function simulateFailures(config: BankConfig): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (Math.random() < config.failureRate) {
      res.status(500).json({ error: 'Internal server error', message: 'Simulated failure' });
      return;
    }
    next();
  };
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(config: BankConfig): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    let entry = rateLimitStore.get(key);

    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + 60000 };
      rateLimitStore.set(key, entry);
    }

    entry.count++;
    res.setHeader('X-RateLimit-Limit', config.rateLimitPerMinute.toString());
    res.setHeader('X-RateLimit-Remaining', Math.max(0, config.rateLimitPerMinute - entry.count).toString());

    if (entry.count > config.rateLimitPerMinute) {
      res.status(429).json({
        error: 'Too Many Requests',
        retryAfter: Math.ceil((entry.resetAt - now) / 1000),
      });
      return;
    }
    next();
  };
}

export function errorHandler(logger: pino.Logger) {
  return (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
    logger.error({ err }, 'Unhandled error');
    res.status(500).json({ error: 'Internal Server Error', message: err.message });
  };
}
