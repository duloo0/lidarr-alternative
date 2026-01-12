const BASE_URL = '/api';

async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || 'Request failed');
  }

  return response.json();
}

export const api = {
  // Artists
  getArtists: () => fetchApi<any[]>('/artists'),

  getArtist: (id: string) => fetchApi<any>(`/artists/${id}`),

  searchArtists: (query: string) =>
    fetchApi<any[]>(`/artists/search?q=${encodeURIComponent(query)}`),

  addArtist: (data: {
    musicbrainzId: string;
    trackAlbums: boolean;
    trackEps: boolean;
    trackSingles: boolean;
  }) =>
    fetchApi<any>('/artists', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateArtist: (id: string, data: any) =>
    fetchApi<any>(`/artists/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteArtist: (id: string) =>
    fetchApi<any>(`/artists/${id}`, {
      method: 'DELETE',
    }),

  getArtistReleases: (id: string) => fetchApi<any[]>(`/artists/${id}/releases`),

  // Releases
  getRelease: (id: string) => fetchApi<any>(`/releases/${id}`),

  updateRelease: (id: string, data: any) =>
    fetchApi<any>(`/releases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  queueDownload: (releaseId: number) =>
    fetchApi<any>(`/releases/${releaseId}/download`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  refreshReleaseTracks: (id: string) =>
    fetchApi<any>(`/releases/${id}/refresh-tracks`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Queue
  getQueue: () => fetchApi<any[]>('/queue'),

  cancelDownload: (id: number) =>
    fetchApi<any>(`/queue/${id}`, {
      method: 'DELETE',
    }),

  retryDownload: (id: number) =>
    fetchApi<any>(`/queue/${id}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  clearQueue: () =>
    fetchApi<any>('/queue/clear', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Discovery
  getDiscovery: () => fetchApi<{ recommendations: any[]; message?: string }>('/discover'),

  getSimilarArtists: (artistId: string) =>
    fetchApi<any>(`/discover/similar/${artistId}`),

  // Settings
  getSettings: () => fetchApi<any>('/settings'),

  updateSettings: (data: any) =>
    fetchApi<any>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getQualityProfiles: () => fetchApi<any[]>('/settings/quality-profiles'),

  createQualityProfile: (data: any) =>
    fetchApi<any>('/settings/quality-profiles', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateQualityProfile: (id: string, data: any) =>
    fetchApi<any>(`/settings/quality-profiles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteQualityProfile: (id: string) =>
    fetchApi<any>(`/settings/quality-profiles/${id}`, {
      method: 'DELETE',
    }),

  // System
  getStatus: () => fetchApi<any>('/system/status'),

  // Import
  scanDownloadFolder: () => fetchApi<{ success: boolean; processed: number; errors: string[] }>('/import/scan', { method: 'POST', body: JSON.stringify({}) }),

  getImportQueue: (status?: string) => {
    const params = status ? `?status=${status}` : '';
    return fetchApi<{ items: any[] }>(`/import/queue${params}`);
  },

  getImportQueueItem: (id: string) => fetchApi<any>(`/import/queue/${id}`),

  confirmImport: (id: number) => fetchApi<{ success: boolean; destinationPath?: string }>(`/import/queue/${id}/confirm`, { method: 'POST', body: JSON.stringify({}) }),

  rejectImport: (id: number) => fetchApi<{ success: boolean }>(`/import/queue/${id}`, { method: 'DELETE' }),

  rematchImport: (id: number) => fetchApi<any>(`/import/queue/${id}/rematch`, { method: 'POST', body: JSON.stringify({}) }),

  setManualMatch: (queueId: number, trackId: number) =>
    fetchApi<{ success: boolean }>(`/import/queue/${queueId}/match`, {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    }),

  startWatcher: () => fetchApi<{ success: boolean; status: any }>('/import/watcher/start', { method: 'POST', body: JSON.stringify({}) }),

  stopWatcher: () => fetchApi<{ success: boolean; status: any }>('/import/watcher/stop', { method: 'POST', body: JSON.stringify({}) }),

  getWatcherStatus: () => fetchApi<{ running: boolean; path: string }>('/import/watcher/status'),

  // Library
  getLibraryStats: () => fetchApi<any>('/library/stats'),

  getMissingReleases: () => fetchApi<{ releases: any[] }>('/library/missing'),

  getIncompleteReleases: () => fetchApi<{ releases: any[] }>('/library/incomplete'),

  // Tidal
  getTidalAuthUrl: () => fetchApi<{ url: string }>('/tidal/auth/url'),

  submitTidalCallback: (redirectUrl: string) =>
    fetchApi<{ success: boolean; authenticated: boolean; userId?: string }>('/tidal/auth/callback', {
      method: 'POST',
      body: JSON.stringify({ redirectUrl }),
    }),

  getTidalAuthStatus: () =>
    fetchApi<{ authenticated: boolean; userId?: string; countryCode?: string }>('/tidal/auth/status'),

  tidalLogout: () =>
    fetchApi<{ success: boolean }>('/tidal/auth/logout', { method: 'POST', body: JSON.stringify({}) }),

  searchTidal: (query: string, type: 'albums' | 'tracks' | 'artists' | 'all' = 'all') =>
    fetchApi<{ artists: any[]; albums: any[]; tracks: any[] }>(`/tidal/search?q=${encodeURIComponent(query)}&type=${type}`),

  getTidalAlbum: (id: string) => fetchApi<any>(`/tidal/album/${id}`),

  downloadTidalAlbum: (albumId: string, options?: { quality?: string; releaseId?: number }) =>
    fetchApi<{ success: boolean; tracksQueued: number }>(`/tidal/download/album/${albumId}`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  downloadTidalTrack: (trackId: string, options?: { quality?: string; releaseId?: number }) =>
    fetchApi<{ success: boolean }>(`/tidal/download/track/${trackId}`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  getTidalQualities: () => fetchApi<{ id: string; label: string; description: string }[]>('/tidal/qualities'),

  matchTidalRelease: (releaseId: number) =>
    fetchApi<{ release: any; matches: any[] }>(`/tidal/match/${releaseId}`),

  // Wanted / Release status queries
  getWantedReleases: () => fetchApi<any[]>('/releases/wanted'),

  getReleasesByStatus: (status: 'wanted' | 'downloading' | 'owned' | 'ignored' | 'needs_attention') =>
    fetchApi<any[]>(`/releases/status/${status}`),

  getNeedsAttentionReleases: () => fetchApi<any[]>('/releases/status/needs_attention'),

  forceDownloadFromTidal: (releaseId: number, tidalAlbumId: string) =>
    fetchApi<{ success: boolean; tracksQueued: number }>(`/releases/${releaseId}/download/tidal/${tidalAlbumId}`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  searchMissingReleases: (artistId: string) =>
    fetchApi<{ success: boolean; searched: number; queued: number; notFound: number; errors: string[] }>(
      `/artists/${artistId}/search-missing`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  // Calendar
  getCalendar: (start?: string, end?: string) => {
    const params = new URLSearchParams();
    if (start) params.set('start', start);
    if (end) params.set('end', end);
    const query = params.toString();
    return fetchApi<any[]>(`/calendar${query ? `?${query}` : ''}`);
  },

  getUpcomingReleases: () => fetchApi<any[]>('/calendar/upcoming'),

  getRecentReleases: () => fetchApi<any[]>('/calendar/recent'),

  getCalendarStats: (year?: string) => {
    const query = year ? `?year=${year}` : '';
    return fetchApi<{ year: number; months: Record<number, { total: number; owned: number; wanted: number }> }>(
      `/calendar/stats${query}`
    );
  },

  // Naming
  getNamingConfig: () => fetchApi<any>('/settings/naming'),

  updateNamingConfig: (data: any) =>
    fetchApi<any>('/settings/naming', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getNamingTokens: () =>
    fetchApi<{ token: string; description: string; example: string }[]>('/settings/naming/tokens'),

  previewNaming: (data?: any) =>
    fetchApi<{ path: string }>('/settings/naming/preview', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),
};
