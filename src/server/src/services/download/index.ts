import { downloadManager as _downloadManager, type DownloadManagerConfig, type IDownloadManager } from './manager.js';
import { tidalDownloadClient } from './clients/tidal.js';

// Register download clients
_downloadManager.registerClient(tidalDownloadClient);

export const downloadManager = _downloadManager;
export type { DownloadManagerConfig, IDownloadManager };
export { setupDownloadSSE, registerSSERoute, getConnectedClients } from './sse.js';
export type {
  DownloadClient,
  ProgressEvent,
  ClientStatus,
  DownloadResult,
} from './clients/interface.js';
export { tidalDownloadClient } from './clients/tidal.js';
