import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { releases, tracks, downloadQueue, artists } from '../db/schema.js';
import { eq, desc } from 'drizzle-orm';
import { fetchAndStoreTracksForRelease } from '../services/musicbrainz/index.js';
import { tidalAuthService, tidalApi } from '../services/tidal/index.js';
import { downloadManager } from '../services/download/index.js';

const updateReleaseSchema = z.object({
  status: z.enum(['wanted', 'owned', 'ignored', 'downloading', 'needs_attention']).optional(),
});

// Confidence threshold for auto-download (0-100)
const CONFIDENCE_THRESHOLD = 90;

/**
 * Calculate Levenshtein distance between two strings
 */
function levenshteinDistance(str1: string, str2: string): number {
  const m = str1.length;
  const n = str2.length;
  const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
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

function stringSimilarity(str1: string, str2: string): number {
  const s1 = normalizeForComparison(str1);
  const s2 = normalizeForComparison(str2);
  if (s1 === s2) return 1;
  if (s1.length === 0 || s2.length === 0) return 0;
  const distance = levenshteinDistance(s1, s2);
  return 1 - distance / Math.max(s1.length, s2.length);
}

function normalizeForComparison(str: string): string {
  return str.toLowerCase()
    .replace(/['']/g, "'")
    .replace(/[\(\)\[\]]/g, '')
    .replace(/\s*[-–—]\s*/g, ' ')
    .replace(/[^\w\s']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function calculateMatchScore(
  tidalAlbum: { title: string; artists: Array<{ name: string }>; numberOfTracks: number; audioQuality?: string },
  releaseTitle: string,
  releaseArtist: string,
  releaseTrackCount: number | null
): number {
  let score = 0;
  // Title similarity (40 points max)
  score += stringSimilarity(tidalAlbum.title, releaseTitle) * 40;
  // Artist similarity (30 points max)
  const tidalArtist = tidalAlbum.artists[0]?.name || '';
  score += stringSimilarity(tidalArtist, releaseArtist) * 30;
  // Track count match (20 points max)
  if (releaseTrackCount && releaseTrackCount > 0) {
    if (tidalAlbum.numberOfTracks === releaseTrackCount) {
      score += 20;
    } else {
      const trackDiff = Math.abs(tidalAlbum.numberOfTracks - releaseTrackCount);
      score += Math.max(0, 1 - trackDiff / releaseTrackCount) * 10;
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

export async function releaseRoutes(fastify: FastifyInstance) {
  // GET /api/releases/wanted - Get all wanted releases with artist info
  fastify.get('/wanted', async (request, reply) => {
    const wantedReleases = await db
      .select({
        release: releases,
        artist: {
          id: artists.id,
          name: artists.name,
        },
      })
      .from(releases)
      .innerJoin(artists, eq(releases.artistId, artists.id))
      .where(eq(releases.status, 'wanted'))
      .orderBy(desc(releases.createdAt));

    return wantedReleases.map(({ release, artist }) => ({
      ...release,
      artist,
    }));
  });

  // GET /api/releases/:id - Get release details
  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const releaseId = parseInt(id, 10);

    const [release] = await db.select().from(releases).where(eq(releases.id, releaseId));
    if (!release) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    // Get tracks for this release
    const releaseTracks = await db.select()
      .from(tracks)
      .where(eq(tracks.releaseId, releaseId))
      .orderBy(tracks.discNumber, tracks.trackNumber);

    return {
      ...release,
      tracks: releaseTracks,
    };
  });

  // PUT /api/releases/:id - Update release (mark wanted/ignored/owned)
  fastify.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const releaseId = parseInt(id, 10);
    const body = updateReleaseSchema.parse(request.body);

    const [updated] = await db.update(releases)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(releases.id, releaseId))
      .returning();

    if (!updated) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    return updated;
  });

  // POST /api/releases/:id/download - Queue release for download via Tidal (requires 90% confidence)
  fastify.post('/:id/download', async (request, reply) => {
    const { id } = request.params as { id: string };
    const releaseId = parseInt(id, 10);

    // 1. Get the release with artist info
    const [releaseData] = await db
      .select({
        id: releases.id,
        title: releases.title,
        musicbrainzId: releases.musicbrainzId,
        trackCount: releases.trackCount,
        artistId: releases.artistId,
        artistName: artists.name,
      })
      .from(releases)
      .leftJoin(artists, eq(releases.artistId, artists.id))
      .where(eq(releases.id, releaseId))
      .limit(1);

    if (!releaseData) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    // 2. Check Tidal auth status
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(400).send({
        error: 'Tidal not connected. Please connect Tidal in Settings → Download Clients.',
      });
    }

    // 3. Ensure tracks exist for this release (needed for track linking)
    let releaseTracks = await db.select()
      .from(tracks)
      .where(eq(tracks.releaseId, releaseId))
      .orderBy(tracks.discNumber, tracks.trackNumber);

    if (releaseTracks.length === 0) {
      console.log(`[Download] Fetching tracks from MusicBrainz for release ${releaseData.title}`);
      await fetchAndStoreTracksForRelease(releaseId, releaseData.musicbrainzId);
      releaseTracks = await db.select()
        .from(tracks)
        .where(eq(tracks.releaseId, releaseId))
        .orderBy(tracks.discNumber, tracks.trackNumber);
    }

    // 4. Search Tidal for matching album
    const artistName = releaseData.artistName || '';
    const albumTitle = releaseData.title;
    const searchQuery = `${artistName} ${albumTitle}`;

    try {
      const searchResults = await tidalApi.search(searchQuery, ['ALBUMS']);

      if (!searchResults.albums?.items || searchResults.albums.items.length === 0) {
        // No results - mark as needs_attention
        await db.update(releases)
          .set({ status: 'needs_attention', updatedAt: new Date() })
          .where(eq(releases.id, releaseId));

        return reply.status(200).send({
          success: false,
          requiresManualSelection: true,
          reason: 'No Tidal matches found',
          bestConfidence: 0,
          matches: [],
        });
      }

      // 5. Score all matches and find best
      const scoredMatches = searchResults.albums.items.map((album) => {
        const formattedTitle = tidalApi.formatTitle(album);
        const confidence = calculateMatchScore(
          { ...album, title: formattedTitle },
          releaseData.title,
          artistName,
          releaseData.trackCount
        );
        return {
          tidalId: album.id.toString(),
          title: formattedTitle,
          artistName: album.artists[0]?.name || 'Unknown',
          coverUrl: tidalApi.getCoverUrl(album.cover, 320),
          trackCount: album.numberOfTracks,
          releaseDate: album.releaseDate,
          audioQuality: album.audioQuality,
          explicit: album.explicit,
          confidence,
        };
      }).sort((a, b) => b.confidence - a.confidence);

      const bestMatch = scoredMatches[0];

      // 6. Check confidence threshold
      if (bestMatch.confidence < CONFIDENCE_THRESHOLD) {
        // Below threshold - mark as needs_attention for manual selection
        await db.update(releases)
          .set({ status: 'needs_attention', updatedAt: new Date() })
          .where(eq(releases.id, releaseId));

        return reply.status(200).send({
          success: false,
          requiresManualSelection: true,
          reason: `Best match confidence (${bestMatch.confidence}%) below ${CONFIDENCE_THRESHOLD}% threshold`,
          bestConfidence: bestMatch.confidence,
          matches: scoredMatches.slice(0, 5),
        });
      }

      // 7. High confidence - proceed with download
      const { items: tidalTracks } = await tidalApi.getAlbumTracks(bestMatch.tidalId);

      // 8. Queue each track with track linking
      const queueItems = [];
      for (const tidalTrack of tidalTracks) {
        // Link Tidal track to MusicBrainz track by position
        const mbTrack = releaseTracks.find(t =>
          t.trackNumber === tidalTrack.trackNumber &&
          (t.discNumber || 1) === (tidalTrack.volumeNumber || 1)
        );

        const item = await downloadManager.addToQueue({
          releaseId: releaseId,
          trackId: mbTrack?.id,  // Link to specific track for direct library update
          source: 'tidal',
          sourceId: tidalTrack.id.toString(),
          quality: 'HI_RES_LOSSLESS',
          status: 'queued',
          displayTitle: tidalApi.formatTitle(tidalTrack),
          displayArtist: bestMatch.artistName,
          displayAlbum: bestMatch.title,
        });
        queueItems.push(item);
      }

      // 9. Update release status
      await db.update(releases)
        .set({ status: 'downloading', updatedAt: new Date() })
        .where(eq(releases.id, releaseId));

      return reply.status(201).send({
        success: true,
        confidence: bestMatch.confidence,
        tracksQueued: queueItems.length,
        tidalAlbum: {
          id: bestMatch.tidalId,
          title: bestMatch.title,
          artist: bestMatch.artistName,
        },
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return reply.status(500).send({
        error: `Failed to search Tidal: ${errorMessage}`,
      });
    }
  });

  // POST /api/releases/:id/download/tidal/:tidalAlbumId - Force download with specific Tidal album (bypasses confidence)
  fastify.post('/:id/download/tidal/:tidalAlbumId', async (request, reply) => {
    const { id, tidalAlbumId } = request.params as { id: string; tidalAlbumId: string };
    const releaseId = parseInt(id, 10);

    // 1. Get the release
    const [releaseData] = await db
      .select({
        id: releases.id,
        title: releases.title,
        musicbrainzId: releases.musicbrainzId,
        artistName: artists.name,
      })
      .from(releases)
      .leftJoin(artists, eq(releases.artistId, artists.id))
      .where(eq(releases.id, releaseId))
      .limit(1);

    if (!releaseData) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    // 2. Check Tidal auth
    const isAuth = await tidalAuthService.isAuthenticated();
    if (!isAuth) {
      return reply.status(400).send({
        error: 'Tidal not connected. Please connect Tidal in Settings → Download Clients.',
      });
    }

    // 3. Ensure tracks exist
    let releaseTracks = await db.select()
      .from(tracks)
      .where(eq(tracks.releaseId, releaseId))
      .orderBy(tracks.discNumber, tracks.trackNumber);

    if (releaseTracks.length === 0) {
      await fetchAndStoreTracksForRelease(releaseId, releaseData.musicbrainzId);
      releaseTracks = await db.select()
        .from(tracks)
        .where(eq(tracks.releaseId, releaseId))
        .orderBy(tracks.discNumber, tracks.trackNumber);
    }

    try {
      // 4. Get the specified Tidal album
      const tidalAlbum = await tidalApi.getAlbum(tidalAlbumId);
      const { items: tidalTracks } = await tidalApi.getAlbumTracks(tidalAlbumId);
      const tidalAlbumTitle = tidalApi.formatTitle(tidalAlbum);
      const tidalArtistName = tidalAlbum.artists[0]?.name || releaseData.artistName || 'Unknown';

      // 5. Queue each track with track linking
      const queueItems = [];
      for (const tidalTrack of tidalTracks) {
        const mbTrack = releaseTracks.find(t =>
          t.trackNumber === tidalTrack.trackNumber &&
          (t.discNumber || 1) === (tidalTrack.volumeNumber || 1)
        );

        const item = await downloadManager.addToQueue({
          releaseId: releaseId,
          trackId: mbTrack?.id,
          source: 'tidal',
          sourceId: tidalTrack.id.toString(),
          quality: 'HI_RES_LOSSLESS',
          status: 'queued',
          displayTitle: tidalApi.formatTitle(tidalTrack),
          displayArtist: tidalArtistName,
          displayAlbum: tidalAlbumTitle,
        });
        queueItems.push(item);
      }

      // 6. Update release status
      await db.update(releases)
        .set({ status: 'downloading', updatedAt: new Date() })
        .where(eq(releases.id, releaseId));

      return reply.status(201).send({
        success: true,
        manualSelection: true,
        tracksQueued: queueItems.length,
        tidalAlbum: {
          id: tidalAlbumId,
          title: tidalAlbumTitle,
          artist: tidalArtistName,
        },
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return reply.status(500).send({
        error: `Failed to download from Tidal: ${errorMessage}`,
      });
    }
  });

  // POST /api/releases/:id/refresh-tracks - Fetch tracks from MusicBrainz
  fastify.post('/:id/refresh-tracks', async (request, reply) => {
    const { id } = request.params as { id: string };
    const releaseId = parseInt(id, 10);

    const [release] = await db.select().from(releases).where(eq(releases.id, releaseId));
    if (!release) {
      return reply.status(404).send({ error: 'Release not found' });
    }

    // Delete existing tracks and re-fetch
    await db.delete(tracks).where(eq(tracks.releaseId, releaseId));

    // Fetch and store tracks from MusicBrainz
    const result = await fetchAndStoreTracksForRelease(releaseId, release.musicbrainzId);

    // Return updated release with tracks
    const releaseTracks = await db.select()
      .from(tracks)
      .where(eq(tracks.releaseId, releaseId))
      .orderBy(tracks.discNumber, tracks.trackNumber);

    return {
      ...release,
      trackCount: result.trackCount,
      tracks: releaseTracks,
    };
  });

  // GET /api/releases/status/:status - Get releases by status (wanted, downloading, owned, ignored, needs_attention)
  fastify.get('/status/:status', async (request, reply) => {
    const { status } = request.params as { status: string };
    const validStatuses = ['wanted', 'downloading', 'owned', 'ignored', 'needs_attention'];

    if (!validStatuses.includes(status)) {
      return reply.status(400).send({
        error: `Invalid status. Must be one of: ${validStatuses.join(', ')}`,
      });
    }

    const results = await db
      .select({
        release: releases,
        artist: {
          id: artists.id,
          name: artists.name,
        },
      })
      .from(releases)
      .innerJoin(artists, eq(releases.artistId, artists.id))
      .where(eq(releases.status, status))
      .orderBy(desc(releases.updatedAt));

    return results.map(({ release, artist }) => ({
      ...release,
      artist,
    }));
  });
}
