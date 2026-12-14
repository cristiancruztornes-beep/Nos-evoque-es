#!/usr/bin/env node
/**
 * Gestor ligero en segundo plano para PictaBot en GitHub Codespaces / Linux.
 * Uso:
 *   node scripts/bot-bg.mjs start|stop|restart|status|logs
 */
import fs from 'fs';
import path from 'path';
import { spawn, execFileSync } from 'child_process';
import dotenv from 'dotenv';

const rootDir = process.cwd();
const envPath = path.join(rootDir, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, override: false });
}

const stateDir = path.resolve(rootDir, process.env.PICTA_STATE_DIR || './data/bot_state');
fs.mkdirSync(stateDir, { recursive: true });

const pidFile = path.join(stateDir, 'pictabot.pid');
const logFile = path.join(stateDir, 'pictabot.log');
const port = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const cmd = String(process.argv[2] || 'status').trim().toLowerCase();

function isPidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readRunningPid() {
  if (!fs.existsSync(pidFile)) return null;
  const raw = fs.readFileSync(pidFile, 'utf8').trim();
  const pid = Number(raw);
  if (!isPidAlive(pid)) {
    try {
      fs.rmSync(pidFile, { force: true });
    } catch {
    }
    return null;
  }
  return pid;
}

function getMissingEnvKeys() {
  const required = [
    'TELEGRAM_BOT_TOKEN',
    'MASTER_ADMIN_CHAT_ID',
    'PICTA_USERNAME',
    'PICTA_PASSWORD',
  ];
  return required.filter((k) => !String(process.env[k] || '').trim());
}

function rotateLogIfLarge(maxBytes = 5 * 1024 * 1024) {
  try {
    if (!fs.existsSync(logFile)) return;
    const st = fs.statSync(logFile);
    if (st.size > maxBytes) {
      const backupLog = `${logFile}.prev`;
      fs.renameSync(logFile, backupLog);
    }
  } catch {
  }
}

function getCodespacesWebhookUrl() {
  const explicit = String(process.env.WEBHOOK_DOMAIN || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (explicit && explicit.startsWith('https://')) {
    return `${explicit}/api/telegram/webhook`;
  }
  const csName = String(process.env.CODESPACE_NAME || '').trim();
  if (csName) {
    const domain = String(process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev').trim() || 'app.github.dev';
    return `https://${csName}-${port}.${domain}/api/telegram/webhook`;
  }
  return '';
}

async function fetchLocalHealth() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function findWorkspaceBotPids() {
  try {
    const out = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
    const pids = [];
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+)\s+(.+)$/);
      if (!m) continue;
      const p = Number(m[1]);
      const args = m[2];
      if (!p || p === process.pid) continue;
      if (args.includes('bot-bg.mjs')) continue;
      if (
        args.includes(path.join(rootDir, 'index.js')) ||
        args.includes(path.join(rootDir, 'server.ts')) ||
        args.includes(path.join(rootDir, 'dist', 'server.js'))
      ) {
        pids.push(p);
      }
    }
    return pids;
  } catch {
    return [];
  }
}

async function startBackground() {
  const existingPid = readRunningPid();
  if (existingPid) {
    console.log(`[PictaBot] Ya está ejecutándose en segundo plano (PID ${existingPid}).`);
    await showStatus();
    return;
  }

  const existingHealth = await fetchLocalHealth();
  if (existingHealth) {
    console.log(`[PictaBot] Ya hay una instancia activa escuchando en el puerto ${port}.`);
    console.log('[PictaBot] Usa "npm run restart:bg" para reiniciarla o "npm run stop:bg" para detenerla.');
    await showStatus();
    return;
  }

  const missing = getMissingEnvKeys();
  if (missing.length > 0) {
    console.error('[PictaBot] Faltan credenciales obligatorias en .env:', missing.join(', '));
    console.error('[PictaBot] Ejecuta primero "npm start" o "npm run setup" para completar el asistente interactivo en consola.');
    process.exit(1);
  }

  rotateLogIfLarge();
  const outFd = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [path.join(rootDir, 'index.js')], {
    cwd: rootDir,
    detached: true,
    stdio: ['ignore', outFd, outFd],
    env: {
      ...process.env,
      PICTA_NON_INTERACTIVE: '1',
    },
  });
  fs.closeSync(outFd);

  if (!child.pid) {
    console.error('[PictaBot] No se pudo iniciar el proceso en segundo plano.');
    process.exit(1);
  }

  fs.writeFileSync(pidFile, `${child.pid}\n`, { encoding: 'utf8', mode: 0o600 });
  child.unref();

  await new Promise((r) => setTimeout(r, 2000));
  if (!isPidAlive(child.pid)) {
    try {
      fs.rmSync(pidFile, { force: true });
    } catch {
    }
    console.error('[PictaBot] El proceso se detuvo al iniciar. Revisa los logs: npm run logs:bg');
    process.exit(1);
  }

  console.log(`[PictaBot] Iniciado en segundo plano (PID ${child.pid}).`);
  console.log(`[PictaBot] Log: ${path.relative(rootDir, logFile)}`);
  const hookUrl = getCodespacesWebhookUrl();
  if (hookUrl) {
    console.log(`[PictaBot] Webhook HTTPS: ${hookUrl}`);
    console.log('[PictaBot] Recuerda: el puerto 3000 en Codespaces debe tener visibilidad "Public".');
  }
  await new Promise((r) => setTimeout(r, 1200));
  await showStatus();
}

async function stopBackground() {
  const pid = readRunningPid();
  const orphanPids = findWorkspaceBotPids();
  const targets = Array.from(new Set([...(pid ? [pid] : []), ...orphanPids]));

  if (targets.length === 0) {
    console.log('[PictaBot] No hay ningún proceso activo en segundo plano.');
    return;
  }

  console.log(`[PictaBot] Deteniendo proceso(s) (${targets.join(', ')})...`);
  for (const t of targets) {
    try {
      process.kill(-t, 'SIGTERM');
    } catch {
      try {
        process.kill(t, 'SIGTERM');
      } catch {
      }
    }
  }

  const deadline = Date.now() + 6500;
  while (Date.now() < deadline && targets.some((t) => isPidAlive(t))) {
    await new Promise((r) => setTimeout(r, 250));
  }

  for (const t of targets) {
    if (isPidAlive(t)) {
      try {
        process.kill(-t, 'SIGKILL');
      } catch {
        try {
          process.kill(t, 'SIGKILL');
        } catch {
        }
      }
    }
  }

  try {
    fs.rmSync(pidFile, { force: true });
  } catch {
  }
  console.log('[PictaBot] Detenido correctamente.');
}

async function showStatus() {
  const pid = readRunningPid();
  const health = await fetchLocalHealth();
  if (!pid && !health) {
    console.log('[PictaBot] Estado: DETENIDO');
    return;
  }
  console.log(`[PictaBot] Estado: ACTIVO${pid ? ` (PID ${pid})` : ''}`);
  if (health) {
    console.log(`  - Bot: @${health.botUsername || 'conectando...'} | Modo: ${health.mode || 'desconocido'}`);
    console.log(`  - Webhook activo: ${health.webhookActive ? 'SI' : 'NO'} | Polling activo: ${health.pollingActive ? 'SI' : 'NO'}`);
    console.log(`  - MTProto: ${health.mtprotoConnected ? 'Conectado' : 'Inicializando'} | Cola: ${health.queueActive ?? 0} | RAM: ${health.memoryRssMb ?? 0} MB`);
  }
  const hookUrl = getCodespacesWebhookUrl();
  if (hookUrl) {
    console.log(`  - URL Webhook esperada: ${hookUrl}`);
  }
}

function showLogs() {
  if (!fs.existsSync(logFile)) {
    console.log('[PictaBot] Aún no existe archivo de logs.');
    return;
  }
  const follow = process.argv.includes('-f') || process.argv.includes('--follow');
  if (follow) {
    const tail = spawn('tail', ['-n', '80', '-f', logFile], { stdio: 'inherit' });
    tail.on('exit', (code) => process.exit(code ?? 0));
    return;
  }
  const content = fs.readFileSync(logFile, 'utf8');
  const lines = content.split(/\r?\n/);
  console.log(lines.slice(-80).join('\n'));
}

if (cmd === 'start') {
  await startBackground();
} else if (cmd === 'stop') {
  await stopBackground();
} else if (cmd === 'restart') {
  await stopBackground();
  await startBackground();
} else if (cmd === 'logs') {
  showLogs();
} else {
  await showStatus();
}
