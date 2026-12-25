# coolness — White Dash Terminal Photo Studio

Turn any photo into stark pure-white `-` terminal art that draws from **top to bottom** in your terminal — complete with an **Instagram-style favorite song picker** (free online song search + waveform clip trimmer) and **automatic far-photo detection**.

## Features
- **Pure White `-` Terminal Art**: Feature-preserving portrait rendering with zero color or gray photo fill, plus optional Clean Line Art, Classic ASCII, 2× Pixel Blocks, and Braille modes.
- **Top-to-Bottom Terminal Animation**: Draws line-by-line from top to bottom in the browser preview, in your laptop terminal, and in exported shell scripts (`.sh`).
- **Auto Far-Photo Fix**: Automatically detects wide/far outdoor shots (trimming empty sky and focusing on the subject) while leaving near/close-up portraits untouched.
- **Instagram-Style Free Online Song Picker**: Search millions of songs online (free, no API key via iTunes/Deezer), drag the waveform to pick your favorite 15s/30s clip, and play it in sync with your terminal render (`mpv` / `ffplay`).
- **Zero Dependencies**: Pure Node.js + HTML/CSS/ESM JavaScript. Works both locally (`node server.mjs`) and statically on GitHub Pages!

## Run Locally (Full Laptop Terminal + HEIC Support)

```bash
git clone https://github.com/<your-username>/coolness.git
cd coolness
node server.mjs
```

Open **http://127.0.0.1:4321**, drop any photo (PNG, JPG, WebP, or iPhone `.HEIC`), search your favorite song, and click **▶ Draw in Laptop Terminal** or **Download `.sh`**.

### CLI Usage
```bash
# Draw photo with pure white '-' dashes top-to-bottom
./bin/coolness photo.jpg

# Attach a favorite song clip and export a runnable script
./bin/coolness photo.jpg --song song.mp3 --song-start 30 --song-dur 15 -o my-photo.sh
./my-photo.sh

# Generate a self-contained pasteable one-liner command
./bin/coolness photo.jpg --cmd
```

## Deploy Free on GitHub Pages
This repo includes `.github/workflows/pages.yml`. Once pushed to GitHub:
1. Go to **Settings → Pages → Build and deployment → Source → GitHub Actions**.
2. Your live site deploys automatically to `https://<your-username>.github.io/coolness/`.
3. Anyone can upload their photo, pick their favorite song online, and download their runnable `.sh` script or `.txt` art directly from the site.
