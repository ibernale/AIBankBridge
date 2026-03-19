import { v4 as uuid } from 'uuid';
import pino from 'pino';
import { detectSecurityType } from '@bankbridge/security';
import type {
  DiscoveryRequest,
  BankEndpointInventory,
  ProgressCallback,
  DiscoveryProgress,
} from './types.js';
import { parseOpenApi3, parseGraphQLSpec, detectSpecFormat } from './spec-parser.js';
import { validateUrlWithDevMode } from './url-validator.js';

const logger = pino({
  name: 'discovery-agent',
  level: process.env['LOG_LEVEL'] ?? 'info',
  transport: process.env['NODE_ENV'] !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

function emitProgress(callback: ProgressCallback | undefined, event: Omit<DiscoveryProgress, 'timestamp'>): void {
  const progress: DiscoveryProgress = { ...event, timestamp: new Date().toISOString() };
  logger.info({ phase: progress.phase, progress: progress.progress }, progress.message);
  callback?.(progress);
}

export class DiscoveryAgent {
  async discover(
    request: DiscoveryRequest,
    onProgress?: ProgressCallback,
  ): Promise<BankEndpointInventory> {
    const bankId = uuid();

    // Phase 1: Fetch the spec
    emitProgress(onProgress, {
      phase: 'fetching_spec',
      message: `Fetching API spec from ${request.apiManagerUrl}`,
      progress: 10,
    });

    const spec = await this.fetchSpec(request.apiManagerUrl);

    // Phase 2: Detect format and parse
    emitProgress(onProgress, {
      phase: 'parsing_spec',
      message: 'Parsing API specification',
      progress: 30,
    });

    const format = detectSpecFormat(spec);
    logger.info({ format }, 'Detected spec format');

    let parsed;
    switch (format) {
      case 'openapi3':
        parsed = parseOpenApi3(spec);
        break;
      case 'graphql':
        parsed = parseGraphQLSpec(spec);
        break;
      default:
        // Try OpenAPI3 as fallback
        parsed = parseOpenApi3(spec);
    }

    // Phase 3: Detect security
    emitProgress(onProgress, {
      phase: 'detecting_security',
      message: `Detected ${parsed.securitySchemes.length} security scheme(s)`,
      progress: 50,
    });

    const primarySecurityType = detectSecurityType(spec);
    logger.info({ primarySecurityType, schemes: parsed.securitySchemes.length }, 'Security detection complete');

    // Phase 4: Categorize endpoints
    emitProgress(onProgress, {
      phase: 'categorizing',
      message: `Categorizing ${parsed.endpoints.length} endpoints`,
      progress: 70,
    });

    const categories = [...new Set(parsed.endpoints.map(e => e.semanticCategory))];
    const categoryCounts = categories.map(c => ({
      category: c,
      count: parsed.endpoints.filter(e => e.semanticCategory === c).length,
    }));
    logger.info({ categories: categoryCounts }, 'Endpoint categorization complete');

    // Build the inventory
    const inventory: BankEndpointInventory = {
      bankId,
      bankName: request.bankName,
      baseUrl: request.apiManagerUrl.replace(/\/openapi\.json$/, ''),
      specFormat: format,
      securitySchemes: parsed.securitySchemes,
      endpoints: parsed.endpoints,
      discoveredAt: new Date().toISOString(),
      endpointCount: parsed.endpoints.length,
      categories,
    };

    emitProgress(onProgress, {
      phase: 'complete',
      message: `Discovery complete: ${inventory.endpointCount} endpoints across ${categories.length} categories`,
      progress: 100,
    });

    return inventory;
  }

  private async fetchSpec(url: string): Promise<Record<string, unknown>> {
    // SSRF protection: validate URL before fetching
    const validatedUrl = validateUrlWithDevMode(url);

    try {
      const response = await fetch(validatedUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(30000), // 30s timeout
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const contentType = response.headers.get('content-type') ?? '';
      const text = await response.text();

      if (contentType.includes('json') || text.trimStart().startsWith('{')) {
        return JSON.parse(text) as Record<string, unknown>;
      }

      // If not JSON, could be YAML or HTML — for now, try JSON parse
      return JSON.parse(text) as Record<string, unknown>;
    } catch (error) {
      logger.error({ url, error }, 'Failed to fetch spec');
      throw new Error(`Failed to fetch API spec from ${url}: ${(error as Error).message}`);
    }
  }
}

export async function discoverBank(
  request: DiscoveryRequest,
  onProgress?: ProgressCallback,
): Promise<BankEndpointInventory> {
  const agent = new DiscoveryAgent();
  return agent.discover(request, onProgress);
}
