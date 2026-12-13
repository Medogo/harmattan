# Harmattan

**Fly a kite through the West African dry-season wind, with nothing but your breath.**

Harmattan is a desktop game built on the [Presage SmartSpectra SDK](https://smartspectra.presagetech.com/). Your webcam reads your chest movement and your pulse. You need no wearable, no controller and no keyboard.

- **Your breathing trace steers the kite.** Breathe in and the kite rises; breathe out and it glides down. The game uses the live chest-movement waveform (`breathing.upperTrace`), not only the breaths-per-minute number, so the kite moves with each breath.
- **Hold your breath and the kite flies level.** The game freezes its height scale while your chest is still, so tiny movements are not stretched over the whole sky.
- **Rings follow a slowing rhythm:** 12, then 8, then 6 breaths a minute. You thread them by breathing slowly and evenly. The game does not lecture you about calm. You find out you can do it.
- **A placement guide gets you in frame.** Before calibration, an outline on the preview and three lights (face and chest, light, stillness) show what the SDK still needs. *Start* unlocks when they stay green.
- **Your breath weaves a cloth.** Each threaded ring adds a woven band to the kite's tail, inspired by West African strip weaving. The results screen shows the finished cloth. It is drawn on screen only and never saved.
- **You can hear the wind.** It swells and rises in pitch as the kite climbs. It is synthesised by the game, with no audio file. Press <kbd>M</kbd> or the button to mute it.
- **Your pulse brings the dust.** During calibration the game learns your own starting pulse. If your pulse climbs above it, Harmattan dust rolls in, the sun fades and you see fewer rings ahead. Calm down and the sky clears.

> Harmattan is a game, not a medical device. It does not diagnose, treat or monitor any condition, and the numbers it shows are camera estimates for play.

## How it works

```
webcam ─► SmartSpectra SDK (Electron main process, native runtime)
              │  breathing.upperTrace, breathing.rate, cardio.pulseRate, validation hints
              ▼
       BreathTrack (renderer)
         • maps SDK timestamps onto the local clock
         • robust 5–95 % range ► kite height 0..1
         • calibration: cross-correlates your trace with the pacer
           to learn the trace polarity and the end-to-end delay
              ▼
       Flight: rings, scoring, dust from pulse vs. your own baseline
```

**The latency problem, and how the game hides it.** Camera-based breathing arrives in batches, a second or more after you breathe. A plain "breathe to flap" game would feel broken. Harmattan splits time in two:

1. The **pacer** (the golden circle, bottom left) runs in real time and tells you when to breathe.
2. The **world** (kite and rings) plays back at `now − delay`. The rings sit where your breath *will* be once the signal arrives.

The delay and the trace polarity are not hard-coded. A 25-second calibration cross-correlates your breathing trace with the pacer and picks the best-matching lag (0–4 s) and sign. If you follow the circle, the kite threads the rings, whatever the latency of your machine and network.

Live SDK hints (no face found, too dark, too much movement…) appear on screen. Rings that pass while the signal is not usable are skipped, not counted as misses.

## Requirements

- Windows x64, macOS Apple Silicon or Linux x64/arm64 (glibc 2.35+), the platforms the SmartSpectra Node SDK supports
- Node.js 20 or newer
- A webcam and an internet connection (the SDK talks to Presage's servers)
- A SmartSpectra API key from [physiology.presagetech.com](https://physiology.presagetech.com/)

## Setup

```bash
git clone https://github.com/Medogo/harmattan.git
cd harmattan
npm install                 # also downloads the SDK native runtimes (a few hundred MB)
cp .env.example .env        # then paste your key into .env
npm start                   # builds and opens the game
```

`.env`:

```
SMARTSPECTRA_API_KEY=your_key_here
```

No key or no camera? `npm run sim` opens the game in **simulation mode**: hold <kbd>Space</kbd> to breathe in. The screen is clearly labelled "SIMULATION · keyboard input, not real data". This mode exists so anyone can try the gameplay. The live mode is the real product.

### Playing well

Sit far enough back that your head, shoulders and upper chest fit inside the outline, with light in front of you. Stay still: only your breath should move. Breathe fully, and follow the circle, not the kite.

### Linux notes

These were found on a Linux laptop with a built-in webcam and apply to Linux only:

- **Auto exposure stays on.** The SDK's manual camera lock turned the picture black on that webcam, so the game disables the lock. This replaces a private SDK method, which is why the SDK version is pinned.
- **The SDK receives 640×480** instead of its 1280×720 default, so that a modest CPU keeps close to 30 frames per second.
- **Quitting skips the runtime teardown.** The app could abort (`SIGABRT`) on exit after a camera session. It now ends the session, turns the camera off, saves the best score and exits directly.

## Run with Docker (Linux)

For a Linux host with Docker Compose 2.24 or newer, an X11 display, a webcam on `/dev/video0` and PulseAudio or PipeWire. Your user ID should be 1000, so the container can reach your display, camera and sound.

```bash
cp .env.example .env        # paste your key into .env
docker compose build        # large download the first time
docker compose run --rm harmattan
```

Simulation mode, without a key:

```bash
docker compose run --rm harmattan node_modules/.bin/electron . --sim
```

- The key is read at run time and is never copied into the image (`.env` is listed in `.dockerignore`). Anyone who can run `docker inspect` on your machine can read it while the container exists.
- The container runs as a normal user and keeps the Chromium sandbox on. To allow that, `docker-compose.yml` turns off Docker's default seccomp filter for this container.
- The container can draw on your X11 display, like any local program. Run only images you built yourself.

## Consent and data handling

| Question | Answer |
| --- | --- |
| When does the camera turn on? | Only after the player ticks *"I agree to turn on my camera for this session"* and presses *Play with my camera*. The OS camera light stays on during play, and a "Camera on" preview is always visible. *End session* turns the camera off. |
| Microphone? | Never. The Electron permission handler grants video only, and only to the app's own page. The wind sound is output only. |
| What does Harmattan store? | Only the best score (a single number) in local storage. No video, images, breathing or pulse values are saved, uploaded or logged. *Delete my data* on the results screen erases the score. |
| What leaves the computer? | Harmattan itself sends nothing. The SmartSpectra SDK connects to Presage's servers during a session for API-key validation and its measurement service. Presage's terms and privacy policy govern that exchange. |
| SDK telemetry | **Disabled** (`enableTelemetry: false`). Accumulated session output is also disabled (`enableAccumulatedOutput: false`). |
| AI services | None. The SDK's optional LLM insights are not used. |
| Retention and deletion | Nothing to retain on Harmattan's side. Vitals live in memory only during the session and are discarded when it ends. |
| API key | Read from `.env` by the main process and passed only to the SDK. Never written to disk by the app, never logged, excluded from git by `.gitignore`. |
| Who can play | One consenting adult at a time, on their own camera. There is no hidden, background or remote monitoring. |

## Project layout

```
electron/main.js         window, camera permission, SmartSpectra IPC binding, API key
electron/preload.src.js  SmartSpectra preload bridge + config bridge (bundled for the sandbox)
src/sources.js           LiveSource (SmartSpectra) and SimSource (keyboard)
src/breath.js            trace buffering, clock mapping, normalisation, calibration
src/setup.js             placement guide: SDK validation code to three lights
src/wind.js              synthesised wind sound
src/pacer.js             breathing pacer and ring schedule
src/game.js              scene drawing and game rules
src/app.js               screens and main loop
```

Built with Electron, esbuild and `@smartspectra/node-sdk` 3.5.0. Everything else is plain JavaScript and Canvas 2D, with no external game engine.

## Credits

- Presage Technologies for the SmartSpectra SDK.
- The kite colours are a tribute to West African woven cloth. The setting is the Bight of Benin coast, where the Harmattan blows from December to March.

## License

MIT, see [LICENSE](LICENSE). The SmartSpectra SDK is governed by its own license.
# harmattan
