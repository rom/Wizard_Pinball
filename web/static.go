// Package web exposes the compiled front-end (web/dist) as an embedded file system.
// Run `make web` (or `npm run build` in this directory) before building the Go binary.
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Dist returns the built front-end rooted at dist/.
func Dist() (fs.FS, error) {
	return fs.Sub(dist, "dist")
}
