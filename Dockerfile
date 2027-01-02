FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS frontend-build
WORKDIR /tasmocompiler
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.mjs ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS backend-deps
WORKDIR /tasmocompiler
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim AS runtime
LABEL maintainer="Piotr Antczak <antczak.piotr@gmail.com>"

RUN apt-get update && \
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
    python3 \
    python3-venv && \
  rm -rf /var/lib/apt/lists/*

USER node
RUN python3 -m venv /home/node/.platformio/penv && \
  /home/node/.platformio/penv/bin/pip install --no-cache-dir uv pioarduino

ENV LC_ALL=C.UTF-8 \
  LANG=C.UTF-8 \
  NODE_ENV=production \
  PATH=/home/node/.platformio/penv/bin:/home/node/.local/bin:$PATH

WORKDIR /tasmocompiler
COPY --from=backend-deps /tasmocompiler/node_modules ./node_modules
COPY --from=frontend-build /tasmocompiler/build ./build
COPY package.json ./
COPY server ./server

EXPOSE 3000/tcp
ENTRYPOINT ["node", "server/app.js"]
