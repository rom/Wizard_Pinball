# Deploying Wizard Pinball

Wizard Pinball is one self-contained Go binary: it serves the game, the shared high-score list and the online-match API. To host it publicly you run **one** instance where everyone can reach it. Online matches only work when all players talk to the same server, so do not run several replicas behind a load balancer.

Contents:

- [Docker](#docker)
- [Docker Compose](#docker-compose)
- [Plain binary + systemd](#plain-binary--systemd)
- [Reverse proxy with TLS](#reverse-proxy-with-tls) (Caddy, nginx)
- [Configuration](#configuration)
- [Data, backups and restarts](#data-backups-and-restarts)
- [Health check](#health-check)
- [Upgrading](#upgrading)

## Docker

```bash
docker build -t wizard-pinball .
docker run -d --name pinball --restart unless-stopped \
  -p 8080:8080 -v pinball-data:/data wizard-pinball
```

Open <http://localhost:8080/>. `make docker-build` and `make docker-run` do the same (`make docker-run PORT=9000` maps another host port).

The image:

- is built in three stages (Node builds `web/dist`, Go builds a static binary that embeds it, the result is copied into `gcr.io/distroless/static-debian12:nonroot`), about 20 MB;
- runs as the non-root user `65532`, listens on `0.0.0.0:8080` and stores high scores in `/data/highscores.json` (`VOLUME /data`);
- has a `HEALTHCHECK` that runs `/wizard_pinball -healthcheck` (the image has no shell or curl);
- shuts down cleanly on `docker stop` (SIGTERM).

Any flag can be appended after the image name, for example `docker run ... wizard-pinball -trust-proxy`, or set as an environment variable (`-e PINBALL_TRUST_PROXY=1`).

If you bind-mount a host directory instead of using a named volume, make it writable by uid 65532: `sudo chown 65532:65532 /srv/pinball-data`.

## Docker Compose

[`docker-compose.yml`](../docker-compose.yml) in the repository root builds the image, maps port 8080, keeps high scores in the named volume `pinball-data` and restarts the container unless you stop it:

```bash
docker compose up -d --build     # start / rebuild
docker compose logs -f           # follow the logs
docker compose down              # stop (the volume is kept)
```

When a reverse proxy on the same host fronts the game, change the port mapping to `"127.0.0.1:8080:8080"` so the game is only reachable through the proxy, and set `PINBALL_TRUST_PROXY: "1"`.

## Plain binary + systemd

Build on any machine with Go 1.24+, Node.js 20+ and `make`:

```bash
make build                       # -> bin/wizard_pinball (front end embedded)
```

The binary has no runtime dependencies. For a Linux server of a different architecture, cross-compile after `make web`, e.g. `GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/wizard_pinball .`.

Install it with a dedicated user:

```bash
sudo install -m 0755 bin/wizard_pinball /usr/local/bin/wizard_pinball
sudo useradd --system --no-create-home --shell /usr/sbin/nologin pinball
```

`/etc/systemd/system/wizard-pinball.service`:

```ini
[Unit]
Description=Wizard Pinball game server
After=network-online.target
Wants=network-online.target

[Service]
User=pinball
Group=pinball
ExecStart=/usr/local/bin/wizard_pinball
Environment=PINBALL_ADDR=127.0.0.1
Environment=PINBALL_PORT=8080
Environment=PINBALL_DATA=/var/lib/wizard-pinball/highscores.json
# Behind a reverse proxy on this host:
Environment=PINBALL_TRUST_PROXY=1
# Creates /var/lib/wizard-pinball owned by the service user.
StateDirectory=wizard-pinball
Restart=on-failure
RestartSec=2
# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now wizard-pinball
journalctl -u wizard-pinball -f
```

This listens on loopback only, for use with a reverse proxy. To expose it directly (no TLS), set `PINBALL_ADDR=0.0.0.0` and drop `PINBALL_TRUST_PROXY`.

## Reverse proxy with TLS

For a public site, put a reverse proxy in front that terminates HTTPS, and keep the game itself on loopback or a private network.

Online matches stream room updates with **Server-Sent Events** at `GET /api/rooms/{code}/events`. These are long-lived responses (the server sends a keep-alive comment every 15 seconds), so the proxy must not buffer them or time them out.

Run the game with **`-trust-proxy`** (`PINBALL_TRUST_PROXY=1`) behind a proxy. The API rate-limits room creation, joins and score submissions per client IP. Without the flag, every request appears to come from the proxy, so all players share one rate-limit bucket. With it, the server uses the rightmost address in `X-Forwarded-For` (the one your proxy appended) or `X-Real-IP`. Only enable it when clients cannot reach the game port directly, because otherwise they could send these headers themselves.

### Caddy

Caddy gets and renews certificates automatically, and it streams SSE without extra configuration. `/etc/caddy/Caddyfile`:

```caddy
pinball.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8080
}
```

Caddy sets `X-Forwarded-For` for you.

### nginx

```nginx
server {
    listen 80;
    server_name pinball.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name pinball.example.com;

    # e.g. from certbot: sudo certbot --nginx -d pinball.example.com
    ssl_certificate     /etc/letsencrypt/live/pinball.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/pinball.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Online matches: Server-Sent Events must not be buffered or cut off.
    location ~ ^/api/rooms/[^/]+/events$ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host            $host;
        proxy_set_header X-Real-IP       $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
```

If you leave out the separate `events` block, nginx buffers the stream and players do not see each other's scores update. On older nginx versions (before 1.25.1), use `listen 443 ssl http2;` instead of `http2 on;`.

## Configuration

Command-line flags override environment variables.

| Flag           | Environment variable  | Default (binary)       | Default (Docker image)  | Meaning |
| -------------- | --------------------- | ---------------------- | ----------------------- | ------- |
| `-addr`        | `PINBALL_ADDR`        | `127.0.0.1`            | `0.0.0.0`               | Interface to listen on (`0.0.0.0` / `::` = all) |
| `-port`        | `PINBALL_PORT`        | `8080`                 | `8080`                  | TCP port |
| `-data`        | `PINBALL_DATA`        | `data/highscores.json` | `/data/highscores.json` | High-score file; empty keeps scores in memory only |
| `-trust-proxy` | `PINBALL_TRUST_PROXY` | off                    | off                     | Rate-limit by `X-Forwarded-For` / `X-Real-IP` (set `1` behind a reverse proxy) |
| `-static`      | –                     | *(embedded build)*     | *(embedded build)*      | Serve the front end from a directory instead |
| `-healthcheck` | –                     | –                      | –                       | Probe `/api/health` on `-addr`/`-port`, then exit 0 (healthy) or 1 |

## Data, backups and restarts

**High scores** are the only persistent data. They are kept in a single JSON file (`-data`), which is rewritten atomically (temp file + rename) after every new entry:

| Setup       | Location |
| ----------- | -------- |
| Docker      | `/data/highscores.json` in the `pinball-data` volume |
| systemd     | `/var/lib/wizard-pinball/highscores.json` (as in the unit above) |
| `make run`  | `data/highscores.json` in the repository |

Copying that file is a complete backup, and it is safe to do while the server runs:

```bash
# Docker: copy out of the running container
docker cp pinball:/data/highscores.json ./highscores-$(date +%F).json
# systemd
sudo cp /var/lib/wizard-pinball/highscores.json ~/highscores-$(date +%F).json
```

To restore, stop the server, put the file back and start the server again. The server reads the file only at startup. The file must be readable by the service user (uid 65532 in Docker). For Docker:

```bash
chmod 644 highscores.json
docker stop pinball
docker cp highscores.json pinball:/data/highscores.json
docker start pinball
```

**Everything else is in memory**: online match rooms, their players and the one-time game sessions used to submit scores. A restart ends every running match, and games that were in progress at the time can no longer submit a high score. Restart or upgrade when nobody is playing.

## Health check

`GET /api/health` returns `200 {"status":"ok"}`.

- **Docker**: the image's built-in `HEALTHCHECK` (`docker ps` shows `healthy`).
- **Kubernetes, Nomad, cloud load balancers**: use an HTTP check on `/api/health` at port 8080, or an exec check that runs `/wizard_pinball -healthcheck`.
- **Anything else**: `curl -fsS http://127.0.0.1:8080/api/health`.

## Upgrading

Docker:

```bash
git pull
docker build -t wizard-pinball .
docker rm -f pinball
docker run -d --name pinball --restart unless-stopped -p 8080:8080 -v pinball-data:/data wizard-pinball
# or with compose:
docker compose up -d --build
```

The volume and its high scores are kept.

systemd:

```bash
git pull && make build
sudo install -m 0755 bin/wizard_pinball /usr/local/bin/wizard_pinball
sudo systemctl restart wizard-pinball
```

Players with the game open should reload the page after an upgrade. The page itself is served with `Cache-Control: no-cache`, and assets have content-hashed names, so a reload always loads the new version.
