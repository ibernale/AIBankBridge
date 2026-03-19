# ADR-002: Neo4j for Endpoint Knowledge Graph

## Status
Accepted

## Context
BankBridge must map equivalent endpoints across heterogeneous banking APIs. For example, Chase's `/accounts/{id}/balance` and Wells Fargo's `/v2/customers/{cid}/accounts/{aid}/summary` serve the same semantic purpose -- retrieving an account balance -- but differ in URL structure, authentication, request format, and response schema. The system needs to understand that these endpoints are semantically equivalent, share parameter mappings, and belong to related capability groups (e.g., "account management", "transaction history", "payment initiation").

These relationships are inherently graph-shaped: endpoints connect to capabilities, capabilities group into domains, parameters map across endpoints, and security schemes attach to API providers. Queries like "find all endpoints across all banks that can retrieve transaction history, along with their required authentication and parameter mappings" involve multiple hops through typed relationships -- a pattern that relational databases handle awkwardly with joins and recursive CTEs, but that graph databases express naturally.

Beyond querying, the knowledge graph serves as the foundation for the discovery agents and the connector builder. Agents populate it as they analyze API documentation, and the builder reads it to generate connectors that normalize across banks.

## Decision
Use Neo4j Community Edition as the knowledge graph store, accessed via the official Neo4j JavaScript driver with Cypher queries. The graph schema includes:

- **Nodes**: `Endpoint`, `Capability`, `Domain`, `Bank`, `Parameter`, `SecurityScheme`, `ResponseField`
- **Relationships**: `PROVIDES` (Bank -> Endpoint), `IMPLEMENTS` (Endpoint -> Capability), `BELONGS_TO` (Capability -> Domain), `EQUIVALENT_TO` (Endpoint <-> Endpoint), `MAPS_TO` (Parameter <-> Parameter), `REQUIRES` (Endpoint -> SecurityScheme)

Cypher queries handle traversals such as finding all equivalent endpoints for a given capability, or discovering the full parameter mapping chain between two bank-specific endpoints. Neo4j Browser and Bloom provide visual exploration for debugging and development.

The `packages/graph` module encapsulates all Neo4j interactions behind a repository interface, so the rest of the system does not depend directly on Neo4j driver APIs.

## Alternatives Considered

### PostgreSQL with JSONB and Recursive CTEs
Store endpoints as rows with JSONB metadata columns, and relationships in junction tables. Use recursive CTEs for graph traversals. This avoids adding a new infrastructure dependency since many projects already run PostgreSQL. However, multi-hop traversals become complex and slow as the graph grows. Writing and maintaining recursive CTEs for variable-depth relationship queries is error-prone, and the query optimizer does not handle graph patterns as efficiently as a purpose-built graph engine.

### In-Memory Graph (e.g., graphology or ngraph)
Keep the entire knowledge graph in a JavaScript graph library within the Node.js process. This eliminates infrastructure dependencies entirely and provides very fast lookups for small graphs. However, it does not persist across restarts without serialization, cannot handle concurrent access from multiple processes, and lacks a query language -- all traversals must be written as imperative code. As the number of bank endpoints grows, memory consumption becomes a concern.

### Amazon Neptune
A managed graph database service supporting both Gremlin and SPARQL. Removes operational burden and provides high availability. However, it locks the project into AWS, has significant cost implications for development and testing, introduces network latency for local development, and requires internet connectivity. Neptune's Gremlin support also differs from standard TinkerPop in subtle ways that complicate portability.

## Consequences

### Positive
- Cypher provides an expressive, readable query language purpose-built for graph patterns
- Multi-hop traversals (e.g., "find all endpoints equivalent to X, then their parameter mappings, then their security requirements") are concise and performant
- Neo4j Browser enables visual debugging of the knowledge graph during development
- The graph model naturally represents the semantic relationships between banking APIs
- Community Edition is free and sufficient for the project's current scale
- The repository abstraction in `packages/graph` allows swapping the storage backend if needed

### Negative
- Additional infrastructure dependency: contributors and CI must run a Neo4j instance (mitigated by Docker Compose configuration)
- Neo4j Community Edition lacks clustering, role-based access control, and some enterprise features
- The team must learn Cypher and Neo4j operational patterns
- Schema migrations for graph databases are less standardized than for relational databases
- Integration tests require a running Neo4j instance, adding setup complexity compared to an in-memory alternative

## Date
2026-03-18
