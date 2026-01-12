import { useQuery } from '@tanstack/react-query';
import { Music2, Disc, Download, HardDrive } from 'lucide-react';
import { api } from '../services/api';

interface Stats {
  artists: number;
  releases: number;
  wanted: number;
  owned: number;
}

export default function Dashboard() {
  const { data: artists } = useQuery({
    queryKey: ['artists'],
    queryFn: api.getArtists,
  });

  const { data: queue } = useQuery({
    queryKey: ['queue'],
    queryFn: api.getQueue,
  });

  const stats: Stats = {
    artists: artists?.length || 0,
    releases: 0,
    wanted: 0,
    owned: 0,
  };

  const statCards = [
    { label: 'Artists', value: stats.artists, icon: Music2, color: 'bg-purple-500' },
    { label: 'Releases', value: stats.releases, icon: Disc, color: 'bg-blue-500' },
    { label: 'Wanted', value: stats.wanted, icon: Download, color: 'bg-yellow-500' },
    { label: 'Owned', value: stats.owned, icon: HardDrive, color: 'bg-green-500' },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Dashboard</h1>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat) => (
          <div key={stat.label} className="card p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-gray-400 text-sm">{stat.label}</p>
                <p className="text-3xl font-bold mt-1">{stat.value}</p>
              </div>
              <div className={`${stat.color} p-3 rounded-lg`}>
                <stat.icon className="w-6 h-6 text-white" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recently Added */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold mb-4">Recently Added Artists</h2>
          {artists && artists.length > 0 ? (
            <div className="space-y-3">
              {artists.slice(0, 5).map((artist: any) => (
                <div key={artist.id} className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gray-700 rounded-lg flex items-center justify-center">
                    <Music2 className="w-6 h-6 text-gray-400" />
                  </div>
                  <div>
                    <p className="font-medium">{artist.name}</p>
                    <p className="text-sm text-gray-400">
                      Added {new Date(artist.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-400">No artists added yet. Add your first artist!</p>
          )}
        </div>

        {/* Download Queue */}
        <div className="card p-6">
          <h2 className="text-lg font-semibold mb-4">Download Queue</h2>
          {queue && queue.length > 0 ? (
            <div className="space-y-3">
              {queue.slice(0, 5).map((item: any) => (
                <div key={item.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-gray-700 rounded-lg flex items-center justify-center">
                      <Disc className="w-6 h-6 text-gray-400" />
                    </div>
                    <div>
                      <p className="font-medium">{item.release?.title || 'Unknown'}</p>
                      <p className="text-sm text-gray-400">{item.artist?.name || 'Unknown'}</p>
                    </div>
                  </div>
                  <span className={`badge badge-${item.status}`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-400">No downloads in queue.</p>
          )}
        </div>
      </div>
    </div>
  );
}
