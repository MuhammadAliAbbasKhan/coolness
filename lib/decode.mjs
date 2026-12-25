import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { computeSampleDimensions } from './renderer.mjs';

function hasBinary(name) {
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Get original image width & height using ImageMagick or ffprobe.
 */
export function getImageSize(imagePath) {
  if (!existsSync(imagePath)) {
    throw new Error(`Image file not found: ${imagePath}`);
  }

  if (hasBinary('magick')) {
    const out = execFileSync(
      'magick',
      ['identify', '-auto-orient', '-format', '%w %h\n', `${imagePath}[0]`],
      { encoding: 'utf8', maxBuffer: 1024 * 1024 }
    ).trim().split('\n')[0];
    const [w, h] = out.split(/\s+/).map(Number);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  if (hasBinary('ffprobe')) {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', imagePath],
      { encoding: 'utf8' }
    ).trim();
    const [w, h] = out.split('x').map(Number);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  throw new Error('Could not read image dimensions. Install ImageMagick (magick) or ffmpeg.');
}

/**
 * Decode and resize an image to an exact packed RGB buffer (3 bytes/pixel).
 */
export function decodeImageToRgb(imagePath, options = {}) {
  const { width: origW, height: origH } = getImageSize(imagePath);
  const dims = computeSampleDimensions(origW, origH, options);
  const { sampleW, sampleH } = dims;
  const expectedBytes = sampleW * sampleH * 3;

  if (hasBinary('magick')) {
    const buf = execFileSync(
      'magick',
      [
        `${imagePath}[0]`,
        '-auto-orient',
        '-background', '#0c0e14',
        '-alpha', 'remove',
        '-alpha', 'off',
        '-resize', `${sampleW}x${sampleH}!`,
        '-depth', '8',
        'rgb:-',
      ],
      { maxBuffer: Math.max(expectedBytes * 2, 16 * 1024 * 1024) }
    );
    if (buf.length >= expectedBytes) {
      return { pixels: buf, sampleW, sampleH, origW, origH, dims };
    }
  }

  if (hasBinary('ffmpeg')) {
    const buf = execFileSync(
      'ffmpeg',
      [
        '-v', 'error',
        '-i', imagePath,
        '-vf', `scale=${sampleW}:${sampleH}:flags=lanczos`,
        '-frames:v', '1',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgb24',
        '-',
      ],
      { maxBuffer: Math.max(expectedBytes * 2, 16 * 1024 * 1024) }
    );
    if (buf.length >= expectedBytes) {
      return { pixels: buf, sampleW, sampleH, origW, origH, dims };
    }
  }

  throw new Error('Failed to decode image. Ensure ImageMagick (magick) or ffmpeg is available.');
}
