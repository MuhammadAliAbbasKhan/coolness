/**
 * Instagram-style Music Helper:
 * - Decodes uploaded/local songs into visual waveform bars
 * - Generates 3 crisp built-in vibe tracks as real WAV blobs (works offline & in laptop terminal)
 */

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Decode an audio ArrayBuffer into `barCount` normalized peak bars (0.12 .. 1.0)
 * plus exact track duration in seconds.
 */
export async function extractWaveform(arrayBuffer, barCount = 56) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = audioBuf.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channel.length / barCount));
    const bars = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(channel.length, start + blockSize);
      const stride = Math.max(1, Math.floor((end - start) / 180));
      let peak = 0;
      for (let j = start; j < end; j += stride) {
        const v = Math.abs(channel[j]);
        if (v > peak) peak = v;
      }
      bars.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }

    const duration = audioBuf.duration || 30;
    await ctx.close();
    return {
      duration,
      bars: bars.map((v) => Math.max(0.14, Math.min(1, v / maxPeak))),
    };
  } catch {
    // Graceful fallback waveform if browser codec can't decode a rare format
    const bars = Array.from({ length: barCount }, (_, i) =>
      0.25 + 0.65 * Math.abs(Math.sin(i * 0.42) * Math.cos(i * 0.17))
    );
    return { duration: 30, bars };
  }
}

function encodeMonoWav(samples, sampleRate = 22050) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/**
 * Synthesize clean 24-second built-in instrumental vibe tracks so users can try
 * the Instagram-style favorite song trimmer + laptop terminal playback instantly.
 */
export function generatePresetTrack(preset) {
  const sr = 22050;
  const durationSec = 24;
  const total = sr * durationSec;
  const samples = new Float32Array(total);

  const presets = {
    lofi: {
      title: 'Midnight Lo-Fi',
      artist: 'Coolness Vibes',
      chords: [
        [220.0, 261.63, 329.63, 392.0],  // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 349.23], // G7
        [164.81, 196.0, 246.94, 293.66], // Em7
      ],
      bpm: 80,
    },
    synth: {
      title: 'Night Drive Synth',
      artist: 'Coolness Vibes',
      chords: [
        [146.83, 220.0, 293.66, 349.23], // Dm
        [116.54, 174.61, 233.08, 293.66], // Bb
        [130.81, 196.0, 261.63, 329.63], // C
        [110.0, 164.81, 220.0, 277.18],  // A
      ],
      bpm: 100,
    },
    piano: {
      title: 'Soft Rain Piano',
      artist: 'Coolness Vibes',
      chords: [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0],  // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0],  // G
      ],
      bpm: 72,
    },
  };

  const cfg = presets[preset] || presets.lofi;
  const beatDur = 60 / cfg.bpm;
  const barDur = beatDur * 4;

  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const barIdx = Math.floor(t / barDur) % cfg.chords.length;
    const barT = t % barDur;
    const beatT = t % beatDur;
    const chord = cfg.chords[barIdx];

    // Warm chord pad with smooth envelope
    const padEnv = Math.min(1, barT / 0.18) * Math.exp(-barT * 0.42);
    let sig = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      const wave = preset === 'synth'
        ? (Math.sin(2 * Math.PI * freq * t) * 0.7 + Math.sin(4 * Math.PI * freq * t) * 0.25)
        : Math.sin(2 * Math.PI * freq * t);
      sig += wave * 0.16 * padEnv;
    }

    // Gentle arpeggio melody note every half-beat
    const stepDur = beatDur / 2;
    const stepIdx = Math.floor(barT / stepDur);
    const stepT = barT % stepDur;
    const melFreq = chord[stepIdx % chord.length] * 2;
    const melEnv = Math.exp(-stepT * (preset === 'piano' ? 6.5 : 8.5));
    sig += Math.sin(2 * Math.PI * melFreq * t) * 0.14 * melEnv;

    // Subtle soft kick on beats 1 & 3 for lofi/synth
    if (preset !== 'piano') {
      const beatNum = Math.floor(barT / beatDur);
      if (beatNum === 0 || beatNum === 2) {
        const kickEnv = Math.exp(-beatT * 22);
        const kickFreq = 48 + 90 * Math.exp(-beatT * 32);
        sig += Math.sin(2 * Math.PI * kickFreq * beatT) * 0.28 * kickEnv;
      }
    }

    // Fade in/out edges cleanly
    const fade = Math.min(1, t / 0.4) * Math.min(1, (durationSec - t) / 0.6);
    samples[i] = sig * fade * 0.85;
  }

  return {
    blob: encodeMonoWav(samples, sr),
    title: cfg.title,
    artist: cfg.artist,
    filename: `${preset}-vibe.wav`,
  };
}
