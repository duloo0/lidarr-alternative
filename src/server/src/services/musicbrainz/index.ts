import axios from 'axios';
import { eq } from 'drizzle-orm';
import { config } from '../../config/index.js';
import { db } from '../../db/index.js';
import { releases, tracks } from '../../db/schema.js';

const MB_BASE_URL = 'https://musicbrainz.org/ws/2';

// Rate limiting - MusicBrainz requires max 1 request per second
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 1100; // 1.1 seconds to be safe

async function rateLimitedRequest<T>(url: string): Promise<T> {
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;

  if (timeSinceLastRequest < MIN_REQUEST_INTERVAL) {
    await new Promise(resolve => setTimeout(resolve, MIN_REQUEST_INTERVAL - timeSinceLastRequest));
  }

  lastRequestTime = Date.now();

  const response = await axios.get<T>(url, {
    headers: {
      'User-Agent': config.musicbrainzUserAgent,
      'Accept': 'application/json',
    },
  });

  return response.data;
}

interface MBArtistSearchResult {
  artists: Array<{
    id: string;
    name: string;
    'sort-name': string;
    disambiguation?: string;
    type?: string;
    country?: string;
    score: number;
  }>;
}

interface MBArtistDetails {
  id: string;
  name: string;
  'sort-name': string;
  disambiguation?: string;
  type?: string;
  'life-span'?: {
    begin?: string;
    end?: string;
    ended?: boolean;
  };
}

interface MBReleaseGroup {
  id: string;
  title: string;
  'primary-type'?: string;
  'secondary-types'?: string[];
  'first-release-date'?: string;
}

interface MBReleaseGroupList {
  'release-groups': MBReleaseGroup[];
  'release-group-count': number;
  'release-group-offset': number;
}

interface MBTrack {
  id: string;
  number: string;
  title: string;
  length?: number;
  recording: {
    id: string;
    title: string;
    length?: number;
  };
}

interface MBMedium {
  position: number;
  format?: string;
  'track-count': number;
  tracks: MBTrack[];
}

interface MBRelease {
  id: string;
  title: string;
  date?: string;
  media: MBMedium[];
}

interface MBReleaseList {
  releases: MBRelease[];
  'release-count': number;
}

export interface ArtistSearchResult {
  musicbrainzId: string;
  name: string;
  sortName: string;
  disambiguation?: string;
  type?: string;
  country?: string;
  score: number;
}

export interface ArtistDetails {
  musicbrainzId: string;
  name: string;
  sortName: string;
  disambiguation?: string;
  type?: string;
  imageUrl?: string;
}

export async function searchArtist(query: string): Promise<ArtistSearchResult[]> {
  const encodedQuery = encodeURIComponent(query);
  const url = `${MB_BASE_URL}/artist?query=${encodedQuery}&fmt=json&limit=20`;

  const data = await rateLimitedRequest<MBArtistSearchResult>(url);

  return data.artists.map(artist => ({
    musicbrainzId: artist.id,
    name: artist.name,
    sortName: artist['sort-name'],
    disambiguation: artist.disambiguation,
    type: artist.type,
    country: artist.country,
    score: artist.score,
  }));
}

export async function getArtistDetails(musicbrainzId: string): Promise<ArtistDetails | null> {
  const url = `${MB_BASE_URL}/artist/${musicbrainzId}?fmt=json`;

  try {
    const data = await rateLimitedRequest<MBArtistDetails>(url);

    // Try to get artist image from Cover Art Archive or other sources
    // For now, we'll leave imageUrl as undefined
    return {
      musicbrainzId: data.id,
      name: data.name,
      sortName: data['sort-name'],
      disambiguation: data.disambiguation,
      type: data.type,
      imageUrl: undefined, // Could be fetched from fanart.tv or similar
    };
  } catch (error) {
    console.error('Error fetching artist details:', error);
    return null;
  }
}

// Secondary types that indicate non-studio releases
const NON_STUDIO_SECONDARY_TYPES = [
  'compilation',
  'live',
  'soundtrack',
  'remix',
  'dj-mix',
  'mixtape/street',
  'demo',
  'interview',
  'spokenword',
  'audiobook',
];

/**
 * Check if a release is an official studio release (no compilation/live/etc secondary types)
 */
function isOfficialStudioRelease(secondaryTypes?: string[]): boolean {
  if (!secondaryTypes || secondaryTypes.length === 0) {
    return true; // No secondary types means it's a standard studio release
  }

  // Check if any secondary type indicates it's not a studio release
  const lowerTypes = secondaryTypes.map(t => t.toLowerCase());
  return !lowerTypes.some(type => NON_STUDIO_SECONDARY_TYPES.includes(type));
}

export async function getArtistReleases(
  artistDbId: number,
  musicbrainzId: string,
  options: { trackAlbums: boolean; trackEps: boolean; trackSingles: boolean }
): Promise<void> {
  let offset = 0;
  const limit = 100;
  let hasMore = true;

  while (hasMore) {
    const url = `${MB_BASE_URL}/release-group?artist=${musicbrainzId}&fmt=json&limit=${limit}&offset=${offset}`;
    const data = await rateLimitedRequest<MBReleaseGroupList>(url);

    for (const rg of data['release-groups']) {
      const primaryType = rg['primary-type']?.toLowerCase();
      const secondaryTypes = rg['secondary-types'];

      // Filter based on user preferences
      let shouldTrack = false;
      let releaseType = primaryType || 'other';

      if (primaryType === 'album' && options.trackAlbums) {
        // Only track official studio albums (exclude compilations, live, soundtracks, etc.)
        shouldTrack = isOfficialStudioRelease(secondaryTypes);
        releaseType = 'album';
      } else if (primaryType === 'ep' && options.trackEps) {
        shouldTrack = isOfficialStudioRelease(secondaryTypes);
        releaseType = 'ep';
      } else if (primaryType === 'single' && options.trackSingles) {
        shouldTrack = isOfficialStudioRelease(secondaryTypes);
        releaseType = 'single';
      }

      if (shouldTrack) {
        // Check if release already exists
        const [existing] = await db.select()
          .from(releases)
          .where(eq(releases.musicbrainzId, rg.id))
          .limit(1);

        if (!existing) {
          // Get cover art URL
          const coverUrl = `https://coverartarchive.org/release-group/${rg.id}/front-250`;

          await db.insert(releases).values({
            musicbrainzId: rg.id,
            artistId: artistDbId,
            title: rg.title,
            releaseType,
            releaseDate: rg['first-release-date'] || null,
            status: 'wanted',
            coverUrl,
          });
        }
      }
    }

    offset += limit;
    hasMore = offset < data['release-group-count'];
  }
}

/**
 * Fetch release data with tracks from MusicBrainz for a release-group
 */
export async function getReleaseTracks(releaseGroupId: string): Promise<MBRelease | null> {
  const url = `${MB_BASE_URL}/release?release-group=${releaseGroupId}&fmt=json&inc=recordings+media&limit=1`;

  try {
    const data = await rateLimitedRequest<MBReleaseList>(url);
    return data.releases?.[0] || null;
  } catch (error) {
    console.error('Error fetching release tracks:', error);
    return null;
  }
}

/**
 * Fetch and store tracks for a release from MusicBrainz
 */
export async function fetchAndStoreTracksForRelease(
  releaseDbId: number,
  releaseGroupMbId: string
): Promise<{ trackCount: number }> {
  const releaseData = await getReleaseTracks(releaseGroupMbId);

  if (!releaseData || !releaseData.media) {
    return { trackCount: 0 };
  }

  let totalTrackCount = 0;

  for (const medium of releaseData.media) {
    if (!medium.tracks) continue;

    for (const track of medium.tracks) {
      await db.insert(tracks).values({
        musicbrainzId: track.recording.id,
        releaseId: releaseDbId,
        title: track.title || track.recording.title,
        trackNumber: parseInt(track.number, 10) || null,
        discNumber: medium.position,
        durationMs: track.length || track.recording.length || null,
      }).onConflictDoNothing();

      totalTrackCount++;
    }
  }

  // Update release with track count
  await db.update(releases)
    .set({ trackCount: totalTrackCount })
    .where(eq(releases.id, releaseDbId));

  return { trackCount: totalTrackCount };
}
