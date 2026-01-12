import * as mm from 'music-metadata';
import { stat } from 'fs/promises';
import path from 'path';
import type { ImportMetadata } from '../../db/schema.js';

const LOSSLESS_FORMATS = ['flac', 'alac', 'wav', 'aiff', 'ape', 'wv'];

export async function extractMetadata(filePath: string): Promise<ImportMetadata> {
  const ext = path.extname(filePath).toLowerCase().slice(1);

  try {
    const metadata = await mm.parseFile(filePath);
    const { common, format } = metadata;

    const isLossless = LOSSLESS_FORMATS.includes(format.codec?.toLowerCase() || '') ||
                       LOSSLESS_FORMATS.includes(ext);

    return {
      artist: common.artist || common.albumartist,
      album: common.album,
      title: common.title,
      trackNumber: common.track?.no ?? undefined,
      discNumber: common.disk?.no ?? undefined,
      duration: format.duration ? Math.round(format.duration * 1000) : undefined,
      format: ext,
      bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : undefined,
      sampleRate: format.sampleRate,
      lossless: isLossless,
      musicbrainzTrackId: common.musicbrainz_trackid,
      musicbrainzReleaseId: common.musicbrainz_albumid,
      musicbrainzArtistId: Array.isArray(common.musicbrainz_artistid)
        ? common.musicbrainz_artistid[0]
        : common.musicbrainz_artistid,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.warn(`[Metadata] Failed to parse "${filePath}": ${message}. Falling back to path metadata.`);

    const fallback = extractPathMetadata(filePath);
    const isLossless = LOSSLESS_FORMATS.includes(ext);

    return {
      ...fallback,
      format: ext,
      lossless: isLossless,
    };
  }
}

function extractPathMetadata(filePath: string): ImportMetadata {
  const ext = path.extname(filePath);
  const baseName = path.basename(filePath, ext);
  const albumDir = path.basename(path.dirname(filePath));
  const artistDir = path.basename(path.dirname(path.dirname(filePath)));
  const root = path.parse(filePath).root;

  let artist: string | undefined;
  let title = baseName.trim();
  let trackNumber: number | undefined;

  const trackMatch = baseName.match(/^\s*(\d{1,3})\s*-\s*(.+)$/);
  if (trackMatch) {
    trackNumber = parseInt(trackMatch[1], 10);
    title = trackMatch[2].trim();
  } else {
    const artistMatch = baseName.match(/^(.+?)\s*-\s*(.+)$/);
    if (artistMatch) {
      artist = artistMatch[1].trim();
      title = artistMatch[2].trim();
    }
  }

  const album = albumDir && albumDir !== '.' && albumDir !== root ? albumDir : undefined;

  if (!artist && artistDir && artistDir !== '.' && artistDir !== root && artistDir !== albumDir) {
    artist = artistDir;
  }

  return {
    artist: artist || undefined,
    album,
    title: title || undefined,
    trackNumber,
  };
}

export function getFileSize(filePath: string): Promise<number> {
  return stat(filePath).then(s => s.size);
}

export function isAudioFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ['.mp3', '.flac', '.m4a', '.ogg', '.opus', '.wav', '.aac', '.wma'].includes(ext);
}
