package bot

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"plufi/internal/i18n"
)

// The first check waits for our own HTTP server to start.
var probeFirst, probeEvery = 3 * time.Second, 30 * time.Second

// Run delivers updates until ctx ends.
//
//   - polling: long polling.
//   - webhook: Telegram calls /tg/webhook; nothing runs here.
//   - auto: long polling while WEBHOOK_URL does not answer yet (no DNS, no
//     certificate), then a switch to the webhook. Without WEBHOOK_URL it is
//     plain long polling.
func (b *Bot) Run(ctx context.Context) {
	switch {
	case b.cfg.BotMode == "webhook":
		slog.Info("bot started", "mode", "webhook", "url", b.webhookURL())
		return
	case b.cfg.BotMode == "polling" || b.cfg.WebhookURL == "":
		slog.Info("bot started", "mode", "long polling")
		b.RunPolling(ctx)
		return
	}
	slog.Info("bot started", "mode", "long polling until the domain answers", "url", b.cfg.WebhookURL)
	first := probeFirst
	for ctx.Err() == nil {
		pctx, stop := context.WithCancel(ctx)
		done := make(chan int64, 1)
		go func() { done <- b.RunPolling(pctx) }()
		b.waitPublic(ctx, first)
		stop()
		offset := <-done
		if ctx.Err() != nil {
			return
		}
		// Confirm what polling already handled, or Telegram sends it again to the webhook.
		if offset > 0 {
			if _, err := b.api.GetUpdates(ctx, offset, 0); err != nil {
				slog.Warn("confirm updates before webhook", "err", err)
			}
		}
		if err := b.api.SetWebhook(ctx, b.webhookURL(), b.cfg.WebhookSecret); err != nil {
			slog.Warn("setWebhook failed, staying on long polling", "err", err)
			first = probeEvery * 2
			continue
		}
		b.public.Store(true)
		b.setMenuButton(ctx)
		slog.Info("domain answers: switched to webhook", "url", b.webhookURL())
		return
	}
}

// RunPolling reads updates with long polling until ctx is cancelled and
// returns the offset of the next unread update.
func (b *Bot) RunPolling(ctx context.Context) int64 {
	var offset int64
	for ctx.Err() == nil {
		ups, err := b.api.GetUpdates(ctx, offset, 50)
		if err != nil {
			if ctx.Err() != nil {
				break
			}
			slog.Warn("getUpdates", "err", err)
			select {
			case <-ctx.Done():
			case <-time.After(3 * time.Second):
			}
			continue
		}
		for _, u := range ups {
			offset = u.UpdateID + 1
			// A switch to the webhook must not cut an update in half.
			hctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			b.handle(hctx, u)
			cancel()
		}
	}
	return offset
}

// waitPublic returns once WEBHOOK_URL/healthz answers from the outside, or when ctx ends.
func (b *Bot) waitPublic(ctx context.Context, first time.Duration) {
	url := b.cfg.WebhookURL + "/healthz"
	client := &http.Client{Timeout: 10 * time.Second}
	wait, last := first, ""
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = probeEvery
		err := probe(ctx, client, url)
		if err == nil {
			return
		}
		// Each new reason is logged once, so the log shows how the domain comes up.
		if msg := err.Error(); msg != last {
			slog.Info("domain does not answer yet, staying on long polling", "url", url, "err", err, "next_check", probeEvery)
			last = msg
		} else {
			slog.Debug("domain still does not answer", "err", err)
		}
	}
}

func probe(ctx context.Context, client *http.Client, url string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64))
	if resp.StatusCode != http.StatusOK || strings.TrimSpace(string(body)) != "ok" {
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	return nil
}

func (b *Bot) webhookURL() string { return b.cfg.WebhookURL + "/tg/webhook" }

func (b *Bot) setMenuButton(ctx context.Context) {
	if b.cfg.WebAppURL == "" {
		return
	}
	if err := b.api.SetMenuButton(ctx, i18n.T("en", "menu_button"), b.cfg.WebAppURL); err != nil {
		slog.Warn("setChatMenuButton", "err", err)
	}
}
