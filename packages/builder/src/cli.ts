import { DiscoveryAgent } from '@bankbridge/discovery';
import type { BankEndpointInventory } from '@bankbridge/discovery';
import { MCPIntentAgent } from './mcp-intent-agent.js';
import { ConnectorGenerator } from './connector-generator.js';
import { LearningAgent } from './learning-agent.js';

const MOCK_BANKS = [
  { bankName: 'NordicBank', apiManagerUrl: 'http://localhost:3101/openapi.json' },
  { bankName: 'MediterraneoBank', apiManagerUrl: 'http://localhost:3102/openapi.json' },
  { bankName: 'AtlanticFinance', apiManagerUrl: 'http://localhost:3103/openapi.json' },
  { bankName: 'UrbanCredit', apiManagerUrl: 'http://localhost:3107/openapi.json' },
  { bankName: 'TradersBank', apiManagerUrl: 'http://localhost:3110/openapi.json' },
];

const TOOL_INTENTS = [
  'I need an MCP tool that lists accounts for a customer across all banks',
  'I need an MCP tool that gets the balance of a bank account',
  'I need an MCP tool that makes a payment from account A to account B',
  'I need an MCP tool that blocks a card',
  'I need an MCP tool to get customer profile',
];

async function main() {
  console.log('\n=== BankBridge MCP Connector Builder ===\n');

  // Step 1: Discover banks
  console.log('Step 1: Discovering banks...');
  const discoveryAgent = new DiscoveryAgent();
  const inventories: BankEndpointInventory[] = [];

  for (const bank of MOCK_BANKS) {
    try {
      const inv = await discoveryAgent.discover(bank);
      inventories.push(inv);
      console.log(`  [OK] ${bank.bankName}: ${inv.endpointCount} endpoints`);
    } catch (error) {
      console.log(`  [FAIL] ${bank.bankName}: ${(error as Error).message}`);
    }
  }

  // Step 2: Analyze intents and build tool specs
  console.log('\nStep 2: Analyzing intents and building MCP tool specs...');
  const intentAgent = new MCPIntentAgent();
  const generator = new ConnectorGenerator();
  const learningAgent = new LearningAgent();

  for (const intent of TOOL_INTENTS) {
    console.log(`\n--- Intent: "${intent}" ---`);

    const analysis = intentAgent.analyzeIntent(intent);
    console.log(`  Tool name: ${analysis.toolName}`);
    console.log(`  Category: ${analysis.semanticConcept}`);
    console.log(`  Input fields: ${analysis.suggestedInputFields.map(f => f.name).join(', ')}`);

    let toolSpec = intentAgent.buildToolSpec(analysis, inventories);

    // Apply learned patterns
    toolSpec = learningAgent.enhanceToolSpec(toolSpec);

    console.log(`  Supported banks: ${toolSpec.supportedBanks.length}`);
    for (const bank of toolSpec.supportedBanks) {
      console.log(`    - ${bank.bankName}: ${bank.steps.length} step(s), security: ${bank.securityConfig.type}`);
      for (const step of bank.steps) {
        console.log(`      Step ${step.order}: ${step.method} ${step.endpointPath}`);
      }
    }

    // Step 3: Generate connector code
    const connectors = generator.generate(toolSpec);
    console.log(`  Generated ${connectors.length} connector(s)`);

    // Record patterns for learning
    for (const bank of toolSpec.supportedBanks) {
      learningAgent.recordSuccessfulMapping(bank.bankName, toolSpec.name, bank.fieldMappings);
      learningAgent.recordOrchestrationPattern(bank.bankName, toolSpec.name, bank.steps.length, true);
    }
  }

  // Step 4: Show learning stats
  console.log('\n=== Learning Agent Stats ===');
  const stats = learningAgent.getStats();
  console.log(`  Total patterns: ${stats.total}`);
  console.log(`  By type: ${JSON.stringify(stats.byType)}`);
  console.log(`  Avg confidence: ${stats.avgConfidence.toFixed(2)}`);

  console.log('\n=== Summary ===');
  console.log(`  Banks discovered: ${inventories.length}`);
  console.log(`  MCP tools defined: ${TOOL_INTENTS.length}`);
  console.log(`  Patterns learned: ${stats.total}`);
}

main().catch(console.error);
