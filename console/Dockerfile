# BankBridge Console — Static build served by nginx
# Multi-stage: node build → nginx serve

# Pin base images to specific versions for supply chain security
FROM node:20.11-alpine3.19 AS builder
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

# Create non-root user for nginx
RUN addgroup -S nginx-app && adduser -S nginx-app -G nginx-app && \
    chown -R nginx-app:nginx-app /var/cache/nginx /var/log/nginx /etc/nginx/conf.d && \
    touch /var/run/nginx.pid && chown nginx-app:nginx-app /var/run/nginx.pid

COPY --from=builder /app/console/dist /usr/share/nginx/html

# SPA routing + security headers
RUN echo 'server { \
  listen 8080; \
  root /usr/share/nginx/html; \
  \
  # Security headers \
  add_header X-Frame-Options "DENY" always; \
  add_header X-Content-Type-Options "nosniff" always; \
  add_header X-XSS-Protection "1; mode=block" always; \
  add_header Referrer-Policy "strict-origin-when-cross-origin" always; \
  add_header Content-Security-Policy "default-src '\''self'\''; script-src '\''self'\''; style-src '\''self'\'' '\''unsafe-inline'\''; img-src '\''self'\'' data:; connect-src '\''self'\'' ws: wss:;" always; \
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always; \
  \
  location / { try_files $uri $uri/ /index.html; } \
  location /api { return 502; } \
  location /mcp { return 502; } \
}' > /etc/nginx/conf.d/default.conf

# Switch to non-root user
USER nginx-app

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
