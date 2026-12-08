// Command plufi runs the Plufi server: Mini App API, static frontend and the Telegram bot.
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

	"plufi/internal/api"
	"plufi/internal/bot"
	"plufi/internal/config"
	"plufi/internal/db"
	"plufi/internal/fx"
	"plufi/internal/report"
	"plufi/internal/store"
	"plufi/internal/tg"
	"plufi/web"
)

var version = "dev"

func main() {
	level := slog.LevelInfo
	if os.Getenv("LOG_LEVEL") == "debug" {
		level = slog.LevelDebug
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level})))
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return err
	}
	st := store.New(pool)
	if err := st.LoadAdmins(ctx, cfg); err != nil {
		return err
	}
	rates := fx.New(pool)
	go rates.Run(ctx)

	var b *bot.Bot
	var botUsername string
	if cfg.BotToken != "" {
		client := tg.New(cfg.BotToken)
		b = bot.New(client, st, cfg, rates)
		if err := b.Setup(ctx); err != nil {
			return err
		}
		if me, err := client.GetMe(ctx); err == nil {
			botUsername = me.Username
		}
		go b.Run(ctx)
		go report.Scheduler(ctx, st, rates, client)
	} else {
		slog.Warn("BOT_TOKEN is empty: running without the bot (DEV_MODE)")
	}
	if cfg.DevMode {
		slog.Warn("DEV_MODE is on: requests without Telegram init data act as a test user", "user_id", cfg.DevUserID)
	}

	api.Version = version
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.New(st, cfg, b, rates, web.Dist(), botUsername).Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(shutdown)
	}()
	slog.Info("listening", "addr", cfg.Addr, "version", version)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
