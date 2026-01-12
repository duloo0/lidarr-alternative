// Tidal API Constants
export const TIDAL_API = {
  OAUTH2_TOKEN: 'https://auth.tidal.com/v1/oauth2/token',
  PKCE_AUTH: 'https://login.tidal.com/authorize',
  API_V1: 'https://api.tidal.com/v1',
  PKCE_REDIRECT_URI: 'https://tidal.com/android/login/auth',

  // PKCE credentials (same as Lidarr.Plugin.Tidal)
  CLIENT_ID_PKCE: '',
  CLIENT_SECRET_PKCE: '',

  // Image URL base
  IMAGE_URL_BASE: 'https://resources.tidal.com/images',
};

// Audio quality levels
export type AudioQuality = 'LOW' | 'HIGH' | 'LOSSLESS' | 'HI_RES_LOSSLESS';

export const AUDIO_QUALITY_MAP: Record<AudioQuality, { label: string; description: string }> = {
  LOW: { label: 'Low', description: '96 kbps AAC' },
  HIGH: { label: 'High', description: '320 kbps AAC' },
  LOSSLESS: { label: 'Lossless', description: 'FLAC 16-bit/44.1kHz' },
  HI_RES_LOSSLESS: { label: 'Hi-Res', description: 'FLAC 24-bit/96kHz+' },
};

// Rate limiting
export const RATE_LIMIT_MS = 2000; // 2 seconds between requests
