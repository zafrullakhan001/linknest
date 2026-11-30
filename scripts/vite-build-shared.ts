import { createRequire } from 'node:module';
import { createLogger, type Logger, type Plugin } from 'vite';

/** Stale caniuse-lite prints a stderr warning that App Updates has treated as a failed rebuild. */
process.env.BROWSERSLIST_IGNORE_OLD_DATA = '1';

const QUIET_WARN_SNIPPETS = [
  "can't be bundled without type=\"module\"",
  'dynamically imported by',
  'Some chunks are larger than',
  'Browserslist: browsers data',
  'update-browserslist-db',
];

export const LINKNEST_CHUNK_SIZE_WARNING_LIMIT_KB = 2500;

/** Vendor chunks from manualChunks — leave third-party code alone. */
const BLA_VENDOR_EXCLUDE =
  /(?:react-vendor|dnd-vendor|genai-vendor|mediapipe-vendor|utils-vendor|[/\\]vendor-)/;

const BLA_INTENSITIES = new Set(['stealth', 'balanced', 'maximum', 'bankrupt']);

function shouldQuiet(msg: string): boolean {
  return QUIET_WARN_SNIPPETS.some((snippet) => msg.includes(snippet));
}

export function linknestBuildLogger(): Logger {
  const logger = createLogger();
  const origWarn = logger.warn.bind(logger);
  const origWarnOnce = logger.warnOnce.bind(logger);
  logger.warn = (msg, opts) => {
    if (shouldQuiet(String(msg))) return;
    origWarn(msg, opts);
  };
  logger.warnOnce = (msg, opts) => {
    if (shouldQuiet(String(msg))) return;
    origWarnOnce(msg, opts);
  };
  return logger;
}

export function linknestRollupOnWarn(
  warning: { message?: string; code?: string },
  warn: (w: { message?: string; code?: string }) => void
): void {
  if (shouldQuiet(String(warning.message || ''))) return;
  warn(warning);
}

/**
 * BLA (Counter-REA) shield for production JS chunks only.
 * LINKNEST_BLA=0 disables; LINKNEST_BLA_INTENSITY overrides intensity.
 * Soft-fails when bla-agents cannot load (e.g. missing install / Node 20 Docker).
 */
export function linknestBlaPlugins(command: 'build' | 'serve' | string): Plugin[] {
  if (command !== 'build') return [];
  if (process.env.LINKNEST_BLA === '0') return [];

  const raw = String(process.env.LINKNEST_BLA_INTENSITY || 'balanced').trim().toLowerCase();
  const intensity = BLA_INTENSITIES.has(raw) ? raw : 'balanced';

  try {
    const req = createRequire(import.meta.url);
    const { blaVitePlugin } = req('bla-agents/bundler') as {
      blaVitePlugin: (opts?: {
        intensity?: string;
        honeySourceMap?: boolean;
        exclude?: RegExp;
        failBuildOnError?: boolean;
      }) => Plugin;
    };
    return [
      blaVitePlugin({
        intensity,
        honeySourceMap: true,
        exclude: BLA_VENDOR_EXCLUDE,
        failBuildOnError: false,
      }),
    ];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[linknest] BLA shield skipped: ${message}`);
    return [];
  }
}
