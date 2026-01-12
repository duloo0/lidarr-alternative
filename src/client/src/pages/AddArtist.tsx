import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, Music2, Check, Loader2 } from 'lucide-react';
import { api } from '../services/api';

interface SearchResult {
  musicbrainzId: string;
  name: string;
  sortName: string;
  disambiguation?: string;
  type?: string;
  country?: string;
  score: number;
}

export default function AddArtist() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [selectedArtist, setSelectedArtist] = useState<SearchResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [monitoringOptions, setMonitoringOptions] = useState({
    trackAlbums: true,
    trackEps: false,
    trackSingles: false,
  });

  const searchMutation = useMutation({
    mutationFn: async (query: string) => {
      setIsSearching(true);
      const results = await api.searchArtists(query);
      return results;
    },
    onSuccess: (data) => {
      setSearchResults(data);
      setIsSearching(false);
    },
    onError: () => {
      setIsSearching(false);
    },
  });

  const addArtistMutation = useMutation({
    mutationFn: async () => {
      if (!selectedArtist) throw new Error('No artist selected');
      return api.addArtist({
        musicbrainzId: selectedArtist.musicbrainzId,
        ...monitoringOptions,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] });
      navigate(`/artists/${data.id}`);
    },
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.length >= 2) {
      searchMutation.mutate(searchQuery);
    }
  };

  const handleAddArtist = () => {
    addArtistMutation.mutate();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold">Add New Artist</h1>

      {/* Search Form */}
      <div className="card p-6">
        <form onSubmit={handleSearch}>
          <div className="flex gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
              <input
                type="text"
                placeholder="Search for an artist..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input pl-10"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching || searchQuery.length < 2}
              className="btn btn-primary"
            >
              {isSearching ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                'Search'
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Search Results */}
      {searchResults.length > 0 && !selectedArtist && (
        <div className="card divide-y divide-gray-800">
          <div className="p-4 bg-gray-800/50">
            <h2 className="font-semibold">Search Results</h2>
          </div>
          {searchResults.map((artist) => (
            <button
              key={artist.musicbrainzId}
              onClick={() => setSelectedArtist(artist)}
              className="w-full flex items-center gap-4 p-4 hover:bg-card-hover transition-colors text-left"
            >
              <div className="w-12 h-12 bg-gray-800 rounded-lg flex items-center justify-center flex-shrink-0">
                <Music2 className="w-6 h-6 text-gray-600" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-medium">{artist.name}</h3>
                <div className="flex items-center gap-2 text-sm text-gray-400">
                  {artist.disambiguation && (
                    <span>{artist.disambiguation}</span>
                  )}
                  {artist.type && (
                    <span className="text-gray-600">({artist.type})</span>
                  )}
                  {artist.country && (
                    <span className="text-gray-600">- {artist.country}</span>
                  )}
                </div>
              </div>
              <div className="text-sm text-gray-500">
                {Math.round(artist.score)}% match
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Selected Artist - Configure */}
      {selectedArtist && (
        <div className="card p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 bg-gray-800 rounded-lg flex items-center justify-center">
                <Music2 className="w-8 h-8 text-gray-600" />
              </div>
              <div>
                <h2 className="text-xl font-semibold">{selectedArtist.name}</h2>
                {selectedArtist.disambiguation && (
                  <p className="text-gray-400">{selectedArtist.disambiguation}</p>
                )}
              </div>
            </div>
            <button
              onClick={() => setSelectedArtist(null)}
              className="btn btn-ghost"
            >
              Change
            </button>
          </div>

          {/* Monitoring Options */}
          <div>
            <h3 className="font-medium mb-4">What would you like to monitor?</h3>
            <div className="space-y-3">
              {[
                { key: 'trackAlbums', label: 'Albums', desc: 'Full-length studio albums' },
                { key: 'trackEps', label: 'EPs', desc: 'Extended plays and mini-albums' },
                { key: 'trackSingles', label: 'Singles', desc: 'Single releases' },
              ].map((option) => (
                <label
                  key={option.key}
                  className="flex items-center gap-4 p-4 bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-700 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={monitoringOptions[option.key as keyof typeof monitoringOptions]}
                    onChange={(e) =>
                      setMonitoringOptions((prev) => ({
                        ...prev,
                        [option.key]: e.target.checked,
                      }))
                    }
                    className="w-5 h-5 rounded bg-gray-700 border-gray-600 text-primary-500 focus:ring-primary-500"
                  />
                  <div>
                    <div className="font-medium">{option.label}</div>
                    <div className="text-sm text-gray-400">{option.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Add Button */}
          <div className="flex justify-end gap-4">
            <button
              onClick={() => setSelectedArtist(null)}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button
              onClick={handleAddArtist}
              disabled={addArtistMutation.isPending}
              className="btn btn-primary"
            >
              {addArtistMutation.isPending ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  Adding...
                </>
              ) : (
                <>
                  <Check className="w-5 h-5 mr-2" />
                  Add Artist
                </>
              )}
            </button>
          </div>

          {addArtistMutation.isError && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400">
              Failed to add artist. Please try again.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
