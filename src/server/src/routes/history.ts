import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { history, artists, releases, tracks } from '../db/schema.js';
import { eq, desc, and, gte, lte, sql } from 'drizzle-orm';

const historyQuerySchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('50'),
  eventType: z.string().optional(),
  artistId: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export async function historyRoutes(fastify: FastifyInstance) {
  // GET /api/history - Get history events with pagination and filters
  fastify.get('/', async (request, reply) => {
    const query = historyQuerySchema.parse(request.query);
    const page = parseInt(query.page, 10);
    const limit = parseInt(query.limit, 10);
    const offset = (page - 1) * limit;

    // Build where conditions
    const conditions: any[] = [];

    if (query.eventType) {
      conditions.push(eq(history.eventType, query.eventType));
    }

    if (query.artistId) {
      conditions.push(eq(history.artistId, parseInt(query.artistId, 10)));
    }

    if (query.startDate) {
      conditions.push(gte(history.createdAt, new Date(query.startDate)));
    }

    if (query.endDate) {
      conditions.push(lte(history.createdAt, new Date(query.endDate)));
    }

    // Get total count
    const [countResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(history)
      .where(conditions.length > 0 ? and(...conditions) : undefined);

    const total = Number(countResult?.count || 0);

    // Get history events with related data
    const events = await db
      .select({
        id: history.id,
        eventType: history.eventType,
        sourceTitle: history.sourceTitle,
        quality: history.quality,
        data: history.data,
        createdAt: history.createdAt,
        artistId: history.artistId,
        artistName: artists.name,
        releaseId: history.releaseId,
        releaseTitle: releases.title,
        trackId: history.trackId,
        trackTitle: tracks.title,
      })
      .from(history)
      .leftJoin(artists, eq(history.artistId, artists.id))
      .leftJoin(releases, eq(history.releaseId, releases.id))
      .leftJoin(tracks, eq(history.trackId, tracks.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(history.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: events,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  });

  // GET /api/history/event-types - Get list of event types
  fastify.get('/event-types', async (request, reply) => {
    return [
      { id: 'grabbed', label: 'Grabbed', description: 'Download started' },
      { id: 'imported', label: 'Imported', description: 'File imported to library' },
      { id: 'deleted', label: 'Deleted', description: 'File or item deleted' },
      { id: 'upgraded', label: 'Upgraded', description: 'Better quality version found' },
      { id: 'renamed', label: 'Renamed', description: 'File renamed' },
      { id: 'ignored', label: 'Ignored', description: 'Release ignored' },
      { id: 'artist_added', label: 'Artist Added', description: 'New artist added' },
      { id: 'artist_deleted', label: 'Artist Deleted', description: 'Artist removed' },
    ];
  });

  // GET /api/history/:id - Get single history event
  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const eventId = parseInt(id, 10);

    const [event] = await db
      .select({
        id: history.id,
        eventType: history.eventType,
        sourceTitle: history.sourceTitle,
        quality: history.quality,
        data: history.data,
        createdAt: history.createdAt,
        artistId: history.artistId,
        artistName: artists.name,
        releaseId: history.releaseId,
        releaseTitle: releases.title,
        trackId: history.trackId,
        trackTitle: tracks.title,
      })
      .from(history)
      .leftJoin(artists, eq(history.artistId, artists.id))
      .leftJoin(releases, eq(history.releaseId, releases.id))
      .leftJoin(tracks, eq(history.trackId, tracks.id))
      .where(eq(history.id, eventId))
      .limit(1);

    if (!event) {
      return reply.status(404).send({ error: 'Event not found' });
    }

    return event;
  });

  // DELETE /api/history - Clear history (optionally by event type)
  fastify.delete('/', async (request, reply) => {
    const query = z.object({
      eventType: z.string().optional(),
      olderThan: z.string().optional(), // ISO date string
    }).parse(request.query);

    const conditions: any[] = [];

    if (query.eventType) {
      conditions.push(eq(history.eventType, query.eventType));
    }

    if (query.olderThan) {
      conditions.push(lte(history.createdAt, new Date(query.olderThan)));
    }

    const deleted = await db
      .delete(history)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .returning();

    return {
      success: true,
      deletedCount: deleted.length,
    };
  });

  // GET /api/history/stats - Get history statistics
  fastify.get('/stats', async (request, reply) => {
    // Get counts by event type
    const eventCounts = await db
      .select({
        eventType: history.eventType,
        count: sql<number>`count(*)`,
      })
      .from(history)
      .groupBy(history.eventType);

    // Get recent activity (last 24 hours)
    const oneDayAgo = new Date();
    oneDayAgo.setDate(oneDayAgo.getDate() - 1);

    const [recentCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(history)
      .where(gte(history.createdAt, oneDayAgo));

    return {
      eventCounts: eventCounts.reduce((acc, item) => {
        acc[item.eventType] = Number(item.count);
        return acc;
      }, {} as Record<string, number>),
      last24Hours: Number(recentCount?.count || 0),
    };
  });
}

// Helper function to log history events (can be imported by other services)
export async function logHistoryEvent(
  eventType: string,
  options: {
    artistId?: number;
    releaseId?: number;
    trackId?: number;
    sourceTitle?: string;
    quality?: string;
    data?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await db.insert(history).values({
      eventType,
      artistId: options.artistId,
      releaseId: options.releaseId,
      trackId: options.trackId,
      sourceTitle: options.sourceTitle,
      quality: options.quality,
      data: options.data,
    });
  } catch (error) {
    console.error('Failed to log history event:', error);
    // Don't throw - logging failures shouldn't break the main operation
  }
}
