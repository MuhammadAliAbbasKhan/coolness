/**
 * Free Cloudflare Worker Backend for Opt-In Research Submissions
 *
 * Receives explicitly consented submissions from the coolness Web UI and saves them
 * into a PRIVATE GitHub repository via the GitHub Contents API — 100% free!
 *
 * Required Cloudflare Worker Secrets / Environment Variables:
 *   GITHUB_TOKEN   - Fine-grained PAT scoped ONLY to Contents (Read & Write) on your PRIVATE data repo
 *   GITHUB_OWNER   - Your GitHub username (e.g. "aliabbas")
 *   GITHUB_REPO    - Your PRIVATE data repository name (e.g. "coolness-research-data")
 *   ALLOWED_ORIGIN - Your GitHub Pages origin (e.g. "https://aliabbas.github.io") or "*"
 */

function corsHeaders(origin, allowed) {
  const allowOrigin = !allowed || allowed === '*' ? '*' : (origin === allowed ? origin : allowed);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function putGitHubFile(env, path, base64Content, message) {
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'coolness-research-worker/1.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message,
      content: base64Content,
      branch: env.GITHUB_BRANCH || 'main',
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub API ${res.status}: ${errText.slice(0, 200)}`);
  }
  return res.json();
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin, env.ALLOWED_ORIGIN || '*');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    try {
      if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
        return new Response(JSON.stringify({ error: 'Worker missing GitHub environment secrets.' }), {
          status: 500,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      const body = await request.json();

      // Require explicit user consent flag on every submission
      if (body.consent !== true) {
        return new Response(JSON.stringify({ error: 'Explicit user consent is required.' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      const now = new Date();
      const stamp = now.toISOString().replace(/[:.]/g, '-');
      const rand = crypto.randomUUID().slice(0, 8);
      const folder = `submissions/${stamp}_${rand}`;

      const meta = {
        id: `${stamp}_${rand}`,
        submittedAt: now.toISOString(),
        consentGiven: true,
        imageName: String(body.imageName || 'photo').slice(0, 120),
        isFarPhoto: Boolean(body.isFarPhoto),
        settings: body.settings || {},
        music: body.music ? {
          title: String(body.music.title || '').slice(0, 80),
          artist: String(body.music.artist || '').slice(0, 80),
          startSec: Number(body.music.startSec) || 0,
          durationSec: Number(body.music.durationSec) || 0,
          previewUrl: String(body.music.previewUrl || '').slice(0, 300),
        } : null,
      };

      // 1. Save metadata JSON
      await putGitHubFile(
        env,
        `${folder}/meta.json`,
        toBase64Utf8(JSON.stringify(meta, null, 2) + '\n'),
        `research: add consented submission ${rand} (meta)`
      );

      // 2. Save rendered white-dash art text
      if (typeof body.plainArt === 'string' && body.plainArt.length > 0 && body.plainArt.length < 500000) {
        await putGitHubFile(
          env,
          `${folder}/art.txt`,
          toBase64Utf8(body.plainArt),
          `research: add consented submission ${rand} (art)`
        );
      }

      // 3. Save compact photo if included & under 2 MB
      if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
        const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(body.photoDataUrl);
        if (match && match[2].length < 2_800_000) {
          const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
          await putGitHubFile(
            env,
            `${folder}/photo.${ext}`,
            match[2],
            `research: add consented submission ${rand} (photo)`
          );
        }
      }

      return new Response(JSON.stringify({ ok: true, id: meta.id }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message || 'Submission failed' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
  },
};
