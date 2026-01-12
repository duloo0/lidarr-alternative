import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { namingConfig, type NamingConfig, type Artist, type Release, type Track } from '../../db/schema.js';

// Context for token replacement
export interface NamingContext {
  artist: {
    name: string;
    sortName?: string | null;
  };
  album: {
    title: string;
    releaseDate?: string | null;
    releaseType?: string | null;
  };
  track: {
    title: string;
    trackNumber?: number | null;
    discNumber?: number | null;
  };
  quality?: string;
}

// Available tokens and their replacement functions
const TOKENS: Record<string, (ctx: NamingContext) => string> = {
  '{Artist Name}': (ctx) => ctx.artist.name,
  '{Artist Sort Name}': (ctx) => ctx.artist.sortName || ctx.artist.name,
  '{Album Title}': (ctx) => ctx.album.title,
  '{Release Year}': (ctx) => {
    if (!ctx.album.releaseDate) return 'Unknown';
    const year = new Date(ctx.album.releaseDate).getFullYear();
    return isNaN(year) ? 'Unknown' : String(year);
  },
  '{Release Type}': (ctx) => ctx.album.releaseType || 'Album',
  '{Track Number}': (ctx) => String(ctx.track.trackNumber || 0).padStart(2, '0'),
  '{Track Number:1}': (ctx) => String(ctx.track.trackNumber || 0),
  '{Track Title}': (ctx) => ctx.track.title,
  '{Disc Number}': (ctx) => String(ctx.track.discNumber || 1),
  '{Quality}': (ctx) => ctx.quality || 'FLAC',
};

// Default naming configuration
const DEFAULT_CONFIG: Omit<NamingConfig, 'id' | 'updatedAt'> = {
  artistFolder: '{Artist Name}',
  albumFolder: '{Album Title} ({Release Year})',
  trackFormat: '{Track Number} - {Track Title}',
  multiDiscFormat: '{Disc Number}-{Track Number} - {Track Title}',
  replaceSpaces: false,
  spaceReplacement: '_',
};

// Cache the config to avoid repeated database queries
let configCache: NamingConfig | null = null;
let configCacheTime = 0;
const CONFIG_CACHE_TTL = 60000; // 1 minute

/**
 * Get the current naming configuration (cached)
 */
export async function getNamingConfig(): Promise<NamingConfig> {
  const now = Date.now();

  // Return cached config if still valid
  if (configCache && (now - configCacheTime) < CONFIG_CACHE_TTL) {
    return configCache;
  }

  // Fetch from database
  const [config] = await db.select().from(namingConfig).limit(1);

  if (config) {
    configCache = config;
    configCacheTime = now;
    return config;
  }

  // Create default config if none exists
  const [newConfig] = await db.insert(namingConfig).values(DEFAULT_CONFIG).returning();
  configCache = newConfig;
  configCacheTime = now;
  return newConfig;
}

/**
 * Update the naming configuration
 */
export async function updateNamingConfig(updates: Partial<Omit<NamingConfig, 'id' | 'updatedAt'>>): Promise<NamingConfig> {
  const current = await getNamingConfig();

  const [updated] = await db
    .update(namingConfig)
    .set({ ...updates, updatedAt: new Date() })
    .where(eq(namingConfig.id, current.id))
    .returning();

  // Invalidate cache
  configCache = updated;
  configCacheTime = Date.now();

  return updated;
}

/**
 * Clear the naming config cache (useful after manual updates)
 */
export function clearNamingConfigCache(): void {
  configCache = null;
  configCacheTime = 0;
}

/**
 * Replace tokens in a template string with actual values
 */
function replaceTokens(template: string, context: NamingContext): string {
  let result = template;

  for (const [token, resolver] of Object.entries(TOKENS)) {
    if (result.includes(token)) {
      const value = resolver(context);
      result = result.split(token).join(value);
    }
  }

  return result;
}

/**
 * Sanitize a filename/directory name for the filesystem
 */
function sanitizeFilename(filename: string, config: NamingConfig): string {
  // Remove characters that are invalid in filenames
  let sanitized = filename
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Replace spaces if configured
  if (config.replaceSpaces && config.spaceReplacement) {
    sanitized = sanitized.split(' ').join(config.spaceReplacement);
  }

  // Limit length to prevent filesystem issues
  return sanitized.substring(0, 200);
}

/**
 * Build the context object from database entities
 */
export function buildContext(
  artist: Artist | { name: string; sortName?: string | null },
  release: Release | { title: string; releaseDate?: string | Date | null; releaseType?: string | null },
  track: Track | { title: string; trackNumber?: number | null; discNumber?: number | null },
  quality?: string
): NamingContext {
  const releaseDate = release.releaseDate instanceof Date
    ? release.releaseDate.toISOString()
    : release.releaseDate;

  return {
    artist: {
      name: artist.name,
      sortName: 'sortName' in artist ? artist.sortName : null,
    },
    album: {
      title: release.title,
      releaseDate: releaseDate || null,
      releaseType: 'releaseType' in release ? release.releaseType : null,
    },
    track: {
      title: track.title,
      trackNumber: 'trackNumber' in track ? track.trackNumber : null,
      discNumber: 'discNumber' in track ? track.discNumber : null,
    },
    quality,
  };
}

/**
 * Generate the artist folder name
 */
export async function generateArtistFolder(
  artist: Artist | { name: string; sortName?: string | null }
): Promise<string> {
  const config = await getNamingConfig();
  const context = buildContext(artist, { title: '' }, { title: '' });
  const folder = replaceTokens(config.artistFolder, context);
  return sanitizeFilename(folder, config);
}

/**
 * Generate the album folder name
 */
export async function generateAlbumFolder(
  artist: Artist | { name: string; sortName?: string | null },
  release: Release | { title: string; releaseDate?: string | Date | null; releaseType?: string | null }
): Promise<string> {
  const config = await getNamingConfig();
  const context = buildContext(artist, release, { title: '' });
  const folder = replaceTokens(config.albumFolder, context);
  return sanitizeFilename(folder, config);
}

/**
 * Generate the track filename (without extension)
 */
export async function generateTrackFilename(
  artist: Artist | { name: string; sortName?: string | null },
  release: Release | { title: string; releaseDate?: string | Date | null; releaseType?: string | null },
  track: Track | { title: string; trackNumber?: number | null; discNumber?: number | null },
  quality?: string
): Promise<string> {
  const config = await getNamingConfig();
  const context = buildContext(artist, release, track, quality);

  // Use multi-disc format if disc number > 1
  const isMultiDisc = track.discNumber && track.discNumber > 1;
  const template = isMultiDisc && config.multiDiscFormat
    ? config.multiDiscFormat
    : config.trackFormat;

  const filename = replaceTokens(template, context);
  return sanitizeFilename(filename, config);
}

/**
 * Generate the full file path for a track
 */
export async function generateFilePath(
  basePath: string,
  artist: Artist | { name: string; sortName?: string | null },
  release: Release | { title: string; releaseDate?: string | Date | null; releaseType?: string | null },
  track: Track | { title: string; trackNumber?: number | null; discNumber?: number | null },
  extension: string,
  quality?: string
): Promise<string> {
  const artistFolder = await generateArtistFolder(artist);
  const albumFolder = await generateAlbumFolder(artist, release);
  const trackFilename = await generateTrackFilename(artist, release, track, quality);

  // Ensure extension starts with a dot
  const ext = extension.startsWith('.') ? extension : `.${extension}`;

  return path.join(basePath, artistFolder, albumFolder, `${trackFilename}${ext}`);
}

/**
 * Preview the file path without requiring database entities
 * Useful for UI previews
 */
export async function previewFilePath(
  basePath: string,
  artistName: string,
  albumTitle: string,
  trackTitle: string,
  trackNumber: number,
  discNumber: number,
  releaseYear: string,
  extension: string
): Promise<string> {
  const artist = { name: artistName, sortName: artistName };
  const release = { title: albumTitle, releaseDate: `${releaseYear}-01-01`, releaseType: 'Album' };
  const track = { title: trackTitle, trackNumber, discNumber };

  return generateFilePath(basePath, artist, release, track, extension);
}

/**
 * Get available tokens for the UI
 */
export function getAvailableTokens(): Array<{ token: string; description: string; example: string }> {
  return [
    { token: '{Artist Name}', description: 'The artist name', example: 'Pink Floyd' },
    { token: '{Artist Sort Name}', description: 'The artist sort name', example: 'Pink Floyd' },
    { token: '{Album Title}', description: 'The album/release title', example: 'The Dark Side of the Moon' },
    { token: '{Release Year}', description: 'The release year', example: '1973' },
    { token: '{Release Type}', description: 'Album, EP, or Single', example: 'Album' },
    { token: '{Track Number}', description: 'Track number (zero-padded)', example: '03' },
    { token: '{Track Number:1}', description: 'Track number (no padding)', example: '3' },
    { token: '{Track Title}', description: 'The track title', example: 'Time' },
    { token: '{Disc Number}', description: 'Disc number for multi-disc releases', example: '1' },
    { token: '{Quality}', description: 'Audio quality (FLAC, HI_RES, etc.)', example: 'FLAC' },
  ];
}
