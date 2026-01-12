import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Music2, ArrowLeft, Download, Check, Disc, Ban, Settings, Search } from 'lucide-react';
import { api } from '../services/api';
import ReleaseDetailsModal from '../components/ReleaseDetailsModal';
import ArtistSettingsPanel from '../components/ArtistSettingsPanel';

export default function ArtistDetail() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [selectedReleaseId, setSelectedReleaseId] = useState<number | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const { data: artist, isLoading: artistLoading } = useQuery({
    queryKey: ['artist', id],
    queryFn: () => api.getArtist(id!),
    enabled: !!id,
  });

  const { data: releases, isLoading: releasesLoading } = useQuery({
    queryKey: ['artist-releases', id],
    queryFn: () => api.getArtistReleases(id!),
    enabled: !!id,
  });

  const downloadMutation = useMutation({
    mutationFn: (releaseId: number) => api.queueDownload(releaseId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artist-releases', id] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  const updateReleaseMutation = useMutation({
    mutationFn: ({ releaseId, status }: { releaseId: number; status: string }) =>
      api.updateRelease(String(releaseId), { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artist-releases', id] });
    },
  });

  const searchMissingMutation = useMutation({
    mutationFn: () => api.searchMissingReleases(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artist-releases', id] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });

  if (artistLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  if (!artist) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold">Artist not found</h2>
        <Link to="/artists" className="btn btn-primary mt-4">
          Back to Artists
        </Link>
      </div>
    );
  }

  // Group releases by type
  const releasesByType = (releases || []).reduce((acc: any, release: any) => {
    const type = release.releaseType || 'other';
    if (!acc[type]) acc[type] = [];
    acc[type].push(release);
    return acc;
  }, {});

  // Sort within each type: non-ignored first, then ignored; within groups sort by date
  for (const type of Object.keys(releasesByType)) {
    releasesByType[type].sort((a: any, b: any) => {
      // Ignored releases go to bottom
      if (a.status === 'ignored' && b.status !== 'ignored') return 1;
      if (a.status !== 'ignored' && b.status === 'ignored') return -1;
      // Otherwise sort by date (newest first)
      return new Date(b.releaseDate || 0).getTime() - new Date(a.releaseDate || 0).getTime();
    });
  }

  // Count wanted releases for Search Missing button
  const wantedCount = (releases || []).filter((r: any) => r.status === 'wanted').length;

  const typeOrder = ['album', 'ep', 'single', 'other'];
  const typeLabels: Record<string, string> = {
    album: 'Albums',
    ep: 'EPs',
    single: 'Singles',
    other: 'Other',
  };

  return (
    <div className="space-y-6">
      {/* Back Button */}
      <Link to="/artists" className="inline-flex items-center text-gray-400 hover:text-white">
        <ArrowLeft className="w-5 h-5 mr-2" />
        Back to Artists
      </Link>

      {/* Artist Header */}
      <div className="card p-6">
        <div className="flex gap-6">
          <div className="w-48 h-48 bg-gray-800 rounded-lg flex items-center justify-center flex-shrink-0">
            {artist.imageUrl ? (
              <img
                src={artist.imageUrl}
                alt={artist.name}
                className="w-full h-full object-cover rounded-lg"
              />
            ) : (
              <Music2 className="w-20 h-20 text-gray-600" />
            )}
          </div>
          <div className="flex-1">
            <h1 className="text-3xl font-bold mb-2">{artist.name}</h1>
            {artist.disambiguation && (
              <p className="text-gray-400 mb-4">{artist.disambiguation}</p>
            )}
            <div className="flex flex-wrap gap-2 mb-4">
              {artist.trackAlbums && <span className="badge badge-owned">Albums</span>}
              {artist.trackEps && <span className="badge badge-owned">EPs</span>}
              {artist.trackSingles && <span className="badge badge-owned">Singles</span>}
              {artist.monitored ? (
                <span className="badge badge-wanted">Monitored</span>
              ) : (
                <span className="badge badge-ignored">Not Monitored</span>
              )}
            </div>
            <div className="flex items-center gap-4">
              <p className="text-sm text-gray-400">
                Added: {new Date(artist.createdAt).toLocaleDateString()}
              </p>
              <button
                onClick={() => searchMissingMutation.mutate()}
                disabled={searchMissingMutation.isPending || wantedCount === 0}
                className="flex items-center gap-2 px-3 py-1.5 bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 disabled:text-gray-500 rounded-lg text-sm transition-colors"
              >
                <Search className="w-4 h-4" />
                {searchMissingMutation.isPending ? 'Searching...' : `Search Missing (${wantedCount})`}
              </button>
              <button
                onClick={() => setShowSettings(true)}
                className="flex items-center gap-2 px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg text-sm transition-colors"
              >
                <Settings className="w-4 h-4" />
                Edit Settings
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Releases */}
      <div className="space-y-8">
        {typeOrder.map((type) => {
          const typeReleases = releasesByType[type];
          if (!typeReleases || typeReleases.length === 0) return null;

          return (
            <div key={type}>
              <h2 className="text-xl font-semibold mb-4">{typeLabels[type]}</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {typeReleases.map((release: any) => (
                  <div
                    key={release.id}
                    className={`card group cursor-pointer ${release.status === 'ignored' ? 'opacity-50' : ''}`}
                    onClick={() => setSelectedReleaseId(release.id)}
                  >
                    <div className="aspect-square bg-gray-800 flex items-center justify-center relative">
                      {release.coverUrl ? (
                        <img
                          src={release.coverUrl}
                          alt={release.title}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <Disc className="w-16 h-16 text-gray-600" />
                      )}
                      {/* Status overlay */}
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        {release.status === 'wanted' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              downloadMutation.mutate(release.id);
                            }}
                            disabled={downloadMutation.isPending}
                            className="btn btn-primary"
                          >
                            <Download className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="p-3">
                      <h3 className="font-medium truncate" title={release.title}>
                        {release.title}
                      </h3>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-sm text-gray-400">
                          {release.releaseDate
                            ? new Date(release.releaseDate).getFullYear()
                            : 'Unknown'}
                        </span>
                        <ReleaseStatusToggle
                          release={release}
                          onStatusChange={(status) =>
                            updateReleaseMutation.mutate({ releaseId: release.id, status })
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {releasesLoading && (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
          </div>
        )}

        {!releasesLoading && releases?.length === 0 && (
          <div className="text-center py-8 text-gray-400">
            No releases found for this artist.
          </div>
        )}
      </div>

      {/* Release Details Modal */}
      {selectedReleaseId && (
        <ReleaseDetailsModal
          releaseId={selectedReleaseId}
          onClose={() => setSelectedReleaseId(null)}
        />
      )}

      {/* Artist Settings Modal */}
      {showSettings && (
        <ArtistSettingsPanel
          artist={artist}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

function ReleaseStatusToggle({
  release,
  onStatusChange,
}: {
  release: any;
  onStatusChange: (status: string) => void;
}) {
  const statuses = ['wanted', 'owned', 'ignored'] as const;

  return (
    <div className="flex gap-1">
      {statuses.map((status) => (
        <button
          key={status}
          onClick={(e) => {
            e.stopPropagation();
            onStatusChange(status);
          }}
          className={`p-1.5 rounded transition-colors ${
            release.status === status
              ? status === 'wanted'
                ? 'bg-yellow-500/30 text-yellow-400'
                : status === 'owned'
                ? 'bg-green-500/30 text-green-400'
                : 'bg-gray-500/30 text-gray-400'
              : 'hover:bg-gray-700 text-gray-600'
          }`}
          title={status.charAt(0).toUpperCase() + status.slice(1)}
        >
          {status === 'wanted' && <Download className="w-4 h-4" />}
          {status === 'owned' && <Check className="w-4 h-4" />}
          {status === 'ignored' && <Ban className="w-4 h-4" />}
        </button>
      ))}
    </div>
  );
}
