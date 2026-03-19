FROM node:20.11-alpine@sha256:bf77dc26e48ea95fca9d1aceb5acfa69d2e546b765ec2abfb502975f1a2bf7dc AS base

# Security: run as non-root user
RUN addgroup -S bankbridge && adduser -S bankbridge -G bankbridge

WORKDIR /app

# Copy root package files
COPY package.json tsconfig.json ./
COPY packages/mock-banks/package.json packages/mock-banks/tsconfig.json ./packages/mock-banks/

# Install dependencies
RUN npm install --workspace=packages/mock-banks --omit=dev && \
    npm cache clean --force

# Copy source
COPY packages/mock-banks/src ./packages/mock-banks/src

WORKDIR /app/packages/mock-banks

# Security: switch to non-root user
USER bankbridge

# Health check
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:${PORT:-3101}/health || exit 1

# Start the specific bank based on BANK_NAME env var
CMD ["npx", "tsx", "src/start-single.ts"]
