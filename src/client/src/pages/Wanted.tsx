import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search, Ban, Disc, AlertTriangle, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { api } from '../services/api';

interface TidalMatch {
  tidalId: string;
  title: string;
  artistName: string;
  coverUrl?: string;
  trackCount: number;
  releaseDate?: string;
  audioQuality?: string;
  explicit?: boolean;
  confidence: number;
}

function NeedsAttentionCard({ release, onSelectTidal }: { release: any; onSelectTidal: (tidalId: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [loadingMatch, setLoadingMatch] = useState(false);

  const { data: matchData, isLoading: matchLoading, refetch } = useQuery({
    queryKey: ['tidal-match', release.id],
    queryFn: () => api.matchTidalRelease(release.id),
    enabled: expanded,
  });

  const handleExpand = () => {
    setExpanded(!expanded);
    if (!expanded && !matchData) {
      refetch();
    }
  };

  const handleSelect = async (tidalId: string) => {
    setLoadingMatch(true);
    try {
      await onSelectTidal(tidalId);
    } finally {
      setLoadingMatch(false);
    }
  };

  return (
    <div className="bg-gray-800 rounded-lg overflow-hidden">
      {/* Main row */}
      <div className="p-4 flex items-center gap-4">
        {/* Cover */}
        <div className="w-16 h-16 bg-gray-700 rounded flex-shrink-0 overflow-hidden">
          {release.coverUrl ? (
            <img
              src={release.coverUrl}
              alt={release.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Disc className="w-8 h-8 text-gray-500" />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{release.title}</p>
          <p className="text-sm text-gray-400 truncate">
            <Link
              to={`/artists/${release.artist?.id}`}
              className="hover:text-white hover:underline"
            >
              {release.artist?.name}
            </Link>
            {' '}
            <span className="text-gray-500">
              {release.releaseType && `${release.releaseType}`}
              {release.releaseDate && ` (${release.releaseDate.slice(0, 4)})`}
            </span>
          </p>
          <p className="text-xs text-yellow-500 mt-1 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            No confident Tidal match - manual selection required
          </p>
        </div>

        {/* Expand button */}
        <button
          onClick={handleExpand}
          className="p-2 bg-yellow-600 hover:bg-yellow-500 rounded transition-colors flex items-center gap-1"
          title="Select Tidal album manually"
        >
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          <span className="text-sm">Select</span>
        </button>
      </div>

      {/* Expanded section - Tidal matches */}
      {expanded && (
        <div className="border-t border-gray-700 p-4 bg-gray-850">
          <h4 className="text-sm font-medium text-gray-300 mb-3">Select Tidal Album:</h4>

          {matchLoading && (
            <div className="flex items-center justify-center py-4">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-500"></div>
            </div>
          )}

          {matchData && matchData.matches.length === 0 && (
            <p className="text-gray-500 text-sm py-4">No Tidal matches found for this release.</p>
          )}

          {matchData && matchData.matches.length > 0 && (
            <div className="space-y-2">
              {matchData.matches.map((match: TidalMatch) => (
                <div
                  key={match.tidalId}
                  className="flex items-center gap-3 p-2 bg-gray-800 rounded hover:bg-gray-750 transition-colors"
                >
                  {/* Match cover */}
                  <div className="w-12 h-12 bg-gray-700 rounded flex-shrink-0 overflow-hidden">
                    {match.coverUrl ? (
                      <img
                        src={match.coverUrl}
                        alt={match.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Disc className="w-full h-full p-2 text-gray-500" />
                    )}
                  </div>

                  {/* Match info */}
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{match.title}</p>
                    <p className="text-xs text-gray-400 truncate">{match.artistName}</p>
                    <div className="flex items-center gap-2 text-xs text-gray-500 mt-1">
                      <span>{match.trackCount} tracks</span>
                      {match.audioQuality && (
                        <span className={`px-1.5 py-0.5 rounded ${
                          match.audioQuality.includes('HI_RES') ? 'bg-purple-900 text-purple-300' :
                          match.audioQuality === 'LOSSLESS' ? 'bg-blue-900 text-blue-300' :
                          'bg-gray-700 text-gray-400'
                        }`}>
                          {match.audioQuality.replace('_', ' ')}
                        </span>
                      )}
                      {match.explicit && (
                        <span className="px-1.5 py-0.5 rounded bg-red-900 text-red-300">E</span>
                      )}
                    </div>
                  </div>

                  {/* Confidence badge */}
                  <div className={`text-sm font-medium px-2 py-1 rounded ${
                    match.confidence >= 90 ? 'bg-green-900 text-green-300' :
                    match.confidence >= 70 ? 'bg-yellow-900 text-yellow-300' :
                    'bg-red-900 text-red-300'
                  }`}>
                    {match.confidence}%
                  </div>

                  {/* Select button */}
                  <button
                    onClick={() => handleSelect(match.tidalId)}
                    disabled={loadingMatch}
                    className="p-2 bg-green-600 hover:bg-green-500 disabled:bg-gray-700 disabled:text-gray-500 rounded transition-colors"
                    title="Download this album"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Wanted() {
  const queryClient = useQueryClient();

  const { data: releases, isLoading } = useQuery({
    queryKey: ['wanted-releases'],
    queryFn: () => api.getWantedReleases(),
  });

  const { data: needsAttention, isLoading: needsAttentionLoading } = useQuery({
    queryKey: ['needs-attention-releases'],
    queryFn: () => api.getNeedsAttentionReleases(),
  });

  const searchMutation = useMutation({
    mutationFn: (releaseId: number) => api.queueDownload(releaseId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wanted-releases'] });
      queryClient.invalidateQueries({ queryKey: ['needs-attention-releases'] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const forceDownloadMutation = useMutation({
    mutationFn: ({ releaseId, tidalAlbumId }: { releaseId: number; tidalAlbumId: string }) =>
      api.forceDownloadFromTidal(releaseId, tidalAlbumId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wanted-releases'] });
      queryClient.invalidateQueries({ queryKey: ['needs-attention-releases'] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const ignoreMutation = useMutation({
    mutationFn: (releaseId: number) =>
      api.updateRelease(String(releaseId), { status: 'ignored' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wanted-releases'] });
      queryClient.invalidateQueries({ queryKey: ['needs-attention-releases'] });
    },
  });

  if (isLoading && needsAttentionLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  const totalCount = (releases?.length || 0) + (needsAttention?.length || 0);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">Wanted Releases</h1>
        <span className="text-gray-400">{totalCount} releases</span>
      </div>

      {/* Needs Attention Section */}
      {needsAttention && needsAttention.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-yellow-500" />
            <h2 className="text-lg font-semibold text-yellow-500">
              Needs Manual Selection ({needsAttention.length})
            </h2>
          </div>
          <p className="text-sm text-gray-400">
            These releases couldn't be automatically matched with Tidal (below 90% confidence).
            Select the correct album manually.
          </p>
          <div className="space-y-2">
            {needsAttention.map((release: any) => (
              <NeedsAttentionCard
                key={release.id}
                release={release}
                onSelectTidal={(tidalId) =>
                  forceDownloadMutation.mutateAsync({ releaseId: release.id, tidalAlbumId: tidalId })
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Regular Wanted Section */}
      <div className="space-y-4">
        {needsAttention && needsAttention.length > 0 && (
          <h2 className="text-lg font-semibold">Wanted ({releases?.length || 0})</h2>
        )}
        <div className="space-y-2">
          {releases?.map((release: any) => (
            <div
              key={release.id}
              className="bg-gray-800 rounded-lg p-4 flex items-center gap-4"
            >
              {/* Cover */}
              <div className="w-16 h-16 bg-gray-700 rounded flex-shrink-0 overflow-hidden">
                {release.coverUrl ? (
                  <img
                    src={release.coverUrl}
                    alt={release.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Disc className="w-8 h-8 text-gray-500" />
                  </div>
                )}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{release.title}</p>
                <p className="text-sm text-gray-400 truncate">
                  <Link
                    to={`/artists/${release.artist?.id}`}
                    className="hover:text-white hover:underline"
                  >
                    {release.artist?.name}
                  </Link>
                  {' '}
                  <span className="text-gray-500">
                    {release.releaseType && `${release.releaseType}`}
                    {release.releaseDate && ` (${release.releaseDate.slice(0, 4)})`}
                  </span>
                </p>
              </div>

              {/* Actions */}
              <div className="flex gap-2 flex-shrink-0">
                <button
                  onClick={() => searchMutation.mutate(release.id)}
                  disabled={searchMutation.isPending}
                  className="p-2 bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 disabled:text-gray-500 rounded transition-colors"
                  title="Search & Download"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  onClick={() => ignoreMutation.mutate(release.id)}
                  disabled={ignoreMutation.isPending}
                  className="p-2 bg-gray-600 hover:bg-gray-500 disabled:bg-gray-700 disabled:text-gray-500 rounded transition-colors"
                  title="Ignore"
                >
                  <Ban className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

          {(!releases || releases.length === 0) && (!needsAttention || needsAttention.length === 0) && (
            <div className="text-center text-gray-400 py-12">
              <p className="text-lg">No wanted releases</p>
              <p className="text-sm mt-2">All caught up! Add more artists to monitor new releases.</p>
            </div>
          )}

          {releases?.length === 0 && needsAttention && needsAttention.length > 0 && (
            <div className="text-center text-gray-400 py-8">
              <p>No other wanted releases - resolve the items above.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
