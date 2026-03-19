# BankBridge MCP Runtime — Cloud Run Dockerfile
# Multi-stage build, non-root user, port 8080

# Pin base image to digest for supply chain security (node:20.11-alpine3.19)
FROM node:23.3-alpine3.19@sha256:4ebaf825598cb2f47eb2a52c4a0badf800681b49064e9cae73d3ae7a31a7ee44 AS builder
WORKDIR /app

# Copy workspace root files
COPY package.json package-lock.json tsconfig.json ./

# Copy package.json files for all workspace packages
COPY packages/runtime/package.json packages/runtime/tsconfig.json ./packages/runtime/
COPY packages/builder/package.json ./packages/builder/
COPY packages/security/package.json ./packages/security/
COPY packages/discovery/package.json ./packages/discovery/
COPY packages/graph/package.json ./packages/graph/
COPY packages/monitoring/package.json ./packages/monitoring/

# Install all dependencies
RUN npm ci --ignore-scripts

# Copy source code
COPY packages/ ./packages/

# --- Production image ---
FROM node:23.3-alpine3.19@sha256:4ebaf825598cb2f47eb2a52c4a0badf800681b49064e9cae73d3ae7a31a7ee44

# Create non-root user
RUN addgroup -S bankbridge && adduser -S bankbridge -G bankbridge

WORKDIR /app

# Copy built application
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/package.json ./
COPY --from=builder /app/tsconfig.json ./

# Switch to non-root user
USER bankbridge

# Cloud Run uses PORT env var (default 8080)
ENV PORT=8080
EXPOSE 8080

# Health check
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD wget -qO- http://localhost:8080/health || exit 1

# Start the runtime server
CMD ["node", "--import", "tsx/esm", "packages/runtime/src/server.ts"]
