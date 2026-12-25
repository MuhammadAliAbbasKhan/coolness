import { createServer } from 'node:http';
import { readFile, writeFile, chmod, readdir, stat, mkdir } from 'node:fs/promises';
import { basename, extname, normalize, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { decodeImageToRgb } from './lib/decode.mjs';
import { renderPixels } from './lib/renderer.mjs';
import { buildOneLiner, buildShellScript } from './lib/commands.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = resolve(__dirname, 'public');
const LIB_DIR = resolve(__dirname, 'lib');

const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
  '.mp4': 'video/mp4',
};

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.opus', '.webm']);
const ALLOWED_LOCAL_MUSIC_DIRS = [
  resolve(homedir(), 'Music'),
  resolve(homedir(), 'Downloads'),
];

const MAX_STORED_ARTS = 50;
const MAX_STORED_AUDIOS = 40;
const artStore = new Map();
const audioStore = new Map();
const onlinePreviewCache = new Map(); // previewUrl -> audioId

function saveArt(entry) {
  const id = randomBytes(4).toString('hex');
  if (artStore.size >= MAX_STORED_ARTS) {
    const oldestKey = artStore.keys().next().value;
    artStore.delete(oldestKey);
  }
  artStore.set(id, { ...entry, createdAt: Date.now() });
  return id;
}

function saveAudioEntry(entry) {
  const id = randomBytes(4).toString('hex');
  if (audioStore.size >= MAX_STORED_AUDIOS) {
    const oldestKey = audioStore.keys().next().value;
    audioStore.delete(oldestKey);
  }
  audioStore.set(id, { ...entry, createdAt: Date.now() });
  return id;
}

function hasBinary(name) {
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function parseSongMetaFromFilename(filename) {
  const stem = basename(filename, extname(filename)).replace(/_/g, ' ').trim();
  const dashSplit = stem.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    return { artist: dashSplit[0].trim(), title: dashSplit.slice(1).join(' - ').trim() };
  }
  return { title: stem || 'Favorite Song', artist: 'Local Track' };
}

function isAllowedPreviewUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    return (
      h.endsWith('.mzstatic.com') ||
      h.endsWith('.itunes.apple.com') ||
      h.endsWith('.dzcdn.net')
    );
  } catch {
    return false;
  }
}

/**
 * Free, zero-API-key online song search (Apple iTunes Search API + Deezer Public API fallback).
 * Returns millions of real songs with album art + 30-second audio previews (Instagram-style!).
 */
async function searchOnlineSongs(query) {
  const q = String(query || '').trim();
  if (!q) return [];

  // 1. Primary: Apple iTunes Search API (free, no key, huge global + Bollywood + Pop + Lo-Fi catalog)
  try {
    const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=18`;
    const r = await fetch(itunesUrl, {
      headers: { 'User-Agent': 'coolness-terminal-photo-studio/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (r.ok) {
      const data = await r.json();
      const tracks = (data.results || [])
        .filter((item) => item.previewUrl && isAllowedPreviewUrl(item.previewUrl))
        .map((item) => ({
          id: `itunes-${item.trackId}`,
          title: item.trackName || 'Unknown Track',
          artist: item.artistName || 'Unknown Artist',
          album: item.collectionName || '',
          artwork: item.artworkUrl100 || item.artworkUrl60 || '',
          previewUrl: item.previewUrl,
          source: 'iTunes',
        }));
      if (tracks.length > 0) return tracks;
    }
  } catch {
    // Fall through to Deezer
  }

  // 2. Fallback: Deezer Public Search API (free, no key, 30s MP3 previews)
  try {
    const dzUrl = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=18`;
    const r = await fetch(dzUrl, {
      headers: { 'User-Agent': 'coolness-terminal-photo-studio/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (r.ok) {
      const data = await r.json();
      return (data.data || [])
        .filter((item) => item.preview && isAllowedPreviewUrl(item.preview))
        .map((item) => ({
          id: `deezer-${item.id}`,
          title: item.title || 'Unknown Track',
          artist: item.artist?.name || 'Unknown Artist',
          album: item.album?.title || '',
          artwork: item.album?.cover_medium || item.album?.cover_small || '',
          previewUrl: item.preview,
          source: 'Deezer',
        }));
    }
  } catch {
    // Offline or unreachable
  }

  return [];
}

async function scanLocalMusic(query = '') {
  const results = [];
  const q = query.trim().toLowerCase();

  async function walk(dir, depth) {
    if (depth > 2 || results.length >= 60) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= 60) break;
      if (ent.name.startsWith('.')) continue;
      const full = resolve(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(full, depth + 1);
      } else if (ent.isFile()) {
        const ext = extname(ent.name).toLowerCase();
        if (!AUDIO_EXTS.has(ext)) continue;
        const parsed = parseSongMetaFromFilename(ent.name);
        if (q && !ent.name.toLowerCase().includes(q) && !parsed.title.toLowerCase().includes(q) && !parsed.artist.toLowerCase().includes(q)) {
          continue;
        }
        results.push({
          path: full,
          filename: ent.name,
          title: parsed.title,
          artist: parsed.artist,
          folder: basename(dir),
        });
      }
    }
  }

  for (const dir of ALLOWED_LOCAL_MUSIC_DIRS) {
    await walk(dir, 0);
  }
  return results;
}

/**
 * Save a compact source image from a browser dataURL so `/render/:id` can dynamically
 * re-fit the photo to ANY terminal size (on Hyprland tile open AND on live resize!).
 */
async function saveSourceImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buf = Buffer.from(match[2], 'base64');
  if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
  const filePath = resolve(tmpdir(), `coolness-src-${randomBytes(5).toString('hex')}.${ext}`);
  await writeFile(filePath, buf);
  return filePath;
}

function resolveMusicPayload(musicInput, origin) {
  if (!musicInput || !musicInput.audioId) return null;
  const entry = audioStore.get(musicInput.audioId);
  if (!entry) return null;
  return {
    title: musicInput.title || entry.title || 'Favorite Song',
    artist: musicInput.artist || entry.artist || '',
    startSec: Math.max(0, Number(musicInput.startSec) || 0),
    durationSec: Math.max(0, Number(musicInput.durationSec) || 0),
    audioSource: entry.filePath,
    audioUrl: `${origin}/audio/${musicInput.audioId}`,
  };
}

/**
 * Dynamically render a stored source photo to fit inside (maxCols x maxRows)
 * and horizontally center it in `termCols` — zero wrapping, zero aspect distortion!
 */
function renderFittedForTerminal(entry, maxCols, maxRows, termCols) {
  if (entry.srcPath) {
    const opts = {
      ...(entry.renderOpts || {}),
      // Fit strictly to terminal width so tall portrait photos NEVER get crushed to tiny rows!
      width: Math.min(entry.renderOpts?.width || 156, maxCols),
      maxCols,
      maxRows: maxRows > 0 ? maxRows : 0,
      channels: 3,
      includeHtml: false,
    };
    const { pixels, sampleW, sampleH } = decodeImageToRgb(entry.srcPath, opts);
    const rendered = renderPixels(pixels, sampleW, sampleH, opts);
    const padCount = termCols > rendered.cols ? Math.floor((termCols - rendered.cols) / 2) : 0;
    const pad = padCount > 0 ? ' '.repeat(padCount) : '';
    return rendered.ansiLines.map((l) => pad + l).join('\n') + '\n';
  }
  return entry.ansi;
}

async function launchLaptopTerminal(ansi, meta = {}) {
  const id = randomBytes(4).toString('hex');
  const scriptPath = resolve(tmpdir(), `coolness-draw-${id}.sh`);
  const script = buildShellScript(ansi, {
    ...meta,
    delayMs: meta.delayMs ?? 20,
    clearScreen: true,
    waitForKey: true,
  });

  await writeFile(scriptPath, script, 'utf8');
  await chmod(scriptPath, 0o755);

  const cols = Math.min(264, Math.max(80, (meta.cols || 156) + 4));
  const extraRows = meta.music ? 6 : 4;
  const rows = Math.min(140, Math.max(30, (meta.rows || 74) + extraRows));
  const title = `coolness — ${(meta.name || 'photo').replace(/[^a-zA-Z0-9._ -]/g, '')}`;

  // Use a clean crisp font size (size=6.5) so even half-screen Hyprland tiles have plenty of cols!
  // Plus the bash script dynamically queries tput cols/lines and refits live on resize (SIGWINCH)!
  const fontSize = cols > 170 ? 6 : 6.5;

  let cmd = null;
  let args = [];

  if (hasBinary('foot')) {
    cmd = 'foot';
    args = [
      '-T', title,
      '-f', `monospace:size=${fontSize}`,
      '-W', `${cols}x${rows}`,
      'bash', scriptPath,
    ];
  } else if (hasBinary('xdg-terminal-exec')) {
    cmd = 'xdg-terminal-exec';
    args = ['bash', scriptPath];
  } else if (hasBinary('ghostty')) {
    cmd = 'ghostty';
    args = ['-e', 'bash', scriptPath];
  } else if (hasBinary('alacritty')) {
    cmd = 'alacritty';
    args = ['-t', title, '-e', 'bash', scriptPath];
  } else if (hasBinary('kitty')) {
    cmd = 'kitty';
    args = ['--title', title, 'bash', scriptPath];
  } else if (hasBinary('xterm')) {
    cmd = 'xterm';
    args = ['-title', title, '-e', 'bash', scriptPath];
  }

  if (!cmd) {
    throw new Error('No supported terminal emulator found (foot, xdg-terminal-exec, ghostty, alacritty, kitty).');
  }

  const child = spawn(cmd, args, {
    detached: true,
    stdio: 'ignore',
    env: process.env,
  });
  child.unref();

  return { terminal: cmd, scriptPath };
}

function readRawBody(req, maxBytes = 40 * 1024 * 1024) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('File too large (max 40 MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 16 * 1024 * 1024) {
  const buf = await readRawBody(req, maxBytes);
  const text = buf.toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(res, rootDir, relPath) {
  const cleanRel = normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = resolve(rootDir, cleanRel);
  if (!fullPath.startsWith(rootDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const data = await readFile(fullPath);
    const ext = extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

const server = createServer(async (req, res) => {
  try {
    const origin = `http://${req.headers.host || `${HOST}:${PORT}`}`;
    const url = new URL(req.url || '/', origin);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        host: req.headers.host || `${HOST}:${PORT}`,
        storedCount: artStore.size,
        canOpenTerminal: Boolean(
          hasBinary('foot') || hasBinary('xdg-terminal-exec') || hasBinary('ghostty') || hasBinary('alacritty') || hasBinary('kitty')
        ),
        canPlayAudio: Boolean(hasBinary('ffplay') || hasBinary('mpv')),
      });
    }

    // FREE Online Song Search API (Apple iTunes + Deezer fallback — zero API key!)
    if (req.method === 'GET' && pathname === '/api/music/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return sendJson(res, 200, { tracks: [] });
      const tracks = await searchOnlineSongs(q);
      return sendJson(res, 200, { tracks });
    }

    // Download & cache selected online song preview so browser waveform + laptop terminal both play it seamlessly
    if (req.method === 'POST' && pathname === '/api/music/select-online') {
      const body = await readJsonBody(req);
      const previewUrl = String(body.previewUrl || '');
      if (!isAllowedPreviewUrl(previewUrl)) {
        return sendJson(res, 400, { error: 'Invalid or unsupported song preview URL' });
      }
      const title = String(body.title || 'Favorite Song').slice(0, 80);
      const artist = String(body.artist || '').slice(0, 60);
      const artwork = String(body.artwork || '');

      const cachedId = onlinePreviewCache.get(previewUrl);
      if (cachedId && audioStore.has(cachedId)) {
        const entry = audioStore.get(cachedId);
        return sendJson(res, 200, {
          audioId: cachedId,
          url: `/audio/${cachedId}`,
          title: entry.title,
          artist: entry.artist,
          artwork: entry.artwork || artwork,
        });
      }

      const audioRes = await fetch(previewUrl, {
        headers: { 'User-Agent': 'coolness-terminal-photo-studio/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!audioRes.ok) {
        return sendJson(res, 502, { error: 'Could not download song preview' });
      }
      const buf = Buffer.from(await audioRes.arrayBuffer());
      const contentType = (audioRes.headers.get('content-type') || '').toLowerCase();
      const ext = contentType.includes('mpeg') || previewUrl.includes('.mp3') ? '.mp3' : '.m4a';
      const filePath = resolve(tmpdir(), `coolness-online-${randomBytes(5).toString('hex')}${ext}`);
      await writeFile(filePath, buf);

      const audioId = saveAudioEntry({ filePath, ext, title, artist, artwork });
      onlinePreviewCache.set(previewUrl, audioId);

      return sendJson(res, 200, {
        audioId,
        url: `/audio/${audioId}`,
        title,
        artist,
        artwork,
      });
    }

    // Optional local laptop music scan
    if (req.method === 'GET' && pathname === '/api/music/local') {
      const q = url.searchParams.get('q') || '';
      const tracks = await scanLocalMusic(q);
      return sendJson(res, 200, { tracks });
    }

    if (req.method === 'POST' && pathname === '/api/music/select-local') {
      const body = await readJsonBody(req);
      const requested = resolve(String(body.path || ''));
      const allowed = ALLOWED_LOCAL_MUSIC_DIRS.some((dir) => requested.startsWith(dir + '/'));
      if (!allowed) return sendJson(res, 403, { error: 'Path must be inside ~/Music or ~/Downloads' });
      const st = await stat(requested);
      if (!st.isFile()) return sendJson(res, 404, { error: 'Audio file not found' });
      const ext = extname(requested).toLowerCase();
      if (!AUDIO_EXTS.has(ext)) return sendJson(res, 400, { error: 'Unsupported audio format' });

      const parsed = parseSongMetaFromFilename(requested);
      const audioId = saveAudioEntry({ filePath: requested, ext, title: parsed.title, artist: parsed.artist });
      return sendJson(res, 200, { audioId, url: `/audio/${audioId}`, title: parsed.title, artist: parsed.artist });
    }

    // Upload local audio file or built-in preset WAV
    if (req.method === 'POST' && pathname === '/api/audio') {
      const raw = await readRawBody(req, 40 * 1024 * 1024);
      if (!raw.length) return sendJson(res, 400, { error: 'Empty audio upload' });
      const rawName = decodeURIComponent(String(req.headers['x-audio-name'] || 'song.mp3'));
      let ext = extname(rawName).toLowerCase();
      if (!AUDIO_EXTS.has(ext) && ext !== '.mp4') ext = '.wav';

      const filePath = resolve(tmpdir(), `coolness-audio-${randomBytes(5).toString('hex')}${ext}`);
      await writeFile(filePath, raw);

      const parsed = parseSongMetaFromFilename(rawName);
      const title = req.headers['x-audio-title'] ? decodeURIComponent(String(req.headers['x-audio-title'])) : parsed.title;
      const artist = req.headers['x-audio-artist'] ? decodeURIComponent(String(req.headers['x-audio-artist'])) : parsed.artist;
      const audioId = saveAudioEntry({ filePath, ext, title, artist });
      return sendJson(res, 200, { audioId, url: `/audio/${audioId}`, title, artist });
    }

    // Serve cached audio with HTTP Range support
    if (req.method === 'GET' && pathname.startsWith('/audio/')) {
      const id = pathname.slice('/audio/'.length).replace(/[^a-f0-9]/gi, '');
      const entry = audioStore.get(id);
      if (!entry) {
        res.writeHead(404);
        res.end('Audio not found');
        return;
      }
      const data = await readFile(entry.filePath);
      const mime = MIME_TYPES[entry.ext] || 'audio/mpeg';
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(data.length - 1, Number(match[2])) : data.length - 1;
          res.writeHead(206, {
            'Content-Type': mime,
            'Content-Range': `bytes ${start}-${end}/${data.length}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
          });
          res.end(data.subarray(start, end + 1));
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
        'Content-Length': data.length,
      });
      res.end(data);
      return;
    }

    // Convert iPhone .HEIC / .HEIF / .RAW images to PNG via ImageMagick so any browser can display them
    if (req.method === 'POST' && pathname === '/api/decode-image') {
      const raw = await readRawBody(req, 35 * 1024 * 1024);
      if (!raw.length) return sendJson(res, 400, { error: 'Empty image upload' });
      const rawName = decodeURIComponent(String(req.headers['x-image-name'] || 'photo.heic'));
      const ext = extname(rawName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.heic';
      const inPath = resolve(tmpdir(), `coolness-in-${randomBytes(5).toString('hex')}${ext}`);
      const outPath = resolve(tmpdir(), `coolness-out-${randomBytes(5).toString('hex')}.png`);
      await writeFile(inPath, raw);
      try {
        execFileSync('magick', [`${inPath}[0]`, '-auto-orient', '-resize', '1400x1400>', outPath], { timeout: 15000 });
        const pngBuf = await readFile(outPath);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': pngBuf.length, 'Cache-Control': 'no-store' });
        res.end(pngBuf);
      } catch (err) {
        sendJson(res, 422, { error: `Could not decode image: ${err.message}` });
      }
      return;
    }

    // Opt-in local research submission storage (gitignored ./research-data/)
    if (req.method === 'POST' && pathname === '/api/research/submit') {
      const body = await readJsonBody(req);
      if (body.consent !== true) {
        return sendJson(res, 400, { error: 'Explicit user consent is required.' });
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const rand = randomBytes(4).toString('hex');
      const id = `${stamp}_${rand}`;
      const dir = resolve(__dirname, 'research-data', id);
      await mkdir(dir, { recursive: true });

      const meta = {
        id,
        submittedAt: new Date().toISOString(),
        consentGiven: true,
        imageName: String(body.imageName || 'photo').slice(0, 120),
        isFarPhoto: Boolean(body.isFarPhoto),
        settings: body.settings || {},
        music: body.music || null,
      };
      await writeFile(resolve(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

      if (typeof body.plainArt === 'string' && body.plainArt.length > 0) {
        await writeFile(resolve(dir, 'art.txt'), body.plainArt, 'utf8');
      }
      if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
        const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(body.photoDataUrl);
        if (match) {
          const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
          await writeFile(resolve(dir, `photo.${ext}`), Buffer.from(match[2], 'base64'));
        }
      }
      return sendJson(res, 200, { ok: true, id, savedTo: dir });
    }

    // Store art + compact source image (for resize-proof live terminal fitting!) + favorite song
    if (req.method === 'POST' && pathname === '/api/publish') {
      const body = await readJsonBody(req);
      if (typeof body.ansi !== 'string' || !body.ansi.length) {
        return sendJson(res, 400, { error: 'Missing ANSI art content' });
      }
      const meta = body.meta || {};
      const delayMs = Math.max(0, meta.delayMs ?? 20);
      const music = resolveMusicPayload(body.music, origin);
      const srcPath = await saveSourceImageDataUrl(body.imageDataUrl);
      const renderOpts = body.renderOpts || null;

      const id = saveArt({ ansi: body.ansi, srcPath, renderOpts, meta: { ...meta, delayMs, music } });
      const renderUrl = `${origin}/render/${id}`;
      const stored = artStore.get(id);
      stored.meta.renderUrl = renderUrl;

      const curlCommand = `curl -s ${origin}/run/${id} | bash`;
      const oneLiner = buildOneLiner(body.ansi, delayMs);
      const script = buildShellScript(body.ansi, stored.meta);

      return sendJson(res, 200, {
        id,
        url: `${origin}/art/${id}`,
        runUrl: `${origin}/run/${id}`,
        renderUrl,
        curlCommand,
        oneLiner,
        script,
      });
    }

    // Launch laptop terminal with resize-proof live fitting + favorite song playback!
    if (req.method === 'POST' && pathname === '/api/open-terminal') {
      const body = await readJsonBody(req);
      if (typeof body.ansi !== 'string' || !body.ansi.length) {
        return sendJson(res, 400, { error: 'Missing ANSI art content' });
      }
      const meta = body.meta || {};
      const delayMs = Math.max(0, meta.delayMs ?? 20);
      const music = resolveMusicPayload(body.music, origin);
      const srcPath = await saveSourceImageDataUrl(body.imageDataUrl);
      const renderOpts = body.renderOpts || null;

      const id = saveArt({ ansi: body.ansi, srcPath, renderOpts, meta: { ...meta, delayMs, music } });
      const renderUrl = `${origin}/render/${id}`;
      const fullMeta = { ...meta, delayMs, music, renderUrl };
      artStore.get(id).meta = fullMeta;

      const launched = await launchLaptopTerminal(body.ansi, fullMeta);
      return sendJson(res, 200, { ok: true, hasMusic: Boolean(music), ...launched });
    }

    // Dynamic resize-proof render endpoint queried by the laptop terminal on open & SIGWINCH resize!
    if (req.method === 'GET' && pathname.startsWith('/render/')) {
      const id = pathname.slice('/render/'.length).replace(/[^a-f0-9]/gi, '');
      const entry = artStore.get(id);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Art not found or expired.\n');
        return;
      }
      const maxCols = Math.max(20, Math.min(300, Number(url.searchParams.get('cols')) || 120));
      const rowsParam = Number(url.searchParams.get('rows'));
      const maxRows = rowsParam > 0 ? Math.max(8, Math.min(180, rowsParam)) : 0;
      const termCols = Math.max(maxCols, Number(url.searchParams.get('termCols')) || maxCols);

      const fitted = renderFittedForTerminal(entry, maxCols, maxRows, termCols);
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(fitted);
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/run/')) {
      const id = pathname.slice('/run/'.length).replace(/[^a-f0-9]/gi, '');
      const entry = artStore.get(id);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('echo "Art not found or expired."\n');
        return;
      }
      const script = buildShellScript(entry.ansi, { ...entry.meta, clearScreen: false, waitForKey: false });
      res.writeHead(200, {
        'Content-Type': 'text/x-shellscript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(script);
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/art/')) {
      const id = pathname.slice('/art/'.length).replace(/[^a-f0-9]/gi, '');
      const entry = artStore.get(id);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Art not found or expired.\n');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(entry.ansi);
      return;
    }

    if (req.method === 'GET' && pathname === '/lib/renderer.mjs') {
      return await serveStatic(res, LIB_DIR, 'renderer.mjs');
    }

    if (req.method === 'GET') {
      const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
      return await serveStatic(res, PUBLIC_DIR, rel);
    }

    res.writeHead(405);
    res.end('Method not allowed');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\x1b[1m\x1b[97m● coolness — White Dash Terminal Photo Studio + Free Online Songs\x1b[0m`);
  console.log(`  UI:   \x1b[4m${url}\x1b[0m`);
  console.log(`  Tip:  Search ANY song online (free, no key), drop a photo, and watch it draw resize-proof in your laptop terminal.\n`);
});
