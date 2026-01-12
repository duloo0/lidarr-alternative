import { FastifyInstance, FastifyReply } from 'fastify';
import { downloadManager } from './manager.js';
import type { ProgressEvent } from './clients/interface.js';

// Track connected SSE clients
const sseClients: Set<FastifyReply> = new Set();

/**
 * Send an SSE event to all connected clients
 */
function broadcast(event: string, data: unknown): void {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

  for (const client of sseClients) {
    try {
      client.raw.write(message);
    } catch {
      // Client disconnected, remove from set
      sseClients.delete(client);
    }
  }
}

/**
 * Setup SSE event listeners on the download manager
 */
export function setupDownloadSSE(): void {
  downloadManager.on('download:started', (id: number) => {
    broadcast('download:started', { id });
  });

  downloadManager.on('download:progress', (progress: ProgressEvent) => {
    broadcast('download:progress', progress);
  });

  downloadManager.on('download:completed', (id: number) => {
    broadcast('download:completed', { id });
  });

  downloadManager.on('download:failed', (data: { id: number; error: string }) => {
    broadcast('download:failed', data);
  });

  downloadManager.on('download:cancelled', (id: number) => {
    broadcast('download:cancelled', { id });
  });

  downloadManager.on('queue:added', (item: unknown) => {
    broadcast('queue:added', item);
  });

  downloadManager.on('queue:removed', (id: number) => {
    broadcast('queue:removed', { id });
  });
}

/**
 * Register SSE endpoint on Fastify instance
 */
export function registerSSERoute(fastify: FastifyInstance): void {
  fastify.get('/events', async (request, reply) => {
    // Set SSE headers
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('Access-Control-Allow-Origin', '*');

    // Send initial connection event
    reply.raw.write('event: connected\ndata: {}\n\n');

    // Add to clients set
    sseClients.add(reply);

    // Handle client disconnect
    request.raw.on('close', () => {
      sseClients.delete(reply);
    });

    // Keep connection alive with heartbeat
    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(':heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(reply);
      }
    }, 30000);

    // Prevent Fastify from closing the response
    await new Promise(() => {});
  });
}

/**
 * Get number of connected SSE clients
 */
export function getConnectedClients(): number {
  return sseClients.size;
}
