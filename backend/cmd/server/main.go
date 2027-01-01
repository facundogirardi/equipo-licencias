package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"equipo-licencias/internal/api"
	"equipo-licencias/internal/holidays"
	"equipo-licencias/internal/store"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := openStore(ctx)
	if err != nil {
		slog.Error("no se pudo abrir el almacenamiento", "err", err)
		os.Exit(1)
	}
	defer st.Close()

	demo := os.Getenv("DEMO") == "true"
	adminPassword := os.Getenv("ADMIN_PASSWORD")
	if demo {
		if adminPassword == "" {
			adminPassword = api.DemoPassword
		}
		if err := api.SeedDemo(ctx, st); err != nil {
			slog.Error("no se pudo cargar la demo", "err", err)
			os.Exit(1)
		}
	} else {
		if adminPassword == "" {
			if env("STORE", "json") != "json" {
				slog.Error("ADMIN_PASSWORD es obligatorio fuera del modo local")
				os.Exit(1)
			}
			adminPassword = "admin"
			slog.Warn("ADMIN_PASSWORD no está definido: en local el primer usuario es admin con la clave temporal 'admin'")
		}
		if err := api.EnsureAdmin(ctx, st, env("ADMIN_USERNAME", "admin"), adminPassword); err != nil {
			slog.Error("no se pudo crear el administrador inicial", "err", err)
			os.Exit(1)
		}
	}
	// SESSION_SECRET firma las sesiones; si no está, se deriva de ADMIN_PASSWORD.
	srv := &api.Server{Store: st, Holidays: holidays.NewService(), Auth: api.NewAuth(env("SESSION_SECRET", adminPassword)), Demo: demo}
	staticDir := env("STATIC_DIR", "../frontend/dist")
	if _, err := os.Stat(staticDir); err != nil {
		slog.Warn("no se encontró el front compilado; solo se sirve la API", "dir", staticDir)
		staticDir = ""
	}

	httpSrv := &http.Server{
		Addr:              ":" + env("PORT", "8080"),
		Handler:           srv.Handler(staticDir),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		slog.Info("servidor escuchando", "addr", httpSrv.Addr)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("error del servidor", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
}

// openStore elige la persistencia: STORE=firestore (GCP) o json (local, por defecto).
func openStore(ctx context.Context) (store.Store, error) {
	switch env("STORE", "json") {
	case "firestore":
		project := os.Getenv("GOOGLE_CLOUD_PROJECT")
		if project == "" {
			return nil, errors.New("GOOGLE_CLOUD_PROJECT es obligatorio con STORE=firestore")
		}
		slog.Info("usando Firestore", "project", project)
		return store.NewFirestoreStore(ctx, project, os.Getenv("FIRESTORE_DATABASE"))
	case "json":
		path := env("DATA_FILE", "data/data.json")
		slog.Info("usando archivo JSON", "path", path)
		return store.NewJSONStore(path)
	default:
		return nil, errors.New("STORE debe ser 'json' o 'firestore'")
	}
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
