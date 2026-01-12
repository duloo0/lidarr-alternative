import { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';

export async function systemRoutes(fastify: FastifyInstance) {
  // GET /api/system/status - Health check and system status
  fastify.get('/status', async (request, reply) => {
    const startTime = Date.now();

    // Check database connection
    let dbStatus = 'ok';
    try {
      await db.execute(sql`SELECT 1`);
    } catch (error) {
      dbStatus = 'error';
    }

    return {
      status: dbStatus === 'ok' ? 'ok' : 'degraded',
      version: '0.1.0',
      uptime: process.uptime(),
      database: dbStatus,
      timestamp: new Date().toISOString(),
      responseTime: Date.now() - startTime,
    };
  });

  // GET /api/system/info - Detailed system information
  fastify.get('/info', async (request, reply) => {
    return {
      name: 'Tunearr',
      version: '0.1.0',
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      memory: {
        total: process.memoryUsage().heapTotal,
        used: process.memoryUsage().heapUsed,
      },
    };
  });
}
