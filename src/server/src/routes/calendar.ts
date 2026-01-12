import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { releases, artists } from '../db/schema.js';
import { between, eq, and, gte, lte, sql } from 'drizzle-orm';

const calendarQuerySchema = z.object({
  start: z.string().optional(),
  end: z.string().optional(),
});

export async function calendarRoutes(fastify: FastifyInstance) {
  // GET /api/calendar - Get releases within a date range
  fastify.get('/', async (request, reply) => {
    const query = calendarQuerySchema.parse(request.query);

    // Default to current month if no dates provided
    const now = new Date();
    const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const startDate = query.start || defaultStart.toISOString().split('T')[0];
    const endDate = query.end || defaultEnd.toISOString().split('T')[0];

    const calendarReleases = await db
      .select({
        id: releases.id,
        title: releases.title,
        releaseDate: releases.releaseDate,
        releaseType: releases.releaseType,
        status: releases.status,
        coverUrl: releases.coverUrl,
        artistId: artists.id,
        artistName: artists.name,
      })
      .from(releases)
      .innerJoin(artists, eq(releases.artistId, artists.id))
      .where(
        and(
          gte(releases.releaseDate, startDate),
          lte(releases.releaseDate, endDate)
        )
      )
      .orderBy(releases.releaseDate);

    return calendarReleases;
  });

  // GET /api/calendar/upcoming - Get upcoming releases (next 30 days)
  fastify.get('/upcoming', async (request, reply) => {
    const today = new Date();
    const thirtyDaysLater = new Date(today);
    thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 30);

    const startDate = today.toISOString().split('T')[0];
    const endDate = thirtyDaysLater.toISOString().split('T')[0];

    const upcomingReleases = await db
      .select({
        id: releases.id,
        title: releases.title,
        releaseDate: releases.releaseDate,
        releaseType: releases.releaseType,
        status: releases.status,
        coverUrl: releases.coverUrl,
        artistId: artists.id,
        artistName: artists.name,
      })
      .from(releases)
      .innerJoin(artists, eq(releases.artistId, artists.id))
      .where(
        and(
          gte(releases.releaseDate, startDate),
          lte(releases.releaseDate, endDate)
        )
      )
      .orderBy(releases.releaseDate);

    return upcomingReleases;
  });

  // GET /api/calendar/recent - Get recent releases (last 30 days)
  fastify.get('/recent', async (request, reply) => {
    const today = new Date();
    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const startDate = thirtyDaysAgo.toISOString().split('T')[0];
    const endDate = today.toISOString().split('T')[0];

    const recentReleases = await db
      .select({
        id: releases.id,
        title: releases.title,
        releaseDate: releases.releaseDate,
        releaseType: releases.releaseType,
        status: releases.status,
        coverUrl: releases.coverUrl,
        artistId: artists.id,
        artistName: artists.name,
      })
      .from(releases)
      .innerJoin(artists, eq(releases.artistId, artists.id))
      .where(
        and(
          gte(releases.releaseDate, startDate),
          lte(releases.releaseDate, endDate)
        )
      )
      .orderBy(sql`${releases.releaseDate} DESC`);

    return recentReleases;
  });

  // GET /api/calendar/stats - Get release counts by month
  fastify.get('/stats', async (request, reply) => {
    const query = z.object({
      year: z.string().optional(),
    }).parse(request.query);

    const year = query.year || new Date().getFullYear().toString();

    // Get all releases for the year and count by month
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;

    const yearReleases = await db
      .select({
        releaseDate: releases.releaseDate,
        status: releases.status,
      })
      .from(releases)
      .where(
        and(
          gte(releases.releaseDate, startDate),
          lte(releases.releaseDate, endDate)
        )
      );

    // Group by month
    const monthStats: Record<number, { total: number; owned: number; wanted: number }> = {};
    for (let i = 1; i <= 12; i++) {
      monthStats[i] = { total: 0, owned: 0, wanted: 0 };
    }

    for (const release of yearReleases) {
      if (release.releaseDate) {
        const month = new Date(release.releaseDate).getMonth() + 1;
        monthStats[month].total++;
        if (release.status === 'owned') {
          monthStats[month].owned++;
        } else if (release.status === 'wanted') {
          monthStats[month].wanted++;
        }
      }
    }

    return {
      year: parseInt(year, 10),
      months: monthStats,
    };
  });
}
