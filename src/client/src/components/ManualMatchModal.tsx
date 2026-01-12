import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { X, Search, Music2, Disc, FileAudio } from 'lucide-react';
import { api } from '../services/api';

interface ManualMatchModalProps {
  item: any;
  onClose: () => void;
  onMatch: () => void;
}

export default function ManualMatchModal({ item, onClose, onMatch }: ManualMatchModalProps) {
  const [searchQuery, setSearchQuery] = useState(item.metadata?.artist || '');
  const [selectedArtist, setSelectedArtist] = useState<any>(null);
  const [selectedRelease, setSelectedRelease] = useState<any>(null);
  const [selectedTrack, setSelectedTrack] = useState<any>(null);

  // Search artists
  const { data: artists, isLoading: searchingArtists } = useQuery({
    queryKey: ['searchArtists', searchQuery],
    queryFn: () => api.getArtists(),
    enabled: searchQuery.length > 0,
  });

  // Get releases for selected artist
  const { data: releases, isLoading: loadingReleases } = useQuery({
    queryKey: ['artistReleases', selectedArtist?.id],
    queryFn: () => api.getArtistReleases(selectedArtist.id),
    enabled: !!selectedArtist,
  });

  // Get tracks for selected release
  const { data: releaseData, isLoading: loadingTracks } = useQuery({
    queryKey: ['release', selectedRelease?.id],
    queryFn: () => api.getRelease(selectedRelease.id.toString()),
    enabled: !!selectedRelease,
  });

  const matchMutation = useMutation({
    mutationFn: () => api.setManualMatch(item.id, selectedTrack.id),
    onSuccess: () => {
      onMatch();
    },
  });

  const filteredArtists = artists?.filter((a: any) =>
    a.name.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card w-full max-w-4xl max-h-[90vh] rounded-lg shadow-xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-800">
          <h2 className="text-xl font-bold">Manual Match</h2>
          <button onClick={onClose} className="btn btn-ghost p-2">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* File Info */}
        <div className="p-4 bg-gray-800/50 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <FileAudio className="w-10 h-10 text-gray-500" />
            <div>
              <p className="font-medium">{item.sourcePath.split(/[/\\]/).pop()}</p>
              <p className="text-sm text-gray-400">
                {item.metadata?.artist || 'Unknown'} - {item.metadata?.title || 'Unknown'}
              </p>
              <p className="text-xs text-gray-500">
                {item.metadata?.album && `Album: ${item.metadata.album}`}
                {item.metadata?.trackNumber && ` | Track ${item.metadata.trackNumber}`}
                {item.metadata?.format && ` | ${item.metadata.format.toUpperCase()}`}
              </p>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-hidden flex">
          {/* Step 1: Select Artist */}
          <div className="w-1/3 border-r border-gray-800 flex flex-col">
            <div className="p-3 border-b border-gray-800">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  placeholder="Search artists..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {searchingArtists ? (
                <div className="p-4 text-center text-gray-400">Searching...</div>
              ) : filteredArtists.length === 0 ? (
                <div className="p-4 text-center text-gray-400">No artists found</div>
              ) : (
                filteredArtists.map((artist: any) => (
                  <button
                    key={artist.id}
                    onClick={() => {
                      setSelectedArtist(artist);
                      setSelectedRelease(null);
                      setSelectedTrack(null);
                    }}
                    className={`w-full p-3 text-left flex items-center gap-3 hover:bg-gray-800 ${
                      selectedArtist?.id === artist.id ? 'bg-primary-600/20' : ''
                    }`}
                  >
                    <Music2 className="w-8 h-8 text-gray-500" />
                    <span className="truncate">{artist.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Step 2: Select Release */}
          <div className="w-1/3 border-r border-gray-800 flex flex-col">
            <div className="p-3 border-b border-gray-800">
              <p className="text-sm font-medium text-gray-400">Select Release</p>
            </div>
            <div className="flex-1 overflow-y-auto">
              {!selectedArtist ? (
                <div className="p-4 text-center text-gray-400">Select an artist first</div>
              ) : loadingReleases ? (
                <div className="p-4 text-center text-gray-400">Loading...</div>
              ) : !releases || releases.length === 0 ? (
                <div className="p-4 text-center text-gray-400">No releases found</div>
              ) : (
                releases.map((release: any) => (
                  <button
                    key={release.id}
                    onClick={() => {
                      setSelectedRelease(release);
                      setSelectedTrack(null);
                    }}
                    className={`w-full p-3 text-left flex items-center gap-3 hover:bg-gray-800 ${
                      selectedRelease?.id === release.id ? 'bg-primary-600/20' : ''
                    }`}
                  >
                    {release.coverUrl ? (
                      <img
                        src={release.coverUrl}
                        alt=""
                        className="w-10 h-10 rounded object-cover"
                      />
                    ) : (
                      <Disc className="w-10 h-10 text-gray-500" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium">{release.title}</p>
                      <p className="text-xs text-gray-400">{release.releaseType}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Step 3: Select Track */}
          <div className="w-1/3 flex flex-col">
            <div className="p-3 border-b border-gray-800">
              <p className="text-sm font-medium text-gray-400">Select Track</p>
            </div>
            <div className="flex-1 overflow-y-auto">
              {!selectedRelease ? (
                <div className="p-4 text-center text-gray-400">Select a release first</div>
              ) : loadingTracks ? (
                <div className="p-4 text-center text-gray-400">Loading...</div>
              ) : !releaseData?.tracks || releaseData.tracks.length === 0 ? (
                <div className="p-4 text-center text-gray-400">No tracks found</div>
              ) : (
                releaseData.tracks.map((track: any) => (
                  <button
                    key={track.id}
                    onClick={() => setSelectedTrack(track)}
                    className={`w-full p-3 text-left hover:bg-gray-800 ${
                      selectedTrack?.id === track.id ? 'bg-primary-600/20' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-gray-500 w-6 text-right">
                        {track.trackNumber}
                      </span>
                      <span className="truncate">{track.title}</span>
                    </div>
                    {track.durationMs && (
                      <p className="text-xs text-gray-500 ml-9">
                        {Math.floor(track.durationMs / 60000)}:
                        {String(Math.floor((track.durationMs % 60000) / 1000)).padStart(2, '0')}
                      </p>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 border-t border-gray-800">
          <div className="text-sm text-gray-400">
            {selectedTrack && (
              <span>
                Selected: {selectedArtist?.name} - {selectedRelease?.title} - {selectedTrack?.title}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn btn-secondary">
              Cancel
            </button>
            <button
              onClick={() => matchMutation.mutate()}
              disabled={!selectedTrack || matchMutation.isPending}
              className="btn btn-primary"
            >
              {matchMutation.isPending ? 'Matching...' : 'Confirm Match'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
