# coolness — White Dash Terminal Photo Studio

Turn any photo into stark pure-white `-` terminal art that draws from **top to bottom** in your terminal — complete with an **Instagram-style favorite song picker** (free online song search + waveform clip trimmer) and **automatic far-photo detection**.

## Features
- **Pure White `-` Terminal Art**: Feature-preserving portrait rendering with zero color or gray photo fill, plus optional Clean Line Art, Classic ASCII, 2× Pixel Blocks, and Braille modes.
- **Download HD Photo (PNG) on Any Device**: Save crisp high-resolution PNG images straight to your **iPhone, Android, tablet, web browser, or desktop** (with native mobile Share/Save sheet and optional monochrome `♪ Song — Artist` badge).
- **Top-to-Bottom Terminal Animation**: Draws line-by-line from top to bottom in the browser preview, in your laptop terminal, and in exported shell scripts (`.sh`).
- **Auto Far-Photo Fix**: Automatically detects wide/far outdoor shots (trimming empty sky and focusing on the subject) while leaving near/close-up portraits untouched.
- **Instagram-Style Free Online Song Picker**: Search millions of songs online (free, no API key via iTunes/Deezer), drag the waveform to pick your favorite 15s/30s clip, and play it in sync.
- **100% Private & Zero Data Saved**: Everything runs locally in your browser or on your own machine — no user photos or data are ever stored on any server.

## Run Locally (Full Laptop Terminal + HEIC Support)

```bash
git clone https://github.com/MuhammadAliAbbasKhan/coolness.git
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

## Live Web App (GitHub Pages)
- **Live Site:** https://muhammadaliabbaskhan.github.io/coolness/
- Anyone can upload their photo, pick their favorite song online, and download their runnable `.sh` script or `.txt` art directly from the site.
