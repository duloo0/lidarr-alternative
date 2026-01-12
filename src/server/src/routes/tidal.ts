import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tidalAuthService, tidalApi, AUDIO_QUALITY_MAP, type AudioQuality } from '../services/tidal/index.js';
import { downloadManager } from '../services/download/index.js';
import { db } from '../db/index.js';
import { releases, artists, downloadQueue } from '../db/schema.js';
import { eq } from 'drizzle-orm';

/**
 * Calculate Levenshtein distance between two strings
 */
function levenshteinDistance(str1: string, str2: string): number {
  const m = str1.length;
  const n = str2.length;

  // Create a 2D array to store distances
  const dp: number[][] = Array(m + 1)
    .fill(null)
    .map(() => Array(n + 1).fill(0));

  // Initialize base cases
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  // Fill in the rest
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (str1[i - 1] === str2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }

  return dp[m][n];
}

/**
 * Calculate string similarity (0-1) using Levenshtein distance
 * Returns 1 for identical strings, 0 for completely different
 */
function stringSimilarity(str1: string, str2: string): number {
  const s1 = normalizeForComparison(str1);
  const s2 = normalizeForComparison(str2);

  if (s1 === s2) return 1;
  if (s1.length === 0 || s2.length === 0) return 0;

  const distance = levenshteinDistance(s1, s2);
  const maxLen = Math.max(s1.length, s2.length);
  return 1 - distance / maxLen;
}

/**
 * Normalize a string for comparison - lowercase, remove special chars, etc.
 */
function normalizeForComparison(str: string): string {
  return str
    .toLowerCase()
    .replace(/['']/g, "'")  // Normalize apostrophes
    .replace(/[\(\)\[\]]/g, '')  // Remove brackets
    .replace(/\s*[-–—]\s*/g, ' ')  // Normalize dashes to spaces
    .replace(/[^\w\s']/g, '')  // Remove other special chars
    .replace(/\s+/g, ' ')  // Collapse whitespace
    .trim();
}

/**
 * Calculate match score (0-100) for a Tidal album against a release
 */
function calculateMatchScore(
  tidalAlbum: { title: string; artists: Array<{ name: string }>; numberOfTracks: number; audioQuality?: string },
  releaseTitle: string,
  releaseArtist: string,
  releaseTrackCount: number | null
): number {
  let score = 0;

  // Title similarity (40 points max)
  const titleSim = stringSimilarity(tidalAlbum.title, releaseTitle);
  score += titleSim * 40;

  // Artist similarity (30 points max)
  const tidalArtist = tidalAlbum.artists[0]?.name || '';
  const artistSim = stringSimilarity(tidalArtist, releaseArtist);
  score += artistSim * 30;

  // Track count match (20 points max)
  if (releaseTrackCount && releaseTrackCount > 0) {
    if (tidalAlbum.numberOfTracks === releaseTrackCount) {
      score += 20;
    } else {
      // Partial credit for close track counts
      const trackDiff = Math.abs(tidalAlbum.numberOfTracks - releaseTrackCount);
      const trackSim = Math.max(0, 1 - trackDiff / releaseTrackCount);
      score += trackSim * 10;  // Up to 10 points for close matches
    }
  }

  // Audio quality bonus (10 points max)
  if (tidalAlbum.audioQuality === 'HI_RES_LOSSLESS' || tidalAlbum.audioQuality === 'HI_RES') {
    score += 10;
  } else if (tidalAlbum.audioQuality === 'LOSSLESS') {
    score += 5;
  }

  return Math.min(Math.round(score), 100);
}

const searchSchema = z.object({
  q: z.string().min(1),
  type: z.enum(['albums', 'tracks', 'artists', 'all']).optional().default('all'),
});

const downloadSchema = z.object({
  quality: z.enum(['LOW', 'HIGH', 'LOSSLESS', 'HI_RES_LOSSLESS']).optional().default('LOSSLESS'),
  releaseId: z.number().optional(), // Optional link to a release in our database
});

export async function tidalRoutes(fastify: FastifyInstance) {
  // GET /api/tidal/auth/url - Get PKCE login URL
  fastify.get('/auth/url', async (request, reply) => {
    tidalAuthService.regenerateCodes(); // Generate fresh codes
    const url = tidalAuthService.getLoginUrl();
    return { url };
  });

  // POST /api/tidal/auth/callback - Exchange redirect URL for tokens
  fastify.post('/auth/callback', async (request, reply) => {
    const { redirectUrl } = request.body as { redirectUrl: string };

    if (!redirectUrl) {
      return reply.status(400).send({ error: 'Missing redirectUrl' });
    }

    try {
      await tidalAuthService.exchangeCodeForTokens(redirectUrl);
      const status = await tidalAuthService.getStatus();
      return { success: true, ...status };
    } catch (error) {
      return reply.status(400).send({
        error: error instanceof Error ? error.message : 'Authentication failed',
      });
    }
  });

  // GET /api/tidal/auth/status - Check auth status
  fastify.get('/auth/status', async (request, reply) => {
    const status = await tidalAuthService.getStatus();
    return status;
  });

  // POST /api/tidal/auth/logout - Clear tokens
  fastify.post('/auth/logout', async (request, reply) => {
    await tidalAuthService.logout();
    return { success: true };
  });

  // GET /api/tidal/search - Search Tidal catalog
  fastify.get('/search', async (request, reply) => {
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(401).send({ error: 'Not authenticated with Tidal' });
    }

    const { q, type } = searchSchema.parse(request.query);

    const types: ('ARTISTS' | 'ALBUMS' | 'TRACKS')[] =
      type === 'all'
        ? ['ARTISTS', 'ALBUMS', 'TRACKS']
        : type === 'albums'
        ? ['ALBUMS']
        : type === 'tracks'
        ? ['TRACKS']
        : ['ARTISTS'];

    const results = await tidalApi.search(q, types);

    // Transform results to include cover URLs
    return {
      artists: results.artists.items.map((a) => ({
        ...a,
        pictureUrl: tidalApi.getCoverUrl(a.picture, 320),
      })),
      albums: results.albums.items.map((a) => ({
        ...a,
        title: tidalApi.formatTitle(a),
        coverUrl: tidalApi.getCoverUrl(a.cover, 320),
        artistName: a.artists[0]?.name || 'Unknown Artist',
      })),
      tracks: results.tracks.items.map((t) => ({
        ...t,
        title: tidalApi.formatTitle(t),
        albumTitle: t.album?.title,
        albumCoverUrl: tidalApi.getCoverUrl(t.album?.cover, 160),
        artistName: t.artists[0]?.name || 'Unknown Artist',
      })),
    };
  });

  // GET /api/tidal/album/:id - Get album details with tracks
  fastify.get('/album/:id', async (request, reply) => {
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(401).send({ error: 'Not authenticated with Tidal' });
    }

    const { id } = request.params as { id: string };

    const album = await tidalApi.getAlbum(id);
    const { items: tracks } = await tidalApi.getAlbumTracks(id);

    return {
      ...album,
      title: tidalApi.formatTitle(album),
      coverUrl: tidalApi.getCoverUrl(album.cover, 640),
      artistName: album.artists[0]?.name || 'Unknown Artist',
      tracks: tracks.map((t) => ({
        ...t,
        title: tidalApi.formatTitle(t),
      })),
    };
  });

  // POST /api/tidal/download/album/:id - Queue album for download
  fastify.post('/download/album/:id', async (request, reply) => {
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(401).send({ error: 'Not authenticated with Tidal' });
    }

    const { id } = request.params as { id: string };
    const body = downloadSchema.parse(request.body || {});

    // Get album tracks
    const album = await tidalApi.getAlbum(id);
    const { items: tracks } = await tidalApi.getAlbumTracks(id);

    // Queue each track for download with display metadata
    const queueItems = [];
    const artistName = album.artists[0]?.name || 'Unknown Artist';
    const albumTitle = tidalApi.formatTitle(album);

    for (const track of tracks) {
      const item = await downloadManager.addToQueue({
        releaseId: body.releaseId,
        source: 'tidal',
        sourceId: track.id.toString(),
        quality: body.quality,
        status: 'queued',
        displayTitle: tidalApi.formatTitle(track),
        displayArtist: artistName,
        displayAlbum: albumTitle,
      });
      queueItems.push(item);
    }

    // If linked to a release, update its status
    if (body.releaseId) {
      await db
        .update(releases)
        .set({ status: 'downloading', updatedAt: new Date() })
        .where(eq(releases.id, body.releaseId));
    }

    return {
      success: true,
      albumId: id,
      albumTitle: tidalApi.formatTitle(album),
      tracksQueued: queueItems.length,
      queueItems,
    };
  });

  // POST /api/tidal/download/track/:id - Queue single track for download
  fastify.post('/download/track/:id', async (request, reply) => {
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(401).send({ error: 'Not authenticated with Tidal' });
    }

    const { id } = request.params as { id: string };
    const body = downloadSchema.parse(request.body || {});

    // Get track info for display metadata
    const track = await tidalApi.getTrack(id);
    const artistName = track.artists[0]?.name || 'Unknown Artist';
    const albumTitle = track.album?.title || 'Unknown Album';

    const item = await downloadManager.addToQueue({
      releaseId: body.releaseId,
      source: 'tidal',
      sourceId: id,
      quality: body.quality,
      status: 'queued',
      displayTitle: tidalApi.formatTitle(track),
      displayArtist: artistName,
      displayAlbum: albumTitle,
    });

    return {
      success: true,
      trackId: id,
      queueItem: item,
    };
  });

  // GET /api/tidal/qualities - Get available quality options
  fastify.get('/qualities', async (request, reply) => {
    return Object.entries(AUDIO_QUALITY_MAP).map(([key, value]) => ({
      id: key,
      ...value,
    }));
  });

  // GET /api/tidal/match/:releaseId - Search Tidal for a matching album
  fastify.get('/match/:releaseId', async (request, reply) => {
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(401).send({ error: 'Not authenticated with Tidal' });
    }

    const { releaseId } = request.params as { releaseId: string };

    // Get release from database
    const [release] = await db
      .select({
        id: releases.id,
        title: releases.title,
        releaseType: releases.releaseType,
        trackCount: releases.trackCount,
        artistName: artists.name,
      })
      .from(releases)
      .leftJoin(artists, eq(releases.artistId, artists.id))
      .where(eq(releases.id, parseInt(releaseId, 10)))
      .limit(1);

    if (!release) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    // Search Tidal
    const query = `${release.artistName} ${release.title}`;
    const results = await tidalApi.search(query, ['ALBUMS']);

    // Score and rank results using normalized 0-100 scoring
    const matches = results.albums.items
      .map((album) => {
        const formattedTitle = tidalApi.formatTitle(album);
        const confidence = calculateMatchScore(
          { ...album, title: formattedTitle },
          release.title,
          release.artistName || '',
          release.trackCount
        );

        return {
          tidalId: album.id,
          title: formattedTitle,
          artistName: album.artists[0]?.name || 'Unknown',
          coverUrl: tidalApi.getCoverUrl(album.cover, 320),
          trackCount: album.numberOfTracks,
          releaseDate: album.releaseDate,
          audioQuality: album.audioQuality,
          explicit: album.explicit,
          confidence, // Normalized 0-100 score
        };
      })
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 10);

    return {
      release: {
        id: release.id,
        title: release.title,
        artistName: release.artistName,
        trackCount: release.trackCount,
      },
      matches,
    };
  });
}
