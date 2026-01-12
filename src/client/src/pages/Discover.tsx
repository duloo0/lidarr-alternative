import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Music2, Plus, Loader2, Sparkles } from 'lucide-react';
import { api } from '../services/api';
import TidalSearch from '../components/TidalSearch';

interface Recommendation {
  musicbrainzId: string;
  name: string;
  score: number;
  similarTo: string[];
  imageUrl?: string;
}

export default function Discover() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['discover'],
    queryFn: api.getDiscovery,
  });

  const addArtistMutation = useMutation({
    mutationFn: (musicbrainzId: string) =>
      api.addArtist({
        musicbrainzId,
        trackAlbums: true,
        trackEps: false,
        trackSingles: false,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['discover'] });
      queryClient.invalidateQueries({ queryKey: ['artists'] });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  const recommendations: Recommendation[] = data?.recommendations || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Sparkles className="w-8 h-8 text-yellow-500" />
        <h1 className="text-2xl font-bold">Discover</h1>
      </div>

      <p className="text-gray-400">
        Search Tidal for music or discover artists similar to the ones you're already monitoring.
      </p>

      {/* Tidal Search Section */}
      <TidalSearch />

      {/* Recommendations Section */}
      <div className="mt-8">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-yellow-500" />
          Recommended Artists
        </h2>
      </div>

      {recommendations.length === 0 ? (
        <div className="card p-12 text-center">
          <Sparkles className="w-16 h-16 mx-auto text-gray-600 mb-4" />
          <h2 className="text-xl font-semibold mb-2">No Recommendations Yet</h2>
          <p className="text-gray-400 max-w-md mx-auto">
            {data?.message ||
              'Add some artists to your library and we\'ll suggest similar artists you might like.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {recommendations.map((artist) => (
            <div key={artist.musicbrainzId} className="card group">
              <div className="aspect-square bg-gray-800 flex items-center justify-center relative overflow-hidden">
                {artist.imageUrl ? (
                  <img
                    src={artist.imageUrl}
                    alt={artist.name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                      (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden');
                    }}
                  />
                ) : null}
                <Music2 className={`w-16 h-16 text-gray-600 absolute ${artist.imageUrl ? 'hidden' : ''}`} />
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <button
                    onClick={() => addArtistMutation.mutate(artist.musicbrainzId)}
                    disabled={addArtistMutation.isPending}
                    className="btn btn-primary"
                  >
                    {addArtistMutation.isPending ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Plus className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
              <div className="p-4">
                <h3 className="font-medium truncate">{artist.name}</h3>
                <p className="text-sm text-gray-400 truncate">
                  Similar to: {artist.similarTo.slice(0, 2).join(', ')}
                  {artist.similarTo.length > 2 && ` +${artist.similarTo.length - 2}`}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
