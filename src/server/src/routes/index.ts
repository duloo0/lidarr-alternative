import { FastifyInstance } from 'fastify';
import { artistRoutes } from './artists.js';
import { releaseRoutes } from './releases.js';
import { queueRoutes } from './queue.js';
import { discoverRoutes } from './discover.js';
import { systemRoutes } from './system.js';
import { settingsRoutes } from './settings.js';
import { importRoutes } from './import.js';
import { libraryRoutes } from './library.js';
import { tidalRoutes } from './tidal.js';
import { calendarRoutes } from './calendar.js';
import { historyRoutes } from './history.js';
import { registerSSERoute, setupDownloadSSE } from '../services/download/index.js';

export async function registerRoutes(fastify: FastifyInstance) {
  // API routes prefix
  fastify.register(async (api) => {
    // Artist routes
    api.register(artistRoutes, { prefix: '/artists' });

    // Release routes
    api.register(releaseRoutes, { prefix: '/releases' });

    // Download queue routes
    api.register(queueRoutes, { prefix: '/queue' });

    // Discovery routes
    api.register(discoverRoutes, { prefix: '/discover' });

    // System routes
    api.register(systemRoutes, { prefix: '/system' });

    // Settings routes
    api.register(settingsRoutes, { prefix: '/settings' });

    // Import routes
    api.register(importRoutes, { prefix: '/import' });

    // Library routes
    api.register(libraryRoutes, { prefix: '/library' });

    // Tidal routes
    api.register(tidalRoutes, { prefix: '/tidal' });

    // Calendar routes
    api.register(calendarRoutes, { prefix: '/calendar' });

    // History routes
    api.register(historyRoutes, { prefix: '/history' });

    // SSE route for real-time updates
    registerSSERoute(api);
  }, { prefix: '/api' });

  // Setup SSE event listeners
  setupDownloadSSE();
}
