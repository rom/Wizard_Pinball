# syntax=docker/dockerfile:1
#
# Wizard Pinball: a single static Go binary with the front end embedded.
#
#   docker build -t wizard-pinball .
#   docker run -d -p 8080:8080 -v pinball-data:/data --name pinball wizard-pinball
#
# See docs/DEPLOY.md for reverse proxy / TLS setups.

# --- 1. front end ------------------------------------------------------------
FROM node:22.20.0-alpine3.22 AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# --- 2. Go server (embeds web/dist) ------------------------------------------
FROM golang:1.24.7-alpine3.22 AS server
WORKDIR /src
ENV CGO_ENABLED=0 GOFLAGS=-mod=readonly
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
COPY --from=web /src/web/dist ./web/dist
RUN go build -trimpath -ldflags="-s -w" -o /out/wizard_pinball . \
 && mkdir -p /out/data

# --- 3. runtime --------------------------------------------------------------
# distroless/static: no shell or package manager, runs as uid 65532 (nonroot).
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /out/wizard_pinball /wizard_pinball
# /data must exist and belong to the runtime user so a fresh named volume
# inherits that ownership and high scores can be written.
COPY --from=server --chown=65532:65532 /out/data /data
ENV PINBALL_ADDR=0.0.0.0 \
    PINBALL_PORT=8080 \
    PINBALL_DATA=/data/highscores.json
VOLUME /data
EXPOSE 8080
USER 65532:65532
# The image has no curl/wget, so the binary probes its own /api/health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["/wizard_pinball", "-healthcheck"]
ENTRYPOINT ["/wizard_pinball"]
