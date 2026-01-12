import chokidar, { FSWatcher } from 'chokidar';
import { config } from '../../config/index.js';
import { isAudioFile } from '../metadata/index.js';
import { processFile, confirmImport } from '../import/index.js';

let watcher: FSWatcher | null = null;
let isWatcherRunning = false;

// Track files being written to (wait for them to stabilize)
const pendingFiles = new Map<string, NodeJS.Timeout>();
const STABILIZATION_DELAY = 2000; // Wait 2 seconds after last change

/**
 * Start watching the download folder for new audio files
 */
export function startWatcher(): { success: boolean; error?: string } {
  if (watcher) {
    return { success: false, error: 'Watcher already running' };
  }

  try {
    watcher = chokidar.watch(config.downloadPath, {
      ignored: /(^|[\/\\])\../, // ignore hidden files
      persistent: true,
      ignoreInitial: true, // Don't process existing files on start
      awaitWriteFinish: {
        stabilityThreshold: STABILIZATION_DELAY,
        pollInterval: 500,
      },
    });

    watcher
      .on('add', handleFileAdd)
      .on('change', handleFileChange)
      .on('error', handleError);

    isWatcherRunning = true;
    console.log(`Watcher started for: ${config.downloadPath}`);

    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Stop the file watcher
 */
export async function stopWatcher(): Promise<{ success: boolean; error?: string }> {
  if (!watcher) {
    return { success: false, error: 'Watcher not running' };
  }

  try {
    await watcher.close();
    watcher = null;
    isWatcherRunning = false;

    // Clear any pending file timers
    for (const timeout of pendingFiles.values()) {
      clearTimeout(timeout);
    }
    pendingFiles.clear();

    console.log('Watcher stopped');
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Check if watcher is currently running
 */
export function getWatcherStatus(): { running: boolean; path: string } {
  return {
    running: isWatcherRunning,
    path: config.downloadPath,
  };
}

/**
 * Handle new file detected
 */
async function handleFileAdd(filePath: string): Promise<void> {
  if (!isAudioFile(filePath)) {
    return;
  }

  console.log(`New audio file detected: ${filePath}`);

  // Clear any existing timer for this file
  const existingTimer = pendingFiles.get(filePath);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  // Set a new timer to process the file
  const timer = setTimeout(async () => {
    pendingFiles.delete(filePath);
    await processNewFile(filePath);
  }, STABILIZATION_DELAY);

  pendingFiles.set(filePath, timer);
}

/**
 * Handle file change (file still being written)
 */
function handleFileChange(filePath: string): void {
  if (!isAudioFile(filePath)) {
    return;
  }

  // Reset the timer - file is still being written
  const existingTimer = pendingFiles.get(filePath);
  if (existingTimer) {
    clearTimeout(existingTimer);

    const timer = setTimeout(async () => {
      pendingFiles.delete(filePath);
      await processNewFile(filePath);
    }, STABILIZATION_DELAY);

    pendingFiles.set(filePath, timer);
  }
}

/**
 * Handle watcher errors
 */
function handleError(error: Error): void {
  console.error('Watcher error:', error);
}

/**
 * Process a newly detected file
 */
async function processNewFile(filePath: string): Promise<void> {
  try {
    console.log(`Processing file: ${filePath}`);
    const result = await processFile(filePath);

    // If auto-import is enabled and we have a high-confidence match, auto-confirm
    if (config.autoImport && result.matchResult.confidence >= 90 && result.queueItem.id) {
      console.log(`Auto-importing (confidence: ${result.matchResult.confidence}%): ${filePath}`);
      await confirmImport(result.queueItem.id);
    } else {
      console.log(`Added to queue (confidence: ${result.matchResult.confidence}%): ${filePath}`);
    }
  } catch (error) {
    console.error(`Error processing file ${filePath}:`, error);
  }
}

/**
 * Auto-start watcher if configured
 */
export function maybeAutoStartWatcher(): void {
  if (config.autoImport && !isWatcherRunning) {
    const result = startWatcher();
    if (result.success) {
      console.log('Auto-started file watcher');
    } else {
      console.error('Failed to auto-start file watcher:', result.error);
    }
  }
}
