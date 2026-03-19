import { startBank } from './shared/base-bank.js';
import { createNordicBank, nordicBankConfig } from './banks/nordic-bank/index.js';

const banks = [
  { create: () => createNordicBank(), config: nordicBankConfig },
];

// Dynamically load banks as they become available
const dynamicBanks = [
  { name: 'mediterraneo-bank', module: './banks/mediterraneo-bank/index.js', factory: 'createMediterraneoBank', configKey: 'mediterraneoBankConfig' },
  { name: 'atlantic-finance', module: './banks/atlantic-finance/index.js', factory: 'createAtlanticFinance', configKey: 'atlanticFinanceConfig' },
  { name: 'central-euro-bank', module: './banks/central-euro-bank/index.js', factory: 'createCentralEuroBank', configKey: 'centralEuroBankConfig' },
  { name: 'island-trust', module: './banks/island-trust/index.js', factory: 'createIslandTrust', configKey: 'islandTrustConfig' },
  { name: 'pacific-ledger', module: './banks/pacific-ledger/index.js', factory: 'createPacificLedger', configKey: 'pacificLedgerConfig' },
  { name: 'urban-credit', module: './banks/urban-credit/index.js', factory: 'createUrbanCredit', configKey: 'urbanCreditConfig' },
  { name: 'neobank360', module: './banks/neobank360/index.js', factory: 'createNeoBank360', configKey: 'neoBank360Config' },
  { name: 'regional-savings', module: './banks/regional-savings/index.js', factory: 'createRegionalSavings', configKey: 'regionalSavingsConfig' },
  { name: 'traders-bank', module: './banks/traders-bank/index.js', factory: 'createTradersBank', configKey: 'tradersBankConfig' },
];

async function main() {
  console.log('Starting all BankBridge mock banks...\n');

  // Start NordicBank (always available)
  for (const bank of banks) {
    const app = bank.create();
    startBank(app, bank.config);
  }

  // Try to start each dynamic bank
  for (const bank of dynamicBanks) {
    try {
      const mod = await import(bank.module);
      const factory = mod[bank.factory] as () => import('express').Express;
      const config = mod[bank.configKey] as import('./shared/types.js').BankConfig;
      const app = factory();
      startBank(app, config);
    } catch (err) {
      console.warn(`[SKIP] ${bank.name}: not yet implemented`);
    }
  }

  console.log('\nAll available mock banks started.');
}

main().catch(console.error);
