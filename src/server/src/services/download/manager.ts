import { EventEmitter } from 'events';
import { eq, and, or, desc, asc, sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { downloadQueue, tracks, releases, history, type DownloadQueueItem, type NewDownloadQueueItem } from '../../db/schema.js';
import type { DownloadClient, ProgressEvent, DownloadResult } from './clients/interface.js';
import path from 'path';

export interface DownloadManagerConfig {
  maxConcurrent: number;
  retryDelay: number; // ms
  maxRetries: number;
}

/** Public interface for the download manager */
export interface IDownloadManager {
  registerClient(client: DownloadClient): void;
  getClient(source: string): DownloadClient | undefined;
  addToQueue(item: NewDownloadQueueItem): Promise<DownloadQueueItem>;
  getQueue(status?: string): Promise<DownloadQueueItem[]>;
  getQueueItem(id: number): Promise<DownloadQueueItem | undefined>;
  cancelDownload(id: number): Promise<boolean>;
  retryDownload(id: number): Promise<boolean>;
  removeFromQueue(id: number): Promise<boolean>;
  clearCompleted(): Promise<number>;
  getStats(): Promise<{ queued: number; downloading: number; completed: number; failed: number }>;
  start(): void;
  stop(): void;
  initialize(): Promise<void>;
  shutdown(): Promise<void>;
  on(event: string, listener: (...args: any[]) => void): this;
  emit(event: string, ...args: any[]): boolean;
}

const DEFAULT_CONFIG: DownloadManagerConfig = {
  maxConcurrent: 3,
  retryDelay: 5000,
  maxRetries: 3,
};

class DownloadManager extends EventEmitter {
  private clients: Map<string, DownloadClient> = new Map();
  private activeDownloads: Map<number, AbortController> = new Map();
  private config: DownloadManagerConfig;
  private processing = false;
  private processTimeout: NodeJS.Timeout | null = null;

  constructor(config: Partial<DownloadManagerConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Register a download client */
  registerClient(client: DownloadClient): void {
    this.clients.set(client.name, client);
    console.log(`Registered download client: ${client.name}`);
  }

  /** Get a client that can handle the given source */
  getClient(source: string): DownloadClient | undefined {
    for (const client of this.clients.values()) {
      if (client.canHandle(source)) {
        return client;
      }
    }
    return undefined;
  }

  /** Add item to download queue */
  async addToQueue(item: NewDownloadQueueItem): Promise<DownloadQueueItem> {
    const [inserted] = await db.insert(downloadQueue).values(item).returning();
    this.emit('queue:added', inserted);
    this.scheduleProcessing();
    return inserted;
  }

  /** Get all queue items */
  async getQueue(status?: string): Promise<DownloadQueueItem[]> {
    if (status) {
      return db
        .select()
        .from(downloadQueue)
        .where(eq(downloadQueue.status, status))
        .orderBy(desc(downloadQueue.priority), asc(downloadQueue.createdAt));
    }
    return db
      .select()
      .from(downloadQueue)
      .orderBy(desc(downloadQueue.priority), asc(downloadQueue.createdAt));
  }

  /** Get queue item by ID */
  async getQueueItem(id: number): Promise<DownloadQueueItem | undefined> {
    const [item] = await db
      .select()
      .from(downloadQueue)
      .where(eq(downloadQueue.id, id))
      .limit(1);
    return item;
  }

  /** Cancel a download */
  async cancelDownload(id: number): Promise<boolean> {
    const controller = this.activeDownloads.get(id);
    if (controller) {
      controller.abort();
      this.activeDownloads.delete(id);
    }

    await db
      .update(downloadQueue)
      .set({ status: 'cancelled' })
      .where(eq(downloadQueue.id, id));

    this.emit('download:cancelled', id);
    return true;
  }

  /** Retry a failed download */
  async retryDownload(id: number): Promise<boolean> {
    const [item] = await db
      .select()
      .from(downloadQueue)
      .where(eq(downloadQueue.id, id))
      .limit(1);

    if (!item || item.status !== 'failed') {
      return false;
    }

    await db
      .update(downloadQueue)
      .set({
        status: 'queued',
        progress: 0,
        downloadedSize: 0,
        errorMessage: null,
        retryCount: (item.retryCount || 0) + 1,
      })
      .where(eq(downloadQueue.id, id));

    this.scheduleProcessing();
    return true;
  }

  /** Remove item from queue */
  async removeFromQueue(id: number): Promise<boolean> {
    // Cancel if active
    await this.cancelDownload(id);

    await db.delete(downloadQueue).where(eq(downloadQueue.id, id));
    this.emit('queue:removed', id);
    return true;
  }

  /** Clear completed/failed items */
  async clearCompleted(): Promise<number> {
    const result = await db
      .delete(downloadQueue)
      .where(or(eq(downloadQueue.status, 'completed'), eq(downloadQueue.status, 'failed')))
      .returning();
    return result.length;
  }

  /** Get queue statistics */
  async getStats(): Promise<{
    queued: number;
    downloading: number;
    completed: number;
    failed: number;
  }> {
    const items = await db.select().from(downloadQueue);
    return {
      queued: items.filter((i) => i.status === 'queued').length,
      downloading: items.filter((i) => i.status === 'downloading').length,
      completed: items.filter((i) => i.status === 'completed').length,
      failed: items.filter((i) => i.status === 'failed').length,
    };
  }

  /** Start processing the queue */
  start(): void {
    this.processing = true;
    this.scheduleProcessing();
    console.log('Download manager started');
  }

  /** Stop processing the queue */
  stop(): void {
    this.processing = false;
    if (this.processTimeout) {
      clearTimeout(this.processTimeout);
      this.processTimeout = null;
    }
    console.log('Download manager stopped');
  }

  private scheduleProcessing(): void {
    if (!this.processing) return;

    if (this.processTimeout) {
      clearTimeout(this.processTimeout);
    }

    this.processTimeout = setTimeout(() => this.processQueue(), 100);
  }

  private async processQueue(): Promise<void> {
    if (!this.processing) return;

    // Check if we can start more downloads
    if (this.activeDownloads.size >= this.config.maxConcurrent) {
      return;
    }

    // Get next queued item
    const [nextItem] = await db
      .select()
      .from(downloadQueue)
      .where(eq(downloadQueue.status, 'queued'))
      .orderBy(desc(downloadQueue.priority), asc(downloadQueue.createdAt))
      .limit(1);

    if (!nextItem) {
      return;
    }

    // Find a client that can handle this download
    const client = this.getClient(nextItem.source);
    if (!client) {
      await db
        .update(downloadQueue)
        .set({
          status: 'failed',
          errorMessage: `No download client available for source: ${nextItem.source}`,
        })
        .where(eq(downloadQueue.id, nextItem.id));
      this.scheduleProcessing();
      return;
    }

    // Start the download
    this.startDownload(nextItem, client);

    // Check if we can start more
    this.scheduleProcessing();
  }

  private async startDownload(item: DownloadQueueItem, client: DownloadClient): Promise<void> {
    const controller = new AbortController();
    this.activeDownloads.set(item.id, controller);

    // Update status to downloading
    await db
      .update(downloadQueue)
      .set({
        status: 'downloading',
        startedAt: new Date(),
      })
      .where(eq(downloadQueue.id, item.id));

    this.emit('download:started', item.id);

    try {
      // Use manual iteration to capture the generator's return value
      const generator = client.download(item);
      let result: DownloadResult = { success: false };
      let iterResult = await generator.next();

      while (!iterResult.done) {
        if (controller.signal.aborted) {
          break;
        }

        const progress = iterResult.value;

        // Update progress in database
        await db
          .update(downloadQueue)
          .set({
            progress: progress.progress,
            downloadedSize: progress.downloadedSize,
            totalSize: progress.totalSize || item.totalSize,
          })
          .where(eq(downloadQueue.id, item.id));

        // Emit progress event
        this.emit('download:progress', progress);

        iterResult = await generator.next();
      }

      // Capture the final return value (DownloadResult)
      if (iterResult.done) {
        result = iterResult.value;
      }

      // Download completed - get final state
      const [finalItem] = await db
        .select()
        .from(downloadQueue)
        .where(eq(downloadQueue.id, item.id))
        .limit(1);

      if (finalItem && finalItem.status === 'downloading') {
        // Mark as completed with output path
        await db
          .update(downloadQueue)
          .set({
            status: 'completed',
            progress: 100,
            completedAt: new Date(),
            outputPath: result.outputPath,
            totalSize: result.fileSize || finalItem.totalSize,
          })
          .where(eq(downloadQueue.id, item.id));

        this.emit('download:completed', item.id);

        // Update track record directly (no import process needed)
        if (result.success && result.outputPath) {
          await this.updateTrackAfterDownload(item, result);
        }
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      // Check if we should retry
      const currentRetries = item.retryCount || 0;
      if (currentRetries < this.config.maxRetries) {
        await db
          .update(downloadQueue)
          .set({
            status: 'queued',
            errorMessage: `Retry ${currentRetries + 1}: ${errorMessage}`,
            retryCount: currentRetries + 1,
          })
          .where(eq(downloadQueue.id, item.id));

        // Schedule retry after delay
        setTimeout(() => this.scheduleProcessing(), this.config.retryDelay);
      } else {
        await db
          .update(downloadQueue)
          .set({
            status: 'failed',
            errorMessage,
          })
          .where(eq(downloadQueue.id, item.id));

        this.emit('download:failed', { id: item.id, error: errorMessage });
      }
    } finally {
      this.activeDownloads.delete(item.id);
      this.scheduleProcessing();
    }
  }

  /**
   * Update track record directly after successful download (no import process needed)
   */
  private async updateTrackAfterDownload(item: DownloadQueueItem, result: DownloadResult): Promise<void> {
    try {
      if (!result.outputPath) {
        console.log(`[Download] No output path for item ${item.id}, skipping track update`);
        return;
      }

      // If we have a trackId, update the track record directly
      if (item.trackId) {
        const ext = path.extname(result.outputPath).slice(1).toLowerCase();

        await db.update(tracks)
          .set({
            filePath: result.outputPath,
            fileFormat: ext,
            fileSize: result.fileSize || null,
            lossless: ['flac', 'wav', 'alac'].includes(ext),
            importedAt: new Date(),
          })
          .where(eq(tracks.id, item.trackId));

        console.log(`[Download] Updated track ${item.trackId} with file: ${path.basename(result.outputPath)}`);

        // Log to history
        await db.insert(history).values({
          eventType: 'imported',
          releaseId: item.releaseId,
          trackId: item.trackId,
          sourceTitle: item.displayTitle || path.basename(result.outputPath),
          quality: item.quality,
          data: {
            source: item.source,
            filePath: result.outputPath,
            fileSize: result.fileSize,
          },
        });
      }

      // Update release owned count if we have a releaseId
      if (item.releaseId) {
        // Count how many tracks for this release now have files
        const ownedTracksResult = await db
          .select({ count: sql<number>`COUNT(*)` })
          .from(tracks)
          .where(and(
            eq(tracks.releaseId, item.releaseId),
            sql`${tracks.filePath} IS NOT NULL`
          ));

        const ownedCount = Number(ownedTracksResult[0]?.count || 0);

        // Get release track count
        const [release] = await db
          .select({ trackCount: releases.trackCount })
          .from(releases)
          .where(eq(releases.id, item.releaseId))
          .limit(1);

        const trackCount = release?.trackCount || 0;

        // Update release with new owned count and status
        const newStatus = ownedCount >= trackCount && trackCount > 0 ? 'owned' : 'downloading';

        await db.update(releases)
          .set({
            ownedTracks: ownedCount,
            status: newStatus,
            updatedAt: new Date(),
          })
          .where(eq(releases.id, item.releaseId));

        console.log(`[Download] Release ${item.releaseId}: ${ownedCount}/${trackCount} tracks owned, status: ${newStatus}`);

        // Emit event if release is now fully owned
        if (newStatus === 'owned') {
          this.emit('release:completed', { releaseId: item.releaseId });
        }
      }
    } catch (error) {
      console.error(`[Download] Error updating track after download:`, error);
    }
  }

  /** Initialize all registered clients */
  async initialize(): Promise<void> {
    for (const client of this.clients.values()) {
      if (client.initialize) {
        try {
          await client.initialize();
        } catch (error) {
          console.error(`Failed to initialize client ${client.name}:`, error);
        }
      }
    }
    this.start();
  }

  /** Shutdown all clients */
  async shutdown(): Promise<void> {
    this.stop();

    // Cancel all active downloads
    for (const [id, controller] of this.activeDownloads) {
      controller.abort();
    }
    this.activeDownloads.clear();

    // Shutdown clients
    for (const client of this.clients.values()) {
      if (client.shutdown) {
        try {
          await client.shutdown();
        } catch (error) {
          console.error(`Failed to shutdown client ${client.name}:`, error);
        }
      }
    }
  }
}

// Singleton instance - export as interface type to hide private members
export const downloadManager: IDownloadManager = new DownloadManager();
