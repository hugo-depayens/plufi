package bot

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"plufi/internal/config"
	"plufi/internal/tg"
)

// Auto mode long-polls while the domain is down, then confirms the handled
// updates and moves to the webhook once /healthz answers.
func TestAutoSwitchesToWebhookWhenDomainAnswers(t *testing.T) {
	probeFirst, probeEvery = 10*time.Millisecond, 20*time.Millisecond

	var up atomic.Bool
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" || !up.Load() {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		io.WriteString(w, "ok")
	}))
	defer site.Close()

	var mu sync.Mutex
	var calls []string
	var offsets []float64
	var webhook string
	served := false
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method := r.URL.Path[len("/botT/"):]
		var p map[string]any
		json.NewDecoder(r.Body).Decode(&p)
		mu.Lock()
		calls = append(calls, method)
		result := "true"
		switch method {
		case "getUpdates":
			offsets = append(offsets, p["offset"].(float64))
			if !served {
				served = true
				result = `[{"update_id": 41}]` // an update with nothing to handle
			} else {
				result = "[]"
			}
		case "setWebhook":
			webhook = p["url"].(string)
		}
		mu.Unlock()
		if method == "getUpdates" && result == "[]" && p["timeout"].(float64) > 0 {
			select { // a short long poll
			case <-r.Context().Done():
			case <-time.After(30 * time.Millisecond):
			}
		}
		io.WriteString(w, `{"ok": true, "result": `+result+`}`)
	}))
	defer api.Close()

	b := New(tg.NewAt(api.URL, "T"), nil, &config.Config{BotMode: "auto", WebhookURL: site.URL, WebAppURL: site.URL}, nil)
	if b.public.Load() || b.appButton("en") != nil {
		t.Fatal("app buttons must wait for the domain")
	}

	done := make(chan struct{})
	go func() { b.Run(context.Background()); close(done) }()
	time.Sleep(150 * time.Millisecond)
	mu.Lock()
	if webhook != "" {
		mu.Unlock()
		t.Fatal("webhook set while the domain is down")
	}
	mu.Unlock()

	up.Store(true)
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("Run did not switch to the webhook")
	}

	mu.Lock()
	defer mu.Unlock()
	if webhook != site.URL+"/tg/webhook" {
		t.Fatalf("webhook = %q", webhook)
	}
	// The last getUpdates before setWebhook confirms update 41.
	if last := offsets[len(offsets)-1]; last != 42 {
		t.Fatalf("last getUpdates offset = %v, want 42", last)
	}
	if calls[len(calls)-2] != "setWebhook" || calls[len(calls)-1] != "setChatMenuButton" {
		t.Fatalf("calls end with %v", calls[len(calls)-3:])
	}
	if !b.public.Load() || b.appButton("en") == nil {
		t.Fatal("app buttons should be back once the domain answers")
	}
}
