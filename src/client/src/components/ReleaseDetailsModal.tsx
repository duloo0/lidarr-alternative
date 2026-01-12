import { useState } from 'react';
import { X, Disc, Clock, RefreshCw, Loader2, Search, Download } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';

interface ReleaseDetailsModalProps {
  releaseId: number;
  onClose: () => void;
}

export default function ReleaseDetailsModal({ releaseId, onClose }: ReleaseDetailsModalProps) {
  const queryClient = useQueryClient();
  const [showTidalSearch, setShowTidalSearch] = useState(false);

  const { data: release, isLoading } = useQuery({
    queryKey: ['release', releaseId],
    queryFn: () => api.getRelease(String(releaseId)),
  });

  const { data: tidalMatches, isLoading: tidalLoading } = useQuery({
    queryKey: ['tidal-match', releaseId],
    queryFn: () => api.matchTidalRelease(releaseId),
    enabled: showTidalSearch,
  });

  const refreshMutation = useMutation({
    mutationFn: () => api.refreshReleaseTracks(String(releaseId)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['release', releaseId] });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: (status: string) => api.updateRelease(String(releaseId), { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['release', releaseId] });
      queryClient.invalidateQueries({ queryKey: ['artist-releases'] });
    },
  });

  const downloadMutation = useMutation({
    mutationFn: (tidalId: number) => api.downloadTidalAlbum(String(tidalId), { quality: 'HI_RES_LOSSLESS', releaseId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['release', releaseId] });
      queryClient.invalidateQueries({ queryKey: ['artist-releases'] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      setShowTidalSearch(false);
    },
  });

  const formatDuration = (ms: number | null) => {
    if (!ms) return '--:--';
    const minutes = Math.floor(ms / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const getTotalDuration = () => {
    if (!release?.tracks?.length) return null;
    const totalMs = release.tracks.reduce((sum: number, track: any) => sum + (track.durationMs || 0), 0);
    if (totalMs === 0) return null;
    const hours = Math.floor(totalMs / 3600000);
    const minutes = Math.floor((totalMs % 3600000) / 60000);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  // Group tracks by disc
  const tracksByDisc = (release?.tracks || []).reduce((acc: Record<number, any[]>, track: any) => {
    const disc = track.discNumber || 1;
    if (!acc[disc]) acc[disc] = [];
    acc[disc].push(track);
    return acc;
  }, {});

  const discNumbers = Object.keys(tracksByDisc).map(Number).sort((a, b) => a - b);

  const getQualityLabel = (quality?: string) => {
    if (quality === 'HI_RES_LOSSLESS' || quality === 'HI_RES') return 'Hi-Res';
    if (quality === 'LOSSLESS') return 'Lossless';
    if (quality === 'HIGH') return 'High';
    return quality || 'Unknown';
  };

  const getQualityColor = (quality?: string) => {
    if (quality === 'HI_RES_LOSSLESS' || quality === 'HI_RES') return 'text-purple-400';
    if (quality === 'LOSSLESS') return 'text-blue-400';
    return 'text-gray-400';
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-card rounded-lg max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-gray-800 flex items-center justify-between">
          <h2 className="text-xl font-semibold truncate pr-4">{release?.title || 'Loading...'}</h2>
          <button onClick={onClose} className="p-2 hover:bg-gray-800 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-4 space-y-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            </div>
          ) : (
            <>
              {/* Release Info */}
              <div className="flex gap-4">
                <div className="w-32 h-32 bg-gray-800 rounded flex-shrink-0 overflow-hidden">
                  {release?.coverUrl ? (
                    <img
                      src={release.coverUrl}
                      alt={release.title}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Disc className="w-12 h-12 text-gray-600" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
                    <span className="capitalize">{release?.releaseType}</span>
                    {release?.releaseDate && (
                      <>
                        <span>-</span>
                        <span>{new Date(release.releaseDate).toLocaleDateString()}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-sm text-gray-400 mb-3">
                    <span>{release?.trackCount || release?.tracks?.length || 0} tracks</span>
                    {getTotalDuration() && (
                      <>
                        <span>-</span>
                        <span>{getTotalDuration()}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-400">Status:</span>
                    <select
                      value={release?.status || 'wanted'}
                      onChange={(e) => updateStatusMutation.mutate(e.target.value)}
                      disabled={updateStatusMutation.isPending}
                      className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    >
                      <option value="wanted">Wanted</option>
                      <option value="owned">Owned</option>
                      <option value="ignored">Ignored</option>
                    </select>
                  </div>
                  {release?.status === 'wanted' && (
                    <button
                      onClick={() => setShowTidalSearch(true)}
                      className="mt-3 flex items-center gap-2 px-3 py-1.5 bg-primary-600 hover:bg-primary-500 rounded-lg text-sm transition-colors"
                    >
                      <Search className="w-4 h-4" />
                      Search Tidal
                    </button>
                  )}
                </div>
              </div>

              {/* Tidal Search Results */}
              {showTidalSearch && (
                <div className="border border-gray-700 rounded-lg p-4">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold flex items-center gap-2">
                      <Search className="w-4 h-4" />
                      Tidal Matches
                    </h3>
                    <button
                      onClick={() => setShowTidalSearch(false)}
                      className="text-gray-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {tidalLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin text-primary-500" />
                    </div>
                  ) : tidalMatches?.matches?.length === 0 ? (
                    <p className="text-gray-400 text-center py-4">No matches found on Tidal</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {tidalMatches?.matches?.map((match: any) => (
                        <div
                          key={match.tidalId}
                          className="flex items-center gap-3 p-2 bg-gray-800 rounded-lg hover:bg-gray-700 transition-colors"
                        >
                          <div className="w-12 h-12 bg-gray-700 rounded flex-shrink-0 overflow-hidden">
                            {match.coverUrl ? (
                              <img src={match.coverUrl} alt={match.title} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Disc className="w-6 h-6 text-gray-500" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">{match.title}</p>
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-gray-400">{match.artistName}</span>
                              <span className="text-gray-600">|</span>
                              <span className={getQualityColor(match.audioQuality)}>
                                {getQualityLabel(match.audioQuality)}
                              </span>
                              {match.explicit && (
                                <>
                                  <span className="text-gray-600">|</span>
                                  <span className="text-red-400">Explicit</span>
                                </>
                              )}
                              <span className="text-gray-600">|</span>
                              <span className="text-gray-400">{match.trackCount} tracks</span>
                            </div>
                          </div>
                          <button
                            onClick={() => downloadMutation.mutate(match.tidalId)}
                            disabled={downloadMutation.isPending}
                            className="p-2 bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 rounded transition-colors"
                            title="Download this version"
                          >
                            {downloadMutation.isPending ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Download className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Track List */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold">Tracks</h3>
                  <button
                    onClick={() => refreshMutation.mutate()}
                    disabled={refreshMutation.isPending}
                    className="flex items-center gap-1 text-sm text-gray-400 hover:text-white transition-colors disabled:opacity-50"
                  >
                    {refreshMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4" />
                    )}
                    Refresh from MusicBrainz
                  </button>
                </div>

                {!release?.tracks?.length ? (
                  <div className="text-center py-8 text-gray-400 bg-gray-800 rounded-lg">
                    <p>No tracks found.</p>
                    <p className="text-sm mt-1">Click "Refresh from MusicBrainz" to fetch track data.</p>
                  </div>
                ) : (
                  discNumbers.map((discNum) => (
                    <div key={discNum} className="mb-4">
                      {discNumbers.length > 1 && (
                        <div className="text-sm text-gray-500 mb-2 flex items-center gap-2">
                          <Disc className="w-4 h-4" />
                          Disc {discNum}
                        </div>
                      )}
                      <div className="bg-gray-800 rounded-lg divide-y divide-gray-700">
                        {tracksByDisc[discNum].map((track: any) => (
                          <div key={track.id} className="flex items-center px-4 py-3">
                            <span className="w-8 text-gray-500 text-sm text-right mr-4">
                              {track.trackNumber || '-'}
                            </span>
                            <span className="flex-1 truncate">{track.title}</span>
                            <span className="text-gray-400 text-sm flex items-center ml-4">
                              <Clock className="w-4 h-4 mr-1" />
                              {formatDuration(track.durationMs)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
