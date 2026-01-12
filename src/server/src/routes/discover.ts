import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { artists } from '../db/schema.js';
import { eq, notInArray } from 'drizzle-orm';
import { getSimilarArtists } from '../services/discovery/index.js';

export async function discoverRoutes(fastify: FastifyInstance) {
  // GET /api/discover - Get recommendations based on monitored artists
  fastify.get('/', async (request, reply) => {
    // Get all monitored artists
    const monitoredArtists = await db.select()
      .from(artists)
      .where(eq(artists.monitored, true));

    if (monitoredArtists.length === 0) {
      return {
        recommendations: [],
        message: 'Add some artists to get recommendations',
      };
    }

    // Get similar artists for each monitored artist
    const allSimilar = await Promise.all(
      monitoredArtists.slice(0, 5).map(artist =>
        getSimilarArtists(artist.musicbrainzId, artist.name)
      )
    );

    // Flatten and deduplicate
    const monitoredIds = new Set(monitoredArtists.map(a => a.musicbrainzId));
    const recommendations = new Map<string, { name: string; musicbrainzId: string; score: number; similarTo: string[]; imageUrl?: string }>();

    for (const similarList of allSimilar) {
      for (const similar of similarList) {
        if (monitoredIds.has(similar.musicbrainzId)) continue;

        if (recommendations.has(similar.musicbrainzId)) {
          const existing = recommendations.get(similar.musicbrainzId)!;
          existing.score += similar.score;
          existing.similarTo.push(similar.similarTo);
          // Keep the first image URL found
          if (!existing.imageUrl && similar.imageUrl) {
            existing.imageUrl = similar.imageUrl;
          }
        } else {
          recommendations.set(similar.musicbrainzId, {
            name: similar.name,
            musicbrainzId: similar.musicbrainzId,
            score: similar.score,
            similarTo: [similar.similarTo],
            imageUrl: similar.imageUrl,
          });
        }
      }
    }

    // Sort by score and return top results
    const sorted = Array.from(recommendations.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);

    return {
      recommendations: sorted,
    };
  });

  // GET /api/discover/similar/:artistId - Get artists similar to a specific artist
  fastify.get('/similar/:artistId', async (request, reply) => {
    const { artistId } = request.params as { artistId: string };
    const id = parseInt(artistId, 10);

    const [artist] = await db.select().from(artists).where(eq(artists.id, id));
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    const similar = await getSimilarArtists(artist.musicbrainzId, artist.name);

    // Filter out already monitored artists
    const monitoredArtists = await db.select({ musicbrainzId: artists.musicbrainzId }).from(artists);
    const monitoredIds = new Set(monitoredArtists.map(a => a.musicbrainzId));

    const filtered = similar.filter(s => !monitoredIds.has(s.musicbrainzId));

    return {
      artist: { id: artist.id, name: artist.name },
      similar: filtered,
    };
  });
}
