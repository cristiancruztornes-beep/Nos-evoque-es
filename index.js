// Suppress Node 25/26 ExperimentalWarning for globalThis.localStorage accessed by gramJS
try {
  Object.defineProperty(globalThis, 'localStorage', {
    value: undefined,
    writable: true,
    configurable: true,
  });
} catch {
  // Ignore if non-configurable
}

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const rootDir = process.cwd();
const legacyRootBundle = path.join(rootDir, 'server.js');

// Plugged Host safety: ensure index.js is the ONLY .js file in root
if (fs.existsSync(legacyRootBundle)) {
  try {
    fs.rmSync(legacyRootBundle, { force: true });
  } catch {
    // Ignore cleanup error
  }
}

process.env.NODE_ENV = process.env.NODE_ENV || 'production';

const serverTsEntry = path.join(rootDir, 'server.ts');
const distServerEntry = path.join(rootDir, 'dist', 'server.js');

const hasDist = fs.existsSync(distServerEntry);
const hasServerTs = fs.existsSync(serverTsEntry);
const distIsFresh =
  hasDist &&
  (!hasServerTs || fs.statSync(distServerEntry).mtimeMs >= fs.statSync(serverTsEntry).mtimeMs);

if (distIsFresh) {
  await import(pathToFileURL(distServerEntry).href);
} else if (hasServerTs) {
  let tsxRegistered = false;
  try {
    const { register } = await import('tsx/esm/api');
    register();
    tsxRegistered = true;
  } catch {
    // Fallback to native Node type stripping (>=22.18) or dist bundle
  }

  try {
    await import(pathToFileURL(serverTsEntry).href);
  } catch (err) {
    if (!tsxRegistered && hasDist) {
      await import(pathToFileURL(distServerEntry).href);
    } else {
      throw err;
    }
  }
} else if (hasDist) {
  await import(pathToFileURL(distServerEntry).href);
} else {
  throw new Error('No se encontró server.ts ni dist/server.js. Ejecuta npm run build.');
}
