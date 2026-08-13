import fs from "node:fs";
import chokidar from "chokidar";
import { CONFIG } from "./config";
import { handleCandidateFile, handleJobFile } from "./pipeline";

function isSupported(filePath: string): boolean {
  const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  return CONFIG.SUPPORTED_EXTENSIONS.includes(ext);
}

/**
 * Watches data/candidate-profiles and data/jds continuously (including an initial
 * scan of what's already there at startup). New or modified files are parsed and
 * matched automatically. Uploads made through the portal land in these same
 * folders, so they flow through this exact same pipeline.
 */
export function startWatchers() {
  fs.mkdirSync(CONFIG.PATHS.candidateProfiles, { recursive: true });
  fs.mkdirSync(CONFIG.PATHS.jds, { recursive: true });

  const common = {
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 800, pollInterval: 100 },
    depth: 0,
  };

  const candidateWatcher = chokidar.watch(CONFIG.PATHS.candidateProfiles, common);
  candidateWatcher.on("add", (filePath) => {
    if (isSupported(filePath)) void handleCandidateFile(filePath);
  });
  candidateWatcher.on("change", (filePath) => {
    if (isSupported(filePath)) void handleCandidateFile(filePath);
  });

  const jdWatcher = chokidar.watch(CONFIG.PATHS.jds, common);
  jdWatcher.on("add", (filePath) => {
    if (isSupported(filePath)) void handleJobFile(filePath);
  });
  jdWatcher.on("change", (filePath) => {
    if (isSupported(filePath)) void handleJobFile(filePath);
  });

  console.log(`[watcher] Watching ${CONFIG.PATHS.candidateProfiles}`);
  console.log(`[watcher] Watching ${CONFIG.PATHS.jds}`);

  return { candidateWatcher, jdWatcher };
}
