# ADR-005: Fastify HTTP Server Instead of stdio MCP Transport

## Status
Accepted

## Context
The Model Context Protocol (MCP) SDK provides a standard way to expose tools, resources, and prompts to LLM-based clients. Its default transport is stdio, where the MCP server runs as a child process and communicates with the client over standard input/output using JSON-RPC. This works well for single-client desktop integrations like Claude Desktop, where one client spawns and owns the server process.

BankBridge has requirements that go beyond the single-client stdio model:

1. **Web Console**: A browser-based developer console needs to call BankBridge tools (discover endpoints, build connectors, inspect the knowledge graph) over HTTP. stdio transport is not accessible from a browser.

2. **Multi-Client Access**: Multiple clients may need simultaneous access -- the web console, automated test suites, and potentially a Claude Desktop integration all running concurrently. stdio transport binds the server to a single parent process.

3. **Health Checks and Monitoring**: The monitoring package needs HTTP endpoints for health checks, metrics, and status dashboards. A stdio-only server cannot expose these.

4. **Deployment Flexibility**: The server may run as a standalone service in Docker, behind a reverse proxy, or on a remote machine. HTTP is the natural transport for networked services.

## Decision
Use Fastify as the HTTP server framework, exposing a REST API that mirrors the MCP tool registry semantics. The server provides:

- `POST /tools/:toolName` -- invoke a tool (analogous to MCP `tools/call`)
- `GET /tools` -- list available tools with schemas (analogous to MCP `tools/list`)
- `GET /resources` -- list available resources
- `GET /resources/:uri` -- read a resource
- `GET /health` -- health check endpoint
- `GET /metrics` -- monitoring metrics

Each tool registered in the system is accessible both through this HTTP API and (in the future) through a stdio MCP transport adapter. The tool registry is transport-agnostic: tools are defined once and can be served over any transport.

Fastify was chosen over Express for its schema-based validation (tools define their input schemas which Fastify validates automatically), structured logging with pino, and superior request throughput. The plugin architecture allows cleanly separating concerns (tool routes, monitoring routes, CORS, authentication).

The HTTP API uses JSON request/response bodies with the same schema definitions that MCP uses for tool inputs, maintaining compatibility with the MCP specification at the data level even though the transport differs.

## Alternatives Considered

### Pure stdio MCP Transport
Use the MCP SDK's stdio transport exclusively. This provides full MCP protocol compliance and works natively with Claude Desktop and other MCP clients. However, it cannot serve the web console, does not support concurrent clients, cannot expose health check endpoints, and requires the client to manage the server as a child process. A separate HTTP server would still be needed for the web console, resulting in two server processes with duplicated tool registrations.

### MCP Over SSE (Server-Sent Events)
The MCP specification includes an SSE transport option for server-to-client streaming over HTTP. This partially addresses the HTTP accessibility requirement. However, SSE is unidirectional (server to client), and the MCP SSE transport still requires a separate HTTP POST endpoint for client-to-server messages. The resulting architecture is more complex than a straightforward REST API, and SSE adds connection management overhead without clear benefits for BankBridge's request-response interaction pattern.

### Express.js
Express is the most widely used Node.js HTTP framework with the largest ecosystem. However, it lacks built-in schema validation (requiring additional middleware like Joi or Zod), uses less performant regex-based routing, and its middleware model can lead to ordering bugs. Fastify's schema-first approach aligns well with the MCP tool schema definitions, and its plugin system provides better encapsulation.

### tRPC
tRPC provides end-to-end type safety between server and client in TypeScript monorepos. It would give the web console strongly typed API calls without code generation. However, tRPC couples the client and server tightly at the TypeScript level, making it harder to support non-TypeScript clients. It also does not align with MCP's JSON Schema-based tool definitions, and adding tRPC would introduce another abstraction layer between the tool registry and the HTTP transport.

## Consequences

### Positive
- The web console can call any BankBridge tool via standard HTTP requests
- Multiple clients (console, tests, future MCP stdio adapter) can access the server concurrently
- Health checks and metrics are natively available over HTTP
- Fastify's schema validation automatically enforces tool input schemas at the HTTP boundary
- The server deploys naturally as a Docker container or standalone service
- Structured JSON logging via pino simplifies debugging and log aggregation
- The transport-agnostic tool registry can later support stdio MCP transport in parallel for Claude Desktop integration

### Negative
- Not directly compatible with MCP stdio clients (Claude Desktop, Cursor) without an additional adapter layer
- Loses MCP protocol features like tool progress notifications and cancellation that are built into the stdio transport
- HTTP overhead (connection setup, headers, serialization) adds latency compared to stdio's direct pipe communication
- Must implement authentication and CORS for the HTTP API, which stdio avoids by being local-only
- Clients must handle HTTP semantics (status codes, retries, timeouts) rather than the simpler stdio stream model
- Risk of divergence between the HTTP API and MCP specification as MCP evolves

## Date
2026-03-18
