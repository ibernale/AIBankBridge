import pino from 'pino';
import { query } from './db.js';

const logger = pino({ name: 'marketplace', level: process.env['LOG_LEVEL'] ?? 'info' });

export interface MarketplaceConnector {
  id: string;
  name: string;
  description: string;
  category: string;
  authorTenantId: string | null;
  version: string;
  specData: Record<string, unknown>;
  readme: string;
  bankCoverage: string[];
  isPublic: boolean;
  downloads: number;
  ratingAvg: number;
  ratingCount: number;
  tags: string[];
  createdAt: string;
}

export interface MarketplaceFilters {
  category?: string;
  search?: string;
  sortBy?: 'rating' | 'downloads' | 'newest';
  limit?: number;
  offset?: number;
}

/**
 * List marketplace connectors with optional filters.
 */
export async function listMarketplaceConnectors(filters: MarketplaceFilters = {}): Promise<{ connectors: MarketplaceConnector[]; total: number }> {
  const conditions = ['is_public = true'];
  const params: unknown[] = [];
  let idx = 1;

  if (filters.category) {
    conditions.push(`category = $${idx++}`);
    params.push(filters.category);
  }

  if (filters.search) {
    conditions.push(`(name ILIKE $${idx} OR description ILIKE $${idx} OR $${idx}::text = ANY(tags))`);
    params.push(`%${filters.search}%`);
    idx++;
  }

  const orderBy = filters.sortBy === 'downloads' ? 'downloads DESC'
    : filters.sortBy === 'newest' ? 'created_at DESC'
    : 'rating_avg DESC, downloads DESC';

  const limit = filters.limit ?? 20;
  const offset = filters.offset ?? 0;

  const countResult = await query(`SELECT COUNT(*)::int as total FROM marketplace_connectors WHERE ${conditions.join(' AND ')}`, params);
  const total = (countResult.rows[0] as { total: number })?.total ?? 0;

  const result = await query(
    `SELECT id, name, description, category, author_tenant_id, version, spec_data, readme, bank_coverage, is_public, downloads, rating_avg, rating_count, tags, created_at
     FROM marketplace_connectors WHERE ${conditions.join(' AND ')}
     ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
    params,
  );

  const connectors = result.rows.map(mapRow);
  return { connectors, total };
}

/**
 * Get a single marketplace connector by ID, including its ratings.
 */
export async function getMarketplaceConnector(connectorId: string): Promise<MarketplaceConnector | null> {
  const result = await query(
    `SELECT id, name, description, category, author_tenant_id, version, spec_data, readme, bank_coverage, is_public, downloads, rating_avg, rating_count, tags, created_at
     FROM marketplace_connectors WHERE id = $1`,
    [connectorId],
  );
  if (result.rows.length === 0) return null;
  return mapRow(result.rows[0]!);
}

/**
 * Publish a connector to the marketplace.
 */
export async function publishConnector(tenantId: string, data: {
  name: string;
  description: string;
  category: string;
  specData: Record<string, unknown>;
  readme?: string;
  bankCoverage?: string[];
  tags?: string[];
}): Promise<MarketplaceConnector> {
  const result = await query(
    `INSERT INTO marketplace_connectors (name, description, category, author_tenant_id, spec_data, readme, bank_coverage, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [data.name, data.description, data.category, tenantId,
     JSON.stringify(data.specData), data.readme ?? '', data.bankCoverage ?? [], data.tags ?? []],
  );
  logger.info({ tenantId, name: data.name }, 'Connector published to marketplace');
  return mapRow(result.rows[0]!);
}

/**
 * Install a marketplace connector into a tenant's registry.
 */
export async function installConnector(tenantId: string, connectorId: string): Promise<void> {
  // Get connector
  const connector = await getMarketplaceConnector(connectorId);
  if (!connector) throw new Error('Connector not found');

  // Record installation
  await query(
    `INSERT INTO marketplace_installations (connector_id, tenant_id, installed_version)
     VALUES ($1, $2, $3) ON CONFLICT (connector_id, tenant_id) DO UPDATE SET installed_version = $3, installed_at = NOW()`,
    [connectorId, tenantId, connector.version],
  );

  // Increment download count
  await query('UPDATE marketplace_connectors SET downloads = downloads + 1 WHERE id = $1', [connectorId]);

  logger.info({ tenantId, connectorId, name: connector.name }, 'Connector installed from marketplace');
}

/**
 * Rate a marketplace connector.
 */
export async function rateConnector(tenantId: string, connectorId: string, score: number, review: string = ''): Promise<void> {
  if (score < 1 || score > 5) throw new Error('Score must be between 1 and 5');

  await query(
    `INSERT INTO marketplace_ratings (connector_id, tenant_id, score, review)
     VALUES ($1, $2, $3, $4) ON CONFLICT (connector_id, tenant_id) DO UPDATE SET score = $3, review = $4`,
    [connectorId, tenantId, score, review],
  );

  // Update aggregate rating
  const agg = await query(
    `SELECT AVG(score)::numeric(3,2) as avg, COUNT(*)::int as count FROM marketplace_ratings WHERE connector_id = $1`,
    [connectorId],
  );
  const row = agg.rows[0] as { avg: number; count: number };
  await query('UPDATE marketplace_connectors SET rating_avg = $1, rating_count = $2 WHERE id = $3', [row.avg, row.count, connectorId]);

  logger.info({ tenantId, connectorId, score }, 'Connector rated');
}

function mapRow(row: Record<string, unknown>): MarketplaceConnector {
  return {
    id: row['id'] as string,
    name: row['name'] as string,
    description: row['description'] as string,
    category: row['category'] as string,
    authorTenantId: row['author_tenant_id'] as string | null,
    version: row['version'] as string,
    specData: row['spec_data'] as Record<string, unknown>,
    readme: row['readme'] as string,
    bankCoverage: row['bank_coverage'] as string[],
    isPublic: row['is_public'] as boolean,
    downloads: row['downloads'] as number,
    ratingAvg: parseFloat(String(row['rating_avg'] ?? 0)),
    ratingCount: row['rating_count'] as number,
    tags: row['tags'] as string[],
    createdAt: row['created_at'] as string,
  };
}
