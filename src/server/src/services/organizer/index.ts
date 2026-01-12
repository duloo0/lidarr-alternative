import { rename, mkdir, copyFile, unlink } from 'fs/promises';
import path from 'path';
import { config } from '../../config/index.js';
import type { Artist, Release, Track } from '../../db/schema.js';
import { generateFilePath as namingGenerateFilePath } from '../naming/index.js';

/**
 * Move a file, handling cross-device moves by copying + deleting
 */
async function moveFile(source: string, destination: string): Promise<void> {
  try {
    // Try rename first (fast, same filesystem)
    await rename(source, destination);
  } catch (error: any) {
    if (error.code === 'EXDEV') {
      // Cross-device move: copy then delete
      await copyFile(source, destination);
      await unlink(source);
    } else {
      throw error;
    }
  }
}

/**
 * Generate the destination file path based on artist/release/track info
 * Uses the configurable naming service for token-based templates
 */
export async function generateFilePath(
  artist: Artist,
  release: Release,
  track: Track,
  extension: string
): Promise<string> {
  return namingGenerateFilePath(config.musicPath, artist, release, track, extension);
}

/**
 * Move a file from source to destination, creating directories as needed
 */
export async function organizeFile(
  sourcePath: string,
  artist: Artist,
  release: Release,
  track: Track
): Promise<string> {
  const ext = path.extname(sourcePath).slice(1).toLowerCase();
  const destinationPath = await generateFilePath(artist, release, track, ext);

  // Create directory structure
  const destDir = path.dirname(destinationPath);
  await mkdir(destDir, { recursive: true });

  // Move the file (handles cross-device moves)
  await moveFile(sourcePath, destinationPath);

  return destinationPath;
}

/**
 * Generate a preview of where a file would be moved
 * (without actually moving it)
 */
export async function previewFilePath(
  artist: Artist,
  release: Release,
  track: Track,
  sourceExtension: string
): Promise<string> {
  return generateFilePath(artist, release, track, sourceExtension);
}
