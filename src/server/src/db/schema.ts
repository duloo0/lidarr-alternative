import { pgTable, serial, varchar, text, boolean, integer, timestamp, uuid, date, jsonb } from 'drizzle-orm/pg-core';

// Quality profiles table
export const qualityProfiles = pgTable('quality_profiles', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  cutoff: varchar('cutoff', { length: 50 }),
  items: jsonb('items').notNull().$type<Array<{ quality: string; allowed: boolean; preferred: boolean }>>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Artists table
export const artists = pgTable('artists', {
  id: serial('id').primaryKey(),
  musicbrainzId: uuid('musicbrainz_id').unique().notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  sortName: varchar('sort_name', { length: 255 }),
  disambiguation: varchar('disambiguation', { length: 255 }),
  imageUrl: text('image_url'),
  monitored: boolean('monitored').default(true).notNull(),
  trackAlbums: boolean('track_albums').default(true).notNull(),
  trackEps: boolean('track_eps').default(false).notNull(),
  trackSingles: boolean('track_singles').default(false).notNull(),
  qualityProfileId: integer('quality_profile_id').references(() => qualityProfiles.id),
  path: varchar('path', { length: 500 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Releases table
export const releases = pgTable('releases', {
  id: serial('id').primaryKey(),
  musicbrainzId: uuid('musicbrainz_id').unique().notNull(),
  artistId: integer('artist_id').references(() => artists.id, { onDelete: 'cascade' }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  releaseType: varchar('release_type', { length: 50 }), // album, ep, single
  releaseDate: date('release_date'),
  trackCount: integer('track_count'),
  ownedTracks: integer('owned_tracks').default(0),
  status: varchar('status', { length: 50 }).default('wanted').notNull(), // wanted, downloading, owned, ignored
  coverUrl: text('cover_url'),
  path: varchar('path', { length: 500 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Tracks table
export const tracks = pgTable('tracks', {
  id: serial('id').primaryKey(),
  musicbrainzId: uuid('musicbrainz_id'),
  releaseId: integer('release_id').references(() => releases.id, { onDelete: 'cascade' }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  trackNumber: integer('track_number'),
  discNumber: integer('disc_number').default(1),
  durationMs: integer('duration_ms'),
  filePath: varchar('file_path', { length: 500 }),
  fileFormat: varchar('file_format', { length: 20 }),
  bitrate: integer('bitrate'),
  sampleRate: integer('sample_rate'),
  lossless: boolean('lossless').default(false),
  fileSize: integer('file_size'),
  importedAt: timestamp('imported_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Download queue table
export const downloadQueue = pgTable('download_queue', {
  id: serial('id').primaryKey(),
  releaseId: integer('release_id').references(() => releases.id, { onDelete: 'cascade' }),
  trackId: integer('track_id').references(() => tracks.id, { onDelete: 'cascade' }),
  source: varchar('source', { length: 50 }).notNull(), // 'tidal', 'manual', etc.
  sourceId: varchar('source_id', { length: 100 }), // external track/album ID
  sourceUrl: text('source_url'), // download URL if applicable
  quality: varchar('quality', { length: 50 }), // 'lossless', 'high', 'low', 'hi_res_lossless'
  status: varchar('status', { length: 50 }).default('queued').notNull(), // queued, downloading, completed, failed, cancelled
  progress: integer('progress').default(0), // 0-100
  totalSize: integer('total_size'), // bytes
  downloadedSize: integer('downloaded_size').default(0), // bytes
  outputPath: varchar('output_path', { length: 500 }),
  errorMessage: text('error_message'),
  retryCount: integer('retry_count').default(0),
  priority: integer('priority').default(0), // higher = more urgent
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  // Display metadata (for Activity page when no releaseId link)
  displayTitle: varchar('display_title', { length: 500 }),
  displayArtist: varchar('display_artist', { length: 500 }),
  displayAlbum: varchar('display_album', { length: 500 }),
});

// Import metadata type
export interface ImportMetadata {
  artist?: string;
  album?: string;
  title?: string;
  trackNumber?: number;
  discNumber?: number;
  duration?: number;
  format?: string;
  bitrate?: number;
  sampleRate?: number;
  lossless?: boolean;
  musicbrainzTrackId?: string;
  musicbrainzReleaseId?: string;
  musicbrainzArtistId?: string;
}

// Import queue table
export const importQueue = pgTable('import_queue', {
  id: serial('id').primaryKey(),
  sourcePath: varchar('source_path', { length: 500 }).notNull(),
  status: varchar('status', { length: 50 }).default('pending').notNull(), // pending, matched, imported, failed
  matchedReleaseId: integer('matched_release_id').references(() => releases.id),
  matchedTrackId: integer('matched_track_id').references(() => tracks.id),
  matchConfidence: integer('match_confidence'), // 0-100
  matchType: varchar('match_type', { length: 50 }), // musicbrainz_id, release_track, fuzzy, none
  destinationPath: varchar('destination_path', { length: 500 }),
  errorMessage: text('error_message'),
  metadata: jsonb('metadata').$type<ImportMetadata>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
});

// Settings table (key-value store)
export const settings = pgTable('settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Naming configuration table
export const namingConfig = pgTable('naming_config', {
  id: serial('id').primaryKey(),
  artistFolder: varchar('artist_folder', { length: 500 }).default('{Artist Name}').notNull(),
  albumFolder: varchar('album_folder', { length: 500 }).default('{Album Title} ({Release Year})').notNull(),
  trackFormat: varchar('track_format', { length: 500 }).default('{Track Number} - {Track Title}').notNull(),
  multiDiscFormat: varchar('multi_disc_format', { length: 500 }).default('{Disc Number}-{Track Number} - {Track Title}'),
  replaceSpaces: boolean('replace_spaces').default(false).notNull(),
  spaceReplacement: varchar('space_replacement', { length: 10 }).default('_'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// History/Event logging table
export const history = pgTable('history', {
  id: serial('id').primaryKey(),
  eventType: varchar('event_type', { length: 50 }).notNull(), // 'grabbed', 'imported', 'deleted', 'upgraded', 'renamed', 'ignored'
  artistId: integer('artist_id').references(() => artists.id, { onDelete: 'set null' }),
  releaseId: integer('release_id').references(() => releases.id, { onDelete: 'set null' }),
  trackId: integer('track_id').references(() => tracks.id, { onDelete: 'set null' }),
  sourceTitle: varchar('source_title', { length: 500 }),
  quality: varchar('quality', { length: 50 }),
  data: jsonb('data'), // Event-specific data
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Tidal auth storage
export const tidalAuth = pgTable('tidal_auth', {
  id: serial('id').primaryKey(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  tokenType: varchar('token_type', { length: 50 }),
  expiresAt: timestamp('expires_at'),
  sessionId: varchar('session_id', { length: 100 }),
  countryCode: varchar('country_code', { length: 10 }),
  userId: varchar('user_id', { length: 100 }),
  isPkce: boolean('is_pkce').default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Type exports
export type Artist = typeof artists.$inferSelect;
export type NewArtist = typeof artists.$inferInsert;
export type Release = typeof releases.$inferSelect;
export type NewRelease = typeof releases.$inferInsert;
export type Track = typeof tracks.$inferSelect;
export type NewTrack = typeof tracks.$inferInsert;
export type DownloadQueueItem = typeof downloadQueue.$inferSelect;
export type NewDownloadQueueItem = typeof downloadQueue.$inferInsert;
export type ImportQueueItem = typeof importQueue.$inferSelect;
export type NewImportQueueItem = typeof importQueue.$inferInsert;
export type QualityProfile = typeof qualityProfiles.$inferSelect;
export type Setting = typeof settings.$inferSelect;
export type TidalAuth = typeof tidalAuth.$inferSelect;
export type NewTidalAuth = typeof tidalAuth.$inferInsert;
export type NamingConfig = typeof namingConfig.$inferSelect;
export type NewNamingConfig = typeof namingConfig.$inferInsert;
export type HistoryEvent = typeof history.$inferSelect;
export type NewHistoryEvent = typeof history.$inferInsert;
