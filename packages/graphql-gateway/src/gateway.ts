/**
 * GraphQL HTTP handler using graphql-yoga.
 * Creates a lightweight GraphQL server that can be mounted on Fastify.
 */
import { createSchema, createYoga } from 'graphql-yoga';
import type { BankOpenApiSpec } from './schema-builder.js';
import type { ToolExecutor, BankInfo } from './resolver-factory.js';
import { buildGraphQLSchema } from './schema-builder.js';
import { buildResolvers } from './resolver-factory.js';

export interface GatewayConfig {
  banks: BankInfo[];
  specs: BankOpenApiSpec[];
  executor: ToolExecutor;
}

/**
 * Create a GraphQL Yoga handler that can be mounted as middleware.
 * Returns a standard fetch-compatible handler.
 */
export function createGraphQLGateway(config: GatewayConfig) {
  const typeDefs = buildGraphQLSchema(config.specs);
  const resolvers = buildResolvers(
    config.banks,
    config.specs.map(s => ({ bankId: s.bankId, spec: s.spec })),
    config.executor,
  );

  const schema = createSchema({ typeDefs, resolvers });

  const yoga = createYoga({
    schema,
    graphqlEndpoint: '/graphql',
    landingPage: true,
    maskedErrors: process.env['NODE_ENV'] === 'production',
  });

  return yoga;
}
