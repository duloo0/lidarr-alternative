import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { config } from '../config/index.js';
import * as schema from './schema.js';

// Create postgres connection
const client = postgres(config.databaseUrl);

// Create drizzle instance
export const db = drizzle(client, { schema });

// Initialize database with default data
export async function initializeDatabase() {
  // Run migrations (in production, use drizzle-kit migrate)
  // For development, we'll create tables if they don't exist

  // Check if quality_profiles table has data, if not seed defaults
  const profiles = await db.select().from(schema.qualityProfiles);

  if (profiles.length === 0) {
    // Seed default quality profiles
    await db.insert(schema.qualityProfiles).values([
      {
        name: 'Lossless',
        cutoff: 'flac',
        items: [
          { quality: 'flac', allowed: true, preferred: true },
          { quality: 'alac', allowed: true, preferred: false },
          { quality: 'mp3-320', allowed: false, preferred: false },
          { quality: 'mp3-256', allowed: false, preferred: false },
          { quality: 'mp3-192', allowed: false, preferred: false },
        ],
      },
      {
        name: 'High Quality',
        cutoff: 'flac',
        items: [
          { quality: 'flac', allowed: true, preferred: true },
          { quality: 'alac', allowed: true, preferred: false },
          { quality: 'mp3-320', allowed: true, preferred: false },
          { quality: 'mp3-256', allowed: false, preferred: false },
          { quality: 'mp3-192', allowed: false, preferred: false },
        ],
      },
      {
        name: 'Any',
        cutoff: 'flac',
        items: [
          { quality: 'flac', allowed: true, preferred: true },
          { quality: 'alac', allowed: true, preferred: false },
          { quality: 'mp3-320', allowed: true, preferred: false },
          { quality: 'mp3-256', allowed: true, preferred: false },
          { quality: 'mp3-192', allowed: true, preferred: false },
        ],
      },
    ]);
  }

  // Seed default settings if not exist
  const existingSettings = await db.select().from(schema.settings);
  if (existingSettings.length === 0) {
    await db.insert(schema.settings).values([
      { key: 'downloadPath', value: JSON.stringify('/downloads') },
      { key: 'musicPath', value: JSON.stringify('/music') },
      { key: 'namingFormat', value: JSON.stringify('{Artist}/{Album} ({Year})/{Track} - {Title}') },
      { key: 'defaultQualityProfileId', value: JSON.stringify(1) },
    ]);
  }
}

// Export execute for raw queries
export const execute = (query: string) => client.unsafe(query);
