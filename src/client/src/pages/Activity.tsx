import { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Disc, X, RefreshCw, Trash2, Trash, Wifi, WifiOff } from 'lucide-react';
import { api } from '../services/api';

interface ProgressData {
  [id: number]: {
    progress: number;
    downloadedSize: number;
    totalSize?: number;
    speed?: number;
    eta?: number;
  };
}

export default function Activity() {
  const queryClient = useQueryClient();
  const [sseConnected, setSseConnected] = useState(false);
  const [progressData, setProgressData] = useState<ProgressData>({});

  // SSE connection for real-time updates
  useEffect(() => {
    const apiBase = import.meta.env.DEV ? 'http://localhost:8686' : '';
    const eventSource = new EventSource(`${apiBase}/api/events`);

    eventSource.addEventListener('connected', () => {
      setSseConnected(true);
    });

    eventSource.addEventListener('download:progress', (event) => {
      const data = JSON.parse(event.data);
      setProgressData((prev) => ({
        ...prev,
        [data.itemId]: {
          progress: data.progress,
          downloadedSize: data.downloadedSize,
          totalSize: data.totalSize,
          speed: data.speed,
          eta: data.eta,
        },
      }));
    });

    eventSource.addEventListener('download:started', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.addEventListener('download:completed', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.addEventListener('download:failed', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.addEventListener('download:cancelled', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.addEventListener('queue:added', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.addEventListener('queue:removed', () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    });

    eventSource.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      eventSource.close();
      setSseConnected(false);
    };
  }, [queryClient]);

  const { data: queue, isLoading } = useQuery({
    queryKey: ['queue'],
    queryFn: api.getQueue,
    refetchInterval: sseConnected ? false : 5000, // Only poll if SSE disconnected
  });

  const cancelMutation = useMutation({
    mutationFn: (id: number) => api.cancelDownload(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: number) => api.retryDownload(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const clearMutation = useMutation({
    mutationFn: api.clearQueue,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const formatBytes = useCallback((bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }, []);

  const formatSpeed = useCallback((bytesPerSec?: number) => {
    if (!bytesPerSec) return '';
    return `${formatBytes(bytesPerSec)}/s`;
  }, [formatBytes]);

  const formatEta = useCallback((seconds?: number) => {
    if (!seconds) return '';
    if (seconds < 60) return `${Math.round(seconds)}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  const activeDownloads = queue?.filter((item: any) =>
    ['queued', 'downloading'].includes(item.status)
  ) || [];

  const completedDownloads = queue?.filter((item: any) =>
    item.status === 'completed'
  ) || [];

  const failedDownloads = queue?.filter((item: any) =>
    item.status === 'failed'
  ) || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Activity</h1>
        <div className="flex items-center gap-3">
          <div className={`flex items-center gap-1 text-sm ${sseConnected ? 'text-green-400' : 'text-gray-500'}`}>
            {sseConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            {sseConnected ? 'Live' : 'Polling'}
          </div>
          {(completedDownloads.length > 0 || failedDownloads.length > 0) && (
            <button
              onClick={() => clearMutation.mutate()}
              className="btn btn-secondary text-sm"
              disabled={clearMutation.isPending}
            >
              <Trash className="w-4 h-4 mr-1" />
              Clear History
            </button>
          )}
        </div>
      </div>

      {/* Active Downloads */}
      <section>
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Download className="w-5 h-5" />
          Active Downloads ({activeDownloads.length})
        </h2>
        {activeDownloads.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            No active downloads
          </div>
        ) : (
          <div className="card divide-y divide-gray-800">
            {activeDownloads.map((item: any) => (
              <div key={item.id} className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-gray-800 rounded flex items-center justify-center">
                      {item.release?.coverUrl ? (
                        <img
                          src={item.release.coverUrl}
                          alt=""
                          className="w-full h-full object-cover rounded"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <Disc className="w-6 h-6 text-gray-600" />
                      )}
                    </div>
                    <div>
                      <p className="font-medium">{item.release?.title || item.displayTitle || 'Unknown'}</p>
                      <p className="text-sm text-gray-400">
                        {item.artist?.name || item.displayArtist || 'Unknown'}
                        {item.displayAlbum && !item.release?.title && (
                          <span className="text-gray-500"> · {item.displayAlbum}</span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`badge badge-${item.status}`}>
                      {item.status}
                    </span>
                    <button
                      onClick={() => cancelMutation.mutate(item.id)}
                      className="btn btn-ghost p-2"
                      title="Cancel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {item.status === 'downloading' && (() => {
                  const realTimeData = progressData[item.id];
                  const progress = realTimeData?.progress ?? item.progress ?? 0;
                  const downloadedSize = realTimeData?.downloadedSize ?? item.downloadedSize ?? 0;
                  const totalSize = realTimeData?.totalSize ?? item.totalSize;
                  const speed = realTimeData?.speed;
                  const eta = realTimeData?.eta;

                  return (
                    <div className="mt-2">
                      <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary-500 transition-all duration-300"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-sm text-gray-400 mt-1">
                        <span>
                          {progress.toFixed(1)}%
                          {totalSize && ` - ${formatBytes(downloadedSize)} / ${formatBytes(totalSize)}`}
                        </span>
                        <span className="flex items-center gap-2">
                          {speed && <span>{formatSpeed(speed)}</span>}
                          {eta && <span>ETA: {formatEta(eta)}</span>}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Failed Downloads */}
      {failedDownloads.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2 text-red-400">
            <X className="w-5 h-5" />
            Failed ({failedDownloads.length})
          </h2>
          <div className="card divide-y divide-gray-800">
            {failedDownloads.map((item: any) => (
              <div key={item.id} className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gray-800 rounded flex items-center justify-center">
                    <Disc className="w-6 h-6 text-gray-600" />
                  </div>
                  <div>
                    <p className="font-medium">{item.release?.title || item.displayTitle || 'Unknown'}</p>
                    <p className="text-sm text-gray-400">
                      {item.artist?.name || item.displayArtist || 'Unknown'}
                      {item.displayAlbum && !item.release?.title && (
                        <span className="text-gray-500"> · {item.displayAlbum}</span>
                      )}
                    </p>
                    {item.errorMessage && (
                      <p className="text-sm text-red-400 mt-1">{item.errorMessage}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => retryMutation.mutate(item.id)}
                    className="btn btn-secondary"
                    title="Retry"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Retry
                  </button>
                  <button
                    onClick={() => cancelMutation.mutate(item.id)}
                    className="btn btn-ghost p-2"
                    title="Remove"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Completed Downloads */}
      <section>
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2 text-green-400">
          <Download className="w-5 h-5" />
          Recent Imports ({completedDownloads.length})
        </h2>
        {completedDownloads.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            No recent imports
          </div>
        ) : (
          <div className="card divide-y divide-gray-800">
            {completedDownloads.slice(0, 10).map((item: any) => (
              <div key={item.id} className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gray-800 rounded flex items-center justify-center">
                    <Disc className="w-6 h-6 text-gray-600" />
                  </div>
                  <div>
                    <p className="font-medium">{item.release?.title || item.displayTitle || 'Unknown'}</p>
                    <p className="text-sm text-gray-400">
                      {item.artist?.name || item.displayArtist || 'Unknown'}
                      {item.displayAlbum && !item.release?.title && (
                        <span className="text-gray-500"> · {item.displayAlbum}</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="text-sm text-gray-400">
                  {item.completedAt && new Date(item.completedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
