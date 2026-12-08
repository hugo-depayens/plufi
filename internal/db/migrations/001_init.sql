-- Users are Telegram accounts; id is the Telegram user id.
CREATE TABLE users (
    id                BIGINT PRIMARY KEY,
    first_name        TEXT        NOT NULL DEFAULT '',
    last_name         TEXT        NOT NULL DEFAULT '',
    username          TEXT        NOT NULL DEFAULT '',
    photo_url         TEXT        NOT NULL DEFAULT '',
    language          TEXT        NOT NULL DEFAULT 'ru',
    theme             TEXT        NOT NULL DEFAULT 'system',
    currency          TEXT        NOT NULL DEFAULT 'RUB',
    timezone          TEXT        NOT NULL DEFAULT 'Europe/Moscow',
    monthly_report    BOOLEAN     NOT NULL DEFAULT TRUE,
    last_report_month TEXT        NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categories (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       TEXT        NOT NULL CHECK (kind IN ('expense', 'income')),
    name       TEXT        NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
    emoji      TEXT        NOT NULL DEFAULT '',
    color      TEXT        NOT NULL DEFAULT '#8E8E93',
    position   INT         NOT NULL DEFAULT 0,
    archived   BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX categories_user_kind_name ON categories (user_id, kind, lower(name));

-- A debt is money borrowed from someone (borrowed) or lent to someone (lent).
-- Money movements of a debt are transactions with debt_id set:
--   borrowed: income = money received, expense = repayment
--   lent:     expense = money given,   income  = money returned
CREATE TABLE debts (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    direction    TEXT        NOT NULL CHECK (direction IN ('borrowed', 'lent')),
    counterparty TEXT        NOT NULL CHECK (length(counterparty) BETWEEN 1 AND 64),
    amount       BIGINT      NOT NULL CHECK (amount > 0),
    note         TEXT        NOT NULL DEFAULT '',
    due_date     DATE,
    closed_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX debts_user ON debts (user_id, created_at DESC);

-- Amounts are in minor units (kopecks, cents) of the user's currency.
CREATE TABLE transactions (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL CHECK (kind IN ('expense', 'income')),
    amount      BIGINT      NOT NULL CHECK (amount > 0),
    category_id BIGINT      REFERENCES categories (id) ON DELETE SET NULL,
    debt_id     BIGINT      REFERENCES debts (id) ON DELETE CASCADE,
    note        TEXT        NOT NULL DEFAULT '',
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX transactions_user_time ON transactions (user_id, occurred_at DESC);
CREATE INDEX transactions_category ON transactions (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX transactions_debt ON transactions (debt_id) WHERE debt_id IS NOT NULL;
