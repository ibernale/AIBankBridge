# ADR-001: Monorepo with npm Workspaces

## Status
Accepted

## Context
BankBridge consists of multiple tightly coupled packages: security adapters, API discovery, connector builder, runtime engine, knowledge graph integration, and monitoring. These packages share a significant amount of TypeScript types and interfaces -- for example, the `BankEndpoint`, `SecurityConfig`, and `ConnectorDefinition` types are referenced across nearly every package. During early development with separate repositories, keeping shared types in sync required frequent manual coordination, version bumps, and cross-repo pull requests. This slowed iteration and introduced subtle type drift bugs where packages disagreed on interface shapes.

We needed a project structure that would allow atomic cross-package changes, a single CI pipeline, shared TypeScript compilation, and straightforward local development without the overhead of publishing packages to a registry during development.

## Decision
Organize the project as a monorepo using npm workspaces (npm 7+). Each package lives under `packages/` with its own `package.json` and `tsconfig.json`. TypeScript project references link packages at compile time so that type changes propagate immediately. A root `tsconfig.json` defines shared compiler options, and each package extends it.

The workspace layout:
- `packages/security` -- authentication adapters
- `packages/discovery` -- API endpoint discovery agents
- `packages/builder` -- connector code generation
- `packages/runtime` -- execution engine for generated connectors
- `packages/graph` -- Neo4j knowledge graph integration
- `packages/monitoring` -- observability and health checks
- `packages/shared` -- shared types, utilities, and constants

Cross-package imports use the package name (e.g., `@bankbridge/shared`) which npm workspaces resolves to the local filesystem via symlinks in `node_modules`.

## Alternatives Considered

### pnpm Workspaces
pnpm offers faster installs and stricter dependency isolation through content-addressable storage. However, some tooling in the Node ecosystem still has edge cases with pnpm's symlink structure. The team had more experience with npm, and the install performance difference was not a bottleneck for a project of this size.

### Turborepo
Turborepo adds remote build caching and intelligent task scheduling on top of npm or pnpm workspaces. While appealing for larger teams, BankBridge has a small contributor base and build times under 30 seconds. The added configuration complexity and dependency on Vercel's infrastructure was not justified at this stage.

### Nx
Nx provides a full-featured monorepo toolkit with dependency graph visualization, affected-command detection, and plugin-based code generation. It is powerful but opinionated, and introduces a substantial learning curve. The project did not need Nx's advanced orchestration features, and the additional abstraction layer would have made the build pipeline harder to debug.

### Separate Repositories
Each package in its own repository with versioned npm releases. This is the most decoupled approach but introduces significant coordination overhead: shared type changes require publishing a new version of `@bankbridge/shared`, updating every downstream package, and ensuring compatibility. For a project where packages evolve together and share interfaces heavily, this approach was too slow and error-prone.

## Consequences

### Positive
- Atomic commits span multiple packages, so a type change and all its consumers update together
- Single `npm install` at the root sets up the entire project with one lockfile
- TypeScript project references provide fast incremental compilation and immediate cross-package type checking
- Simpler CI configuration: one pipeline builds and tests everything
- New contributors clone one repository and are immediately productive

### Negative
- No built-in remote build caching; all packages rebuild on CI even if unchanged (mitigated by TypeScript incremental compilation)
- npm workspaces hoists dependencies to the root, which can mask missing `dependencies` entries in individual packages
- The repository will grow over time; cloning becomes slower as history accumulates
- If the project scales significantly, migrating to Turborepo or Nx later will require restructuring scripts and CI workflows

## Date
2026-03-18
