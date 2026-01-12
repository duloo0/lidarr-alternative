import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, Download, Disc, Music, User, Loader2, AlertCircle } from 'lucide-react';
import { api } from '../services/api';

interface TidalSearchProps {
  onDownloadStarted?: () => void;
}

export default function TidalSearch({ onDownloadStarted }: TidalSearchProps) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [searchType, setSearchType] = useState<'all' | 'albums' | 'tracks' | 'artists'>('albums');
  const [selectedQuality, setSelectedQuality] = useState('LOSSLESS');

  const { data: authStatus } = useQuery({
    queryKey: ['tidal-auth-status'],
    queryFn: api.getTidalAuthStatus,
  });

  const { data: qualities } = useQuery({
    queryKey: ['tidal-qualities'],
    queryFn: api.getTidalQualities,
    enabled: authStatus?.authenticated,
  });

  const searchMutation = useMutation({
    mutationFn: (q: string) => api.searchTidal(q, searchType),
  });

  const downloadAlbumMutation = useMutation({
    mutationFn: ({ albumId, quality }: { albumId: string; quality: string }) =>
      api.downloadTidalAlbum(albumId, { quality }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      onDownloadStarted?.();
    },
  });

  const downloadTrackMutation = useMutation({
    mutationFn: ({ trackId, quality }: { trackId: string; quality: string }) =>
      api.downloadTidalTrack(trackId, { quality }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      onDownloadStarted?.();
    },
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      searchMutation.mutate(query.trim());
    }
  };

  const handleDownloadAlbum = (albumId: number) => {
    downloadAlbumMutation.mutate({ albumId: albumId.toString(), quality: selectedQuality });
  };

  const handleDownloadTrack = (trackId: number) => {
    downloadTrackMutation.mutate({ trackId: trackId.toString(), quality: selectedQuality });
  };

  if (!authStatus?.authenticated) {
    return (
      <div className="card p-6 text-center">
        <AlertCircle className="w-12 h-12 mx-auto text-yellow-500 mb-4" />
        <h3 className="text-lg font-semibold mb-2">Tidal Not Connected</h3>
        <p className="text-gray-400 mb-4">
          Connect your Tidal account in Settings to search and download music.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSearch} className="space-y-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Tidal..."
              className="input pl-10 w-full"
            />
          </div>
          <select
            value={searchType}
            onChange={(e) => setSearchType(e.target.value as any)}
            className="input w-32"
          >
            <option value="all">All</option>
            <option value="albums">Albums</option>
            <option value="tracks">Tracks</option>
            <option value="artists">Artists</option>
          </select>
          <select
            value={selectedQuality}
            onChange={(e) => setSelectedQuality(e.target.value)}
            className="input w-40"
          >
            {qualities?.map((q) => (
              <option key={q.id} value={q.id}>
                {q.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!query.trim() || searchMutation.isPending}
            className="btn btn-primary"
          >
            {searchMutation.isPending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              'Search'
            )}
          </button>
        </div>
      </form>

      {searchMutation.isError && (
        <div className="p-4 bg-red-500/10 border border-red-500/50 rounded-lg text-red-400">
          {searchMutation.error instanceof Error
            ? searchMutation.error.message
            : 'Search failed'}
        </div>
      )}

      {searchMutation.data && (
        <div className="space-y-6">
          {/* Albums */}
          {searchMutation.data.albums.length > 0 && (
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <Disc className="w-5 h-5" />
                Albums ({searchMutation.data.albums.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {searchMutation.data.albums.map((album: any) => (
                  <div key={album.id} className="card p-4 flex gap-4">
                    <div className="w-16 h-16 bg-gray-800 rounded flex-shrink-0 overflow-hidden">
                      {album.coverUrl ? (
                        <img
                          src={album.coverUrl}
                          alt={album.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Disc className="w-8 h-8 text-gray-600" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium truncate">{album.title}</h4>
                      <p className="text-sm text-gray-400 truncate">{album.artistName}</p>
                      <div className="flex items-center gap-2 mt-2 text-xs text-gray-500">
                        <span>{album.numberOfTracks} tracks</span>
                        {album.releaseDate && (
                          <span>{new Date(album.releaseDate).getFullYear()}</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDownloadAlbum(album.id)}
                      disabled={downloadAlbumMutation.isPending}
                      className="btn btn-primary p-2 self-center"
                      title="Download album"
                    >
                      {downloadAlbumMutation.isPending &&
                      downloadAlbumMutation.variables?.albumId === album.id.toString() ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Tracks */}
          {searchMutation.data.tracks.length > 0 && (
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <Music className="w-5 h-5" />
                Tracks ({searchMutation.data.tracks.length})
              </h3>
              <div className="card divide-y divide-gray-800">
                {searchMutation.data.tracks.slice(0, 20).map((track: any) => (
                  <div key={track.id} className="p-3 flex items-center gap-3">
                    <div className="w-10 h-10 bg-gray-800 rounded flex-shrink-0 overflow-hidden">
                      {track.albumCoverUrl ? (
                        <img
                          src={track.albumCoverUrl}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Music className="w-5 h-5 text-gray-600" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium truncate">{track.title}</h4>
                      <p className="text-sm text-gray-400 truncate">
                        {track.artistName} • {track.albumTitle}
                      </p>
                    </div>
                    <span className="text-sm text-gray-500">
                      {Math.floor(track.duration / 60)}:{(track.duration % 60)
                        .toString()
                        .padStart(2, '0')}
                    </span>
                    <button
                      onClick={() => handleDownloadTrack(track.id)}
                      disabled={downloadTrackMutation.isPending}
                      className="btn btn-ghost p-2"
                      title="Download track"
                    >
                      {downloadTrackMutation.isPending &&
                      downloadTrackMutation.variables?.trackId === track.id.toString() ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Artists */}
          {searchMutation.data.artists.length > 0 && (
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <User className="w-5 h-5" />
                Artists ({searchMutation.data.artists.length})
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {searchMutation.data.artists.map((artist: any) => (
                  <div key={artist.id} className="card p-4 text-center">
                    <div className="w-20 h-20 mx-auto bg-gray-800 rounded-full overflow-hidden mb-3">
                      {artist.pictureUrl ? (
                        <img
                          src={artist.pictureUrl}
                          alt={artist.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <User className="w-10 h-10 text-gray-600" />
                        </div>
                      )}
                    </div>
                    <h4 className="font-medium truncate">{artist.name}</h4>
                  </div>
                ))}
              </div>
            </section>
          )}

          {searchMutation.data.albums.length === 0 &&
            searchMutation.data.tracks.length === 0 &&
            searchMutation.data.artists.length === 0 && (
              <div className="text-center text-gray-400 py-8">
                No results found for "{query}"
              </div>
            )}
        </div>
      )}
    </div>
  );
}
