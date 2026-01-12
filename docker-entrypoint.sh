#!/bin/sh
set -e

echo "Waiting for database..."
sleep 2

echo "Pushing database schema..."
cd /app/src/server
npx drizzle-kit push:pg --config=drizzle.config.ts

echo "Starting application..."
cd /app
exec node src/server/dist/index.js
