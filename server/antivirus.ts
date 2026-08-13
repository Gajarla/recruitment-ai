import { Readable } from "node:stream";
import NodeClam from "clamscan";
import { CONFIG } from "./config";

export type ScanResult = { clean: boolean; reason?: string };

let clamPromise: Promise<InstanceType<typeof NodeClam>> | null = null;
let warnedNotConfigured = false;

// Fails fast rather than making an upload sit there for a full minute before reporting a
// problem — a real scan of a <=1 MB file finishes in well under a second, so this only ever
// matters when clamd is down/unreachable, and in that case the user should find out quickly.
const CLAM_TIMEOUT_MS = 15_000;

function getClamInstance() {
  if (!clamPromise) {
    clamPromise = new NodeClam().init({
      clamdscan: {
        host: CONFIG.CLAMD_HOST,
        port: CONFIG.CLAMD_PORT,
        timeout: CLAM_TIMEOUT_MS,
      },
    });
    // If connecting to clamd fails (wrong host/port, service not running, still starting up),
    // don't leave a rejected promise cached forever — that would mean ClamAV coming back online
    // later never recovers uploads without an app restart. Clear it so the next scan retries.
    clamPromise.catch(() => {
      clamPromise = null;
    });
  }
  return clamPromise;
}

/**
 * Scans a buffer against a running ClamAV daemon (clamd) over TCP before it's ever written to
 * disk or handed to a parser. Antivirus scanning is mandatory: whether it's unconfigured, or
 * configured but unreachable, uploads are blocked rather than silently let through unscanned.
 * Every reason string names ClamAV explicitly so a failure is unambiguous about its source —
 * not confused with file-format or content validation errors from later in the pipeline.
 */
export async function scanBuffer(buffer: Buffer, fileName: string): Promise<ScanResult> {
  if (!CONFIG.CLAMD_HOST) {
    if (!warnedNotConfigured) {
      console.error(
        "[antivirus] CLAMD_HOST is not set — every Position/Submission upload will be blocked until " +
          "ClamAV is installed and CLAMD_HOST/CLAMD_PORT are set in .env."
      );
      warnedNotConfigured = true;
    }
    return { clean: false, reason: "ClamAV is not configured on this server (CLAMD_HOST is unset)" };
  }

  try {
    const clamscan = await getClamInstance();
    const { isInfected, viruses } = await clamscan.scanStream(Readable.from(buffer));
    if (isInfected) {
      console.warn(`[antivirus] ClamAV blocked "${fileName}" — infected with: ${viruses?.join(", ") || "unknown"}`);
      return { clean: false, reason: `ClamAV detected malware: ${viruses?.join(", ") || "unknown threat"}` };
    }
    return { clean: true };
  } catch (error) {
    console.error(
      `[antivirus] ClamAV scan failed for "${fileName}" (host ${CONFIG.CLAMD_HOST}:${CONFIG.CLAMD_PORT}) — ` +
        "blocking upload rather than skipping the scan:",
      error
    );
    return {
      clean: false,
      reason: `ClamAV could not be reached at ${CONFIG.CLAMD_HOST}:${CONFIG.CLAMD_PORT} — confirm the clamd service is running`,
    };
  }
}
