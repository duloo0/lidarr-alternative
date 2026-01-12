import crypto from 'crypto';
import axios from 'axios';
import { parseStringPromise } from 'xml2js';
import { tidalApi, TrackStreamData, TidalTrack, TidalAlbum } from './api.js';
import { AudioQuality } from './constants.js';
import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';

// Master key for decrypting security tokens
const MASTER_KEY = 'UIlTTEMmmLfGowo/UC60x2H45W6MdGgTRfo/umg4754=';

interface StreamManifest {
  urls: string[];
  codecs: string;
  mimeType: string;
  fileExtension: string;
  encryptionKey?: string;
}

interface DownloadProgress {
  trackId: number;
  currentChunk: number;
  totalChunks: number;
  downloadedBytes: number;
  totalBytes?: number;
}

export interface TrackDownloadResult {
  success: boolean;
  trackId: number;
  filePath?: string;
  fileSize?: number;
  error?: string;
}

class TidalDownloader {
  /**
   * Download a track to the specified output path
   */
  async downloadTrack(
    trackId: number | string,
    outputDir: string,
    quality: AudioQuality = 'LOSSLESS',
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<TrackDownloadResult> {
    try {
      // Get track info
      const track = await tidalApi.getTrack(trackId);

      // Get stream data
      const streamData = await tidalApi.getTrackStreamData(trackId, quality);

      // Parse manifest
      const manifest = await this.parseManifest(streamData);

      // Create output filename
      const artistName = track.artists[0]?.name || 'Unknown Artist';
      const trackTitle = tidalApi.formatTitle(track);
      const safeFileName = this.sanitizeFilename(`${artistName} - ${trackTitle}${manifest.fileExtension}`);
      const outputPath = path.join(outputDir, safeFileName);

      // Ensure output directory exists
      await fs.mkdir(outputDir, { recursive: true });

      // Download all chunks
      const chunks: Buffer[] = [];
      let downloadedBytes = 0;

      for (let i = 0; i < manifest.urls.length; i++) {
        const response = await axios.get(manifest.urls[i], {
          responseType: 'arraybuffer',
        });

        chunks.push(Buffer.from(response.data));
        downloadedBytes += response.data.byteLength;

        onProgress?.({
          trackId: Number(trackId),
          currentChunk: i + 1,
          totalChunks: manifest.urls.length,
          downloadedBytes,
        });
      }

      // Combine chunks
      let audioData: Buffer = Buffer.concat(chunks) as any;

      // Log the file signature to debug format issues
      const signature = audioData.subarray(0, 12);
      console.log(`[Tidal] Downloaded data: ${audioData.length} bytes, signature: ${signature.toString('hex')} (${this.identifyFormat(signature)})`);

      // Decrypt if needed
      if (manifest.encryptionKey) {
        console.log(`[Tidal] Decrypting with key: ${manifest.encryptionKey.substring(0, 20)}...`);
        audioData = this.decryptAudio(audioData, manifest.encryptionKey);
        const decryptedSig = audioData.subarray(0, 12);
        console.log(`[Tidal] After decryption: signature: ${decryptedSig.toString('hex')} (${this.identifyFormat(decryptedSig)})`);
      }

      // Detect actual format from data (may differ from manifest extension)
      const actualFormat = this.identifyFormat(audioData.subarray(0, 12));

      // Determine correct output extension based on actual data
      let actualExtension = manifest.fileExtension;
      if (actualFormat === 'FLAC') {
        actualExtension = '.flac';
      } else if (actualFormat === 'MP4/M4A' || actualFormat === 'fMP4') {
        actualExtension = '.m4a';
      }

      // Update output path if extension differs
      let currentPath = outputPath;
      if (actualExtension !== manifest.fileExtension) {
        currentPath = outputPath.replace(new RegExp(`\\${manifest.fileExtension}$`, 'i'), actualExtension);
        console.log(`[Tidal] Actual format is ${actualFormat}, using extension ${actualExtension}`);
      }

      // Write to file
      await fs.writeFile(currentPath, audioData);

      // Convert to FLAC if needed (only for non-FLAC containers)
      let finalPath = currentPath;
      let finalSize = audioData.length;

      if (actualExtension === '.m4a') {
        console.log(`[Tidal] Converting ${path.basename(currentPath)} to FLAC...`);
        const conversionResult = await this.convertToFlac(currentPath);
        if (conversionResult.success && conversionResult.outputPath) {
          finalPath = conversionResult.outputPath;
          const stats = await fs.stat(finalPath);
          finalSize = stats.size;
          console.log(`[Tidal] Conversion complete: ${path.basename(finalPath)}`);
        } else {
          console.warn(`[Tidal] Conversion failed, keeping M4A: ${conversionResult.error}`);
        }
      } else if (actualFormat !== 'FLAC' && actualFormat !== 'MP4/M4A' && actualFormat !== 'fMP4') {
        console.warn(`[Tidal] Unknown format "${actualFormat}", attempting FFMPEG conversion anyway...`);
        const conversionResult = await this.convertToFlac(currentPath);
        if (conversionResult.success && conversionResult.outputPath) {
          finalPath = conversionResult.outputPath;
          const stats = await fs.stat(finalPath);
          finalSize = stats.size;
        }
      }

      return {
        success: true,
        trackId: Number(trackId),
        filePath: finalPath,
        fileSize: finalSize,
      };
    } catch (error) {
      return {
        success: false,
        trackId: Number(trackId),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Download an entire album
   */
  async downloadAlbum(
    albumId: number | string,
    outputDir: string,
    quality: AudioQuality = 'LOSSLESS',
    onProgress?: (trackIndex: number, totalTracks: number, trackProgress: DownloadProgress) => void,
    onTrackComplete?: (result: TrackDownloadResult) => void
  ): Promise<TrackDownloadResult[]> {
    // Get album info
    const album = await tidalApi.getAlbum(albumId);
    const { items: tracks } = await tidalApi.getAlbumTracks(albumId);

    // Create album directory
    const artistName = album.artists[0]?.name || 'Unknown Artist';
    const albumTitle = tidalApi.formatTitle(album);
    const albumDir = path.join(outputDir, this.sanitizeFilename(artistName), this.sanitizeFilename(albumTitle));

    const results: TrackDownloadResult[] = [];

    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];

      // Create track filename with track number
      const trackNum = track.trackNumber.toString().padStart(2, '0');

      const result = await this.downloadTrack(
        track.id,
        albumDir,
        quality,
        (progress) => onProgress?.(i, tracks.length, progress)
      );

      // Rename file to include track number
      if (result.success && result.filePath) {
        const ext = path.extname(result.filePath);
        const trackTitle = tidalApi.formatTitle(track);
        const newFileName = this.sanitizeFilename(`${trackNum} - ${trackTitle}${ext}`);
        const newPath = path.join(albumDir, newFileName);

        try {
          await fs.rename(result.filePath, newPath);
          result.filePath = newPath;
        } catch {
          // Keep original path if rename fails
        }
      }

      results.push(result);
      onTrackComplete?.(result);

      // Small delay between tracks
      if (i < tracks.length - 1) {
        await this.delay(1000);
      }
    }

    return results;
  }

  /**
   * Parse the stream manifest (MPD or JSON format)
   * The encryption key comes from the API response, not from the manifest itself
   */
  private async parseManifest(streamData: TrackStreamData): Promise<StreamManifest> {
    // Decode base64 manifest
    const manifestBytes = Buffer.from(streamData.manifest, 'base64');
    const manifestStr = manifestBytes.toString('utf8');

    const mimeType = streamData.manifestMimeType?.toLowerCase() || '';

    // Encryption key comes from the API response, not the manifest
    const apiEncryptionKey = streamData.encryptionKey;

    console.log(`[Tidal] Manifest type: ${mimeType}, audioMode: ${streamData.audioMode}, audioQuality: ${streamData.audioQuality}, hasEncryptionKey: ${!!apiEncryptionKey}`);

    if (mimeType.includes('dash') || mimeType.includes('mpd') || manifestStr.trim().startsWith('<?xml') || manifestStr.trim().startsWith('<MPD')) {
      // Parse DASH MPD manifest
      const result = await this.parseMpdManifest(manifestStr);
      // Use encryption key from API response, not from MPD parsing
      result.encryptionKey = apiEncryptionKey;
      console.log(`[Tidal] Parsed MPD: codecs=${result.codecs}, ext=${result.fileExtension}, urls=${result.urls.length}, encrypted=${!!result.encryptionKey}`);
      return result;
    } else {
      // Parse JSON manifest
      const result = this.parseJsonManifest(manifestStr);
      // JSON manifests may have their own key, but API key takes precedence if present
      if (apiEncryptionKey) {
        result.encryptionKey = apiEncryptionKey;
      }
      console.log(`[Tidal] Parsed JSON: codecs=${result.codecs}, ext=${result.fileExtension}, urls=${result.urls.length}, encrypted=${!!result.encryptionKey}`);
      return result;
    }
  }

  /**
   * Parse DASH MPD manifest
   */
  private async parseMpdManifest(xml: string): Promise<StreamManifest> {
    const parsed = await parseStringPromise(xml);

    const urls: string[] = [];
    let codecs = '';
    let mimeType = '';
    let sampleRate = 0;
    let encryptionKey: string | undefined;

    // Navigate MPD structure
    const period = parsed.MPD?.Period?.[0];
    const adaptationSet = period?.AdaptationSet?.[0];
    const representation = adaptationSet?.Representation?.[0];

    if (representation) {
      codecs = representation.$.codecs || '';
      mimeType = representation.$.mimeType || adaptationSet?.$.mimeType || '';
      sampleRate = parseInt(representation.$.audioSamplingRate || '0', 10);

      // Get segment URLs - extract BaseURL properly (xml2js can return object or string)
      const segmentTemplate = representation.SegmentTemplate?.[0] || adaptationSet?.SegmentTemplate?.[0];
      const rawBaseUrl = representation.BaseURL?.[0] || adaptationSet?.BaseURL?.[0] || period?.BaseURL?.[0] || '';
      const baseUrl = this.extractBaseUrl(rawBaseUrl);

      console.log(`[Tidal] MPD parsing: codecs=${codecs}, mimeType=${mimeType}, baseUrl=${baseUrl?.substring(0, 50)}...`);

      if (segmentTemplate) {
        // Template-based segments
        const initialization = segmentTemplate.$.initialization;
        const media = segmentTemplate.$.media;
        const timeline = segmentTemplate.SegmentTimeline?.[0]?.S || [];

        console.log(`[Tidal] SegmentTemplate: init=${initialization}, media=${media}, timeline segments=${timeline.length}`);

        if (initialization) {
          urls.push(this.resolveUrl(baseUrl, initialization));
        }

        let segmentNumber = 1;
        for (const segment of timeline) {
          const repeat = parseInt(segment.$.r || '0', 10);
          for (let i = 0; i <= repeat; i++) {
            const segmentUrl = media.replace('$Number$', segmentNumber.toString());
            urls.push(this.resolveUrl(baseUrl, segmentUrl));
            segmentNumber++;
          }
        }
      } else if (baseUrl) {
        // Single segment (direct URL)
        urls.push(baseUrl);
      }
    }

    // Determine file extension based on actual codec
    // Note: Tidal LOSSLESS is often FLAC inside MP4 container (.m4a), not raw FLAC
    const fileExtension = this.getFileExtension(urls[0] || '', codecs);

    return {
      urls,
      codecs: this.normalizeCodecs(codecs),
      mimeType,
      fileExtension,
      encryptionKey,
    };
  }

  /**
   * Extract BaseURL string from xml2js result (can be string or object)
   */
  private extractBaseUrl(baseUrl: any): string {
    if (!baseUrl) return '';
    if (typeof baseUrl === 'string') return baseUrl;
    if (typeof baseUrl === 'object' && baseUrl._) return baseUrl._;
    return '';
  }

  /**
   * Parse JSON manifest
   */
  private parseJsonManifest(json: string): StreamManifest {
    const data = JSON.parse(json);

    return {
      urls: data.urls || [],
      codecs: this.normalizeCodecs(data.codecs || ''),
      mimeType: data.mimeType || '',
      fileExtension: this.getFileExtension(data.urls?.[0] || '', data.codecs || ''),
      encryptionKey: data.encryptionKey,
    };
  }

  /**
   * Decrypt audio data using security token
   */
  private decryptAudio(data: Buffer, securityToken: string): Buffer {
    // Decode master key and security token
    const masterKey = Buffer.from(MASTER_KEY, 'base64');
    const tokenBytes = Buffer.from(securityToken, 'base64');

    // Extract IV (first 16 bytes) and encrypted data
    const iv = tokenBytes.subarray(0, 16);
    const encryptedToken = tokenBytes.subarray(16);

    // Decrypt security token to get key and nonce
    const decipher = crypto.createDecipheriv('aes-256-cbc', masterKey, iv);
    decipher.setAutoPadding(false);
    const decryptedToken = Buffer.concat([decipher.update(encryptedToken), decipher.final()]);

    // Extract key (first 16 bytes) and nonce (next 8 bytes)
    const key = decryptedToken.subarray(0, 16);
    const nonce = decryptedToken.subarray(16, 24);

    // Create counter for AES-CTR: nonce (8 bytes) + counter value (8 bytes, starts at 0)
    const counter = Buffer.alloc(16);
    nonce.copy(counter, 0);
    // Last 8 bytes are zeros (counter starts at 0)

    // Decrypt audio with AES-128-CTR
    const audioDecipher = crypto.createDecipheriv('aes-128-ctr', key, counter);

    const decrypted: Buffer = Buffer.concat([audioDecipher.update(data), audioDecipher.final()]) as any;
    return decrypted;
  }

  /**
   * Get file extension based on URL and codecs
   * Note: Tidal streams FLAC codec inside M4A containers, not as raw FLAC
   */
  private getFileExtension(url: string, codecs: string): string {
    // Check URL for explicit format
    if (url.includes('.flac') && !url.includes('.mp4')) return '.flac';
    if (url.includes('.ts')) return '.ts';

    // MP4/M4A containers (most common for Tidal)
    // Even if codec is FLAC, it's inside an M4A container
    if (url.includes('.mp4') || url.includes('.m4a') || url.includes('mp4a')) {
      return '.m4a';
    }

    // For DASH streams, check the mimeType pattern
    // Most Tidal LOSSLESS is MP4 container with FLAC inside
    const lowerCodecs = codecs.toLowerCase();
    if (lowerCodecs.includes('flac') || lowerCodecs.includes('fLaC')) {
      // Could be raw FLAC or M4A with FLAC - default to M4A for safety
      // since Tidal typically uses M4A container
      return '.m4a';
    }

    return '.m4a';
  }

  /**
   * Normalize codec string
   */
  private normalizeCodecs(codecs: string): string {
    const lower = codecs.toLowerCase();
    if (lower.includes('flac')) return 'FLAC';
    if (lower.includes('mp4a.40.5') || lower.includes('mp4a.40.2')) return 'AAC';
    return codecs.toUpperCase().split('.')[0] || 'UNKNOWN';
  }

  /**
   * Resolve relative URL against base
   */
  private resolveUrl(baseUrl: string, relativePath: string): string {
    if (relativePath.startsWith('http')) return relativePath;
    if (!baseUrl) return relativePath;

    const base = typeof baseUrl === 'string' ? baseUrl : baseUrl;
    if (base.endsWith('/')) {
      return base + relativePath;
    }
    return base.substring(0, base.lastIndexOf('/') + 1) + relativePath;
  }

  /**
   * Sanitize filename for filesystem
   */
  private sanitizeFilename(filename: string): string {
    return filename
      .replace(/[<>:"/\\|?*]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 200); // Limit length
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Identify file format from magic bytes
   */
  private identifyFormat(signature: Buffer): string {
    const hex = signature.toString('hex');
    const ascii = signature.toString('ascii', 0, 4);

    // FLAC: starts with "fLaC"
    if (ascii === 'fLaC') return 'FLAC';

    // MP4/M4A: has "ftyp" at offset 4
    if (signature.toString('ascii', 4, 8) === 'ftyp') return 'MP4/M4A';

    // Check for fragmented MP4 (starts with moof or moov)
    if (ascii === 'moof' || ascii === 'moov' || ascii === 'free' || ascii === 'styp') return 'fMP4';

    // MPEG-TS: starts with sync byte 0x47
    if (signature[0] === 0x47) return 'MPEG-TS';

    // AAC ADTS: starts with 0xFF 0xF1 or 0xFF 0xF9
    if (signature[0] === 0xff && (signature[1] & 0xf6) === 0xf0) return 'AAC-ADTS';

    // Encrypted/garbage
    return `Unknown (${hex.substring(0, 16)})`;
  }

  /**
   * Convert M4A (with FLAC codec) to raw FLAC using FFMPEG
   */
  private async convertToFlac(inputPath: string): Promise<{ success: boolean; outputPath?: string; error?: string }> {
    const outputPath = inputPath.replace(/\.m4a$/i, '.flac');

    // Log input file info
    try {
      const inputStats = await fs.stat(inputPath);
      console.log(`[Tidal] FFMPEG input: ${inputPath} (${inputStats.size} bytes)`);
    } catch (e) {
      console.error(`[Tidal] Cannot stat input file: ${inputPath}`);
    }

    return new Promise((resolve) => {
      const args = [
        '-v', 'warning',    // Show warnings and errors
        '-i', inputPath,
        '-vn',              // No video
        '-acodec', 'flac',  // Output codec
        '-compression_level', '8',  // Max compression
        '-y',               // Overwrite output
        outputPath
      ];

      console.log(`[Tidal] Running: ffmpeg ${args.join(' ')}`);

      const ffmpeg = spawn('ffmpeg', args);

      let stderr = '';
      ffmpeg.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      ffmpeg.on('close', async (code) => {
        // Always log ffmpeg output for debugging
        if (stderr.trim()) {
          console.log(`[Tidal] FFMPEG stderr: ${stderr.substring(0, 500)}`);
        }

        if (code === 0) {
          // Verify output file exists and has content
          try {
            const outputStats = await fs.stat(outputPath);
            console.log(`[Tidal] FFMPEG output: ${outputPath} (${outputStats.size} bytes)`);

            if (outputStats.size < 1000) {
              console.error(`[Tidal] Output file suspiciously small: ${outputStats.size} bytes`);
              resolve({ success: false, error: 'Output file too small - input may be corrupted' });
              return;
            }

            // Verify output has FLAC signature
            const outputData = await fs.readFile(outputPath);
            const sig = outputData.subarray(0, 4).toString('ascii');
            if (sig !== 'fLaC') {
              console.error(`[Tidal] Output file is not valid FLAC: ${outputData.subarray(0, 8).toString('hex')}`);
              resolve({ success: false, error: 'Output is not valid FLAC' });
              return;
            }

            // Delete original M4A file
            try {
              await fs.unlink(inputPath);
            } catch (e) {
              console.warn(`[Tidal] Could not delete original file: ${inputPath}`);
            }
            resolve({ success: true, outputPath });
          } catch (e) {
            console.error(`[Tidal] Cannot verify output file: ${e}`);
            resolve({ success: false, error: 'Cannot verify output file' });
          }
        } else {
          console.error(`[Tidal] FFMPEG conversion failed with code ${code}: ${stderr}`);
          resolve({ success: false, error: `FFMPEG exited with code ${code}` });
        }
      });

      ffmpeg.on('error', (err) => {
        console.error(`[Tidal] FFMPEG spawn error:`, err);
        resolve({ success: false, error: err.message });
      });
    });
  }
}

export const tidalDownloader = new TidalDownloader();
