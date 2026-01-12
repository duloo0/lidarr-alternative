import { FastifyInstance } from 'fastify';
import {
  scanDownloadFolder,
  getImportQueue,
  confirmImport,
  rejectImport,
  rematchImport,
  setManualMatch,
} from '../services/import/index.js';
import {
  startWatcher,
  stopWatcher,
  getWatcherStatus,
} from '../services/watcher/index.js';

export async function importRoutes(fastify: FastifyInstance) {
  // Scan download folder for audio files
  fastify.post('/scan', async (request, reply) => {
    try {
      const result = await scanDownloadFolder();
      return {
        success: true,
        processed: result.processed,
        errors: result.errors,
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        error: 'Failed to scan download folder',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // Get import queue
  fastify.get('/queue', async (request, reply) => {
    try {
      const { status } = request.query as { status?: string };
      const items = await getImportQueue(status);
      return { items };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch import queue' });
    }
  });

  // Get single queue item
  fastify.get<{ Params: { id: string } }>('/queue/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const items = await getImportQueue();
      const item = items.find(i => i.id === parseInt(id));

      if (!item) {
        return reply.status(404).send({ error: 'Queue item not found' });
      }

      return item;
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch queue item' });
    }
  });

  // Confirm import (move file to library)
  fastify.post<{ Params: { id: string } }>('/queue/:id/confirm', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await confirmImport(parseInt(id));

      if (!result.success) {
        return reply.status(400).send({ error: result.error });
      }

      return {
        success: true,
        destinationPath: result.destinationPath,
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to confirm import' });
    }
  });

  // Reject/remove from queue
  fastify.delete<{ Params: { id: string } }>('/queue/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      await rejectImport(parseInt(id));
      return { success: true };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to reject import' });
    }
  });

  // Re-run matching
  fastify.post<{ Params: { id: string } }>('/queue/:id/rematch', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await rematchImport(parseInt(id));

      if (!result) {
        return reply.status(404).send({ error: 'Queue item not found' });
      }

      return result;
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to rematch' });
    }
  });

  // Manual match - set specific track for queue item
  fastify.post<{ Params: { id: string }; Body: { trackId: number } }>(
    '/queue/:id/match',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const { trackId } = request.body;

        if (!trackId) {
          return reply.status(400).send({ error: 'trackId is required' });
        }

        const result = await setManualMatch(parseInt(id), trackId);

        if (!result.success) {
          return reply.status(400).send({ error: result.error });
        }

        return { success: true };
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to set manual match' });
      }
    }
  );

  // Start file watcher
  fastify.post('/watcher/start', async (request, reply) => {
    try {
      const result = startWatcher();

      if (!result.success) {
        return reply.status(400).send({ error: result.error });
      }

      return { success: true, status: getWatcherStatus() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to start watcher' });
    }
  });

  // Stop file watcher
  fastify.post('/watcher/stop', async (request, reply) => {
    try {
      const result = await stopWatcher();

      if (!result.success) {
        return reply.status(400).send({ error: result.error });
      }

      return { success: true, status: getWatcherStatus() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to stop watcher' });
    }
  });

  // Get watcher status
  fastify.get('/watcher/status', async () => {
    return getWatcherStatus();
  });
}
