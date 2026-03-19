import neo4j, {
  type Driver,
  type Session,
  type ManagedTransaction,
  type QueryResult,
} from 'neo4j-driver';
import pino from 'pino';

const logger = pino({ name: 'neo4j-client' });

export class Neo4jClient {
  private driver: Driver | null = null;

  async connect(
    uri?: string,
    user?: string,
    password?: string,
  ): Promise<void> {
    const resolvedUri = uri ?? process.env['NEO4J_URI'] ?? 'bolt://localhost:7687';
    const resolvedUser = user ?? process.env['NEO4J_USER'] ?? 'neo4j';
    const resolvedPassword = password ?? process.env['NEO4J_PASSWORD'] ?? 'neo4j';

    this.driver = neo4j.driver(
      resolvedUri,
      neo4j.auth.basic(resolvedUser, resolvedPassword),
    );

    // Verify connectivity
    await this.driver.verifyConnectivity();
    logger.info({ uri: resolvedUri }, 'Connected to Neo4j');
  }

  async close(): Promise<void> {
    if (this.driver) {
      await this.driver.close();
      this.driver = null;
      logger.info('Neo4j connection closed');
    }
  }

  async runQuery(
    cypher: string,
    params: Record<string, unknown> = {},
  ): Promise<QueryResult> {
    const session = this.getSession();
    try {
      const result = await session.run(cypher, params);
      return result;
    } finally {
      await session.close();
    }
  }

  async runTransaction<T>(
    fn: (tx: ManagedTransaction) => Promise<T>,
  ): Promise<T> {
    const session = this.getSession();
    try {
      return await session.executeWrite(fn);
    } finally {
      await session.close();
    }
  }

  async setupSchema(): Promise<void> {
    logger.info('Setting up Neo4j schema constraints and indexes');

    const statements = [
      // Unique constraints
      'CREATE CONSTRAINT bank_id_unique IF NOT EXISTS FOR (b:Bank) REQUIRE b.id IS UNIQUE',
      'CREATE CONSTRAINT endpoint_id_unique IF NOT EXISTS FOR (e:Endpoint) REQUIRE e.id IS UNIQUE',
      'CREATE CONSTRAINT field_id_unique IF NOT EXISTS FOR (f:Field) REQUIRE f.id IS UNIQUE',

      // Indexes
      'CREATE INDEX endpoint_semantic_category IF NOT EXISTS FOR (e:Endpoint) ON (e.semanticCategory)',
      'CREATE INDEX endpoint_bank_id IF NOT EXISTS FOR (e:Endpoint) ON (e.bankId)',
    ];

    for (const statement of statements) {
      await this.runQuery(statement);
    }

    logger.info('Schema setup complete');
  }

  private getSession(): Session {
    if (!this.driver) {
      throw new Error('Neo4j client is not connected. Call connect() first.');
    }
    return this.driver.session();
  }
}
