import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { downloadQueue, releases, artists, tracks } from '../db/schema.js';
import { eq, desc, asc } from 'drizzle-orm';
import { downloadManager } from '../services/download/index.js';

export async function queueRoutes(fastify: FastifyInstance) {
  // GET /api/queue - Get download queue
  fastify.get('/', async (request, reply) => {
    const { status } = request.query as { status?: string };

    let query = db.select({
      id: downloadQueue.id,
      source: downloadQueue.source,
      sourceId: downloadQueue.sourceId,
      quality: downloadQueue.quality,
      status: downloadQueue.status,
      progress: downloadQueue.progress,
      totalSize: downloadQueue.totalSize,
      downloadedSize: downloadQueue.downloadedSize,
      outputPath: downloadQueue.outputPath,
      errorMessage: downloadQueue.errorMessage,
      retryCount: downloadQueue.retryCount,
      priority: downloadQueue.priority,
      startedAt: downloadQueue.startedAt,
      completedAt: downloadQueue.completedAt,
      createdAt: downloadQueue.createdAt,
      // Display metadata for items without linked releases
      displayTitle: downloadQueue.displayTitle,
      displayArtist: downloadQueue.displayArtist,
      displayAlbum: downloadQueue.displayAlbum,
      release: {
        id: releases.id,
        title: releases.title,
        releaseType: releases.releaseType,
        coverUrl: releases.coverUrl,
      },
      artist: {
        id: artists.id,
        name: artists.name,
      },
      track: {
        id: tracks.id,
        title: tracks.title,
        trackNumber: tracks.trackNumber,
      },
    })
      .from(downloadQueue)
      .leftJoin(releases, eq(downloadQueue.releaseId, releases.id))
      .leftJoin(artists, eq(releases.artistId, artists.id))
      .leftJoin(tracks, eq(downloadQueue.trackId, tracks.id))
      .orderBy(desc(downloadQueue.priority), asc(downloadQueue.createdAt));

    if (status) {
      query = query.where(eq(downloadQueue.status, status)) as typeof query;
    }

    const queue = await query;
    return queue;
  });

  // GET /api/queue/:id - Get specific queue item
  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const queueId = parseInt(id, 10);

    const [item] = await db.select()
      .from(downloadQueue)
      .where(eq(downloadQueue.id, queueId));

    if (!item) {
      return reply.status(404).send({ error: 'Queue item not found' });
    }

    return item;
  });

  // POST /api/queue/:id/cancel - Cancel an active download
  fastify.post('/:id/cancel', async (request, reply) => {
    const { id } = request.params as { id: string };
    const queueId = parseInt(id, 10);

    const item = await downloadManager.getQueueItem(queueId);
    if (!item) {
      return reply.status(404).send({ error: 'Queue item not found' });
    }

    const success = await downloadManager.cancelDownload(queueId);

    // Reset release status to wanted if it has a releaseId
    if (item.releaseId && (item.status === 'downloading' || item.status === 'queued')) {
      await db.update(releases)
        .set({ status: 'wanted', updatedAt: new Date() })
        .where(eq(releases.id, item.releaseId));
    }

    return { success, message: 'Download cancelled' };
  });

  // DELETE /api/queue/:id - Remove from queue
  fastify.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const queueId = parseInt(id, 10);

    const item = await downloadManager.getQueueItem(queueId);
    if (!item) {
      return reply.status(404).send({ error: 'Queue item not found' });
    }

    // Reset release status to wanted if it was downloading
    if (item.releaseId && (item.status === 'downloading' || item.status === 'queued')) {
      await db.update(releases)
        .set({ status: 'wanted', updatedAt: new Date() })
        .where(eq(releases.id, item.releaseId));
    }

    await downloadManager.removeFromQueue(queueId);

    return { success: true, message: 'Queue item removed' };
  });

  // POST /api/queue/:id/retry - Retry failed download
  fastify.post('/:id/retry', async (request, reply) => {
    const { id } = request.params as { id: string };
    const queueId = parseInt(id, 10);

    const item = await downloadManager.getQueueItem(queueId);
    if (!item) {
      return reply.status(404).send({ error: 'Queue item not found' });
    }

    if (item.status !== 'failed') {
      return reply.status(400).send({ error: 'Can only retry failed downloads' });
    }

    const success = await downloadManager.retryDownload(queueId);

    return { success };
  });

  // POST /api/queue/clear - Clear completed/failed items
  fastify.post('/clear', async (request, reply) => {
    const count = await downloadManager.clearCompleted();
    return { success: true, removed: count };
  });

  // GET /api/queue/stats - Get queue statistics
  fastify.get('/stats', async (request, reply) => {
    const stats = await downloadManager.getStats();
    return stats;
  });
}
