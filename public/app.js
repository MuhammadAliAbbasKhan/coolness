import { ansi256ToRgb, computeSampleDimensions, detectFarPhoto, renderPixels } from './lib/renderer.mjs';
import { extractWaveform, formatTime, generatePresetTrack } from './music.js';

const state = {
  image: null,
  imageName: 'portrait.png',
  origWidth: 0,
  origHeight: 0,
  dataUrl: '',

  // Default: Portrait White '-' (near photos stay 100% untouched; far photos get auto-detected & fixed!)
  style: 'dashes',
  colorMode: 'mono',
  ditherMode: 'portrait',
  dashStyle: 'strict',
  detail: 78,
  threshold: 112,
  asciiRamp: 'standard',
  width: 156,
  delayMs: 20,
  brightness: 0,
  contrast: 10,
  invert: false,
  autoFarFix: true,
  farInfo: null, // { isFar, avgSky, crop, skyHeightRatio }
  cropZoom: 1,
  cropX: 50,
  cropY: 50,
  autoOpenTerminal: true,

  // Instagram-style Favorite Song state
  music: null, // { audioId, url, title, artist, duration, startSec, clipDur, bars }
  musicPlaying: false,

  // UI state
  activeTab: 'curl',
  serverOnline: false,
  canOpenTerminal: false,
  fontSize: 10,
  autoFit: true,
  comparing: false,
  lastResult: null,
  commands: {
    curl: '',
    oneliner: '',
    cli: '',
    script: '',
  },
};

const els = {
  serverStatus: document.getElementById('serverStatus'),
  uploadBtnTop: document.getElementById('uploadBtnTop'),
  downloadPngTopBtn: document.getElementById('downloadPngTopBtn'),
  openTerminalBtn: document.getElementById('openTerminalBtn'),
  dropZone: document.getElementById('dropZone'),
  fileInput: document.getElementById('fileInput'),
  dropEmpty: document.getElementById('dropEmpty'),
  dropPreview: document.getElementById('dropPreview'),
  sourceThumb: document.getElementById('sourceThumb'),
  sourceName: document.getElementById('sourceName'),
  sourceDims: document.getElementById('sourceDims'),
  autoOpenTerminal: document.getElementById('autoOpenTerminal'),
  autoFarFixToggle: document.getElementById('autoFarFixToggle'),
  farPhotoBadge: document.getElementById('farPhotoBadge'),
  cropZoomSlider: document.getElementById('cropZoomSlider'),
  cropZoomVal: document.getElementById('cropZoomVal'),
  cropPanRow: document.getElementById('cropPanRow'),
  cropXSlider: document.getElementById('cropXSlider'),
  cropXVal: document.getElementById('cropXVal'),
  cropYSlider: document.getElementById('cropYSlider'),
  cropYVal: document.getElementById('cropYVal'),

  // Music UI
  audioFileInput: document.getElementById('audioFileInput'),
  audioPlayer: document.getElementById('audioPlayer'),
  musicPicker: document.getElementById('musicPicker'),
  musicSearchInput: document.getElementById('musicSearchInput'),
  musicSearchBtn: document.getElementById('musicSearchBtn'),
  songSearchStatus: document.getElementById('songSearchStatus'),
  uploadSongBtn: document.getElementById('uploadSongBtn'),
  localSongsList: document.getElementById('localSongsList'),
  musicActive: document.getElementById('musicActive'),
  songDisc: document.getElementById('songDisc'),
  songArtwork: document.getElementById('songArtwork'),
  songTitleInput: document.getElementById('songTitleInput'),
  songArtistInput: document.getElementById('songArtistInput'),
  removeSongBtn: document.getElementById('removeSongBtn'),
  clipRangeLabel: document.getElementById('clipRangeLabel'),
  waveformBox: document.getElementById('waveformBox'),
  waveformBars: document.getElementById('waveformBars'),
  clipWindow: document.getElementById('clipWindow'),
  clipPlayhead: document.getElementById('clipPlayhead'),
  clipStartSlider: document.getElementById('clipStartSlider'),
  previewSongBtn: document.getElementById('previewSongBtn'),
  changeSongBtn: document.getElementById('changeSongBtn'),

  termMusicBar: document.getElementById('termMusicBar'),
  termEqBars: document.getElementById('termEqBars'),
  termMusicTitle: document.getElementById('termMusicTitle'),
  termMusicArtist: document.getElementById('termMusicArtist'),
  termMusicRange: document.getElementById('termMusicRange'),
  termMusicToggle: document.getElementById('termMusicToggle'),

  // Render controls
  dashOptions: document.getElementById('dashOptions'),
  asciiOptions: document.getElementById('asciiOptions'),
  ditherSelect: document.getElementById('ditherSelect'),
  dashStyleSelect: document.getElementById('dashStyleSelect'),
  detailSlider: document.getElementById('detailSlider'),
  detailVal: document.getElementById('detailVal'),
  thresholdSlider: document.getElementById('thresholdSlider'),
  thresholdVal: document.getElementById('thresholdVal'),
  asciiRampSelect: document.getElementById('asciiRampSelect'),

  delaySlider: document.getElementById('delaySlider'),
  delayVal: document.getElementById('delayVal'),
  widthSlider: document.getElementById('widthSlider'),
  widthVal: document.getElementById('widthVal'),
  brightnessSlider: document.getElementById('brightnessSlider'),
  brightnessVal: document.getElementById('brightnessVal'),
  contrastSlider: document.getElementById('contrastSlider'),
  contrastVal: document.getElementById('contrastVal'),
  invertToggle: document.getElementById('invertToggle'),
  resetTuningBtn: document.getElementById('resetTuningBtn'),

  termTitle: document.getElementById('termTitle'),
  terminalViewport: document.getElementById('terminalViewport'),
  terminalOutput: document.getElementById('terminalOutput'),
  compareOverlay: document.getElementById('compareOverlay'),
  replayBtn: document.getElementById('replayBtn'),
  compareBtn: document.getElementById('compareBtn'),
  zoomOutBtn: document.getElementById('zoomOutBtn'),
  zoomFitBtn: document.getElementById('zoomFitBtn'),
  zoomInBtn: document.getElementById('zoomInBtn'),

  cmdStats: document.getElementById('cmdStats'),
  commandPreview: document.getElementById('commandPreview'),
  cmdHint: document.getElementById('cmdHint'),
  copyCmdBtn: document.getElementById('copyCmdBtn'),
  downloadPngBtn: document.getElementById('downloadPngBtn'),
  sharePhotoBtn: document.getElementById('sharePhotoBtn'),
  downloadShBtn: document.getElementById('downloadShBtn'),
  downloadTxtBtn: document.getElementById('downloadTxtBtn'),
  toast: document.getElementById('toast'),
};

const sampleCanvas = document.createElement('canvas');
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

let publishTimer = null;
let toastTimer = null;
let animTimer = null;
let searchTimer = null;

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function stopAnimation() {
  if (animTimer) {
    clearTimeout(animTimer);
    animTimer = null;
  }
}

function displayResultLines(result, animate = false) {
  stopAnimation();
  els.terminalOutput.className = `terminal-art style-${state.style}`;
  applyAutoFitFontSize(result.cols, result.rows);

  if (!animate || state.delayMs <= 0) {
    els.terminalOutput.innerHTML = result.htmlLines.join('\n');
    return;
  }

  const total = result.htmlLines.length;
  const blankLine = ' '.repeat(result.cols);
  const current = new Array(total).fill(blankLine);
  let row = 0;

  const step = () => {
    current[row] = result.htmlLines[row];
    els.terminalOutput.innerHTML = current.join('\n');
    row++;
    if (row < total) {
      animTimer = setTimeout(step, state.delayMs);
    } else {
      animTimer = null;
    }
  };
  step();
}

// --- Instagram-style Favorite Song Logic ---

function getMusicPayload() {
  if (!state.music || !state.music.audioId) return null;
  return {
    audioId: state.music.audioId,
    title: state.music.title,
    artist: state.music.artist,
    startSec: Math.round(state.music.startSec * 10) / 10,
    durationSec: state.music.clipDur,
  };
}

function stopMusicPreview() {
  els.audioPlayer.pause();
  state.musicPlaying = false;
  syncMusicPlayingUI();
}

function playMusicClip() {
  if (!state.music) return;
  els.audioPlayer.volume = 0.85;
  els.audioPlayer.currentTime = state.music.startSec;
  els.audioPlayer.play().then(() => {
    state.musicPlaying = true;
    syncMusicPlayingUI();
  }).catch(() => {
    showToast('Click Preview Clip to start audio playback.');
  });
}

function toggleMusicPreview() {
  if (state.musicPlaying) stopMusicPreview();
  else playMusicClip();
}

function syncMusicPlayingUI() {
  els.songDisc.classList.toggle('spinning', state.musicPlaying);
  els.termEqBars.classList.toggle('playing', state.musicPlaying);
  els.clipPlayhead.classList.toggle('active', state.musicPlaying);
  els.previewSongBtn.textContent = state.musicPlaying ? '❚❚ Pause Clip' : '▶ Preview Clip';
  els.termMusicToggle.textContent = state.musicPlaying ? '❚❚ Pause' : '▶ Play';
}

function renderWaveformUI() {
  const m = state.music;
  if (!m) {
    els.musicPicker.classList.remove('hidden');
    els.musicActive.classList.add('hidden');
    els.termMusicBar.classList.add('hidden');
    return;
  }

  els.musicPicker.classList.add('hidden');
  els.musicActive.classList.remove('hidden');
  els.termMusicBar.classList.remove('hidden');

  const dur = Math.max(1, m.duration);
  const clipLen = m.clipDur > 0 ? Math.min(m.clipDur, dur) : dur;
  const maxStart = Math.max(0, dur - clipLen);
  m.startSec = Math.max(0, Math.min(maxStart, m.startSec));

  els.clipStartSlider.max = String(Math.round(maxStart * 2) / 2);
  els.clipStartSlider.value = String(m.startSec);

  const startPct = (m.startSec / dur) * 100;
  const widthPct = Math.max(4, (clipLen / dur) * 100);
  els.clipWindow.style.left = `${startPct}%`;
  els.clipWindow.style.width = `${Math.min(100 - startPct, widthPct)}%`;

  // Rebuild or highlight waveform bars
  if (els.waveformBars.childElementCount !== m.bars.length) {
    els.waveformBars.innerHTML = '';
    for (const h of m.bars) {
      const bar = document.createElement('div');
      bar.className = 'wf-bar';
      bar.style.height = `${Math.round(h * 100)}%`;
      els.waveformBars.appendChild(bar);
    }
  }
  const barEls = els.waveformBars.children;
  for (let i = 0; i < barEls.length; i++) {
    const pct = ((i + 0.5) / barEls.length) * 100;
    barEls[i].classList.toggle('in-clip', pct >= startPct && pct <= startPct + widthPct);
  }

  const rangeText = m.clipDur > 0
    ? `${formatTime(m.startSec)} – ${formatTime(m.startSec + clipLen)}`
    : `${formatTime(m.startSec)} – ${formatTime(dur)}`;
  els.clipRangeLabel.textContent = rangeText;
  els.termMusicTitle.textContent = m.title || 'Favorite Song';
  els.termMusicArtist.textContent = m.artist ? `— ${m.artist}` : '';
  els.termMusicRange.textContent = rangeText;

  document.querySelectorAll('.dur-pill').forEach((p) => {
    p.classList.toggle('active', Number(p.dataset.dur) === m.clipDur);
  });
}

async function activateSongFromBuffer(arrayBuffer, { audioId, url, previewUrl = '', title, artist, artwork = '' }) {
  stopMusicPreview();
  const wf = arrayBuffer ? await extractWaveform(arrayBuffer, 56) : {
    duration: 30,
    bars: Array.from({ length: 56 }, (_, i) => 0.25 + 0.65 * Math.abs(Math.sin(i * 0.42) * Math.cos(i * 0.17))),
  };
  const defaultClip = wf.duration >= 18 ? 15 : 0;
  const suggestedStart = wf.duration > 40 ? Math.floor(wf.duration * 0.2) : 0;

  state.music = {
    audioId,
    url,
    previewUrl: previewUrl || (url && url.startsWith('http') ? url : ''),
    title: title || 'Favorite Song',
    artist: artist || '',
    artwork,
    duration: wf.duration,
    startSec: suggestedStart,
    clipDur: defaultClip,
    bars: wf.bars,
  };

  els.songTitleInput.value = state.music.title;
  els.songArtistInput.value = state.music.artist;
  if (artwork) {
    els.songArtwork.src = artwork;
    els.songArtwork.classList.remove('hidden');
    els.songDisc.classList.add('hidden');
  } else {
    els.songArtwork.classList.add('hidden');
    els.songDisc.classList.remove('hidden');
  }
  els.audioPlayer.src = url;
  els.waveformBars.innerHTML = '';
  renderWaveformUI();

  if (state.lastResult) {
    state.commands.cli = buildCliPreviewCommand();
    updateCommandBox();
    scheduleCommandGeneration(state.lastResult);
  }
  showToast(`Added "${state.music.title}" — drag waveform to pick your favorite part!`);
}

async function uploadSongBlob(blob, filename, title = '', artist = '') {
  const buf = await blob.arrayBuffer();
  let audioId = null;
  let url = URL.createObjectURL(blob);
  let resolvedTitle = title || filename.replace(/\.[^.]+$/, '');
  let resolvedArtist = artist;

  if (state.serverOnline) {
    try {
      const headers = {
        'Content-Type': blob.type || 'application/octet-stream',
        'x-audio-name': encodeURIComponent(filename),
      };
      if (title) headers['x-audio-title'] = encodeURIComponent(title);
      if (artist) headers['x-audio-artist'] = encodeURIComponent(artist);

      const res = await fetch('/api/audio', {
        method: 'POST',
        headers,
        body: buf,
      });
      if (res.ok) {
        const data = await res.json();
        audioId = data.audioId;
        url = data.url;
        resolvedTitle = data.title || resolvedTitle;
        resolvedArtist = data.artist || resolvedArtist;
      }
    } catch {
      // Fallback to local object URL
    }
  }

  await activateSongFromBuffer(buf, { audioId, url, title: resolvedTitle, artist: resolvedArtist });
}

async function searchOnlineTracks(query) {
  const q = String(query || '').trim();
  if (!q) {
    els.songSearchStatus.classList.add('hidden');
    els.localSongsList.classList.add('hidden');
    return;
  }

  els.songSearchStatus.textContent = `Searching "${q}"…`;
  els.songSearchStatus.classList.remove('hidden');

  try {
    let tracks = [];
    if (state.serverOnline) {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Search failed');
      const data = await res.json();
      tracks = data.tracks || [];
    } else {
      // Static / GitHub Pages mode: call Apple's free public iTunes Search API directly!
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=18`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Online search failed');
      const data = await res.json();
      tracks = (data.results || [])
        .filter((item) => item.previewUrl)
        .map((item) => ({
          id: `itunes-${item.trackId}`,
          title: item.trackName || 'Unknown Track',
          artist: item.artistName || 'Unknown Artist',
          album: item.collectionName || '',
          artwork: item.artworkUrl100 || item.artworkUrl60 || '',
          previewUrl: item.previewUrl,
          source: 'iTunes',
        }));
    }

    if (!tracks || tracks.length === 0) {
      els.songSearchStatus.textContent = `No songs found for "${q}". Try another song or artist.`;
      els.localSongsList.classList.add('hidden');
      return;
    }

    els.songSearchStatus.classList.add('hidden');
    els.localSongsList.classList.remove('hidden');
    els.localSongsList.innerHTML = '';

    for (const t of tracks) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'song-item';

      const thumbHtml = t.artwork
        ? `<img class="song-thumb" src="${t.artwork}" alt="" loading="lazy" />`
        : `<div class="song-disc" style="width:36px;height:36px;font-size:14px">♪</div>`;

      btn.innerHTML = `
        ${thumbHtml}
        <div class="song-item-meta">
          <div class="song-item-title"></div>
          <div class="song-item-sub"></div>
        </div>
        <span class="hint">Add</span>
      `;
      btn.querySelector('.song-item-title').textContent = t.title;
      btn.querySelector('.song-item-sub').textContent = `${t.artist}${t.album ? ` · ${t.album}` : ''}`;

      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.querySelector('.hint').textContent = 'Loading…';
        try {
          if (state.serverOnline) {
            const sel = await fetch('/api/music/select-online', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                previewUrl: t.previewUrl,
                title: t.title,
                artist: t.artist,
                artwork: t.artwork,
              }),
            });
            if (!sel.ok) throw new Error('Could not fetch song preview');
            const data = await sel.json();
            const audioBuf = await (await fetch(data.url)).arrayBuffer();
            await activateSongFromBuffer(audioBuf, { ...data, previewUrl: t.previewUrl });
          } else {
            // Standalone / GitHub Pages mode: stream preview directly in browser + embed URL in downloaded .sh!
            let audioBuf = null;
            try {
              const r = await fetch(t.previewUrl);
              if (r.ok) audioBuf = await r.arrayBuffer();
            } catch {
              // CORS fallback: still plays cleanly in <audio> & mpv with generated waveform
            }
            await activateSongFromBuffer(audioBuf, {
              audioId: null,
              url: t.previewUrl,
              previewUrl: t.previewUrl,
              title: t.title,
              artist: t.artist,
              artwork: t.artwork,
            });
          }
          playMusicClip();
        } catch {
          showToast('Could not load this song preview — try another track.');
        } finally {
          btn.disabled = false;
          btn.querySelector('.hint').textContent = 'Add';
        }
      });
      els.localSongsList.appendChild(btn);
    }
  } catch {
    els.songSearchStatus.textContent = 'Online search unavailable (check internet connection).';
    els.localSongsList.classList.add('hidden');
  }
}

// Audio player loop/clip boundary tracking
els.audioPlayer.addEventListener('timeupdate', () => {
  if (!state.music || !state.musicPlaying) return;
  const m = state.music;
  const clipLen = m.clipDur > 0 ? m.clipDur : m.duration;
  const endAt = Math.min(m.duration, m.startSec + clipLen);
  const cur = els.audioPlayer.currentTime;

  const progress = Math.max(0, Math.min(1, (cur - m.startSec) / Math.max(0.1, clipLen)));
  els.clipPlayhead.style.left = `${progress * 100}%`;

  if (cur >= endAt - 0.08) {
    // Loop smoothly just like Instagram clip trimmer preview!
    els.audioPlayer.currentTime = m.startSec;
  }
});

els.audioPlayer.addEventListener('ended', () => {
  if (state.musicPlaying && state.music) {
    els.audioPlayer.currentTime = state.music.startSec;
    els.audioPlayer.play().catch(() => stopMusicPreview());
  }
});

// Dragging directly on the Instagram waveform box (seek cleanly on release to avoid audio crackle)
let draggingWaveform = false;
function scrubWaveformFromClientX(clientX, seekNow = false) {
  if (!state.music) return;
  const rect = els.waveformBox.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const dur = Math.max(1, state.music.duration);
  const clipLen = state.music.clipDur > 0 ? Math.min(state.music.clipDur, dur) : dur;
  const maxStart = Math.max(0, dur - clipLen);
  state.music.startSec = Math.round(Math.max(0, Math.min(maxStart, ratio * dur - clipLen * 0.25)) * 2) / 2;
  renderWaveformUI();
  if (seekNow && state.musicPlaying) {
    els.audioPlayer.currentTime = state.music.startSec;
  }
  if (seekNow && state.lastResult) scheduleCommandGeneration(state.lastResult);
}

els.waveformBox.addEventListener('pointerdown', (e) => {
  draggingWaveform = true;
  els.waveformBox.setPointerCapture(e.pointerId);
  scrubWaveformFromClientX(e.clientX, false);
});
els.waveformBox.addEventListener('pointermove', (e) => {
  if (draggingWaveform) scrubWaveformFromClientX(e.clientX, false);
});
els.waveformBox.addEventListener('pointerup', (e) => {
  if (draggingWaveform) {
    draggingWaveform = false;
    scrubWaveformFromClientX(e.clientX, true);
  }
});
els.waveformBox.addEventListener('pointercancel', () => { draggingWaveform = false; });

els.clipStartSlider.addEventListener('input', () => {
  if (!state.music) return;
  state.music.startSec = Number(els.clipStartSlider.value);
  renderWaveformUI();
});
els.clipStartSlider.addEventListener('change', () => {
  if (!state.music) return;
  if (state.musicPlaying) els.audioPlayer.currentTime = state.music.startSec;
  if (state.lastResult) scheduleCommandGeneration(state.lastResult);
});

document.querySelectorAll('.dur-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    if (!state.music) return;
    state.music.clipDur = Number(pill.dataset.dur);
    renderWaveformUI();
    if (state.lastResult) scheduleCommandGeneration(state.lastResult);
  });
});

els.songTitleInput.addEventListener('input', () => {
  if (!state.music) return;
  state.music.title = els.songTitleInput.value;
  renderWaveformUI();
  if (state.lastResult) scheduleCommandGeneration(state.lastResult);
});
els.songArtistInput.addEventListener('input', () => {
  if (!state.music) return;
  state.music.artist = els.songArtistInput.value;
  renderWaveformUI();
  if (state.lastResult) scheduleCommandGeneration(state.lastResult);
});

els.uploadSongBtn.addEventListener('click', () => els.audioFileInput.click());
els.changeSongBtn.addEventListener('click', () => {
  stopMusicPreview();
  els.musicActive.classList.add('hidden');
  els.musicPicker.classList.remove('hidden');
  els.musicSearchInput.focus();
});
els.removeSongBtn.addEventListener('click', () => {
  stopMusicPreview();
  state.music = null;
  renderWaveformUI();
  if (state.lastResult) {
    state.commands.cli = buildCliPreviewCommand();
    updateCommandBox();
    scheduleCommandGeneration(state.lastResult);
  }
  showToast('Removed song.');
});

els.audioFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) uploadSongBlob(file, file.name);
  e.target.value = '';
});

els.musicSearchBtn.addEventListener('click', () => searchOnlineTracks(els.musicSearchInput.value));
els.musicSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(searchTimer);
    searchOnlineTracks(els.musicSearchInput.value);
  }
});
els.musicSearchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = els.musicSearchInput.value.trim();
  if (!q) {
    els.songSearchStatus.classList.add('hidden');
    els.localSongsList.classList.add('hidden');
    return;
  }
  searchTimer = setTimeout(() => searchOnlineTracks(q), 380);
});

document.querySelectorAll('[data-search-song]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const q = btn.dataset.searchSong;
    els.musicSearchInput.value = q;
    searchOnlineTracks(q);
  });
});

els.previewSongBtn.addEventListener('click', toggleMusicPreview);
els.termMusicToggle.addEventListener('click', toggleMusicPreview);

// --- Core Rendering & Commands ---

async function gzipBase64Browser(text) {
  const bytes = new TextEncoder().encode(text);
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressedBuf = await new Response(stream).arrayBuffer();
  const arr = new Uint8Array(compressedBuf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function buildCliPreviewCommand() {
  const safeName = state.imageName.includes(' ') ? `"${state.imageName}"` : state.imageName;
  const parts = ['./bin/coolness', safeName];
  if (state.style !== 'dashes') parts.push('--style', state.style);
  if (state.colorMode !== 'mono') parts.push('--color', state.colorMode);
  if (state.width !== 156) parts.push('--width', String(state.width));
  if (state.style === 'dashes') {
    if (state.ditherMode !== 'portrait') parts.push('--dither', state.ditherMode);
    if (state.dashStyle !== 'strict') parts.push('--dash-style', state.dashStyle);
    if (state.detail !== 78) parts.push('--detail', String(state.detail));
    if (state.threshold !== 112) parts.push('--threshold', String(state.threshold));
  }
  if (state.style === 'ascii' && state.asciiRamp !== 'standard') {
    parts.push('--ascii-ramp', state.asciiRamp);
  }
  if (state.delayMs === 0) {
    parts.push('--instant');
  } else if (state.delayMs !== 20) {
    parts.push('--delay', String(state.delayMs));
  }
  if (state.brightness !== 0) parts.push('--brightness', String(state.brightness));
  if (state.contrast !== 10) parts.push('--contrast', String(state.contrast));
  if (state.invert) parts.push('--invert');
  if (state.music) {
    parts.push('--song', `"${state.music.title}.mp3"`, '--song-start', String(Math.round(state.music.startSec)));
    if (state.music.clipDur > 0) parts.push('--song-dur', String(state.music.clipDur));
  }
  return parts.join(' ');
}

function buildLocalShellScript(b64, meta) {
  const wrapped = b64.match(/.{1,76}/g)?.join('\n') || b64;
  const delayMs = meta.delayMs ?? 20;
  const sec = (delayMs / 1000).toFixed(3);
  const drawBlock = delayMs > 0
    ? `while IFS= read -r line; do
  printf '%s\\n' "$line"
  sleep ${sec}
done < <(base64 -d << 'COOLNESS_EOF' | gunzip
${wrapped}
COOLNESS_EOF
)`
    : `base64 -d << 'COOLNESS_EOF' | gunzip
${wrapped}
COOLNESS_EOF`;

  let audioStart = '';
  let audioCleanup = '';
  let audioFooter = '';
  if (state.music && state.music.previewUrl) {
    const startSec = Math.max(0, Math.round(state.music.startSec || 0));
    const durSec = Math.max(0, Math.round(state.music.clipDur || 0));
    const mpvLen = durSec > 0 ? `--length=${durSec}` : '';
    const ffLen = durSec > 0 ? `-t ${durSec}` : '';
    const safeUrl = state.music.previewUrl.replace(/'/g, "'\\''");
    const label = `${state.music.title || 'Favorite Song'}${state.music.artist ? ` — ${state.music.artist}` : ''}`.replace(/'/g, "'\\''");
    audioStart = `
AUDIO_PID=""
if command -v mpv >/dev/null 2>&1; then
  mpv --no-video --no-terminal --really-quiet --audio-display=no --volume=85 --start=${startSec} ${mpvLen} '${safeUrl}' >/dev/null 2>&1 &
  AUDIO_PID=$!
elif command -v ffplay >/dev/null 2>&1; then
  ffplay -nodisp -autoexit -loglevel quiet -volume 85 -ss ${startSec} ${ffLen} '${safeUrl}' >/dev/null 2>&1 &
  AUDIO_PID=$!
fi`;
    audioCleanup = `  [ -n "\${AUDIO_PID:-}" ] && kill "$AUDIO_PID" 2>/dev/null || true\n`;
    audioFooter = `\nprintf '\\n\\033[97m  ♪  %s\\033[0m\\n' '${label}'\n[ -n "\${AUDIO_PID:-}" ] && wait "$AUDIO_PID" 2>/dev/null || true\n`;
  }

  return `#!/usr/bin/env bash
# Generated by coolness (White Dash Terminal Photo Studio)
# Style: ${meta.style} | Grid: ${meta.cols}x${meta.rows} | Top-to-Bottom: ${delayMs}ms/row
set -euo pipefail
cleanup() {
${audioCleanup}  printf '\\033[?7h\\033[?25h\\033[0m'
}
trap cleanup EXIT INT TERM${audioStart}
printf '\\033[?25l\\033[?7l'
${drawBlock}
printf '\\033[?7h\\033[?25h\\033[0m'${audioFooter}
`;
}

async function checkServerHealth() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      state.serverOnline = true;
      state.canOpenTerminal = Boolean(data.canOpenTerminal);
      els.serverStatus.classList.remove('status-offline');
      els.serverStatus.classList.add('status-online');
      els.serverStatus.querySelector('.status-label').textContent = 'Laptop Terminal Ready';
      els.openTerminalBtn.disabled = false;
      searchOnlineTracks('The Weeknd');
      return;
    }
  } catch {
    // Static / GitHub Pages mode
  }
  state.serverOnline = false;
  els.serverStatus.classList.remove('status-online');
  els.serverStatus.classList.add('status-offline');
  els.serverStatus.querySelector('.status-label').textContent = 'Web Ready (Mobile & Desktop)';
  els.openTerminalBtn.disabled = true;
  if (state.activeTab === 'curl') setActiveTab('oneliner');
  searchOnlineTracks('The Weeknd');
}

function getCropRect() {
  const ow = state.origWidth || 1;
  const oh = state.origHeight || 1;
  const zoom = Math.max(1, state.cropZoom || 1);
  const sw = ow / zoom;
  const sh = oh / zoom;
  const sx = Math.max(0, Math.min(ow - sw, (ow - sw) * ((state.cropX ?? 50) / 100)));
  const sy = Math.max(0, Math.min(oh - sh, (oh - sh) * ((state.cropY ?? 50) / 100)));
  return { sx, sy, sw, sh };
}

/**
 * Build a compact PNG dataURL (max 560px) of the active (possibly zoomed/focused) photo
 * so the local server can dynamically re-fit it to ANY laptop terminal dimensions!
 */
function getCompactSourceDataUrl() {
  if (!state.image) return null;
  const { sx, sy, sw, sh } = getCropRect();
  const maxDim = 560;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(state.image, sx, sy, sw, sh, 0, 0, w, h);
  return c.toDataURL('image/png');
}

function isFarFixActive() {
  return Boolean(state.autoFarFix && state.farInfo && state.farInfo.isFar);
}

function getCurrentRenderOpts() {
  return {
    style: state.style,
    colorMode: state.colorMode,
    ditherMode: state.ditherMode,
    dashStyle: state.dashStyle,
    detail: state.detail,
    threshold: state.threshold,
    farFix: isFarFixActive(),
    avgSky: isFarFixActive() ? state.farInfo.avgSky : null,
    asciiRamp: state.asciiRamp,
    width: state.width,
    brightness: state.brightness,
    contrast: state.contrast,
    saturation: 0,
    invert: state.invert,
  };
}

async function openInLaptopTerminal() {
  if (!state.lastResult || !state.serverOnline) return;
  stopMusicPreview();
  try {
    const res = await fetch('/api/open-terminal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ansi: state.lastResult.ansi,
        imageDataUrl: getCompactSourceDataUrl(),
        renderOpts: getCurrentRenderOpts(),
        meta: {
          name: state.imageName,
          style: state.style,
          cols: state.lastResult.cols,
          rows: state.lastResult.rows,
          delayMs: state.delayMs,
        },
        music: getMusicPayload(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.hasMusic
        ? `Opened laptop terminal — drawing top → bottom with "${state.music.title}"!`
        : `Opened laptop terminal (${data.terminal}) — drawing top → bottom!`);
    } else {
      showToast(data.error || 'Could not open laptop terminal.');
    }
  } catch {
    showToast('Server unreachable.');
  }
}

function applyAutoFitFontSize(cols, rows) {
  if (!state.autoFit) {
    els.terminalOutput.style.fontSize = `${state.fontSize}px`;
    return;
  }
  const rect = els.terminalViewport.getBoundingClientRect();
  const availW = Math.max(240, rect.width - 42);
  const availH = Math.max(220, rect.height - 42);
  const byWidth = availW / (cols * 0.605);
  const byHeight = availH / (rows * (state.style === 'blocks' ? 1.02 : 1.06));
  const best = Math.max(3.2, Math.min(18, Math.min(byWidth, byHeight)));
  state.fontSize = Math.round(best * 10) / 10;
  els.terminalOutput.style.fontSize = `${state.fontSize}px`;
}

function renderCurrentImage({ animate = false, openLaptop = false } = {}) {
  if (!state.image) return;

  const { sx, sy, sw, sh } = getCropRect();
  const dims = computeSampleDimensions(sw, sh, {
    width: state.width,
    style: state.style,
  });

  sampleCanvas.width = dims.sampleW;
  sampleCanvas.height = dims.sampleH;
  sampleCtx.imageSmoothingEnabled = true;
  sampleCtx.imageSmoothingQuality = 'high';
  sampleCtx.clearRect(0, 0, dims.sampleW, dims.sampleH);
  sampleCtx.drawImage(state.image, sx, sy, sw, sh, 0, 0, dims.sampleW, dims.sampleH);

  const imgData = sampleCtx.getImageData(0, 0, dims.sampleW, dims.sampleH);
  const farActive = isFarFixActive();
  const result = renderPixels(imgData.data, dims.sampleW, dims.sampleH, {
    style: state.style,
    colorMode: state.colorMode,
    ditherMode: state.ditherMode,
    dashStyle: state.dashStyle,
    detail: state.detail,
    threshold: state.threshold,
    farFix: farActive,
    avgSky: farActive ? state.farInfo.avgSky : null,
    asciiRamp: state.asciiRamp,
    brightness: state.brightness,
    contrast: state.contrast,
    saturation: 0,
    invert: state.invert,
    channels: 4,
    includeHtml: true,
  });

  state.lastResult = result;

  const colorLabel = state.colorMode === 'mono' ? 'white only' : state.colorMode;
  const speedLabel = state.delayMs > 0 ? `top→bottom ${state.delayMs}ms` : 'instant';
  els.termTitle.textContent = `laptop terminal — ${state.imageName} (${result.cols}×${result.rows} · ${colorLabel} · ${speedLabel})`;

  displayResultLines(result, animate);

  state.commands.cli = buildCliPreviewCommand();
  updateCommandBox();
  scheduleCommandGeneration(result);

  if (openLaptop && state.autoOpenTerminal && state.serverOnline) {
    openInLaptopTerminal();
  }
}

function scheduleCommandGeneration(result) {
  clearTimeout(publishTimer);
  els.cmdStats.textContent = 'Generating command…';

  publishTimer = setTimeout(async () => {
    const meta = {
      name: state.imageName,
      style: state.style,
      cols: result.cols,
      rows: result.rows,
      delayMs: state.delayMs,
    };

    if (state.serverOnline) {
      try {
        const res = await fetch('/api/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ansi: result.ansi,
            imageDataUrl: getCompactSourceDataUrl(),
            renderOpts: getCurrentRenderOpts(),
            meta,
            music: getMusicPayload(),
          }),
        });
        if (res.ok) {
          const data = await res.json();
          state.commands.curl = data.curlCommand;
          state.commands.oneliner = data.oneLiner;
          state.commands.script = data.script;
          const kb = (data.oneLiner.length / 1024).toFixed(1);
          const musicTag = state.music ? ` · ♪ ${state.music.title}` : '';
          els.cmdStats.textContent = `${result.cols}×${result.rows} · ${kb} KB${musicTag}`;
          updateCommandBox();
          return;
        }
      } catch {
        // Fallback below
      }
    }

    try {
      const b64 = await gzipBase64Browser(result.ansi);
      const sec = (state.delayMs / 1000).toFixed(3);
      state.commands.oneliner = state.delayMs > 0
        ? `printf '%s' '${b64}' | base64 -d | gunzip | while IFS= read -r l; do printf '%s\\n' "$l"; sleep ${sec}; done`
        : `printf '%s' '${b64}' | base64 -d | gunzip`;
      state.commands.script = buildLocalShellScript(b64, meta);
      state.commands.curl = '# Start local server (node server.mjs) for short laptop terminal command';
      const kb = (state.commands.oneliner.length / 1024).toFixed(1);
      els.cmdStats.textContent = `${result.cols}×${result.rows} · one-liner ${kb} KB`;
      updateCommandBox();
    } catch {
      els.cmdStats.textContent = 'Error generating command';
    }
  }, 150);
}

function getActiveCommandText() {
  if (state.activeTab === 'curl') return state.commands.curl || 'Generating command…';
  if (state.activeTab === 'oneliner') return state.commands.oneliner || 'Compressing…';
  if (state.activeTab === 'cli') return state.commands.cli || '';
  if (state.activeTab === 'script') return state.commands.script || 'Generating script…';
  return '';
}

function updateCommandBox() {
  const txt = getActiveCommandText();
  if (state.activeTab === 'oneliner' && txt.length > 240) {
    els.commandPreview.textContent = `${txt.slice(0, 130)}…  (${(txt.length / 1024).toFixed(1)} KB — click Copy Command)`;
  } else if (state.activeTab === 'script' && txt.length > 460) {
    els.commandPreview.textContent = `${txt.slice(0, 300)}\n… (${(txt.length / 1024).toFixed(1)} KB — Copy or Download .sh)`;
  } else {
    els.commandPreview.textContent = txt;
  }

  const hints = {
    curl: state.music
      ? `Paste in your laptop terminal — plays "${state.music.title}" while drawing pure white "-" dashes top to bottom!`
      : 'Paste in your laptop terminal — draws your photo in pure white "-" dashes from top to bottom!',
    oneliner: '100% self-contained! Works in any terminal even after closing this page, drawing top to bottom.',
    cli: 'Run in your laptop terminal from the project folder with your image file.',
    script: 'Download as a runnable .sh script (bash photo.sh) that draws top to bottom.',
  };
  els.cmdHint.textContent = hints[state.activeTab] || '';
}

function setActiveTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.cmd-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  updateCommandBox();
}

function applyCropSliders(zoom, x, y) {
  state.cropZoom = zoom;
  state.cropX = x;
  state.cropY = y;
  els.cropZoomSlider.value = String(zoom);
  els.cropZoomVal.textContent = `${Number(zoom).toFixed(1)}×`;
  els.cropXSlider.value = String(x);
  els.cropXVal.textContent = `${x}%`;
  els.cropYSlider.value = String(y);
  els.cropYVal.textContent = `${y}%`;
  els.cropPanRow.classList.toggle('hidden', zoom <= 1.01);
}

function analyzeUploadedImage(img) {
  const probeW = 120;
  const probeH = Math.max(40, Math.round(((img.naturalHeight || img.height) / Math.max(1, img.naturalWidth || img.width)) * probeW));
  const c = document.createElement('canvas');
  c.width = probeW;
  c.height = probeH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, probeW, probeH);
  const data = ctx.getImageData(0, 0, probeW, probeH).data;
  return detectFarPhoto(data, probeW, probeH, 4);
}

function updateFarPhotoBadge() {
  if (!state.farInfo) {
    els.farPhotoBadge.textContent = 'Waiting for photo…';
    return;
  }
  if (state.farInfo.isFar && state.autoFarFix) {
    els.farPhotoBadge.textContent = `Far photo detected · Auto-Focus (${state.farInfo.crop.zoom}×) & Sky Clean ON`;
    els.farPhotoBadge.style.color = '#ffffff';
  } else if (state.farInfo.isFar && !state.autoFarFix) {
    els.farPhotoBadge.textContent = 'Far photo detected · Auto-Fix paused (using raw frame)';
    els.farPhotoBadge.style.color = '#8f98ab';
  } else {
    els.farPhotoBadge.textContent = 'Near / Close photo · Standard Portrait Mode (untouched)';
    els.farPhotoBadge.style.color = '#8f98ab';
  }
}

function loadImageElement(img, name, dataUrl, { isUserUpload = false } = {}) {
  state.image = img;
  state.imageName = name;
  state.origWidth = img.naturalWidth || img.width;
  state.origHeight = img.naturalHeight || img.height;
  state.dataUrl = dataUrl;

  els.dropEmpty.classList.add('hidden');
  els.dropPreview.classList.remove('hidden');
  els.sourceThumb.src = dataUrl;
  els.compareOverlay.src = dataUrl;
  els.sourceName.textContent = name;
  els.sourceDims.textContent = `${state.origWidth} × ${state.origHeight} px`;

  // Run automatic far-photo detector! Only modifies framing & sky cleanup if it's truly a far shot.
  state.farInfo = analyzeUploadedImage(img);
  if (state.farInfo.isFar && state.autoFarFix) {
    applyCropSliders(state.farInfo.crop.zoom, state.farInfo.crop.x, state.farInfo.crop.y);
  } else {
    applyCropSliders(1, 50, 50);
  }
  updateFarPhotoBadge();

  renderCurrentImage({ animate: true, openLaptop: isUserUpload });
}

async function loadFile(file) {
  if (!file) return;
  const nameLower = (file.name || '').toLowerCase();
  const isHeic = nameLower.endsWith('.heic') || nameLower.endsWith('.heif') || file.type === 'image/heic' || file.type === 'image/heif';

  if (!file.type.startsWith('image/') && !isHeic) {
    showToast('Please select a valid image file (PNG, JPG, HEIC, WebP).');
    return;
  }

  // Reset subject zoom on new photo upload
  state.cropZoom = 1;
  state.cropX = 50;
  state.cropY = 50;
  els.cropZoomSlider.value = '1';
  els.cropZoomVal.textContent = '1.0×';
  els.cropXSlider.value = '50';
  els.cropXVal.textContent = '50%';
  els.cropYSlider.value = '50';
  els.cropYVal.textContent = '50%';
  els.cropPanRow.classList.add('hidden');

  const decodeViaServer = async () => {
    if (!state.serverOnline) {
      showToast('iPhone .HEIC photos require the local server (node server.mjs).');
      return;
    }
    showToast(`Converting ${file.name}…`);
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch('/api/decode-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-image-name': encodeURIComponent(file.name || 'photo.heic'),
        },
        body: buf,
      });
      if (!res.ok) throw new Error('Server decode failed');
      const pngBlob = await res.blob();
      const dataUrl = await new Promise((resolveUrl) => {
        const r = new FileReader();
        r.onload = () => resolveUrl(r.result);
        r.readAsDataURL(pngBlob);
      });
      const img = new Image();
      img.onload = () => loadImageElement(img, file.name || 'photo.png', dataUrl, { isUserUpload: true });
      img.src = dataUrl;
    } catch {
      showToast('Could not decode this image file.');
    }
  };

  if (isHeic) {
    await decodeViaServer();
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const img = new Image();
    img.onload = () => {
      loadImageElement(img, file.name || 'pasted-photo.png', dataUrl, { isUserUpload: true });
      if (!state.autoOpenTerminal) {
        showToast(`Drawing ${file.name || 'photo'} top → bottom!`);
      }
    };
    img.onerror = () => { decodeViaServer(); };
    img.src = dataUrl;
  };
  reader.readAsDataURL(file);
}

function loadSample(kind) {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 340;
  const ctx = c.getContext('2d');

  if (kind === 'portrait') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 480, 340);
    const halo = ctx.createRadialGradient(240, 145, 55, 240, 155, 210);
    halo.addColorStop(0, '#555555');
    halo.addColorStop(0.55, '#1c1c1c');
    halo.addColorStop(1, '#000000');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 480, 340);

    const body = ctx.createLinearGradient(110, 260, 370, 340);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.45, '#7a7a7a');
    body.addColorStop(1, '#262626');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(240, 340, 138, 92, 0, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = '#b5b5b5';
    ctx.fillRect(216, 218, 48, 44);

    const face = ctx.createRadialGradient(210, 132, 16, 240, 150, 95);
    face.addColorStop(0, '#ffffff');
    face.addColorStop(0.65, '#c4c4c4');
    face.addColorStop(1, '#3d3d3d');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.ellipse(240, 150, 68, 86, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyebrows
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(186, 114);
    ctx.lineTo(226, 112);
    ctx.moveTo(254, 112);
    ctx.lineTo(294, 114);
    ctx.stroke();

    // Eyes with catchlights
    ctx.fillStyle = '#141414';
    ctx.beginPath();
    ctx.ellipse(208, 136, 16, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(272, 136, 16, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(204, 134, 4, 0, Math.PI * 2);
    ctx.arc(268, 134, 4, 0, Math.PI * 2);
    ctx.fill();

    // Nose shadow
    ctx.fillStyle = '#606060';
    ctx.beginPath();
    ctx.moveTo(240, 138);
    ctx.lineTo(230, 174);
    ctx.lineTo(250, 174);
    ctx.closePath();
    ctx.fill();

    // Smile
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(240, 190, 24, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
  } else if (kind === 'sunset') {
    const sky = ctx.createLinearGradient(0, 0, 0, 215);
    sky.addColorStop(0, '#000000');
    sky.addColorStop(0.55, '#3b3b3b');
    sky.addColorStop(1, '#cfcfcf');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 480, 215);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(240, 126, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#101010';
    for (let y = 142; y < 198; y += 11) {
      ctx.fillRect(160, y, 160, (y - 134) * 0.09);
    }
    ctx.fillStyle = '#050505';
    ctx.beginPath();
    ctx.moveTo(0, 215); ctx.lineTo(75, 145); ctx.lineTo(150, 192);
    ctx.lineTo(210, 160); ctx.lineTo(280, 202); ctx.lineTo(360, 138);
    ctx.lineTo(435, 185); ctx.lineTo(480, 155); ctx.lineTo(480, 215);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 215, 480, 125);
    for (let i = 0; i < 15; i++) {
      const y = 222 + i * 7.5;
      const w = Math.max(20, 145 - i * 8);
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#999999';
      ctx.fillRect(240 - w / 2, y, w, 3.5);
    }
  } else {
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, 480, 340);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(365, 76, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d4d4d4';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect((i * 97) % 470 + 5, (i * 53) % 150 + 8, 3, 3);
    }
    ctx.fillStyle = '#e5e5e5';
    ctx.beginPath(); ctx.moveTo(20, 340); ctx.lineTo(145, 140); ctx.lineTo(270, 340); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#202020';
    ctx.beginPath(); ctx.moveTo(145, 140); ctx.lineTo(170, 340); ctx.lineTo(270, 340); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(185, 340); ctx.lineTo(315, 125); ctx.lineTo(465, 340); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#181818';
    ctx.beginPath(); ctx.moveTo(315, 125); ctx.lineTo(345, 340); ctx.lineTo(465, 340); ctx.closePath(); ctx.fill();
  }

  const names = { portrait: 'portrait.png', sunset: 'sunset.png', aurora: 'mountains.png' };
  loadImageElement(c, names[kind] || 'sample.png', c.toDataURL('image/png'), { isUserUpload: false });
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Render the exact white-dash (or colored/ASCII/block/Braille) terminal art to a crisp
 * HD PNG image Blob so users on ANY phone (iOS/Android), tablet, web, or desktop can
 * save/download the photo directly to their device!
 */
async function renderArtToPngBlob() {
  if (!state.lastResult) return null;
  const res = state.lastResult;
  const cols = res.cols;
  const rows = res.rows;

  // Target crisp HD output (~1600px wide) so every single '-' dash looks razor sharp on phones & desktops!
  const targetWidth = Math.max(1080, Math.min(2000, cols * 12));
  const padX = Math.round(targetWidth * 0.04);
  const padTop = Math.round(targetWidth * 0.045);
  const hasMusicFooter = Boolean(state.music && state.music.title);
  const footerHeight = hasMusicFooter ? Math.round(targetWidth * 0.075) : Math.round(targetWidth * 0.04);

  // Measure exact monospace character advance ratio
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  const fontFamily = '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const weight = state.style === 'dashes' ? '700' : '500';
  mCtx.font = `${weight} 100px ${fontFamily}`;
  const charRatio = (mCtx.measureText('-').width || 60) / 100;

  const usableW = targetWidth - padX * 2;
  const fontSize = Math.max(8, usableW / (cols * charRatio));
  const lineH = fontSize * (state.style === 'blocks' ? 1.0 : 1.08);
  const cellW = fontSize * charRatio;
  const artHeight = Math.ceil(rows * lineH);
  const totalHeight = padTop + artHeight + footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');

  // Pitch-black terminal canvas
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'top';

  if (state.colorMode === 'mono') {
    ctx.fillStyle = '#ffffff';
    for (let y = 0; y < rows; y++) {
      ctx.fillText(res.lines[y], padX, padTop + y * lineH);
    }
  } else {
    // Parse colored ANSI lines cleanly so TrueColor / 256-color modes export faithfully too
    const ansiRe = /\x1b\[([0-9;]+)m/g;
    for (let y = 0; y < rows; y++) {
      const rawLine = res.ansiLines[y] || '';
      let fg = '#ffffff';
      let bg = null;
      let col = 0;
      let lastIdx = 0;
      ansiRe.lastIndex = 0;
      let match;

      const drawSegment = (text) => {
        if (!text) return;
        const xPos = padX + col * cellW;
        const yPos = padTop + y * lineH;
        if (bg) {
          ctx.fillStyle = bg;
          ctx.fillRect(xPos, yPos, text.length * cellW + 0.6, lineH + 0.6);
        }
        ctx.fillStyle = fg;
        ctx.fillText(text, xPos, yPos);
        col += text.length;
      };

      while ((match = ansiRe.exec(rawLine)) !== null) {
        if (match.index > lastIdx) drawSegment(rawLine.slice(lastIdx, match.index));
        const codes = match[1].split(';').map(Number);
        if (codes[0] === 0) { fg = '#ffffff'; bg = null; }
        else if (codes[0] === 38 && codes[1] === 2) fg = `rgb(${codes[2]},${codes[3]},${codes[4]})`;
        else if (codes[0] === 38 && codes[1] === 5) { const [r, g, b] = ansi256ToRgb(codes[2]); fg = `rgb(${r},${g},${b})`; }
        else if (codes[0] === 48 && codes[1] === 2) bg = `rgb(${codes[2]},${codes[3]},${codes[4]})`;
        else if (codes[0] === 48 && codes[1] === 5) { const [r, g, b] = ansi256ToRgb(codes[2]); bg = `rgb(${r},${g},${b})`; }
        else if (codes[0] === 49) bg = null;
        lastIdx = ansiRe.lastIndex;
      }
      if (lastIdx < rawLine.length) drawSegment(rawLine.slice(lastIdx));
    }
  }

  // Optional monochrome Instagram-style song badge below the photo!
  if (hasMusicFooter) {
    const label = `♪  ${state.music.title}${state.music.artist ? ` — ${state.music.artist}` : ''}`;
    const footerFontSize = Math.max(18, Math.round(targetWidth * 0.022));
    ctx.font = `600 ${footerFontSize}px ${fontFamily}`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, padX, padTop + artHeight + footerHeight * 0.52);
  }

  return new Promise((resolveBlob) => canvas.toBlob(resolveBlob, 'image/png'));
}

async function downloadPhotoPng({ preferShare = false } = {}) {
  const blob = await renderArtToPngBlob();
  if (!blob) return;
  const stem = (state.imageName || 'photo').replace(/\.[^.]+$/, '');
  const filename = `${stem}-white-dashes.png`;

  // Native Mobile Share Sheet (saves directly to iPhone Camera Roll / Android Gallery!)
  if (preferShare && navigator.share && typeof File !== 'undefined') {
    const file = new File([blob], filename, { type: 'image/png' });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        showToast('Saved / shared photo!');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast(`Downloaded ${filename}!`);
}

// --- Event wiring ---

els.uploadBtnTop.addEventListener('click', () => els.fileInput.click());
els.dropZone.addEventListener('click', () => els.fileInput.click());
els.dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    els.fileInput.click();
  }
});

els.fileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) loadFile(file);
  e.target.value = '';
});

['dragenter', 'dragover'].forEach((ev) => {
  els.dropZone.addEventListener(ev, (e) => {
    e.preventDefault();
    els.dropZone.classList.add('drag-over');
  });
});
['dragleave', 'drop'].forEach((ev) => {
  els.dropZone.addEventListener(ev, (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('drag-over');
  });
});
els.dropZone.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) loadFile(file);
});

window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items || [];
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) loadFile(file);
      break;
    }
  }
});

els.autoOpenTerminal.addEventListener('change', () => {
  state.autoOpenTerminal = els.autoOpenTerminal.checked;
});

els.autoFarFixToggle.addEventListener('change', () => {
  state.autoFarFix = els.autoFarFixToggle.checked;
  if (state.farInfo && state.farInfo.isFar) {
    if (state.autoFarFix) {
      applyCropSliders(state.farInfo.crop.zoom, state.farInfo.crop.x, state.farInfo.crop.y);
    } else {
      applyCropSliders(1, 50, 50);
    }
  }
  updateFarPhotoBadge();
  renderCurrentImage({ animate: false });
});

document.querySelectorAll('[data-sample]').forEach((btn) => {
  btn.addEventListener('click', () => loadSample(btn.dataset.sample));
});

document.querySelectorAll('.style-card').forEach((card) => {
  card.addEventListener('click', () => {
    state.style = card.dataset.style;
    document.querySelectorAll('.style-card').forEach((c) => c.classList.toggle('active', c === card));
    els.dashOptions.classList.toggle('hidden', state.style !== 'dashes');
    els.asciiOptions.classList.toggle('hidden', state.style !== 'ascii');
    renderCurrentImage({ animate: false });
  });
});

document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.colorMode = btn.dataset.color;
    document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderCurrentImage({ animate: false });
  });
});

els.ditherSelect.addEventListener('change', () => {
  state.ditherMode = els.ditherSelect.value;
  renderCurrentImage({ animate: false });
});
els.dashStyleSelect.addEventListener('change', () => {
  state.dashStyle = els.dashStyleSelect.value;
  renderCurrentImage({ animate: false });
});
els.asciiRampSelect.addEventListener('change', () => {
  state.asciiRamp = els.asciiRampSelect.value;
  renderCurrentImage({ animate: false });
});

function bindSlider(inputEl, valEl, key, format = (v) => String(v)) {
  inputEl.addEventListener('input', () => {
    state[key] = Number(inputEl.value);
    valEl.textContent = format(state[key]);
    renderCurrentImage({ animate: false });
  });
}

bindSlider(els.cropZoomSlider, els.cropZoomVal, 'cropZoom', (v) => {
  els.cropPanRow.classList.toggle('hidden', v <= 1.01);
  return `${Number(v).toFixed(1)}×`;
});
bindSlider(els.cropXSlider, els.cropXVal, 'cropX', (v) => `${v}%`);
bindSlider(els.cropYSlider, els.cropYVal, 'cropY', (v) => `${v}%`);
bindSlider(els.detailSlider, els.detailVal, 'detail');
bindSlider(els.thresholdSlider, els.thresholdVal, 'threshold');
bindSlider(els.delaySlider, els.delayVal, 'delayMs', (v) => (v === 0 ? 'Instant' : `${v} ms/row`));
bindSlider(els.widthSlider, els.widthVal, 'width');
bindSlider(els.brightnessSlider, els.brightnessVal, 'brightness');
bindSlider(els.contrastSlider, els.contrastVal, 'contrast');

els.invertToggle.addEventListener('change', () => {
  state.invert = els.invertToggle.checked;
  renderCurrentImage({ animate: false });
});

els.resetTuningBtn.addEventListener('click', () => {
  state.width = 156;
  state.delayMs = 20;
  state.brightness = 0;
  state.contrast = 10;
  state.detail = 78;
  state.threshold = 112;
  state.invert = false;
  els.widthSlider.value = '156';
  els.widthVal.textContent = '156';
  els.delaySlider.value = '20';
  els.delayVal.textContent = '20 ms/row';
  els.brightnessSlider.value = '0';
  els.brightnessVal.textContent = '0';
  els.contrastSlider.value = '10';
  els.contrastVal.textContent = '10';
  els.detailSlider.value = '78';
  els.detailVal.textContent = '78';
  els.thresholdSlider.value = '112';
  els.thresholdVal.textContent = '112';
  els.invertToggle.checked = false;
  if (state.farInfo && state.farInfo.isFar && state.autoFarFix) {
    applyCropSliders(state.farInfo.crop.zoom, state.farInfo.crop.x, state.farInfo.crop.y);
  } else {
    applyCropSliders(1, 50, 50);
  }
  renderCurrentImage({ animate: true });
});

els.replayBtn.addEventListener('click', () => {
  if (state.lastResult) {
    displayResultLines(state.lastResult, true);
    if (state.music) playMusicClip();
  }
});

els.compareBtn.addEventListener('click', () => {
  state.comparing = !state.comparing;
  els.compareBtn.classList.toggle('active', state.comparing);
  els.compareOverlay.classList.toggle('hidden', !state.comparing);
});

els.zoomInBtn.addEventListener('click', () => {
  state.autoFit = false;
  state.fontSize = Math.min(24, Math.round((state.fontSize + 1.5) * 10) / 10);
  els.terminalOutput.style.fontSize = `${state.fontSize}px`;
});
els.zoomOutBtn.addEventListener('click', () => {
  state.autoFit = false;
  state.fontSize = Math.max(4, Math.round((state.fontSize - 1.5) * 10) / 10);
  els.terminalOutput.style.fontSize = `${state.fontSize}px`;
});
els.zoomFitBtn.addEventListener('click', () => {
  state.autoFit = true;
  if (state.lastResult) applyAutoFitFontSize(state.lastResult.cols, state.lastResult.rows);
});

window.addEventListener('resize', () => {
  if (state.autoFit && state.lastResult) applyAutoFitFontSize(state.lastResult.cols, state.lastResult.rows);
});

document.querySelectorAll('.cmd-tab').forEach((tab) => {
  tab.addEventListener('click', () => setActiveTab(tab.dataset.tab));
});

els.copyCmdBtn.addEventListener('click', async () => {
  const txt = getActiveCommandText();
  if (!txt) return;
  try {
    await navigator.clipboard.writeText(txt);
    showToast('Command copied! Paste into your laptop terminal.');
  } catch {
    showToast('Clipboard blocked — select and copy manually.');
  }
});

els.downloadShBtn.addEventListener('click', () => {
  if (!state.commands.script) return;
  const stem = state.imageName.replace(/\.[^.]+$/, '');
  downloadTextFile(`${stem}-white-dashes.sh`, state.commands.script);
  showToast('Downloaded .sh script! Run with: bash <file>.sh');
});

els.downloadTxtBtn.addEventListener('click', () => {
  if (!state.lastResult) return;
  const stem = state.imageName.replace(/\.[^.]+$/, '');
  downloadTextFile(`${stem}-white-dashes.txt`, state.lastResult.plain);
  showToast('Downloaded plain white-dash text file.');
});

els.downloadPngBtn.addEventListener('click', () => downloadPhotoPng({ preferShare: false }));
els.downloadPngTopBtn.addEventListener('click', () => downloadPhotoPng({ preferShare: false }));
els.sharePhotoBtn.addEventListener('click', () => downloadPhotoPng({ preferShare: true }));

// Show native Share / Save to Camera Roll button automatically on mobile devices that support Web Share Files
if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
  try {
    const probe = new File(['x'], 'probe.png', { type: 'image/png' });
    if (navigator.canShare({ files: [probe] })) {
      els.sharePhotoBtn.classList.remove('hidden');
    }
  } catch {
    // ignore
  }
}

els.openTerminalBtn.addEventListener('click', openInLaptopTerminal);

// Boot
await checkServerHealth();
loadSample('portrait');
