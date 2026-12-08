-- Access control: an account gets in once (password, admin, or open mode) and keeps it.
ALTER TABLE users ADD COLUMN access TEXT NOT NULL DEFAULT 'pending'
    CHECK (access IN ('pending', 'granted', 'blocked'));
ALTER TABLE users ADD COLUMN access_via TEXT NOT NULL DEFAULT ''; -- password | admin | open | owner | legacy
ALTER TABLE users ADD COLUMN access_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN last_seen_at TIMESTAMPTZ;

-- Everyone who used Plufi before access control keeps it.
UPDATE users SET access = 'granted', access_via = 'legacy', access_at = created_at;

-- Where a record came from: the Mini App or a chat message to the bot.
ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'bot'));
CREATE INDEX transactions_created ON transactions (created_at);

-- Daily usage counters per user (no amounts): Mini App opens and bot messages.
CREATE TABLE activity (
    user_id  BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day      DATE   NOT NULL,
    opens    INT    NOT NULL DEFAULT 0,
    bot_msgs INT    NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);
CREATE INDEX activity_day ON activity (day);

CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      JSONB       NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
