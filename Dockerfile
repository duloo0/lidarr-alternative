# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY src/server/package*.json ./src/server/
COPY src/client/package*.json ./src/client/

# Install dependencies
RUN npm install

# Copy source code
COPY . .

# Build the application
RUN npm run build

# Production stage
FROM node:20-alpine AS production

WORKDIR /app

# Install system dependencies (FFMPEG for audio format conversion)
RUN apk add --no-cache ffmpeg

# Install production dependencies only
COPY package*.json ./
COPY src/server/package*.json ./src/server/

# We need workspaces, so copy root package.json
# Install prod deps + drizzle-kit for schema push
RUN npm install --omit=dev --workspace=src/server && \
    npm install -w src/server drizzle-kit@0.20.0

# Copy built server
COPY --from=builder /app/src/server/dist ./src/server/dist

# Copy schema and drizzle config for migrations
COPY --from=builder /app/src/server/src/db/schema.ts ./src/server/src/db/schema.ts
COPY --from=builder /app/src/server/drizzle.config.ts ./src/server/drizzle.config.ts

# Copy built client to serve statically
COPY --from=builder /app/src/client/dist ./src/client/dist

# Copy entrypoint script
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# Create directories for data
RUN mkdir -p /app/config /downloads /music

# Set environment variables
ENV NODE_ENV=production
ENV PORT=8686

# Expose port
EXPOSE 8686

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8686/api/system/status || exit 1

# Start the server
CMD ["/app/docker-entrypoint.sh"]
