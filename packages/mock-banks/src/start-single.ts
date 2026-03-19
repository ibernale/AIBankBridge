import { startBank } from './shared/base-bank.js';

const bankName = process.env['BANK_NAME'];
if (!bankName) {
  console.error('BANK_NAME environment variable is required');
  process.exit(1);
}

const bankMap: Record<string, { create: () => Promise<import('express').Express>; config: import('./shared/types.js').BankConfig }> = {
  'nordic-bank': {
    create: async () => (await import('./banks/nordic-bank/index.js')).createNordicBank(),
    config: { name: 'NordicBank', port: 3101, latencyMin: 50, latencyMax: 150, failureRate: 0.02, rateLimitPerMinute: 100 },
  },
  'mediterraneo-bank': {
    create: async () => (await import('./banks/mediterraneo-bank/index.js')).createMediterraneoBank(),
    config: { name: 'MediterraneoBank', port: 3102, latencyMin: 80, latencyMax: 200, failureRate: 0.03, rateLimitPerMinute: 80 },
  },
  'atlantic-finance': {
    create: async () => (await import('./banks/atlantic-finance/index.js')).createAtlanticFinance(),
    config: { name: 'AtlanticFinance', port: 3103, latencyMin: 60, latencyMax: 180, failureRate: 0.02, rateLimitPerMinute: 90 },
  },
  'central-euro-bank': {
    create: async () => (await import('./banks/central-euro-bank/index.js')).createCentralEuroBank(),
    config: { name: 'CentralEuroBank', port: 3104, latencyMin: 100, latencyMax: 300, failureRate: 0.04, rateLimitPerMinute: 60 },
  },
  'island-trust': {
    create: async () => (await import('./banks/island-trust/index.js')).createIslandTrust(),
    config: { name: 'IslandTrust', port: 3105, latencyMin: 70, latencyMax: 200, failureRate: 0.02, rateLimitPerMinute: 80 },
  },
  'pacific-ledger': {
    create: async () => (await import('./banks/pacific-ledger/index.js')).createPacificLedger(),
    config: { name: 'PacificLedger', port: 3106, latencyMin: 50, latencyMax: 150, failureRate: 0.02, rateLimitPerMinute: 100 },
  },
  'urban-credit': {
    create: async () => (await import('./banks/urban-credit/index.js')).createUrbanCredit(),
    config: { name: 'UrbanCredit', port: 3107, latencyMin: 150, latencyMax: 300, failureRate: 0.05, rateLimitPerMinute: 50 },
  },
  'neobank360': {
    create: async () => (await import('./banks/neobank360/index.js')).createNeoBank360(),
    config: { name: 'NeoBank360', port: 3108, latencyMin: 30, latencyMax: 100, failureRate: 0.01, rateLimitPerMinute: 120 },
  },
  'regional-savings': {
    create: async () => (await import('./banks/regional-savings/index.js')).createRegionalSavings(),
    config: { name: 'RegionalSavings', port: 3109, latencyMin: 80, latencyMax: 250, failureRate: 0.03, rateLimitPerMinute: 70 },
  },
  'traders-bank': {
    create: async () => (await import('./banks/traders-bank/index.js')).createTradersBank(),
    config: { name: 'TradersBank', port: 3110, latencyMin: 60, latencyMax: 200, failureRate: 0.02, rateLimitPerMinute: 90 },
  },
};

async function main() {
  const bank = bankMap[bankName!];
  if (!bank) {
    console.error(`Unknown bank: ${bankName}. Available: ${Object.keys(bankMap).join(', ')}`);
    process.exit(1);
  }

  const portOverride = process.env['PORT'] ? parseInt(process.env['PORT']) : undefined;
  const config = { ...bank.config, ...(portOverride ? { port: portOverride } : {}) };

  const app = await bank.create();
  startBank(app, config);
}

main().catch((err) => {
  console.error('Failed to start bank:', err);
  process.exit(1);
});
