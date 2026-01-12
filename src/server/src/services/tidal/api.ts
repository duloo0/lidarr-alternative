import axios, { AxiosError } from 'axios';
import { tidalAuthService } from './auth.js';
import { TIDAL_API, RATE_LIMIT_MS, AudioQuality } from './constants.js';

// Types for Tidal API responses
export interface TidalArtist {
  id: number;
  name: string;
  picture?: string;
}

export interface TidalAlbum {
  id: number;
  title: string;
  cover?: string;
  releaseDate?: string;
  numberOfTracks: number;
  numberOfVolumes: number;
  duration: number;
  artists: TidalArtist[];
  audioQuality?: string;
  version?: string;
  explicit?: boolean;
}

export interface TidalTrack {
  id: number;
  title: string;
  duration: number;
  trackNumber: number;
  volumeNumber: number;
  version?: string;
  artists: TidalArtist[];
  album: TidalAlbum;
  audioQuality?: string;
}

export interface TidalSearchResults {
  artists: { items: TidalArtist[]; totalNumberOfItems: number };
  albums: { items: TidalAlbum[]; totalNumberOfItems: number };
  tracks: { items: TidalTrack[]; totalNumberOfItems: number };
}

export interface TrackStreamData {
  trackId: number;
  assetPresentation: string;
  audioMode: string;
  audioQuality: string;
  manifestMimeType: string;
  manifest: string;
  encryptionKey?: string; // Base64 encoded security token for encrypted streams
  bitDepth?: number;
  sampleRate?: number;
}

class TidalApiClient {
  private lastRequestTime = 0;
  private itemLimit = 100;

  /**
   * Make a rate-limited API call
   */
  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    params: Record<string, string> = {}
  ): Promise<T> {
    // Rate limiting
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    if (timeSinceLastRequest < RATE_LIMIT_MS) {
      await this.delay(RATE_LIMIT_MS - timeSinceLastRequest);
    }
    this.lastRequestTime = Date.now();

    // Get auth
    const auth = await tidalAuthService.getAccessToken();
    if (!auth) {
      throw new Error('Not authenticated with Tidal');
    }

    // Build URL with params
    const urlParams = new URLSearchParams({
      ...params,
      sessionId: auth.sessionId,
      countryCode: auth.countryCode,
      limit: this.itemLimit.toString(),
    });

    const url = `${TIDAL_API.API_V1}/${path}?${urlParams.toString()}`;

    try {
      const response = await axios({
        method,
        url,
        headers: {
          Authorization: `${auth.tokenType} ${auth.token}`,
        },
      });

      return response.data;
    } catch (error) {
      if (error instanceof AxiosError) {
        // Handle rate limiting
        if (error.response?.status === 429) {
          await this.delay(Math.random() * 900 + 100); // Random 100-1000ms
          return this.call(method, path, params);
        }

        // Handle token expiry
        if (error.response?.status === 401) {
          const refreshed = await tidalAuthService.refreshTokens();
          if (refreshed) {
            return this.call(method, path, params);
          }
          throw new Error('Authentication expired, please re-login to Tidal');
        }

        // Handle not found
        if (error.response?.status === 404) {
          throw new Error(`Resource not found: ${path}`);
        }

        throw new Error(`Tidal API error: ${error.response?.data?.userMessage || error.message}`);
      }
      throw error;
    }
  }

  /**
   * Search Tidal catalog
   */
  async search(query: string, types: ('ARTISTS' | 'ALBUMS' | 'TRACKS')[] = ['ALBUMS', 'TRACKS']): Promise<TidalSearchResults> {
    const result = await this.call<any>('GET', 'search', {
      query,
      types: types.join(','),
    });

    return {
      artists: result.artists || { items: [], totalNumberOfItems: 0 },
      albums: result.albums || { items: [], totalNumberOfItems: 0 },
      tracks: result.tracks || { items: [], totalNumberOfItems: 0 },
    };
  }

  /**
   * Get album details
   */
  async getAlbum(albumId: string | number): Promise<TidalAlbum> {
    return this.call<TidalAlbum>('GET', `albums/${albumId}`);
  }

  /**
   * Get album tracks
   */
  async getAlbumTracks(albumId: string | number): Promise<{ items: TidalTrack[] }> {
    return this.call<{ items: TidalTrack[] }>('GET', `albums/${albumId}/tracks`);
  }

  /**
   * Get track details
   */
  async getTrack(trackId: string | number): Promise<TidalTrack> {
    return this.call<TidalTrack>('GET', `tracks/${trackId}`);
  }

  /**
   * Get track stream data (playback info)
   */
  async getTrackStreamData(trackId: string | number, quality: AudioQuality = 'LOSSLESS'): Promise<TrackStreamData> {
    return this.call<TrackStreamData>('GET', `tracks/${trackId}/playbackinfopostpaywall`, {
      playbackmode: 'STREAM',
      assetpresentation: 'FULL',
      audioquality: quality,
    });
  }

  /**
   * Get artist details
   */
  async getArtist(artistId: string | number): Promise<TidalArtist> {
    return this.call<TidalArtist>('GET', `artists/${artistId}`);
  }

  /**
   * Get artist albums
   */
  async getArtistAlbums(artistId: string | number, filter: 'ALL' | 'EPSANDSINGLES' | 'ALBUMS' = 'ALL'): Promise<{ items: TidalAlbum[] }> {
    return this.call<{ items: TidalAlbum[] }>('GET', `artists/${artistId}/albums`, { filter });
  }

  /**
   * Build cover image URL
   */
  getCoverUrl(coverId: string | undefined, size: 80 | 160 | 320 | 640 | 1280 = 640): string | null {
    if (!coverId) return null;
    const path = coverId.replace(/-/g, '/');
    return `${TIDAL_API.IMAGE_URL_BASE}/${path}/${size}x${size}.jpg`;
  }

  /**
   * Format complete title (title + version)
   */
  formatTitle(item: { title: string; version?: string }): string {
    if (item.version && !item.title.includes(item.version)) {
      return `${item.title} (${item.version})`;
    }
    return item.title;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const tidalApi = new TidalApiClient();
