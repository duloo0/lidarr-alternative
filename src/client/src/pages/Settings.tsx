import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Folder, Disc, Loader2, Download } from 'lucide-react';
import { api } from '../services/api';
import TidalSettings from '../components/TidalSettings';

export default function Settings() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'media' | 'quality' | 'download' | 'general'>('media');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  });

  const { data: qualityProfiles } = useQuery({
    queryKey: ['quality-profiles'],
    queryFn: api.getQualityProfiles,
  });

  const [formData, setFormData] = useState({
    downloadPath: '',
    musicPath: '',
    namingFormat: '',
  });

  // Update form when settings load
  useState(() => {
    if (settings) {
      setFormData({
        downloadPath: settings.downloadPath || '/downloads',
        musicPath: settings.musicPath || '/music',
        namingFormat: settings.namingFormat || '{Artist}/{Album} ({Year})/{Track} - {Title}',
      });
    }
  });

  const saveMutation = useMutation({
    mutationFn: (data: typeof formData) => api.updateSettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });

  const tabs = [
    { id: 'media', label: 'Media Management' },
    { id: 'quality', label: 'Quality Profiles' },
    { id: 'download', label: 'Download Clients' },
    { id: 'general', label: 'General' },
  ];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-800 rounded-lg p-1 w-fit">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-4 py-2 rounded-lg transition-colors ${
              activeTab === tab.id
                ? 'bg-primary-600 text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Media Management Tab */}
      {activeTab === 'media' && (
        <div className="card p-6 space-y-6">
          <div>
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Folder className="w-5 h-5" />
              Folder Paths
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Download Path</label>
                <input
                  type="text"
                  value={formData.downloadPath}
                  onChange={(e) => setFormData(prev => ({ ...prev, downloadPath: e.target.value }))}
                  className="input"
                  placeholder="/downloads"
                />
                <p className="text-sm text-gray-400 mt-1">
                  Where downloads are initially saved
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Music Library Path</label>
                <input
                  type="text"
                  value={formData.musicPath}
                  onChange={(e) => setFormData(prev => ({ ...prev, musicPath: e.target.value }))}
                  className="input"
                  placeholder="/music"
                />
                <p className="text-sm text-gray-400 mt-1">
                  Where organized music files are stored
                </p>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Disc className="w-5 h-5" />
              Naming Format
            </h2>
            <div>
              <label className="block text-sm font-medium mb-2">File Naming Pattern</label>
              <input
                type="text"
                value={formData.namingFormat}
                onChange={(e) => setFormData(prev => ({ ...prev, namingFormat: e.target.value }))}
                className="input font-mono"
                placeholder="{Artist}/{Album} ({Year})/{Track} - {Title}"
              />
              <p className="text-sm text-gray-400 mt-1">
                Available tokens: {'{Artist}'}, {'{Album}'}, {'{Year}'}, {'{Track}'}, {'{Title}'}, {'{Disc}'}
              </p>
              <div className="mt-2 p-3 bg-gray-800 rounded text-sm font-mono">
                Preview: Pink Floyd/The Dark Side of the Moon (1973)/01 - Speak to Me.flac
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={() => saveMutation.mutate(formData)}
              disabled={saveMutation.isPending}
              className="btn btn-primary"
            >
              {saveMutation.isPending ? (
                <Loader2 className="w-5 h-5 animate-spin mr-2" />
              ) : (
                <Save className="w-5 h-5 mr-2" />
              )}
              Save Changes
            </button>
          </div>
        </div>
      )}

      {/* Quality Profiles Tab */}
      {activeTab === 'quality' && (
        <div className="card p-6 space-y-6">
          <h2 className="text-lg font-semibold">Quality Profiles</h2>
          <div className="space-y-4">
            {qualityProfiles?.map((profile: any) => (
              <div key={profile.id} className="p-4 bg-gray-800 rounded-lg">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-medium">{profile.name}</h3>
                  <span className="text-sm text-gray-400">
                    Cutoff: {profile.cutoff}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {profile.items?.map((item: any) => (
                    <span
                      key={item.quality}
                      className={`px-2 py-1 rounded text-sm ${
                        item.allowed
                          ? item.preferred
                            ? 'bg-green-500/20 text-green-400'
                            : 'bg-blue-500/20 text-blue-400'
                          : 'bg-gray-700 text-gray-500'
                      }`}
                    >
                      {item.quality}
                      {item.preferred && ' *'}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Download Clients Tab */}
      {activeTab === 'download' && (
        <div className="space-y-6">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Download className="w-5 h-5" />
            Download Clients
          </h2>
          <p className="text-sm text-gray-400">
            Configure download sources for acquiring music.
          </p>

          <TidalSettings />
        </div>
      )}

      {/* General Tab */}
      {activeTab === 'general' && (
        <div className="card p-6 space-y-6">
          <h2 className="text-lg font-semibold">General Settings</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Application</label>
              <div className="p-4 bg-gray-800 rounded-lg space-y-2">
                <div className="flex justify-between">
                  <span className="text-gray-400">Version</span>
                  <span>0.1.0</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Database</span>
                  <span className="text-green-400">Connected</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
