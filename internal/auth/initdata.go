// Package auth validates Telegram Mini App init data.
// See https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

type WebAppUser struct {
	ID           int64  `json:"id"`
	FirstName    string `json:"first_name"`
	LastName     string `json:"last_name"`
	Username     string `json:"username"`
	LanguageCode string `json:"language_code"`
	PhotoURL     string `json:"photo_url"`
}

var (
	ErrBadSignature = errors.New("init data signature mismatch")
	ErrExpired      = errors.New("init data expired")
	ErrMalformed    = errors.New("init data malformed")
)

// Validate checks the HMAC of initData with the bot token and returns the user.
// maxAge = 0 disables the freshness check.
func Validate(initData, botToken string, maxAge time.Duration) (*WebAppUser, error) {
	vals, err := url.ParseQuery(initData)
	if err != nil {
		return nil, ErrMalformed
	}
	hash := vals.Get("hash")
	if hash == "" {
		return nil, ErrMalformed
	}
	keys := make([]string, 0, len(vals))
	for k := range vals {
		if k != "hash" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	var b strings.Builder
	for i, k := range keys {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(k + "=" + vals.Get(k))
	}

	secret := hmacSHA256([]byte("WebAppData"), []byte(botToken))
	want := hmacSHA256(secret, []byte(b.String()))
	got, err := hex.DecodeString(hash)
	if err != nil || !hmac.Equal(want, got) {
		return nil, ErrBadSignature
	}

	if maxAge > 0 {
		ts, err := strconv.ParseInt(vals.Get("auth_date"), 10, 64)
		if err != nil {
			return nil, ErrMalformed
		}
		if time.Since(time.Unix(ts, 0)) > maxAge {
			return nil, ErrExpired
		}
	}

	var u WebAppUser
	if err := json.Unmarshal([]byte(vals.Get("user")), &u); err != nil || u.ID == 0 {
		return nil, ErrMalformed
	}
	return &u, nil
}

func hmacSHA256(key, msg []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write(msg)
	return h.Sum(nil)
}
