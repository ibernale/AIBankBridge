# BankBridge Console — Static build served by nginx
# Multi-stage: node build → nginx serve

FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
COPY console/package.json console/tsconfig.json ./console/
# Console needs shared types from packages
COPY packages/builder/package.json ./packages/builder/
COPY packages/security/package.json ./packages/security/
COPY packages/discovery/package.json ./packages/discovery/
COPY packages/graph/package.json ./packages/graph/
COPY packages/monitoring/package.json ./packages/monitoring/
COPY packages/knowledge/package.json ./packages/knowledge/
COPY packages/runtime/package.json ./packages/runtime/
COPY packages/mock-banks/package.json ./packages/mock-banks/

RUN npm ci --ignore-scripts

COPY console/ ./console/
COPY packages/ ./packages/

RUN npm run build --workspace=console

# --- Production image ---
FROM nginx:1.27-alpine

COPY --from=builder /app/console/dist /usr/share/nginx/html

# SPA routing: redirect all non-file requests to index.html
RUN echo 'server { \
  listen 80; \
  root /usr/share/nginx/html; \
  location / { try_files $uri $uri/ /index.html; } \
  location /api { return 502; } \
  location /mcp { return 502; } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
