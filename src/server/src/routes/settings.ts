import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { settings, qualityProfiles, namingConfig } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import {
  getNamingConfig,
  clearNamingConfigCache,
  getAvailableTokens,
  previewFilePath,
} from '../services/naming/index.js';

const settingsSchema = z.object({
  downloadPath: z.string().optional(),
  musicPath: z.string().optional(),
  namingFormat: z.string().optional(),
  defaultQualityProfileId: z.number().optional(),
});

const qualityProfileSchema = z.object({
  name: z.string().min(1),
  cutoff: z.string(),
  items: z.array(z.object({
    quality: z.string(),
    allowed: z.boolean(),
    preferred: z.boolean(),
  })),
});

export async function settingsRoutes(fastify: FastifyInstance) {
  // GET /api/settings - Get all settings
  fastify.get('/', async (request, reply) => {
    const allSettings = await db.select().from(settings);

    // Convert to object format
    const settingsObj: Record<string, unknown> = {};
    for (const setting of allSettings) {
      settingsObj[setting.key] = setting.value;
    }

    // Add defaults if not set
    const defaults = {
      downloadPath: '/downloads',
      musicPath: '/music',
      namingFormat: '{Artist}/{Album} ({Year})/{Track} - {Title}',
      defaultQualityProfileId: 1,
    };

    return { ...defaults, ...settingsObj };
  });

  // PUT /api/settings - Update settings
  fastify.put('/', async (request, reply) => {
    const body = settingsSchema.parse(request.body);

    for (const [key, value] of Object.entries(body)) {
      if (value !== undefined) {
        await db.insert(settings)
          .values({ key, value: JSON.stringify(value) })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: JSON.stringify(value), updatedAt: new Date() },
          });
      }
    }

    return { message: 'Settings updated successfully' };
  });

  // GET /api/settings/quality-profiles - Get all quality profiles
  fastify.get('/quality-profiles', async (request, reply) => {
    const profiles = await db.select().from(qualityProfiles);
    return profiles;
  });

  // POST /api/settings/quality-profiles - Create quality profile
  fastify.post('/quality-profiles', async (request, reply) => {
    const body = qualityProfileSchema.parse(request.body);

    const [profile] = await db.insert(qualityProfiles)
      .values({
        name: body.name,
        cutoff: body.cutoff,
        items: body.items,
      })
      .returning();

    return reply.status(201).send(profile);
  });

  // PUT /api/settings/quality-profiles/:id - Update quality profile
  fastify.put('/quality-profiles/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const profileId = parseInt(id, 10);
    const body = qualityProfileSchema.parse(request.body);

    const [updated] = await db.update(qualityProfiles)
      .set({
        name: body.name,
        cutoff: body.cutoff,
        items: body.items,
      })
      .where(eq(qualityProfiles.id, profileId))
      .returning();

    if (!updated) {
      return reply.status(404).send({ error: 'Quality profile not found' });
    }

    return updated;
  });

  // DELETE /api/settings/quality-profiles/:id - Delete quality profile
  fastify.delete('/quality-profiles/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const profileId = parseInt(id, 10);

    const [deleted] = await db.delete(qualityProfiles)
      .where(eq(qualityProfiles.id, profileId))
      .returning();

    if (!deleted) {
      return reply.status(404).send({ error: 'Quality profile not found' });
    }

    return { message: 'Quality profile deleted successfully' };
  });

  // === Naming Configuration Routes ===

  const namingConfigSchema = z.object({
    artistFolder: z.string().min(1).optional(),
    albumFolder: z.string().min(1).optional(),
    trackFormat: z.string().min(1).optional(),
    multiDiscFormat: z.string().optional(),
    replaceSpaces: z.boolean().optional(),
    spaceReplacement: z.string().max(10).optional(),
  });

  // GET /api/settings/naming - Get naming configuration
  fastify.get('/naming', async (request, reply) => {
    const config = await getNamingConfig();
    return config;
  });

  // PUT /api/settings/naming - Update naming configuration
  fastify.put('/naming', async (request, reply) => {
    const body = namingConfigSchema.parse(request.body);
    const current = await getNamingConfig();

    const [updated] = await db.update(namingConfig)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(namingConfig.id, current.id))
      .returning();

    // Clear cache so changes take effect immediately
    clearNamingConfigCache();

    return updated;
  });

  // GET /api/settings/naming/tokens - Get available tokens for naming templates
  fastify.get('/naming/tokens', async (request, reply) => {
    return getAvailableTokens();
  });

  // POST /api/settings/naming/preview - Preview a file path with the current naming config
  fastify.post('/naming/preview', async (request, reply) => {
    const previewSchema = z.object({
      artistName: z.string().default('Pink Floyd'),
      albumTitle: z.string().default('The Dark Side of the Moon'),
      trackTitle: z.string().default('Time'),
      trackNumber: z.number().default(4),
      discNumber: z.number().default(1),
      releaseYear: z.string().default('1973'),
      extension: z.string().default('flac'),
    });

    const body = previewSchema.parse(request.body || {});
    const basePath = '/music'; // Use a placeholder for preview

    const path = await previewFilePath(
      basePath,
      body.artistName,
      body.albumTitle,
      body.trackTitle,
      body.trackNumber,
      body.discNumber,
      body.releaseYear,
      body.extension
    );

    return { path };
  });
}
