import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { artists, releases, tracks } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { searchArtist, getArtistDetails, getArtistReleases, fetchAndStoreTracksForRelease } from '../services/musicbrainz/index.js';
import { tidalAuthService } from '../services/tidal/auth.js';
import { tidalApi } from '../services/tidal/api.js';
import { downloadManager } from '../services/download/index.js';

const addArtistSchema = z.object({
  musicbrainzId: z.string().uuid(),
  trackAlbums: z.boolean().default(true),
  trackEps: z.boolean().default(false),
  trackSingles: z.boolean().default(false),
  qualityProfileId: z.number().optional(),
});

const updateArtistSchema = z.object({
  monitored: z.boolean().optional(),
  trackAlbums: z.boolean().optional(),
  trackEps: z.boolean().optional(),
  trackSingles: z.boolean().optional(),
  qualityProfileId: z.number().optional(),
});

export async function artistRoutes(fastify: FastifyInstance) {
  // GET /api/artists - List all artists
  fastify.get('/', async (request, reply) => {
    const allArtists = await db.select().from(artists).orderBy(artists.sortName);
    return allArtists;
  });

  // GET /api/artists/search?q= - Search MusicBrainz for artists
  fastify.get('/search', async (request, reply) => {
    const { q } = request.query as { q?: string };
    if (!q || q.length < 2) {
      return reply.status(400).send({ error: 'Search query must be at least 2 characters' });
    }

    const results = await searchArtist(q);
    return results;
  });

  // GET /api/artists/:id - Get artist details
  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const artistId = parseInt(id, 10);

    const [artist] = await db.select().from(artists).where(eq(artists.id, artistId));
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    return artist;
  });

  // POST /api/artists - Add new artist from MusicBrainz
  fastify.post('/', async (request, reply) => {
    const body = addArtistSchema.parse(request.body);

    // Check if artist already exists
    const [existing] = await db.select().from(artists).where(eq(artists.musicbrainzId, body.musicbrainzId));
    if (existing) {
      return reply.status(409).send({ error: 'Artist already exists', artist: existing });
    }

    // Fetch artist details from MusicBrainz
    const mbArtist = await getArtistDetails(body.musicbrainzId);
    if (!mbArtist) {
      return reply.status(404).send({ error: 'Artist not found on MusicBrainz' });
    }

    // Insert artist
    const [newArtist] = await db.insert(artists).values({
      musicbrainzId: body.musicbrainzId,
      name: mbArtist.name,
      sortName: mbArtist.sortName,
      disambiguation: mbArtist.disambiguation,
      imageUrl: mbArtist.imageUrl,
      monitored: true,
      trackAlbums: body.trackAlbums,
      trackEps: body.trackEps,
      trackSingles: body.trackSingles,
      qualityProfileId: body.qualityProfileId,
    }).returning();

    // Fetch and store releases
    await getArtistReleases(newArtist.id, body.musicbrainzId, {
      trackAlbums: body.trackAlbums,
      trackEps: body.trackEps,
      trackSingles: body.trackSingles,
    });

    return reply.status(201).send(newArtist);
  });

  // PUT /api/artists/:id - Update artist settings
  fastify.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const artistId = parseInt(id, 10);
    const body = updateArtistSchema.parse(request.body);

    const [updated] = await db.update(artists)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(artists.id, artistId))
      .returning();

    if (!updated) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    return updated;
  });

  // DELETE /api/artists/:id - Remove artist
  fastify.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const artistId = parseInt(id, 10);

    const [deleted] = await db.delete(artists)
      .where(eq(artists.id, artistId))
      .returning();

    if (!deleted) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    return { message: 'Artist deleted successfully' };
  });

  // GET /api/artists/:id/releases - Get releases for an artist
  fastify.get('/:id/releases', async (request, reply) => {
    const { id } = request.params as { id: string };
    const artistId = parseInt(id, 10);

    const artistReleases = await db.select()
      .from(releases)
      .where(eq(releases.artistId, artistId))
      .orderBy(releases.releaseDate);

    return artistReleases;
  });

  // POST /api/artists/:id/search-missing - Search and queue all missing albums for an artist
  fastify.post('/:id/search-missing', async (request, reply) => {
    const { id } = request.params as { id: string };
    const artistId = parseInt(id, 10);

    // 1. Check Tidal auth
    const authStatus = await tidalAuthService.getStatus();
    if (!authStatus.authenticated) {
      return reply.status(400).send({ error: 'Tidal not connected. Please connect Tidal in Settings.' });
    }

    // 2. Get artist info
    const [artist] = await db.select().from(artists).where(eq(artists.id, artistId)).limit(1);
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    // 3. Get all wanted releases for this artist
    const wantedReleases = await db.select()
      .from(releases)
      .where(and(eq(releases.artistId, artistId), eq(releases.status, 'wanted')));

    if (wantedReleases.length === 0) {
      return { success: true, searched: 0, queued: 0, notFound: 0, errors: [] };
    }

    console.log(`[Search Missing] Searching ${wantedReleases.length} wanted releases for ${artist.name}`);

    // 4. Search and queue each release
    const results: { searched: number; queued: number; notFound: number; errors: string[] } = {
      searched: 0,
      queued: 0,
      notFound: 0,
      errors: [],
    };

    for (const release of wantedReleases) {
      results.searched++;
      try {
        const searchQuery = `${artist.name} ${release.title}`;
        console.log(`[Search Missing] Searching Tidal for: ${searchQuery}`);

        const searchResults = await tidalApi.search(searchQuery, ['ALBUMS']);

        if (!searchResults.albums?.items?.length) {
          console.log(`[Search Missing] No match found for: ${release.title}`);
          results.notFound++;
          continue;
        }

        // Score and rank albums - prefer Hi-Res and explicit versions
        const scoredAlbums = searchResults.albums.items.map((album) => {
          let score = 0;
          const albumTitle = tidalApi.formatTitle(album).toLowerCase();
          const releaseTitle = release.title.toLowerCase();
          const tidalArtist = album.artists[0]?.name.toLowerCase() || '';
          const ourArtist = artist.name.toLowerCase();

          // Title match
          if (albumTitle === releaseTitle) score += 50;
          else if (albumTitle.includes(releaseTitle) || releaseTitle.includes(albumTitle)) score += 30;

          // Artist match
          if (tidalArtist === ourArtist) score += 30;
          else if (tidalArtist.includes(ourArtist) || ourArtist.includes(tidalArtist)) score += 15;

          // Track count match
          if (release.trackCount && album.numberOfTracks === release.trackCount) score += 20;

          // Prefer Hi-Res audio quality (24-bit FLAC)
          if (album.audioQuality === 'HI_RES_LOSSLESS' || album.audioQuality === 'HI_RES') score += 25;
          else if (album.audioQuality === 'LOSSLESS') score += 10;

          // Prefer explicit versions over clean
          if (album.explicit) score += 15;

          return { album, score };
        });

        // Sort by score and pick the best match
        scoredAlbums.sort((a, b) => b.score - a.score);
        const tidalAlbum = scoredAlbums[0].album;
        const tidalTracks = await tidalApi.getAlbumTracks(tidalAlbum.id);

        const qualityLabel = tidalAlbum.audioQuality || 'Unknown';
        const explicitLabel = tidalAlbum.explicit ? ' [Explicit]' : '';
        console.log(`[Search Missing] Found "${tidalAlbum.title}" (${qualityLabel}${explicitLabel}) with ${tidalTracks.items.length} tracks`);

        // Ensure tracks exist for this release (for import matching)
        const existingTracks = await db.select()
          .from(tracks)
          .where(eq(tracks.releaseId, release.id))
          .limit(1);

        if (existingTracks.length === 0 && release.musicbrainzId) {
          console.log(`[Search Missing] Fetching tracks from MusicBrainz for ${release.title}`);
          await fetchAndStoreTracksForRelease(release.id, release.musicbrainzId);
        }

        // Queue each track for download - prefer Hi-Res quality
        for (const track of tidalTracks.items) {
          await downloadManager.addToQueue({
            releaseId: release.id,
            source: 'tidal',
            sourceId: track.id.toString(),
            quality: 'HI_RES_LOSSLESS',
            status: 'queued',
            displayTitle: tidalApi.formatTitle(track),
            displayArtist: artist.name,
            displayAlbum: tidalApi.formatTitle(tidalAlbum),
          });
        }

        // Update release status
        await db.update(releases)
          .set({ status: 'downloading' })
          .where(eq(releases.id, release.id));

        results.queued++;
      } catch (error) {
        const errorMsg = `${release.title}: ${error instanceof Error ? error.message : 'Unknown error'}`;
        console.error(`[Search Missing] Error: ${errorMsg}`);
        results.errors.push(errorMsg);
      }
    }

    console.log(`[Search Missing] Complete: ${results.queued} queued, ${results.notFound} not found, ${results.errors.length} errors`);

    return { success: true, ...results };
  });
}
