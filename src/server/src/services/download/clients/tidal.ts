import type { DownloadQueueItem } from '../../../db/schema.js';
import type { DownloadClient, ProgressEvent, ClientStatus, DownloadResult } from './interface.js';
import { tidalAuthService, tidalApi, tidalDownloader, type AudioQuality } from '../../tidal/index.js';
import { config } from '../../../config/index.js';
import { generateArtistFolder, generateAlbumFolder } from '../../naming/index.js';
import { tagFile, type TrackTags } from '../../tagging/index.js';
import path from 'path';

class TidalDownloadClient implements DownloadClient {
  name = 'tidal';
  private activeDownloads = new Map<number, { cancelled: boolean }>();
  private downloadDelay = 3000; // ms between downloads

  canHandle(source: string): boolean {
    return source === 'tidal';
  }

  async *download(item: DownloadQueueItem): AsyncGenerator<ProgressEvent, DownloadResult, void> {
    const state = { cancelled: false };
    this.activeDownloads.set(item.id, state);

    try {
      // Check if authenticated
      const isAuth = await tidalAuthService.isAuthenticated();
      if (!isAuth) {
        yield {
          itemId: item.id,
          status: 'failed',
          progress: 0,
          downloadedSize: 0,
          error: 'Not authenticated with Tidal',
        };
        return { success: false, error: 'Not authenticated with Tidal' };
      }

      // Get Tidal track/album ID from sourceId
      const tidalId = item.sourceId;
      if (!tidalId) {
        yield {
          itemId: item.id,
          status: 'failed',
          progress: 0,
          downloadedSize: 0,
          error: 'No Tidal ID specified',
        };
        return { success: false, error: 'No Tidal ID specified' };
      }

      // Determine quality (default to LOSSLESS)
      const quality = (item.quality?.toUpperCase() || 'LOSSLESS') as AudioQuality;

      // Download directly to library path (no staging area)
      const baseDir = config.musicPath || '/music';
      const artistDir = await generateArtistFolder({ name: item.displayArtist || 'Unknown Artist' });
      const albumDir = await generateAlbumFolder(
        { name: item.displayArtist || 'Unknown Artist' },
        { title: item.displayAlbum || 'Unknown Album' }
      );
      const outputDir = path.join(baseDir, artistDir, albumDir);

      // Check if cancelled before starting
      if (state.cancelled) {
        yield {
          itemId: item.id,
          status: 'failed',
          progress: 0,
          downloadedSize: 0,
          error: 'Download cancelled',
        };
        return { success: false, error: 'Download cancelled' };
      }

      // Track download progress
      let lastProgressTime = Date.now();
      let lastDownloadedSize = 0;

      // Download the track
      const result = await tidalDownloader.downloadTrack(
        tidalId,
        outputDir,
        quality,
        (progress) => {
          // Check for cancellation
          if (state.cancelled) {
            throw new Error('Download cancelled');
          }

          // Calculate speed
          const now = Date.now();
          const timeDiff = (now - lastProgressTime) / 1000;
          const sizeDiff = progress.downloadedBytes - lastDownloadedSize;
          const speed = timeDiff > 0 ? sizeDiff / timeDiff : 0;

          // Calculate ETA
          const progressPercent = progress.totalChunks > 0
            ? (progress.currentChunk / progress.totalChunks) * 100
            : 0;
          const remainingChunks = progress.totalChunks - progress.currentChunk;
          const avgTimePerChunk = progress.currentChunk > 0
            ? (now - lastProgressTime) / progress.currentChunk
            : 1000;
          const eta = remainingChunks * avgTimePerChunk / 1000;

          lastProgressTime = now;
          lastDownloadedSize = progress.downloadedBytes;

          // Note: We can't yield from inside a callback, so we'll emit progress differently
        }
      );

      if (result.success && result.filePath) {
        // Tag the downloaded file with metadata
        try {
          const track = await tidalApi.getTrack(tidalId);
          const album = track.album;

          const tags: TrackTags = {
            title: item.displayTitle || tidalApi.formatTitle(track),
            artist: item.displayArtist || track.artists[0]?.name || 'Unknown Artist',
            album: item.displayAlbum || (album?.title || 'Unknown Album'),
            albumArtist: track.artists[0]?.name,
            trackNumber: track.trackNumber,
            discNumber: track.volumeNumber,
            // Get cover art from album if available
            coverUrl: album?.cover
              ? `https://resources.tidal.com/images/${album.cover.replace(/-/g, '/')}/640x640.jpg`
              : undefined,
          };

          const tagResult = await tagFile(result.filePath, tags);
          if (!tagResult.success) {
            console.warn(`[Tidal] Failed to tag file: ${tagResult.error}`);
          } else {
            console.log(`[Tidal] Tagged: ${path.basename(result.filePath)}`);
          }
        } catch (tagError) {
          console.warn(`[Tidal] Error tagging file:`, tagError);
          // Don't fail the download if tagging fails
        }

        yield {
          itemId: item.id,
          status: 'completed',
          progress: 100,
          downloadedSize: result.fileSize || 0,
          totalSize: result.fileSize,
        };

        return {
          success: true,
          outputPath: result.filePath,
          fileSize: result.fileSize,
        };
      } else {
        yield {
          itemId: item.id,
          status: 'failed',
          progress: 0,
          downloadedSize: 0,
          error: result.error || 'Download failed - no file path returned',
        };

        return {
          success: false,
          error: result.error || 'Download failed - no file path returned',
        };
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      yield {
        itemId: item.id,
        status: 'failed',
        progress: 0,
        downloadedSize: 0,
        error: errorMessage,
      };

      return {
        success: false,
        error: errorMessage,
      };
    } finally {
      this.activeDownloads.delete(item.id);
    }
  }

  async cancel(itemId: number): Promise<void> {
    const state = this.activeDownloads.get(itemId);
    if (state) {
      state.cancelled = true;
    }
  }

  async getStatus(): Promise<ClientStatus> {
    try {
      const isAuth = await tidalAuthService.isAuthenticated();
      return {
        name: this.name,
        available: true,
        authenticated: isAuth,
      };
    } catch (error) {
      return {
        name: this.name,
        available: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  async initialize(): Promise<void> {
    // Nothing to initialize
  }

  async shutdown(): Promise<void> {
    // Cancel all active downloads
    for (const [itemId, state] of this.activeDownloads) {
      state.cancelled = true;
    }
    this.activeDownloads.clear();
  }

  /** Sanitize filename/directory name for filesystem */
  private sanitizeFilename(filename: string): string {
    return filename
      .replace(/[<>:"/\\|?*]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 200);
  }
}

export const tidalDownloadClient = new TidalDownloadClient();
