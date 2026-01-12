import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'path';
import { config } from './config/index.js';
import { registerRoutes } from './routes/index.js';
import { initializeDatabase } from './db/index.js';
import { downloadManager } from './services/download/index.js';

const fastify = Fastify({
  logger: {
    level: config.logLevel,
    transport: config.nodeEnv === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  },
});

async function start() {
  try {
    // Register CORS
    await fastify.register(cors, {
      origin: config.nodeEnv === 'development' ? true : false,
    });

    // Initialize database
    await initializeDatabase();
    fastify.log.info('Database initialized');

    // Initialize download manager
    await downloadManager.initialize();
    fastify.log.info('Download manager initialized');

    // Register API routes
    await registerRoutes(fastify);

    // Serve static files in production
    if (config.nodeEnv === 'production') {
      await fastify.register(fastifyStatic, {
        root: path.join(process.cwd(), 'src/client/dist'),
        prefix: '/',
      });

      // Handle SPA routing - serve index.html for all non-API routes
      fastify.setNotFoundHandler((request, reply) => {
        if (!request.url.startsWith('/api')) {
          return reply.sendFile('index.html');
        }
        return reply.status(404).send({ error: 'Not Found' });
      });
    }

    // Start server
    await fastify.listen({ port: config.port, host: '0.0.0.0' });
    fastify.log.info(`Tunearr server running on http://localhost:${config.port}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

// Handle graceful shutdown
const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
signals.forEach((signal) => {
  process.on(signal, async () => {
    fastify.log.info(`Received ${signal}, shutting down gracefully...`);
    await downloadManager.shutdown();
    await fastify.close();
    process.exit(0);
  });
});

start();
