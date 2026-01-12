import { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings, Save, X, Loader2 } from 'lucide-react';
import { api } from '../services/api';

interface ArtistSettingsPanelProps {
  artist: any;
  onClose: () => void;
}

export default function ArtistSettingsPanel({ artist, onClose }: ArtistSettingsPanelProps) {
  const queryClient = useQueryClient();

  const { data: qualityProfiles } = useQuery({
    queryKey: ['quality-profiles'],
    queryFn: api.getQualityProfiles,
  });

  const [formData, setFormData] = useState({
    monitored: artist.monitored,
    trackAlbums: artist.trackAlbums,
    trackEps: artist.trackEps,
    trackSingles: artist.trackSingles,
    qualityProfileId: artist.qualityProfileId || '',
  });

  useEffect(() => {
    setFormData({
      monitored: artist.monitored,
      trackAlbums: artist.trackAlbums,
      trackEps: artist.trackEps,
      trackSingles: artist.trackSingles,
      qualityProfileId: artist.qualityProfileId || '',
    });
  }, [artist]);

  const saveMutation = useMutation({
    mutationFn: (data: typeof formData) => api.updateArtist(String(artist.id), data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artist', String(artist.id)] });
      onClose();
    },
  });

  const handleToggle = (key: keyof typeof formData) => {
    setFormData((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-card rounded-lg max-w-md w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-gray-800 flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Settings className="w-5 h-5" />
            Artist Settings
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-gray-800 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-6">
          {/* Monitoring Toggle */}
          <div>
            <label className="flex items-center justify-between p-4 bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-700 transition-colors">
              <div>
                <div className="font-medium">Monitored</div>
                <div className="text-sm text-gray-400">Track new releases for this artist</div>
              </div>
              <input
                type="checkbox"
                checked={formData.monitored}
                onChange={() => handleToggle('monitored')}
                className="w-5 h-5 rounded bg-gray-700 border-gray-600 text-primary-500 focus:ring-primary-500 cursor-pointer"
              />
            </label>
          </div>

          {/* Release Type Monitoring */}
          <div>
            <h3 className="font-medium mb-3">Monitored Release Types</h3>
            <div className="space-y-2">
              {[
                { key: 'trackAlbums', label: 'Albums', desc: 'Full-length studio albums' },
                { key: 'trackEps', label: 'EPs', desc: 'Extended plays and mini-albums' },
                { key: 'trackSingles', label: 'Singles', desc: 'Single releases' },
              ].map((option) => (
                <label
                  key={option.key}
                  className="flex items-center gap-4 p-3 bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-700 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={formData[option.key as keyof typeof formData] as boolean}
                    onChange={() => handleToggle(option.key as keyof typeof formData)}
                    className="w-5 h-5 rounded bg-gray-700 border-gray-600 text-primary-500 focus:ring-primary-500 cursor-pointer"
                  />
                  <div>
                    <div className="font-medium">{option.label}</div>
                    <div className="text-sm text-gray-400">{option.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Quality Profile */}
          <div>
            <label className="block text-sm font-medium mb-2">Quality Profile</label>
            <select
              value={formData.qualityProfileId}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  qualityProfileId: e.target.value ? Number(e.target.value) : '',
                }))
              }
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
            >
              <option value="">No profile selected</option>
              {qualityProfiles?.map((profile: any) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
            <p className="text-sm text-gray-400 mt-1">Sets the preferred quality for downloads</p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-800 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => saveMutation.mutate(formData)}
            disabled={saveMutation.isPending}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-500 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Save className="w-5 h-5" />
            )}
            Save Changes
          </button>
        </div>

        {saveMutation.isError && (
          <div className="p-4 bg-red-500/10 border-t border-red-500/20 text-red-400 text-sm">
            Failed to save settings. Please try again.
          </div>
        )}
      </div>
    </div>
  );
}
