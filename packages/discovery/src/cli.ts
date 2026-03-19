import { DiscoveryAgent } from './discovery-agent.js';
import type { DiscoveryProgress } from './types.js';

const MOCK_BANKS = [
  { bankName: 'NordicBank', apiManagerUrl: 'http://localhost:3101/openapi.json' },
  { bankName: 'MediterraneoBank', apiManagerUrl: 'http://localhost:3102/openapi.json' },
  { bankName: 'AtlanticFinance', apiManagerUrl: 'http://localhost:3103/openapi.json' },
  { bankName: 'CentralEuroBank', apiManagerUrl: 'http://localhost:3104/openapi.json' },
  { bankName: 'IslandTrust', apiManagerUrl: 'http://localhost:3105/openapi.json' },
  { bankName: 'PacificLedger', apiManagerUrl: 'http://localhost:3106/openapi.json' },
  { bankName: 'UrbanCredit', apiManagerUrl: 'http://localhost:3107/openapi.json' },
  { bankName: 'NeoBank360', apiManagerUrl: 'http://localhost:3108/openapi.json' },
  { bankName: 'RegionalSavings', apiManagerUrl: 'http://localhost:3109/openapi.json' },
  { bankName: 'TradersBank', apiManagerUrl: 'http://localhost:3110/openapi.json' },
];

function onProgress(event: DiscoveryProgress): void {
  const icon = event.phase === 'complete' ? '[DONE]' :
    event.phase === 'error' ? '[FAIL]' : `[${event.progress}%]`;
  console.log(`  ${icon} ${event.message}`);
}

async function main() {
  const bankArg = process.argv[2];
  const banks = bankArg
    ? MOCK_BANKS.filter(b => b.bankName.toLowerCase().includes(bankArg.toLowerCase()))
    : MOCK_BANKS;

  if (banks.length === 0) {
    console.error(`No bank matching "${bankArg}". Available: ${MOCK_BANKS.map(b => b.bankName).join(', ')}`);
    process.exit(1);
  }

  const agent = new DiscoveryAgent();

  console.log(`\n=== BankBridge Discovery Agent ===\n`);
  console.log(`Discovering ${banks.length} bank(s)...\n`);

  const results = [];

  for (const bank of banks) {
    console.log(`--- ${bank.bankName} ---`);
    try {
      const inventory = await agent.discover(bank, onProgress);
      results.push(inventory);

      console.log(`  Endpoints: ${inventory.endpointCount}`);
      console.log(`  Categories: ${inventory.categories.join(', ')}`);
      console.log(`  Security: ${inventory.securitySchemes.map(s => s.type).join(', ') || 'none detected'}`);
      console.log(`  Format: ${inventory.specFormat}`);
      console.log('');
    } catch (error) {
      console.error(`  ERROR: ${(error as Error).message}\n`);
    }
  }

  // Summary
  console.log(`=== Discovery Summary ===`);
  console.log(`Banks discovered: ${results.length}/${banks.length}`);
  console.log(`Total endpoints: ${results.reduce((sum, r) => sum + r.endpointCount, 0)}`);

  const allCategories = [...new Set(results.flatMap(r => r.categories))];
  console.log(`Categories found: ${allCategories.join(', ')}`);

  console.log('\nEndpoints by bank:');
  for (const r of results) {
    const byCategory = r.categories.map(c => {
      const count = r.endpoints.filter(e => e.semanticCategory === c).length;
      return `${c}:${count}`;
    });
    console.log(`  ${r.bankName}: ${r.endpointCount} (${byCategory.join(', ')})`);
  }
}

main().catch(console.error);
