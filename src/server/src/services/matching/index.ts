import { eq, and, ilike, sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { tracks, releases, artists } from '../../db/schema.js';
import type { ImportMetadata } from '../../db/schema.js';

export interface MatchResult {
  trackId: number | null;
  releaseId: number | null;
  artistId: number | null;
  confidence: number; // 0-100
  matchType: 'musicbrainz_id' | 'release_track' | 'fuzzy' | 'none';
}

/**
 * Match an audio file against the library
 * Priority: MusicBrainz ID > Release + Track Number > Fuzzy artist + title
 */
export async function matchFile(metadata: ImportMetadata): Promise<MatchResult> {
  // Priority 1: Match by MusicBrainz Track ID
  if (metadata.musicbrainzTrackId) {
    const result = await matchByMusicbrainzId(metadata.musicbrainzTrackId);
    if (result) return result;
  }

  // Priority 2: Match by Release ID + Track Number
  if (metadata.musicbrainzReleaseId && metadata.trackNumber) {
    const result = await matchByReleaseAndTrack(
      metadata.musicbrainzReleaseId,
      metadata.trackNumber,
      metadata.discNumber
    );
    if (result) return result;
  }

  // Priority 3: Match by Album + Track Number (if album present)
  if (metadata.album && metadata.trackNumber && metadata.artist) {
    const result = await matchByAlbumAndTrack(
      metadata.artist,
      metadata.album,
      metadata.trackNumber,
      metadata.discNumber
    );
    if (result) return result;
  }

  // Priority 4: Fuzzy match by Artist + Title
  if (metadata.artist && metadata.title) {
    const result = await matchFuzzy(metadata.artist, metadata.title, metadata.album);
    if (result) return result;
  }

  return {
    trackId: null,
    releaseId: null,
    artistId: null,
    confidence: 0,
    matchType: 'none',
  };
}

async function matchByMusicbrainzId(trackMbId: string): Promise<MatchResult | null> {
  const results = await db
    .select({
      trackId: tracks.id,
      releaseId: tracks.releaseId,
      artistId: releases.artistId,
    })
    .from(tracks)
    .innerJoin(releases, eq(tracks.releaseId, releases.id))
    .where(eq(tracks.musicbrainzId, trackMbId))
    .limit(1);

  if (results.length > 0) {
    return {
      trackId: results[0].trackId,
      releaseId: results[0].releaseId,
      artistId: results[0].artistId,
      confidence: 100,
      matchType: 'musicbrainz_id',
    };
  }
  return null;
}

async function matchByReleaseAndTrack(
  releaseMbId: string,
  trackNumber: number,
  discNumber?: number
): Promise<MatchResult | null> {
  const releaseResults = await db
    .select({ id: releases.id, artistId: releases.artistId })
    .from(releases)
    .where(eq(releases.musicbrainzId, releaseMbId))
    .limit(1);

  if (releaseResults.length === 0) return null;

  const release = releaseResults[0];
  const conditions = [
    eq(tracks.releaseId, release.id),
    eq(tracks.trackNumber, trackNumber),
  ];

  if (discNumber) {
    conditions.push(eq(tracks.discNumber, discNumber));
  }

  const trackResults = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(...conditions))
    .limit(1);

  if (trackResults.length > 0) {
    return {
      trackId: trackResults[0].id,
      releaseId: release.id,
      artistId: release.artistId,
      confidence: 95,
      matchType: 'release_track',
    };
  }
  return null;
}

async function matchByAlbumAndTrack(
  artistName: string,
  albumName: string,
  trackNumber: number,
  discNumber?: number
): Promise<MatchResult | null> {
  // Find artist
  const artistResults = await db
    .select({ id: artists.id })
    .from(artists)
    .where(ilike(artists.name, artistName))
    .limit(1);

  if (artistResults.length === 0) return null;

  // Find release by album name
  const releaseResults = await db
    .select({ id: releases.id, artistId: releases.artistId })
    .from(releases)
    .where(
      and(
        eq(releases.artistId, artistResults[0].id),
        ilike(releases.title, albumName)
      )
    )
    .limit(1);

  if (releaseResults.length === 0) return null;

  const release = releaseResults[0];
  const conditions = [
    eq(tracks.releaseId, release.id),
    eq(tracks.trackNumber, trackNumber),
  ];

  if (discNumber) {
    conditions.push(eq(tracks.discNumber, discNumber));
  }

  const trackResults = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(...conditions))
    .limit(1);

  if (trackResults.length > 0) {
    return {
      trackId: trackResults[0].id,
      releaseId: release.id,
      artistId: release.artistId,
      confidence: 85,
      matchType: 'release_track',
    };
  }
  return null;
}

async function matchFuzzy(
  artistName: string,
  trackTitle: string,
  albumName?: string
): Promise<MatchResult | null> {
  // Find artist first
  const artistResults = await db
    .select({ id: artists.id })
    .from(artists)
    .where(ilike(artists.name, artistName))
    .limit(1);

  if (artistResults.length === 0) return null;

  // Find tracks with matching title
  const trackResults = await db
    .select({
      trackId: tracks.id,
      releaseId: tracks.releaseId,
      artistId: releases.artistId,
      releaseTitle: releases.title,
    })
    .from(tracks)
    .innerJoin(releases, eq(tracks.releaseId, releases.id))
    .where(
      and(
        eq(releases.artistId, artistResults[0].id),
        ilike(tracks.title, trackTitle)
      )
    )
    .limit(10);

  if (trackResults.length === 0) return null;

  // If album name provided, try to find best match
  if (albumName && trackResults.length > 1) {
    const exactMatch = trackResults.find(
      (r) => r.releaseTitle.toLowerCase() === albumName.toLowerCase()
    );
    if (exactMatch) {
      return {
        trackId: exactMatch.trackId,
        releaseId: exactMatch.releaseId,
        artistId: exactMatch.artistId,
        confidence: 75,
        matchType: 'fuzzy',
      };
    }
  }

  // Return first match
  return {
    trackId: trackResults[0].trackId,
    releaseId: trackResults[0].releaseId,
    artistId: trackResults[0].artistId,
    confidence: trackResults.length === 1 ? 70 : 50,
    matchType: 'fuzzy',
  };
}

/**
 * Manually match a file to a specific track
 */
export async function manualMatch(trackId: number): Promise<MatchResult | null> {
  const results = await db
    .select({
      trackId: tracks.id,
      releaseId: tracks.releaseId,
      artistId: releases.artistId,
    })
    .from(tracks)
    .innerJoin(releases, eq(tracks.releaseId, releases.id))
    .where(eq(tracks.id, trackId))
    .limit(1);

  if (results.length > 0) {
    return {
      trackId: results[0].trackId,
      releaseId: results[0].releaseId,
      artistId: results[0].artistId,
      confidence: 100,
      matchType: 'musicbrainz_id', // Manual match treated as definitive
    };
  }
  return null;
}
