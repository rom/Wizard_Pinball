# Wizard Pinball – build & run helpers.
#
#   make            build everything (front-end + Go server)
#   make run        build and start the server (ADDR / PORT / DATA configurable)
#   make dev        hot-reloading front-end + API server for development
#   make test       Go + TypeScript tests
#   make docker-run build and run the Docker image (see docs/DEPLOY.md)
#   make release    release archives for all platforms in dist/ (VERSION=v1.2.3)
#
# Examples:
#   make run PORT=9000
#   make run ADDR=0.0.0.0 PORT=8080     # reachable from other devices on your LAN

ADDR ?= 127.0.0.1
PORT ?= 8080
DATA ?= data/highscores.json
BIN  ?= bin/wizard_pinball
IMAGE ?= wizard-pinball
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)

WEB_DIR := web
WEB_SRC := $(shell find $(WEB_DIR)/src -type f 2>/dev/null) $(WEB_DIR)/index.html $(WEB_DIR)/package.json $(WEB_DIR)/vite.config.ts
GO_SRC  := $(shell find . -name '*.go' -not -path './web/node_modules/*' 2>/dev/null) go.mod

.DEFAULT_GOAL := build
.PHONY: all build deps web run dev test test-go test-web typecheck lint fmt clean distclean help docker-build docker-run release

all: build

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

deps: $(WEB_DIR)/node_modules/.package-lock.json ## Install front-end dependencies (npm ci)

$(WEB_DIR)/node_modules/.package-lock.json: $(WEB_DIR)/package.json $(WEB_DIR)/package-lock.json
	cd $(WEB_DIR) && npm ci
	@touch $@

web: $(WEB_DIR)/dist/index.html ## Build the front-end into web/dist

$(WEB_DIR)/dist/index.html: $(WEB_DIR)/node_modules/.package-lock.json $(WEB_SRC)
	cd $(WEB_DIR) && npm run build
	@touch $(WEB_DIR)/dist/.keep

build: $(BIN) ## Build the server binary (embeds the front-end)

$(BIN): $(WEB_DIR)/dist/index.html $(GO_SRC)
	@mkdir -p $(dir $(BIN))
	go build -trimpath -ldflags "-X main.version=$(VERSION)" -o $(BIN) .

run: build ## Build and run the game server (ADDR, PORT, DATA)
	./$(BIN) -addr $(ADDR) -port $(PORT) -data $(DATA)

dev: deps ## API server on 127.0.0.1:8080 + Vite hot-reload dev server on :5173
	@echo "Game with hot reload: http://localhost:5173  (API proxied to 127.0.0.1:8080)"
	@trap 'kill 0' INT TERM EXIT; \
	  go run . -addr 127.0.0.1 -port 8080 -data $(DATA) -static $(WEB_DIR) & \
	  cd $(WEB_DIR) && npx vite --host $(ADDR)

test: test-go test-web ## Run all tests

test-go: $(WEB_DIR)/dist/index.html ## Go vet + unit tests
	go vet ./...
	go test ./...

test-web: deps ## Front-end physics & rules tests (headless, no browser needed)
	cd $(WEB_DIR) && npm test

typecheck: deps ## TypeScript type check
	cd $(WEB_DIR) && npm run typecheck

lint: typecheck ## gofmt check + type check
	@test -z "$$(gofmt -l $$(git ls-files '*.go'))" || (echo "gofmt needed:"; gofmt -l $$(git ls-files '*.go'); exit 1)

fmt: ## Format Go code
	gofmt -w $$(git ls-files '*.go')

docker-build: ## Build the Docker image (IMAGE, default wizard-pinball)
	docker build -t $(IMAGE) .

docker-run: docker-build ## Run the image on PORT with high scores in the pinball-data volume
	docker run --rm -it -p $(PORT):8080 -v pinball-data:/data --name wizard-pinball $(IMAGE)

release: web ## Build release archives for all platforms into dist/ (VERSION=v1.2.3)
	scripts/release.sh $(VERSION)

clean: ## Remove build output (bin/, dist/ and web/dist)
	rm -rf bin dist
	find $(WEB_DIR)/dist -mindepth 1 -maxdepth 1 ! -name .keep -exec rm -rf {} +

distclean: clean ## Also remove web/node_modules
	rm -rf $(WEB_DIR)/node_modules
