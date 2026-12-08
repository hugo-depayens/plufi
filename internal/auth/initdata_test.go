package auth

import (
	"encoding/hex"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"
)

func sign(vals url.Values, token string) string {
	keys := make([]string, 0, len(vals))
	for k := range vals {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, len(keys))
	for i, k := range keys {
		parts[i] = k + "=" + vals.Get(k)
	}
	secret := hmacSHA256([]byte("WebAppData"), []byte(token))
	vals.Set("hash", hex.EncodeToString(hmacSHA256(secret, []byte(strings.Join(parts, "\n")))))
	return vals.Encode()
}

func TestValidate(t *testing.T) {
	const token = "123:ABC"
	vals := url.Values{}
	vals.Set("auth_date", strconv.FormatInt(time.Now().Unix(), 10))
	vals.Set("query_id", "AAH")
	vals.Set("user", `{"id":42,"first_name":"Ann","language_code":"ru"}`)
	data := sign(vals, token)

	u, err := Validate(data, token, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if u.ID != 42 || u.FirstName != "Ann" {
		t.Fatalf("bad user %+v", u)
	}
	if _, err := Validate(data, "123:OTHER", time.Hour); err != ErrBadSignature {
		t.Fatalf("want bad signature, got %v", err)
	}
	if _, err := Validate(strings.Replace(data, "Ann", "Bob", 1), token, time.Hour); err != ErrBadSignature {
		t.Fatalf("tampered data accepted: %v", err)
	}

	old := url.Values{}
	old.Set("auth_date", strconv.FormatInt(time.Now().Add(-48*time.Hour).Unix(), 10))
	old.Set("user", `{"id":42}`)
	if _, err := Validate(sign(old, token), token, time.Hour); err != ErrExpired {
		t.Fatalf("want expired, got %v", err)
	}
}
