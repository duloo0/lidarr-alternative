import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  FolderSearch,
  Check,
  X,
  RefreshCw,
  Play,
  Square,
  FileAudio,
  AlertCircle,
  CheckCircle,
  HelpCircle,
  Search,
} from 'lucide-react';
import { api } from '../services/api';
import ManualMatchModal from '../components/ManualMatchModal';

export default function Import() {
  const queryClient = useQueryClient();
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [showManualMatch, setShowManualMatch] = useState(false);

  // Fetch import queue
  const { data: queueData, isLoading } = useQuery({
    queryKey: ['importQueue'],
    queryFn: () => api.getImportQueue(),
    refetchInterval: 5000,
  });

  // Fetch watcher status
  const { data: watcherStatus } = useQuery({
    queryKey: ['watcherStatus'],
    queryFn: api.getWatcherStatus,
    refetchInterval: 10000,
  });

  // Mutations
  const scanMutation = useMutation({
    mutationFn: api.scanDownloadFolder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['importQueue'] });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (id: number) => api.confirmImport(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['importQueue'] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) => api.rejectImport(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['importQueue'] });
    },
  });

  const rematchMutation = useMutation({
    mutationFn: (id: number) => api.rematchImport(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['importQueue'] });
    },
  });

  const startWatcherMutation = useMutation({
    mutationFn: api.startWatcher,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['watcherStatus'] });
    },
  });

  const stopWatcherMutation = useMutation({
    mutationFn: api.stopWatcher,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['watcherStatus'] });
    },
  });

  const items = queueData?.items || [];
  const pendingItems = items.filter((i: any) => i.status === 'pending');
  const matchedItems = items.filter((i: any) => i.status === 'matched');
  const importedItems = items.filter((i: any) => i.status === 'imported');
  const failedItems = items.filter((i: any) => i.status === 'failed');

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 80) return 'text-green-400';
    if (confidence >= 50) return 'text-yellow-400';
    return 'text-red-400';
  };

  const getConfidenceIcon = (confidence: number) => {
    if (confidence >= 80) return <CheckCircle className="w-4 h-4 text-green-400" />;
    if (confidence >= 50) return <AlertCircle className="w-4 h-4 text-yellow-400" />;
    return <HelpCircle className="w-4 h-4 text-red-400" />;
  };

  const getFileName = (path: string) => {
    return path.split(/[/\\]/).pop() || path;
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Import</h1>
        <div className="flex items-center gap-3">
          {/* Watcher Toggle */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-400">File Watcher:</span>
            {watcherStatus?.running ? (
              <button
                onClick={() => stopWatcherMutation.mutate()}
                className="btn btn-secondary flex items-center gap-2"
                disabled={stopWatcherMutation.isPending}
              >
                <Square className="w-4 h-4" />
                Stop
              </button>
            ) : (
              <button
                onClick={() => startWatcherMutation.mutate()}
                className="btn btn-primary flex items-center gap-2"
                disabled={startWatcherMutation.isPending}
              >
                <Play className="w-4 h-4" />
                Start
              </button>
            )}
          </div>

          {/* Manual Scan */}
          <button
            onClick={() => scanMutation.mutate()}
            className="btn btn-secondary flex items-center gap-2"
            disabled={scanMutation.isPending}
          >
            <FolderSearch className="w-4 h-4" />
            {scanMutation.isPending ? 'Scanning...' : 'Scan Downloads'}
          </button>
        </div>
      </div>

      {/* Scan Results */}
      {scanMutation.isSuccess && scanMutation.data && (
        <div className="card p-4 bg-green-900/20 border border-green-700">
          <p className="text-green-400">
            Scan complete: {scanMutation.data.processed} files processed
            {scanMutation.data.errors.length > 0 && (
              <span className="text-yellow-400">
                , {scanMutation.data.errors.length} errors
              </span>
            )}
          </p>
        </div>
      )}

      {/* Matched Items - Ready to Import */}
      <section>
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <CheckCircle className="w-5 h-5 text-green-400" />
          Ready to Import ({matchedItems.length})
        </h2>
        {matchedItems.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            No matched files ready for import
          </div>
        ) : (
          <div className="card divide-y divide-gray-800">
            {matchedItems.map((item: any) => (
              <div key={item.id} className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileAudio className="w-8 h-8 text-gray-500" />
                    <div>
                      <p className="font-medium">{getFileName(item.sourcePath)}</p>
                      <p className="text-sm text-gray-400">
                        {item.metadata?.artist} - {item.metadata?.title}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        {getConfidenceIcon(item.matchConfidence)}
                        <span className={`text-sm ${getConfidenceColor(item.matchConfidence)}`}>
                          {item.matchConfidence}% match
                        </span>
                        <span className="text-xs text-gray-500">({item.matchType})</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => confirmMutation.mutate(item.id)}
                      className="btn btn-primary flex items-center gap-2"
                      disabled={confirmMutation.isPending}
                    >
                      <Check className="w-4 h-4" />
                      Import
                    </button>
                    <button
                      onClick={() => {
                        setSelectedItem(item);
                        setShowManualMatch(true);
                      }}
                      className="btn btn-secondary"
                      title="Manual Match"
                    >
                      <Search className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => rejectMutation.mutate(item.id)}
                      className="btn btn-ghost p-2"
                      title="Remove"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pending Items - Need Manual Match */}
      <section>
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-yellow-400" />
          Needs Attention ({pendingItems.length})
        </h2>
        {pendingItems.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            No files need manual matching
          </div>
        ) : (
          <div className="card divide-y divide-gray-800">
            {pendingItems.map((item: any) => (
              <div key={item.id} className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileAudio className="w-8 h-8 text-yellow-500" />
                    <div>
                      <p className="font-medium">{getFileName(item.sourcePath)}</p>
                      <p className="text-sm text-gray-400">
                        {item.metadata?.artist || 'Unknown Artist'} -{' '}
                        {item.metadata?.title || 'Unknown Title'}
                      </p>
                      <p className="text-xs text-gray-500">
                        {item.metadata?.album && `Album: ${item.metadata.album}`}
                        {item.metadata?.trackNumber && ` | Track ${item.metadata.trackNumber}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => rematchMutation.mutate(item.id)}
                      className="btn btn-secondary flex items-center gap-2"
                      disabled={rematchMutation.isPending}
                    >
                      <RefreshCw className="w-4 h-4" />
                      Rematch
                    </button>
                    <button
                      onClick={() => {
                        setSelectedItem(item);
                        setShowManualMatch(true);
                      }}
                      className="btn btn-primary flex items-center gap-2"
                    >
                      <Search className="w-4 h-4" />
                      Manual Match
                    </button>
                    <button
                      onClick={() => rejectMutation.mutate(item.id)}
                      className="btn btn-ghost p-2"
                      title="Remove"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Failed Items */}
      {failedItems.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2 text-red-400">
            <X className="w-5 h-5" />
            Failed ({failedItems.length})
          </h2>
          <div className="card divide-y divide-gray-800">
            {failedItems.map((item: any) => (
              <div key={item.id} className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileAudio className="w-8 h-8 text-red-500" />
                    <div>
                      <p className="font-medium">{getFileName(item.sourcePath)}</p>
                      <p className="text-sm text-red-400">{item.errorMessage}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => rematchMutation.mutate(item.id)}
                      className="btn btn-secondary"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => rejectMutation.mutate(item.id)}
                      className="btn btn-ghost p-2"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent Imports */}
      <section>
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2 text-green-400">
          <Download className="w-5 h-5" />
          Recently Imported ({importedItems.length})
        </h2>
        {importedItems.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            No recent imports
          </div>
        ) : (
          <div className="card divide-y divide-gray-800">
            {importedItems.slice(0, 10).map((item: any) => (
              <div key={item.id} className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <FileAudio className="w-8 h-8 text-green-500" />
                  <div>
                    <p className="font-medium">{getFileName(item.sourcePath)}</p>
                    <p className="text-sm text-gray-400">{item.destinationPath}</p>
                  </div>
                </div>
                <div className="text-sm text-gray-400">
                  {item.processedAt && new Date(item.processedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Manual Match Modal */}
      {showManualMatch && selectedItem && (
        <ManualMatchModal
          item={selectedItem}
          onClose={() => {
            setShowManualMatch(false);
            setSelectedItem(null);
          }}
          onMatch={() => {
            queryClient.invalidateQueries({ queryKey: ['importQueue'] });
            setShowManualMatch(false);
            setSelectedItem(null);
          }}
        />
      )}
    </div>
  );
}
