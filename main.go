// Command wizard_pinball serves the Wizard Pinball browser game and its
// high score API.
//
//	wizard_pinball -addr 0.0.0.0 -port 8080 -data ./data/highscores.json
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/rom/wizard_pinball/internal/ratelimit"
	"github.com/rom/wizard_pinball/internal/rooms"
	"github.com/rom/wizard_pinball/internal/scores"
	"github.com/rom/wizard_pinball/web"
)

// version is set at build time (-ldflags "-X main.version=v1.2.3"); see `make release`.
var version = "dev"

type config struct {
	addr   string
	port   int
	data   string
	static string
	// trustProxy keys rate limits on X-Forwarded-For / X-Real-IP.
	trustProxy bool
	// healthcheck probes /api/health on addr:port and exits instead of serving.
	healthcheck bool
	// showVersion prints the version and exits.
	showVersion bool
}

func envOr(key, dflt string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return dflt
}

func parseFlags(args []string) (config, error) {
	fsFlags := flag.NewFlagSet("wizard_pinball", flag.ContinueOnError)
	var c config
	defPort, err := strconv.Atoi(envOr("PINBALL_PORT", "8080"))
	if err != nil {
		return c, fmt.Errorf("invalid PINBALL_PORT: %w", err)
	}
	fsFlags.StringVar(&c.addr, "addr", envOr("PINBALL_ADDR", "127.0.0.1"), "address (interface) to listen on, e.g. 127.0.0.1, 0.0.0.0 or ::")
	fsFlags.IntVar(&c.port, "port", defPort, "TCP port to listen on")
	fsFlags.StringVar(&c.data, "data", envOr("PINBALL_DATA", "data/highscores.json"), "high score file (empty = keep scores in memory)")
	defTrust := false
	if v := os.Getenv("PINBALL_TRUST_PROXY"); v != "" {
		if defTrust, err = strconv.ParseBool(v); err != nil {
			return c, fmt.Errorf("invalid PINBALL_TRUST_PROXY: %w", err)
		}
	}
	fsFlags.StringVar(&c.static, "static", "", "serve the front-end from this directory instead of the embedded build")
	fsFlags.BoolVar(&c.trustProxy, "trust-proxy", defTrust, "rate-limit by the client IP in X-Forwarded-For / X-Real-IP (only behind a reverse proxy that sets them)")
	fsFlags.BoolVar(&c.healthcheck, "healthcheck", false, "check that a server on -addr/-port answers /api/health, then exit 0 (healthy) or 1")
	fsFlags.BoolVar(&c.showVersion, "version", false, "print the version and exit")
	fsFlags.Usage = func() {
		fmt.Fprintf(fsFlags.Output(), "Usage: wizard_pinball [flags]\n\nServes the Wizard Pinball game in the browser.\n\nFlags:\n")
		fsFlags.PrintDefaults()
	}
	if err := fsFlags.Parse(args); err != nil {
		return c, err
	}
	if c.port < 0 || c.port > 65535 {
		return c, fmt.Errorf("port %d out of range", c.port)
	}
	return c, nil
}

func newMux(scoreAPI *scores.API, roomAPI *rooms.API, static fs.FS) *http.ServeMux {
	mux := http.NewServeMux()
	scoreAPI.Register(mux)
	roomAPI.Register(mux)
	mux.HandleFunc("/api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"status":"ok","version":%q}`, version)
	})
	files := http.FileServerFS(static)
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			// Vite emits content-hashed file names.
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		files.ServeHTTP(w, r)
	}))
	return mux
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		if strings.HasPrefix(r.URL.Path, "/api/") {
			log.Printf("%s %s (%s)", r.Method, r.URL.Path, time.Since(start).Round(time.Microsecond))
		}
	})
}

// healthURL is the /api/health URL of a server listening on addr:port,
// using loopback when it listens on all interfaces.
func healthURL(addr string, port int) string {
	switch addr {
	case "", "0.0.0.0":
		addr = "127.0.0.1"
	case "::":
		addr = "::1"
	}
	return "http://" + net.JoinHostPort(addr, strconv.Itoa(port)) + "/api/health"
}

// healthcheck GETs the health endpoint (for container HEALTHCHECKs in images
// without curl/wget).
func healthcheck(url string) error {
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("health check: %s", resp.Status)
	}
	return nil
}

func run(args []string) error {
	cfg, err := parseFlags(args)
	if err != nil {
		return err
	}
	if cfg.showVersion {
		fmt.Println("wizard_pinball", version)
		return nil
	}
	if cfg.healthcheck {
		return healthcheck(healthURL(cfg.addr, cfg.port))
	}
	ratelimit.TrustProxy = cfg.trustProxy
	var static fs.FS
	if cfg.static != "" {
		static = os.DirFS(cfg.static)
	} else {
		static, err = web.Dist()
		if err != nil {
			return err
		}
	}
	if _, err := fs.Stat(static, "index.html"); err != nil {
		return errors.New("front-end build not found: run `make build` (or pass -static web/dist)")
	}
	store, err := scores.Open(cfg.data)
	if err != nil {
		return err
	}

	scoreAPI := scores.NewAPI(store)
	roomAPI := rooms.NewAPI(rooms.NewHub())
	baseCtx, cancelBase := context.WithCancel(context.Background())
	defer cancelBase()
	stopGC := make(chan struct{})
	defer close(stopGC)
	go roomAPI.RunGC(stopGC)

	listen := net.JoinHostPort(cfg.addr, strconv.Itoa(cfg.port))
	ln, err := net.Listen("tcp", listen)
	if err != nil {
		return err
	}
	srv := &http.Server{
		Handler: logRequests(newMux(scoreAPI, roomAPI, static)),
		// cancelled on shutdown so long-lived event streams end promptly
		BaseContext:       func(net.Listener) context.Context { return baseCtx },
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	host := cfg.addr
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "localhost"
	}
	log.Printf("Wizard Pinball %s listening on %s – open http://%s/", version, ln.Addr(), net.JoinHostPort(host, strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)))
	if cfg.data != "" {
		log.Printf("high scores stored in %s", cfg.data)
	}
	if cfg.trustProxy {
		log.Print("trusting X-Forwarded-For / X-Real-IP from the reverse proxy for rate limiting")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		log.Print("shutting down")
		cancelBase()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return
		}
		log.Fatal(err)
	}
}
