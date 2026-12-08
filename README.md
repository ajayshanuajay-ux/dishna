# ASCII Drone Portrait Generator

A browser-based, responsive **Colorful Animated ASCII + Drone Light Show Portrait Generator** built with HTML5, CSS3, Vanilla JavaScript, Canvas 2D API, and Web Audio API.

## Features
- **27-Second Looping Drone Show**: Thousands of glowing drone points rise from behind a nighttime city skyline, assemble into a rotating 3D Fibonacci globe, and morph into a full-color animated ASCII + drone-light portrait.
- **Local Photo Processing**: Supports JPG, JPEG, PNG, and WebP via drag-and-drop, file picker, or mobile camera. Uses RGB + YCbCr skin detection, automatic head-and-shoulders cropping for full-body/group photos, soft background segmentation, and full-color preservation—100% locally in the visitor's browser with zero server uploads.
- **6 Color Modes & Live Controls**: Natural Color, Neon, Cyberpunk, Rainbow Wave, Warm Gold, and Drone Light, plus live sliders for ASCII density, animation speed, brightness, contrast, color intensity, glow, drone density, and music volume.
- **Fireworks & Web Audio**: Non-overlapping animated fireworks with synthesized stereo-panned Web Audio sound effects and continuous background music.
- **Illuminated Name Display**: Single-stroke drone lettering rendered underneath the portrait (up to 24 characters).
- **High-Res PNG Export**: Export `ascii-drone-portrait.png`, `ascii-artwork.png`, or `drone-show-portrait.png` without UI controls.

## Project Structure
```text
ascii-drone-show/
├── index.html
├── style.css
├── drone-show.js
├── ascii-engine.js
├── photo-processor.js
├── photo.js
├── assets/
│   ├── background-music.mp3
│   └── icons/
└── README.md
```

## Running Locally
1. Open the `ascii-drone-show/` folder in a terminal.
2. Start any static HTTP server (needed so browsers can load `assets/background-music.mp3` cleanly):
   ```bash
   python3 -m http.server 8080
   ```
3. Open `http://localhost:8080` in your desktop or mobile browser.

## Replacing Background Music
Replace `assets/background-music.mp3` with your own `.mp3` file (keeping the exact filename `background-music.mp3`). If an `.mp3` file is missing or blocked, the app automatically falls back to a built-in Web Audio ambient synth pad.

## Changing the Default Photo
- Note: The bundled portrait in `photo.js` is embedded in the deployed static site as the default sample, whereas any photo uploaded by a visitor via **Upload Photo** or drag-and-drop is processed strictly locally in their browser and never sent to any server.
- To change the default portrait, replace the base64 data URI inside `photo.js`:
  ```js
  window.DEFAULT_PORTRAIT_DATA_URI = "data:image/jpeg;base64,YOUR_BASE64_STRING";
  ```

## Deploying to GitHub Pages or Netlify

### GitHub & GitHub Pages
1. Create a new repository on GitHub (e.g., `ascii-drone-show`).
2. Upload or push all files inside `ascii-drone-show/` to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: ASCII Drone Portrait Generator"
   git branch -M main
   git remote add origin https://github.com/<your-username>/ascii-drone-show.git
   git push -u origin main
   ```
3. In your GitHub repository, go to **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, then click **Save**.
5. After 1–2 minutes, your public link will be live at `https://<your-username>.github.io/ascii-drone-show/`.

### Netlify
1. Log in to [Netlify](https://app.netlify.com/).
2. Drag and drop the `ascii-drone-show/` folder onto the **Sites** drop zone (or connect your GitHub repository with no build command and publish directory `.`).
3. Copy the generated `https://<site-name>.netlify.app` URL and share it!
