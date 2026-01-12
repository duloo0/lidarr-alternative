import { and, eq, ilike, sql } from 'drizzle-orm';
import { readdir, stat } from 'fs/promises';
import path from 'path';
import { db } from '../../db/index.js';
import { importQueue, tracks, releases, artists, type ImportQueueItem, type ImportMetadata } from '../../db/schema.js';
import { config } from '../../config/index.js';
import { extractMetadata, isAudioFile, getFileSize } from '../metadata/index.js';
import { matchFile, manualMatch, type MatchResult } from '../matching/index.js';
import { organizeFile } from '../organizer/index.js';

export interface ProcessFileResult {
  queueItem: ImportQueueItem;
  matchResult: MatchResult;
}

export interface AlbumImportResult {
  success: boolean;
  totalFiles: number;
  importedCount: number;
  queuedForReview: number;
  errors: string[];
}

/**
 * Match a file against tracks in an expected release using track number
 */
async function matchByExpectedRelease(
  metadata: ImportMetadata,
  expectedReleaseId: number
): Promise<MatchResult | null> {
  if (!metadata.trackNumber && !metadata.title) return null;

  // Get the release info
  const releaseResults = await db
    .select({ id: releases.id, artistId: releases.artistId })
    .from(releases)
    .where(eq(releases.id, expectedReleaseId))
    .limit(1);

  if (releaseResults.length === 0) return null;
  const release = releaseResults[0];

  if (metadata.trackNumber) {
    // Find track by track number within this release
    const trackResults = await db
      .select({ id: tracks.id })
      .from(tracks)
      .where(
        metadata.discNumber
          ? sql`${tracks.releaseId} = ${release.id} AND ${tracks.trackNumber} = ${metadata.trackNumber} AND ${tracks.discNumber} = ${metadata.discNumber}`
          : sql`${tracks.releaseId} = ${release.id} AND ${tracks.trackNumber} = ${metadata.trackNumber}`
      )
      .limit(1);

    if (trackResults.length > 0) {
      return {
        trackId: trackResults[0].id,
        releaseId: release.id,
        artistId: release.artistId,
        confidence: 90, // High confidence since we expected this release
        matchType: 'release_track',
      };
    }
  }

  if (metadata.title) {
    const titleResults = await db
      .select({ id: tracks.id })
      .from(tracks)
      .where(and(eq(tracks.releaseId, release.id), ilike(tracks.title, metadata.title)))
      .limit(1);

    if (titleResults.length > 0) {
      return {
        trackId: titleResults[0].id,
        releaseId: release.id,
        artistId: release.artistId,
        confidence: 80,
        matchType: 'release_track',
      };
    }
  }

  return null;
}

/**
 * Process a single file: extract metadata, match against library, add to queue
 * @param filePath - Path to the audio file
 * @param expectedReleaseId - Optional release ID to prioritize matching against
 */
export async function processFile(filePath: string, expectedReleaseId?: number): Promise<ProcessFileResult> {
  // Check if already in queue
  const existing = await db
    .select()
    .from(importQueue)
    .where(eq(importQueue.sourcePath, filePath))
    .limit(1);

  if (existing.length > 0) {
    // Re-match if pending
    if (existing[0].status === 'pending') {
      const metadata = await extractMetadata(filePath);

      // Try expected release first, then fall back to regular matching
      let matchResult: MatchResult | null = null;
      if (expectedReleaseId) {
        matchResult = await matchByExpectedRelease(metadata, expectedReleaseId);
      }
      if (!matchResult) {
        matchResult = await matchFile(metadata);
      }

      await db
        .update(importQueue)
        .set({
          matchedReleaseId: matchResult.releaseId,
          matchedTrackId: matchResult.trackId,
          matchConfidence: matchResult.confidence,
          matchType: matchResult.matchType,
          metadata,
        })
        .where(eq(importQueue.id, existing[0].id));

      const updated = await db
        .select()
        .from(importQueue)
        .where(eq(importQueue.id, existing[0].id))
        .limit(1);

      return { queueItem: updated[0], matchResult };
    }
    return { queueItem: existing[0], matchResult: { trackId: null, releaseId: null, artistId: null, confidence: 0, matchType: 'none' } };
  }

  // Extract metadata
  const metadata = await extractMetadata(filePath);

  // Try expected release first, then fall back to regular matching
  let matchResult: MatchResult | null = null;
  if (expectedReleaseId) {
    matchResult = await matchByExpectedRelease(metadata, expectedReleaseId);
    if (matchResult) {
      console.log(`Matched by expected release: track ${metadata.trackNumber} → track ID ${matchResult.trackId}`);
    }
  }
  if (!matchResult) {
    matchResult = await matchFile(metadata);
  }

  // Add to queue
  const inserted = await db
    .insert(importQueue)
    .values({
      sourcePath: filePath,
      status: matchResult.trackId ? 'matched' : 'pending',
      matchedReleaseId: matchResult.releaseId,
      matchedTrackId: matchResult.trackId,
      matchConfidence: matchResult.confidence,
      matchType: matchResult.matchType,
      metadata,
    })
    .returning();

  return { queueItem: inserted[0], matchResult };
}

/**
 * Process an album-level import: match all tracks against a release and import if confident
 * @param filePaths - Array of file paths to import
 * @param releaseId - The expected release ID for matching
 */
export async function processAlbumImport(filePaths: string[], releaseId: number): Promise<AlbumImportResult> {
  const result: AlbumImportResult = {
    success: false,
    totalFiles: filePaths.length,
    importedCount: 0,
    queuedForReview: 0,
    errors: [],
  };

  // Get release info
  const releaseInfo = await db
    .select({ id: releases.id, title: releases.title, trackCount: releases.trackCount, artistId: releases.artistId })
    .from(releases)
    .where(eq(releases.id, releaseId))
    .limit(1);

  if (releaseInfo.length === 0) {
    result.errors.push(`Release ${releaseId} not found`);
    return result;
  }

  const release = releaseInfo[0];
  console.log(`Album import: Matching ${filePaths.length} files against "${release.title}" (${release.trackCount || '?'} tracks)`);

  // Get all tracks for this release
  const releaseTracks = await db
    .select()
    .from(tracks)
    .where(eq(tracks.releaseId, releaseId));

  if (releaseTracks.length === 0) {
    result.errors.push(`No tracks found for release ${releaseId} - need to fetch from MusicBrainz first`);
    // Queue all files for manual review
    for (const filePath of filePaths) {
      try {
        const metadata = await extractMetadata(filePath);
        await db.insert(importQueue).values({
          sourcePath: filePath,
          status: 'pending',
          matchedReleaseId: releaseId,
          matchedTrackId: null,
          matchConfidence: 0,
          matchType: 'none',
          metadata,
        }).onConflictDoNothing();
        result.queuedForReview++;
      } catch (error) {
        result.errors.push(`Failed to queue ${filePath}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
    return result;
  }

  // Process each file and try to match against release tracks
  interface FileMatch {
    filePath: string;
    metadata: ImportMetadata;
    trackId: number | null;
    confidence: number;
    queueItemId?: number;
  }

  const fileMatches: FileMatch[] = [];

  for (const filePath of filePaths) {
    try {
      const metadata = await extractMetadata(filePath);
      let matchedTrack: typeof releaseTracks[0] | null = null;
      let confidence = 0;

      // Try to match by track number first (most reliable)
      if (metadata.trackNumber) {
        matchedTrack = releaseTracks.find(
          (t) =>
            t.trackNumber === metadata.trackNumber &&
            (!metadata.discNumber || t.discNumber === metadata.discNumber || t.discNumber === 1)
        ) || null;
        if (matchedTrack) {
          confidence = 95;
        }
      }

      // Fall back to title matching
      if (!matchedTrack && metadata.title) {
        const titleLower = metadata.title.toLowerCase();
        matchedTrack = releaseTracks.find(
          (t) => t.title.toLowerCase() === titleLower
        ) || null;
        if (matchedTrack) {
          confidence = 85;
        } else {
          // Fuzzy title match
          matchedTrack = releaseTracks.find(
            (t) => t.title.toLowerCase().includes(titleLower) || titleLower.includes(t.title.toLowerCase())
          ) || null;
          if (matchedTrack) {
            confidence = 70;
          }
        }
      }

      fileMatches.push({
        filePath,
        metadata,
        trackId: matchedTrack?.id || null,
        confidence,
      });
    } catch (error) {
      result.errors.push(`Failed to extract metadata from ${filePath}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  // Check overall album match quality
  const matchedFiles = fileMatches.filter((m) => m.trackId !== null);
  const avgConfidence = matchedFiles.length > 0
    ? matchedFiles.reduce((sum, m) => sum + m.confidence, 0) / matchedFiles.length
    : 0;
  const matchRatio = matchedFiles.length / fileMatches.length;

  console.log(`Album match: ${matchedFiles.length}/${fileMatches.length} tracks matched, avg confidence: ${avgConfidence.toFixed(0)}%`);

  // Auto-import if we have good album-level confidence
  const shouldAutoImport = matchRatio >= 0.8 && avgConfidence >= 80;

  if (shouldAutoImport) {
    console.log(`Album import: Auto-importing ${matchedFiles.length} tracks`);

    for (const match of fileMatches) {
      if (match.trackId && match.confidence >= 70) {
        // Add to queue and immediately confirm
        const { queueItem } = await processFile(match.filePath, releaseId);

        // Force the match we calculated
        if (match.trackId !== queueItem.matchedTrackId) {
          await db
            .update(importQueue)
            .set({
              matchedTrackId: match.trackId,
              matchedReleaseId: releaseId,
              matchConfidence: match.confidence,
              matchType: 'release_track',
              status: 'matched',
            })
            .where(eq(importQueue.id, queueItem.id));
        }

        // Confirm the import
        const importResult = await confirmImport(queueItem.id);
        if (importResult.success) {
          result.importedCount++;
        } else {
          result.errors.push(`Import failed for ${match.filePath}: ${importResult.error}`);
        }
      } else {
        // Queue for review
        await processFile(match.filePath, releaseId);
        result.queuedForReview++;
      }
    }

    result.success = result.importedCount > 0;
  } else {
    // Queue all for manual review
    console.log(`Album import: Low confidence (${avgConfidence.toFixed(0)}%), queuing ${fileMatches.length} tracks for review`);

    for (const match of fileMatches) {
      const { queueItem } = await processFile(match.filePath, releaseId);

      // Update with our match info
      if (match.trackId) {
        await db
          .update(importQueue)
          .set({
            matchedTrackId: match.trackId,
            matchedReleaseId: releaseId,
            matchConfidence: match.confidence,
            matchType: 'release_track',
            status: 'matched',
          })
          .where(eq(importQueue.id, queueItem.id));
      }
      result.queuedForReview++;
    }

    result.success = false;
  }

  return result;
}

/**
 * Confirm import of a queue item - move file and update database
 */
export async function confirmImport(queueId: number): Promise<{ success: boolean; error?: string; destinationPath?: string }> {
  // Get queue item
  const queueItems = await db
    .select()
    .from(importQueue)
    .where(eq(importQueue.id, queueId))
    .limit(1);

  if (queueItems.length === 0) {
    return { success: false, error: 'Queue item not found' };
  }

  const queueItem = queueItems[0];

  if (!queueItem.matchedTrackId) {
    return { success: false, error: 'No track matched - use manual match first' };
  }

  // Get track, release, and artist info
  const trackResults = await db
    .select({
      track: tracks,
      release: releases,
      artist: artists,
    })
    .from(tracks)
    .innerJoin(releases, eq(tracks.releaseId, releases.id))
    .innerJoin(artists, eq(releases.artistId, artists.id))
    .where(eq(tracks.id, queueItem.matchedTrackId))
    .limit(1);

  if (trackResults.length === 0) {
    return { success: false, error: 'Track not found in database' };
  }

  const { track, release, artist } = trackResults[0];

  try {
    // Move the file
    const destinationPath = await organizeFile(
      queueItem.sourcePath,
      artist,
      release,
      track
    );

    // Get file info
    const fileSize = await getFileSize(destinationPath).catch(() => 0);
    const metadata = queueItem.metadata as any;

    // Update track with file info
    await db
      .update(tracks)
      .set({
        filePath: destinationPath,
        fileFormat: metadata?.format,
        bitrate: metadata?.bitrate,
        sampleRate: metadata?.sampleRate,
        lossless: metadata?.lossless ?? false,
        fileSize: fileSize,
        importedAt: new Date(),
      })
      .where(eq(tracks.id, track.id));

    // Update release owned tracks count
    await db
      .update(releases)
      .set({
        ownedTracks: sql`${releases.ownedTracks} + 1`,
      })
      .where(eq(releases.id, release.id));

    // Check if release is fully owned and update status
    const releaseInfo = await db
      .select({ trackCount: releases.trackCount, ownedTracks: releases.ownedTracks })
      .from(releases)
      .where(eq(releases.id, release.id))
      .limit(1);

    if (releaseInfo[0].trackCount && releaseInfo[0].ownedTracks &&
        releaseInfo[0].ownedTracks >= releaseInfo[0].trackCount) {
      await db
        .update(releases)
        .set({ status: 'owned' })
        .where(eq(releases.id, release.id));
    }

    // Update queue item status
    await db
      .update(importQueue)
      .set({
        status: 'imported',
        destinationPath,
        processedAt: new Date(),
      })
      .where(eq(importQueue.id, queueId));

    return { success: true, destinationPath };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    await db
      .update(importQueue)
      .set({
        status: 'failed',
        errorMessage,
        processedAt: new Date(),
      })
      .where(eq(importQueue.id, queueId));

    return { success: false, error: errorMessage };
  }
}

/**
 * Manually assign a track to a queue item
 */
export async function setManualMatch(queueId: number, trackId: number): Promise<{ success: boolean; error?: string }> {
  const match = await manualMatch(trackId);
  if (!match) {
    return { success: false, error: 'Track not found' };
  }

  await db
    .update(importQueue)
    .set({
      status: 'matched',
      matchedTrackId: match.trackId,
      matchedReleaseId: match.releaseId,
      matchConfidence: 100,
      matchType: 'musicbrainz_id',
    })
    .where(eq(importQueue.id, queueId));

  return { success: true };
}

/**
 * Scan download folder for audio files and process them
 */
export async function scanDownloadFolder(): Promise<{ processed: number; errors: string[] }> {
  const errors: string[] = [];
  let processed = 0;

  async function scanDir(dirPath: string): Promise<void> {
    const entries = await readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        await scanDir(fullPath);
      } else if (entry.isFile() && isAudioFile(fullPath)) {
        try {
          await processFile(fullPath);
          processed++;
        } catch (error) {
          errors.push(`${fullPath}: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
      }
    }
  }

  try {
    await scanDir(config.downloadPath);
  } catch (error) {
    errors.push(`Scan error: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }

  return { processed, errors };
}

/**
 * Get all queue items with optional filtering
 */
export async function getImportQueue(status?: string): Promise<ImportQueueItem[]> {
  if (status) {
    return db
      .select()
      .from(importQueue)
      .where(eq(importQueue.status, status))
      .orderBy(importQueue.createdAt);
  }
  return db.select().from(importQueue).orderBy(importQueue.createdAt);
}

/**
 * Remove item from queue
 */
export async function rejectImport(queueId: number): Promise<void> {
  await db.delete(importQueue).where(eq(importQueue.id, queueId));
}

/**
 * Re-run matching for a queue item
 */
export async function rematchImport(queueId: number): Promise<MatchResult | null> {
  const items = await db
    .select()
    .from(importQueue)
    .where(eq(importQueue.id, queueId))
    .limit(1);

  if (items.length === 0) return null;

  const item = items[0];
  const metadata = await extractMetadata(item.sourcePath);
  const matchResult = await matchFile(metadata);

  await db
    .update(importQueue)
    .set({
      status: matchResult.trackId ? 'matched' : 'pending',
      matchedReleaseId: matchResult.releaseId,
      matchedTrackId: matchResult.trackId,
      matchConfidence: matchResult.confidence,
      matchType: matchResult.matchType,
      metadata,
    })
    .where(eq(importQueue.id, queueId));

  return matchResult;
}
