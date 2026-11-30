#!/usr/bin/env bash
# Build release archives for every supported platform into dist/.
#
#   scripts/release.sh v1.2.3
#
# Needs the front-end built first (make web). Each archive holds one static
# binary with the game embedded, plus README, LICENSE and the deployment guide.
set -euo pipefail

VERSION=${1:?usage: scripts/release.sh VERSION}
OUT=${OUT:-dist}
PLATFORMS=${PLATFORMS:-"linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64 windows/arm64"}

if [ ! -f web/dist/index.html ]; then
  echo "web/dist/index.html missing – run 'make web' first" >&2
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT"
for p in $PLATFORMS; do
  os=${p%/*}
  arch=${p#*/}
  name="wizard_pinball-$VERSION-$os-$arch"
  dir="$OUT/$name"
  ext=""
  [ "$os" = windows ] && ext=".exe"
  echo "building $name"
  mkdir -p "$dir/docs"
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \
    -ldflags "-s -w -X main.version=$VERSION" -o "$dir/wizard_pinball$ext" .
  cp README.md LICENSE "$dir/"
  cp docs/DEPLOY.md "$dir/docs/"
  (
    cd "$OUT"
    if [ "$os" = windows ]; then zip -qr "$name.zip" "$name"; else tar czf "$name.tar.gz" "$name"; fi
    rm -rf "$name"
  )
done
(cd "$OUT" && sha256sum wizard_pinball-* > SHA256SUMS)
ls -l "$OUT"
