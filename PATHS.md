# Tunearr Path Configuration

## Volume Mounts

The docker-compose.yml maps your Unraid paths to container paths:

```yaml
volumes:
  - ./config:/app/config                        # Application config (relative to compose file)
  - /mnt/user/data/musicdownloads:/downloads    # Tidal downloads location
  - /mnt/user/data/media/tunearr:/music         # Final organized music library
```

## Environment Variables

These are set in docker-compose.yml and used by the application:

```yaml
environment:
  - DOWNLOAD_PATH=/downloads   # Where Tidal tracks are initially downloaded
  - MUSIC_PATH=/music          # Where organized music files are stored after import
```

## How Paths Work

### 1. Download Flow (Tidal)
- User searches for music in the Discover page
- Downloads from Tidal are saved to: `/downloads` (container) = `/mnt/user/data/musicdownloads` (host)
- Files are named: `Artist - Track Title.flac` (or .m4a)

### 2. Import Flow
- The file watcher monitors `/downloads` for new files
- When a file is detected, it's matched to an artist/release in your library
- If matched, the file is moved to `/music` with proper organization

### 3. Final Organization
- Music files end up in: `/music` (container) = `/mnt/user/data/media/tunearr` (host)
- Default naming pattern: `{Artist}/{Album} ({Year})/{Track} - {Title}.flac`
- Example: `Pink Floyd/The Dark Side of the Moon (1973)/01 - Speak to Me.flac`

## Settings Page Configuration

You can change these paths in the UI:
1. Go to Settings → Media Management
2. Update "Download Path" and "Music Library Path"
3. These are stored in the database and override the environment defaults

**Note:** Paths in the Settings UI use container paths (e.g., `/downloads`, `/music`), not host paths.

## Directory Creation

The Dockerfile creates these directories on container startup:
```dockerfile
RUN mkdir -p /app/config /downloads /music
```

Make sure your host directories exist before starting the container:
```bash
mkdir -p /mnt/user/data/musicdownloads
mkdir -p /mnt/user/data/media/tunearr
```

## Permissions

Docker will run as the user specified in the container. Ensure proper permissions:
```bash
chmod -R 755 /mnt/user/data/musicdownloads
chmod -R 755 /mnt/user/data/media/tunearr
```

## Testing

After starting the container, verify paths are mounted correctly:
```bash
docker exec -it tunearr ls -la /downloads
docker exec -it tunearr ls -la /music
```
