import type { DownloadQueueItem } from '../../../db/schema.js';

export interface ProgressEvent {
  itemId: number;
  status: 'downloading' | 'completed' | 'failed';
  progress: number; // 0-100
  downloadedSize: number;
  totalSize?: number;
  speed?: number; // bytes per second
  eta?: number; // seconds remaining
  error?: string;
}

export interface ClientStatus {
  name: string;
  available: boolean;
  authenticated?: boolean;
  error?: string;
}

export interface DownloadResult {
  success: boolean;
  outputPath?: string;
  fileSize?: number;
  error?: string;
}

export interface DownloadClient {
  /** Unique name for this client */
  name: string;

  /** Check if this client can handle the given source type */
  canHandle(source: string): boolean;

  /**
   * Download the item, yielding progress events
   * Should handle its own retries internally
   */
  download(item: DownloadQueueItem): AsyncGenerator<ProgressEvent, DownloadResult, void>;

  /** Cancel an in-progress download */
  cancel(itemId: number): Promise<void>;

  /** Get the current status of this client */
  getStatus(): Promise<ClientStatus>;

  /** Initialize the client (called on startup) */
  initialize?(): Promise<void>;

  /** Cleanup resources (called on shutdown) */
  shutdown?(): Promise<void>;
}
