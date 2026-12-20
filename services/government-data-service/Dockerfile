# Multi-stage build for Government Data Service
FROM node:24-alpine AS base

# Install dependencies only when needed
FROM base AS deps
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci --omit=dev && npm cache clean --force

# Build stage
FROM base AS builder
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install all dependencies (including dev dependencies)
RUN npm ci

# Copy source code
COPY . .

# Build the application
RUN npm run build

# Production stage
FROM base AS production
WORKDIR /app

# Create non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 govdata

# Copy built application
COPY --from=builder --chown=govdata:nodejs /app/dist ./dist
COPY --from=deps --chown=govdata:nodejs /app/node_modules ./node_modules
COPY --chown=govdata:nodejs package.json ./

# Create logs directory
RUN mkdir -p logs && chown govdata:nodejs logs

# Switch to non-root user
USER govdata

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://'+require('os').hostname()+':'+process.env.PORT+'/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

# Start the application
CMD ["node", "dist/index.js"]