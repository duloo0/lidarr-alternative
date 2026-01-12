import { FastifyInstance } from 'fastify';
import { eq, sql, isNotNull, and, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import { tracks, releases, artists } from '../db/schema.js';

export async function libraryRoutes(fastify: FastifyInstance) {
  // Get library statistics
  fastify.get('/stats', async (request, reply) => {
    try {
      // Total artists
      const artistCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(artists);

      // Total releases
      const releaseCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(releases);

      // Total tracks
      const trackCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(tracks);

      // Owned tracks (have file path)
      const ownedTracks = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(tracks)
        .where(isNotNull(tracks.filePath));

      // Total file size
      const totalSize = await db
        .select({ total: sql<number>`coalesce(sum(${tracks.fileSize}), 0)::bigint` })
        .from(tracks)
        .where(isNotNull(tracks.fileSize));

      // Format breakdown
      const formatStats = await db
        .select({
          format: tracks.fileFormat,
          count: sql<number>`count(*)::int`,
        })
        .from(tracks)
        .where(isNotNull(tracks.fileFormat))
        .groupBy(tracks.fileFormat);

      // Release status breakdown
      const statusStats = await db
        .select({
          status: releases.status,
          count: sql<number>`count(*)::int`,
        })
        .from(releases)
        .groupBy(releases.status);

      return {
        artists: artistCount[0]?.count || 0,
        releases: releaseCount[0]?.count || 0,
        tracks: trackCount[0]?.count || 0,
        ownedTracks: ownedTracks[0]?.count || 0,
        totalSizeBytes: Number(totalSize[0]?.total) || 0,
        formats: formatStats.reduce((acc, f) => {
          if (f.format) acc[f.format] = f.count;
          return acc;
        }, {} as Record<string, number>),
        releaseStatus: statusStats.reduce((acc, s) => {
          acc[s.status] = s.count;
          return acc;
        }, {} as Record<string, number>),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch library stats' });
    }
  });

  // Get wanted releases (status = wanted)
  fastify.get('/missing', async (request, reply) => {
    try {
      const missingReleases = await db
        .select({
          id: releases.id,
          title: releases.title,
          releaseType: releases.releaseType,
          releaseDate: releases.releaseDate,
          trackCount: releases.trackCount,
          ownedTracks: releases.ownedTracks,
          coverUrl: releases.coverUrl,
          artistId: artists.id,
          artistName: artists.name,
        })
        .from(releases)
        .innerJoin(artists, eq(releases.artistId, artists.id))
        .where(
          or(
            eq(releases.status, 'wanted'),
            eq(releases.status, 'downloading')
          )
        )
        .orderBy(releases.releaseDate);

      return { releases: missingReleases };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch missing releases' });
    }
  });

  // Get incomplete releases (have some tracks but not all)
  fastify.get('/incomplete', async (request, reply) => {
    try {
      const incompleteReleases = await db
        .select({
          id: releases.id,
          title: releases.title,
          releaseType: releases.releaseType,
          releaseDate: releases.releaseDate,
          trackCount: releases.trackCount,
          ownedTracks: releases.ownedTracks,
          coverUrl: releases.coverUrl,
          artistId: artists.id,
          artistName: artists.name,
        })
        .from(releases)
        .innerJoin(artists, eq(releases.artistId, artists.id))
        .where(
          and(
            sql`${releases.ownedTracks} > 0`,
            sql`${releases.ownedTracks} < ${releases.trackCount}`
          )
        )
        .orderBy(artists.name, releases.title);

      return { releases: incompleteReleases };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch incomplete releases' });
    }
  });
}
