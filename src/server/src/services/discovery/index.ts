import axios from 'axios';
import { config } from '../../config/index.js';

interface LastFmImage {
  '#text': string;
  size: 'small' | 'medium' | 'large' | 'extralarge' | 'mega' | '';
}

interface LastFmSimilarArtist {
  name: string;
  mbid?: string;
  match: string;
  url: string;
  image?: LastFmImage[];
}

interface LastFmSimilarResponse {
  similarartists: {
    artist: LastFmSimilarArtist[];
  };
}

interface MBRelation {
  type: string;
  direction: string;
  artist?: {
    id: string;
    name: string;
    'sort-name': string;
  };
}

interface MBArtistRelations {
  id: string;
  name: string;
  relations: MBRelation[];
}

export interface SimilarArtist {
  musicbrainzId: string;
  name: string;
  score: number;
  similarTo: string;
  source: 'lastfm' | 'musicbrainz';
  imageUrl?: string;
}

// Rate limiting for MusicBrainz
let lastMBRequestTime = 0;
const MB_MIN_INTERVAL = 1100;

async function rateLimitedMBRequest<T>(url: string): Promise<T> {
  const now = Date.now();
  const timeSinceLastRequest = now - lastMBRequestTime;

  if (timeSinceLastRequest < MB_MIN_INTERVAL) {
    await new Promise(resolve => setTimeout(resolve, MB_MIN_INTERVAL - timeSinceLastRequest));
  }

  lastMBRequestTime = Date.now();

  const response = await axios.get<T>(url, {
    headers: {
      'User-Agent': config.musicbrainzUserAgent,
      'Accept': 'application/json',
    },
  });

  return response.data;
}

function extractLastFmImage(images?: LastFmImage[]): string | undefined {
  if (!images || images.length === 0) return undefined;
  // Prefer extralarge > large > medium
  const extralarge = images.find(img => img.size === 'extralarge');
  if (extralarge?.['#text']) return extralarge['#text'];
  const large = images.find(img => img.size === 'large');
  if (large?.['#text']) return large['#text'];
  const medium = images.find(img => img.size === 'medium');
  if (medium?.['#text']) return medium['#text'];
  return undefined;
}

async function getLastFmSimilar(artistName: string): Promise<SimilarArtist[]> {
  if (!config.lastfmApiKey) {
    console.log('[Discovery] No Last.fm API key configured');
    return [];
  }

  try {
    const url = `http://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&artist=${encodeURIComponent(artistName)}&api_key=${config.lastfmApiKey}&format=json&limit=30`;

    const response = await axios.get<LastFmSimilarResponse>(url);
    const artists = response.data.similarartists?.artist || [];

    console.log(`[Discovery] Last.fm returned ${artists.length} similar artists for "${artistName}"`);

    return artists
      .filter(artist => artist.mbid) // Only include artists with MusicBrainz IDs
      .map(artist => ({
        musicbrainzId: artist.mbid!,
        name: artist.name,
        score: parseFloat(artist.match),
        similarTo: artistName,
        source: 'lastfm' as const,
        imageUrl: extractLastFmImage(artist.image),
      }));
  } catch (error: any) {
    console.error('[Discovery] Error fetching Last.fm similar artists:', error.message);
    return [];
  }
}

async function getMusicBrainzRelated(musicbrainzId: string, artistName: string): Promise<SimilarArtist[]> {
  try {
    const url = `https://musicbrainz.org/ws/2/artist/${musicbrainzId}?inc=artist-rels&fmt=json`;
    const data = await rateLimitedMBRequest<MBArtistRelations>(url);

    const relatedArtists: SimilarArtist[] = [];
    const relationTypes = ['member of band', 'collaboration', 'is person'];

    for (const relation of data.relations || []) {
      if (relation.artist && relationTypes.includes(relation.type)) {
        relatedArtists.push({
          musicbrainzId: relation.artist.id,
          name: relation.artist.name,
          score: 0.5, // Lower score for relationship-based suggestions
          similarTo: artistName,
          source: 'musicbrainz',
        });
      }
    }

    return relatedArtists;
  } catch (error) {
    console.error('Error fetching MusicBrainz relations:', error);
    return [];
  }
}

export async function getSimilarArtists(musicbrainzId: string, artistName: string): Promise<SimilarArtist[]> {
  // Fetch from multiple sources in parallel
  const [lastFmResults, mbResults] = await Promise.all([
    getLastFmSimilar(artistName),
    getMusicBrainzRelated(musicbrainzId, artistName),
  ]);

  // Combine and deduplicate
  const combined = new Map<string, SimilarArtist>();

  for (const artist of [...lastFmResults, ...mbResults]) {
    if (!combined.has(artist.musicbrainzId)) {
      combined.set(artist.musicbrainzId, artist);
    } else {
      // If duplicate, take the one with higher score
      const existing = combined.get(artist.musicbrainzId)!;
      if (artist.score > existing.score) {
        combined.set(artist.musicbrainzId, artist);
      }
    }
  }

  // Sort by score
  return Array.from(combined.values()).sort((a, b) => b.score - a.score);
}
