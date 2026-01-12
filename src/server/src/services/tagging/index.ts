import { exec } from 'child_process';
import { promisify } from 'util';
import * as mm from 'music-metadata';
import { writeFile, readFile, unlink } from 'fs/promises';
import path from 'path';
import axios from 'axios';

const execAsync = promisify(exec);

export interface TrackTags {
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  year?: number;
  trackNumber?: number;
  totalTracks?: number;
  discNumber?: number;
  totalDiscs?: number;
  genre?: string;
  musicbrainzTrackId?: string;
  musicbrainzAlbumId?: string;
  musicbrainzArtistId?: string;
  coverUrl?: string;
}

export interface TaggingResult {
  success: boolean;
  error?: string;
}

/**
 * Read existing tags from a file
 */
export async function readTags(filePath: string): Promise<Partial<TrackTags> | null> {
  try {
    const metadata = await mm.parseFile(filePath);
    const { common } = metadata;

    return {
      title: common.title,
      artist: common.artist,
      album: common.album,
      albumArtist: common.albumartist,
      year: common.year,
      trackNumber: common.track.no || undefined,
      totalTracks: common.track.of || undefined,
      discNumber: common.disk.no || undefined,
      totalDiscs: common.disk.of || undefined,
      genre: common.genre?.[0],
      musicbrainzTrackId: common.musicbrainz_recordingid,
      musicbrainzAlbumId: common.musicbrainz_albumid,
      musicbrainzArtistId: common.musicbrainz_artistid?.[0],
    };
  } catch (error) {
    console.error('Error reading tags:', error);
    return null;
  }
}

/**
 * Download cover art to a temporary file
 */
async function downloadCoverArt(url: string): Promise<string | null> {
  try {
    const response = await axios.get(url, { responseType: 'arraybuffer' });
    const tempPath = path.join('/tmp', `cover_${Date.now()}.jpg`);
    await writeFile(tempPath, response.data);
    return tempPath;
  } catch (error) {
    console.error('Error downloading cover art:', error);
    return null;
  }
}

/**
 * Escape a value for use in ffmpeg metadata
 */
function escapeMetadata(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/=/g, '\\=')
    .replace(/;/g, '\\;')
    .replace(/\n/g, '\\n');
}

/**
 * Tag a FLAC file using ffmpeg
 */
async function tagFlac(filePath: string, tags: TrackTags): Promise<TaggingResult> {
  const tempOutput = `${filePath}.temp.flac`;

  try {
    // Build ffmpeg metadata arguments
    const metadataArgs: string[] = [];

    if (tags.title) metadataArgs.push(`-metadata`, `TITLE=${escapeMetadata(tags.title)}`);
    if (tags.artist) metadataArgs.push(`-metadata`, `ARTIST=${escapeMetadata(tags.artist)}`);
    if (tags.album) metadataArgs.push(`-metadata`, `ALBUM=${escapeMetadata(tags.album)}`);
    if (tags.albumArtist) metadataArgs.push(`-metadata`, `ALBUMARTIST=${escapeMetadata(tags.albumArtist)}`);
    if (tags.year) metadataArgs.push(`-metadata`, `DATE=${tags.year}`);
    if (tags.trackNumber) {
      const trackStr = tags.totalTracks
        ? `${tags.trackNumber}/${tags.totalTracks}`
        : String(tags.trackNumber);
      metadataArgs.push(`-metadata`, `TRACKNUMBER=${trackStr}`);
    }
    if (tags.discNumber) {
      const discStr = tags.totalDiscs
        ? `${tags.discNumber}/${tags.totalDiscs}`
        : String(tags.discNumber);
      metadataArgs.push(`-metadata`, `DISCNUMBER=${discStr}`);
    }
    if (tags.genre) metadataArgs.push(`-metadata`, `GENRE=${escapeMetadata(tags.genre)}`);
    if (tags.musicbrainzTrackId) {
      metadataArgs.push(`-metadata`, `MUSICBRAINZ_TRACKID=${tags.musicbrainzTrackId}`);
    }
    if (tags.musicbrainzAlbumId) {
      metadataArgs.push(`-metadata`, `MUSICBRAINZ_ALBUMID=${tags.musicbrainzAlbumId}`);
    }
    if (tags.musicbrainzArtistId) {
      metadataArgs.push(`-metadata`, `MUSICBRAINZ_ARTISTID=${tags.musicbrainzArtistId}`);
    }

    // Handle cover art
    let coverPath: string | null = null;
    if (tags.coverUrl) {
      coverPath = await downloadCoverArt(tags.coverUrl);
    }

    // Build the ffmpeg command
    let cmd = `ffmpeg -y -i "${filePath}"`;

    if (coverPath) {
      cmd += ` -i "${coverPath}"`;
      cmd += ` -map 0:a -map 1:v -c:v mjpeg -disposition:v attached_pic`;
    } else {
      cmd += ` -map 0:a`;
    }

    cmd += ` -c:a copy`;
    cmd += ` ${metadataArgs.map(arg => `"${arg}"`).join(' ')}`;
    cmd += ` "${tempOutput}"`;

    await execAsync(cmd);

    // Replace original file with tagged version
    const { rename } = await import('fs/promises');
    await unlink(filePath);
    await rename(tempOutput, filePath);

    // Clean up cover art
    if (coverPath) {
      try {
        await unlink(coverPath);
      } catch {
        // Ignore cleanup errors
      }
    }

    return { success: true };
  } catch (error) {
    // Clean up temp file if it exists
    try {
      await unlink(tempOutput);
    } catch {
      // Ignore cleanup errors
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error tagging FLAC file:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Tag an MP3 file using ffmpeg
 */
async function tagMp3(filePath: string, tags: TrackTags): Promise<TaggingResult> {
  const tempOutput = `${filePath}.temp.mp3`;

  try {
    // Build ffmpeg metadata arguments for ID3v2
    const metadataArgs: string[] = [];

    if (tags.title) metadataArgs.push(`-metadata`, `title=${escapeMetadata(tags.title)}`);
    if (tags.artist) metadataArgs.push(`-metadata`, `artist=${escapeMetadata(tags.artist)}`);
    if (tags.album) metadataArgs.push(`-metadata`, `album=${escapeMetadata(tags.album)}`);
    if (tags.albumArtist) metadataArgs.push(`-metadata`, `album_artist=${escapeMetadata(tags.albumArtist)}`);
    if (tags.year) metadataArgs.push(`-metadata`, `date=${tags.year}`);
    if (tags.trackNumber) {
      const trackStr = tags.totalTracks
        ? `${tags.trackNumber}/${tags.totalTracks}`
        : String(tags.trackNumber);
      metadataArgs.push(`-metadata`, `track=${trackStr}`);
    }
    if (tags.discNumber) {
      const discStr = tags.totalDiscs
        ? `${tags.discNumber}/${tags.totalDiscs}`
        : String(tags.discNumber);
      metadataArgs.push(`-metadata`, `disc=${discStr}`);
    }
    if (tags.genre) metadataArgs.push(`-metadata`, `genre=${escapeMetadata(tags.genre)}`);

    // Handle cover art
    let coverPath: string | null = null;
    if (tags.coverUrl) {
      coverPath = await downloadCoverArt(tags.coverUrl);
    }

    // Build the ffmpeg command
    let cmd = `ffmpeg -y -i "${filePath}"`;

    if (coverPath) {
      cmd += ` -i "${coverPath}"`;
      cmd += ` -map 0:a -map 1:v -c:v mjpeg -disposition:v attached_pic`;
    } else {
      cmd += ` -map 0:a`;
    }

    cmd += ` -c:a copy -id3v2_version 3`;
    cmd += ` ${metadataArgs.map(arg => `"${arg}"`).join(' ')}`;
    cmd += ` "${tempOutput}"`;

    await execAsync(cmd);

    // Replace original file with tagged version
    const { rename } = await import('fs/promises');
    await unlink(filePath);
    await rename(tempOutput, filePath);

    // Clean up cover art
    if (coverPath) {
      try {
        await unlink(coverPath);
      } catch {
        // Ignore cleanup errors
      }
    }

    return { success: true };
  } catch (error) {
    // Clean up temp file if it exists
    try {
      await unlink(tempOutput);
    } catch {
      // Ignore cleanup errors
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error tagging MP3 file:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Tag an M4A/AAC file using ffmpeg
 */
async function tagM4a(filePath: string, tags: TrackTags): Promise<TaggingResult> {
  const tempOutput = `${filePath}.temp.m4a`;

  try {
    const metadataArgs: string[] = [];

    if (tags.title) metadataArgs.push(`-metadata`, `title=${escapeMetadata(tags.title)}`);
    if (tags.artist) metadataArgs.push(`-metadata`, `artist=${escapeMetadata(tags.artist)}`);
    if (tags.album) metadataArgs.push(`-metadata`, `album=${escapeMetadata(tags.album)}`);
    if (tags.albumArtist) metadataArgs.push(`-metadata`, `album_artist=${escapeMetadata(tags.albumArtist)}`);
    if (tags.year) metadataArgs.push(`-metadata`, `date=${tags.year}`);
    if (tags.trackNumber) {
      const trackStr = tags.totalTracks
        ? `${tags.trackNumber}/${tags.totalTracks}`
        : String(tags.trackNumber);
      metadataArgs.push(`-metadata`, `track=${trackStr}`);
    }
    if (tags.discNumber) {
      const discStr = tags.totalDiscs
        ? `${tags.discNumber}/${tags.totalDiscs}`
        : String(tags.discNumber);
      metadataArgs.push(`-metadata`, `disc=${discStr}`);
    }
    if (tags.genre) metadataArgs.push(`-metadata`, `genre=${escapeMetadata(tags.genre)}`);

    // Handle cover art
    let coverPath: string | null = null;
    if (tags.coverUrl) {
      coverPath = await downloadCoverArt(tags.coverUrl);
    }

    // Build the ffmpeg command
    let cmd = `ffmpeg -y -i "${filePath}"`;

    if (coverPath) {
      cmd += ` -i "${coverPath}"`;
      cmd += ` -map 0:a -map 1:v -c:v mjpeg -disposition:v attached_pic`;
    } else {
      cmd += ` -map 0:a`;
    }

    cmd += ` -c:a copy`;
    cmd += ` ${metadataArgs.map(arg => `"${arg}"`).join(' ')}`;
    cmd += ` "${tempOutput}"`;

    await execAsync(cmd);

    // Replace original file with tagged version
    const { rename } = await import('fs/promises');
    await unlink(filePath);
    await rename(tempOutput, filePath);

    // Clean up cover art
    if (coverPath) {
      try {
        await unlink(coverPath);
      } catch {
        // Ignore cleanup errors
      }
    }

    return { success: true };
  } catch (error) {
    // Clean up temp file if it exists
    try {
      await unlink(tempOutput);
    } catch {
      // Ignore cleanup errors
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error tagging M4A file:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Tag an audio file with metadata
 * Supports FLAC, MP3, M4A/AAC formats
 */
export async function tagFile(filePath: string, tags: TrackTags): Promise<TaggingResult> {
  const ext = path.extname(filePath).toLowerCase();

  switch (ext) {
    case '.flac':
      return tagFlac(filePath, tags);
    case '.mp3':
      return tagMp3(filePath, tags);
    case '.m4a':
    case '.aac':
      return tagM4a(filePath, tags);
    default:
      return { success: false, error: `Unsupported file format: ${ext}` };
  }
}

/**
 * Build tags from track/release/artist data
 */
export function buildTags(
  track: { title: string; trackNumber?: number | null; discNumber?: number | null; musicbrainzId?: string | null },
  release: { title: string; releaseDate?: string | Date | null; trackCount?: number | null; coverUrl?: string | null; musicbrainzId?: string },
  artist: { name: string; musicbrainzId?: string }
): TrackTags {
  const releaseDate = release.releaseDate instanceof Date
    ? release.releaseDate
    : release.releaseDate
    ? new Date(release.releaseDate)
    : null;

  return {
    title: track.title,
    artist: artist.name,
    album: release.title,
    albumArtist: artist.name,
    year: releaseDate?.getFullYear(),
    trackNumber: track.trackNumber || undefined,
    totalTracks: release.trackCount || undefined,
    discNumber: track.discNumber || undefined,
    musicbrainzTrackId: track.musicbrainzId || undefined,
    musicbrainzAlbumId: release.musicbrainzId,
    musicbrainzArtistId: artist.musicbrainzId,
    coverUrl: release.coverUrl || undefined,
  };
}
