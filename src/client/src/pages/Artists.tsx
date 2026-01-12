import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Music2, Grid, List } from 'lucide-react';
import { useState } from 'react';
import { api } from '../services/api';

type ViewMode = 'grid' | 'list';

export default function Artists() {
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');

  const { data: artists, isLoading } = useQuery({
    queryKey: ['artists'],
    queryFn: api.getArtists,
  });

  const filteredArtists = artists?.filter((artist: any) =>
    artist.name.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Artists</h1>
        <div className="flex items-center gap-4">
          <input
            type="text"
            placeholder="Filter artists..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input w-64"
          />
          <div className="flex bg-gray-800 rounded-lg p-1">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded ${viewMode === 'grid' ? 'bg-gray-700' : ''}`}
            >
              <Grid className="w-5 h-5" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-2 rounded ${viewMode === 'list' ? 'bg-gray-700' : ''}`}
            >
              <List className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {filteredArtists.length === 0 ? (
        <div className="text-center py-12">
          <Music2 className="w-16 h-16 mx-auto text-gray-600 mb-4" />
          <h2 className="text-xl font-semibold mb-2">No Artists Found</h2>
          <p className="text-gray-400 mb-4">
            {searchQuery
              ? 'No artists match your search.'
              : 'Start by adding your first artist!'}
          </p>
          {!searchQuery && (
            <Link to="/add" className="btn btn-primary">
              Add Artist
            </Link>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {filteredArtists.map((artist: any) => (
            <Link
              key={artist.id}
              to={`/artists/${artist.id}`}
              className="card group"
            >
              <div className="aspect-square bg-gray-800 flex items-center justify-center">
                {artist.imageUrl ? (
                  <img
                    src={artist.imageUrl}
                    alt={artist.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music2 className="w-16 h-16 text-gray-600" />
                )}
              </div>
              <div className="p-4">
                <h3 className="font-medium truncate group-hover:text-primary-400">
                  {artist.name}
                </h3>
                {artist.disambiguation && (
                  <p className="text-sm text-gray-400 truncate">
                    {artist.disambiguation}
                  </p>
                )}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card divide-y divide-gray-800">
          {filteredArtists.map((artist: any) => (
            <Link
              key={artist.id}
              to={`/artists/${artist.id}`}
              className="flex items-center gap-4 p-4 hover:bg-card-hover transition-colors"
            >
              <div className="w-16 h-16 bg-gray-800 rounded-lg flex items-center justify-center flex-shrink-0">
                {artist.imageUrl ? (
                  <img
                    src={artist.imageUrl}
                    alt={artist.name}
                    className="w-full h-full object-cover rounded-lg"
                  />
                ) : (
                  <Music2 className="w-8 h-8 text-gray-600" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-medium">{artist.name}</h3>
                {artist.disambiguation && (
                  <p className="text-sm text-gray-400">{artist.disambiguation}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {artist.monitored ? (
                  <span className="badge badge-owned">Monitored</span>
                ) : (
                  <span className="badge badge-ignored">Not Monitored</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
