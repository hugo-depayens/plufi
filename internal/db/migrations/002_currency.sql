-- Uzbek sum is the base currency; amounts may be entered in another currency
-- (orig_*) and are converted at the Central Bank of Uzbekistan rate.
ALTER TABLE users ALTER COLUMN currency SET DEFAULT 'UZS';
ALTER TABLE users ADD COLUMN second_currency TEXT NOT NULL DEFAULT 'USD';

ALTER TABLE transactions ADD COLUMN orig_amount BIGINT CHECK (orig_amount > 0);
ALTER TABLE transactions ADD COLUMN orig_currency TEXT;

-- Official CBU rates: how many sum one unit of ccy costs on that date.
CREATE TABLE fx_rates (
    ccy   TEXT           NOT NULL,
    date  DATE           NOT NULL,
    rate  NUMERIC(20, 6) NOT NULL,
    diff  NUMERIC(20, 6) NOT NULL DEFAULT 0,
    PRIMARY KEY (ccy, date)
);
