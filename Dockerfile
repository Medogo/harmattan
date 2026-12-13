# Harmattan in a container, for Linux hosts with an X11 display and a webcam.
# The API key is never baked into the image: pass it at run time (see README).
FROM node:24-bookworm-slim

# Libraries Electron and the SmartSpectra native runtime need.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates fonts-dejavu-core libasound2 libasound2-plugins libatk-bridge2.0-0 \
      libatk1.0-0 libatspi2.0-0 libcups2 libdbus-1-3 libdrm2 libegl1 libgbm1 libgl1 \
      libgles2 libglib2.0-0 libgtk-3-0 libnss3 libpulse0 libx11-xcb1 libxcomposite1 \
      libxdamage1 libxkbcommon0 libxrandr2 libxss1 libxtst6 \
  && rm -rf /var/lib/apt/lists/*

# Route ALSA to the PulseAudio socket so the wind can be heard.
RUN printf 'pcm.!default { type pulse }\nctl.!default { type pulse }\n' > /etc/asound.conf

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --fetch-retries=5 \
  && for i in 1 2 3 4 5; do node node_modules/electron/install.js && break; sleep 5; done \
  && test -x node_modules/electron/dist/electron

COPY . .
RUN npm run build

USER node
CMD ["node_modules/.bin/electron", "."]
