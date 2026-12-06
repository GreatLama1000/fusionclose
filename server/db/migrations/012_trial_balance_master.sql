-- Financial Data Layer: one trial balance per legal entity per TB period, its account lines held as jsonb.
--   lines: [{ "lcoa": "1010", "description": "Cash at bank", "bu": "Treasury", "amount": 6204000 }, …]
--   amount is the net balance: positive = debit, negative = credit; a balanced TB nets to nil.
-- The totals are worked out by the service on every save so lists never have to open the jsonb.

CREATE TABLE IF NOT EXISTS trial_balance_master (
    tb_id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id     uuid NOT NULL REFERENCES project_details (period_id),
    le_code       text NOT NULL,
    -- the period the balances are for: 2026-07 (month), 2026-Q3, 2026-H1, FY2026
    tb_period     text NOT NULL
                  CHECK (tb_period ~ '^(\d{4}-(0[1-9]|1[0-2])|\d{4}-Q[1-4]|\d{4}-H[12]|FY\d{4})$'),
    lines         jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
    line_count    integer NOT NULL CHECK (line_count >= 0),
    total_debit   numeric(20, 2) NOT NULL CHECK (total_debit >= 0),
    total_credit  numeric(20, 2) NOT NULL CHECK (total_credit >= 0),
    net_amount    numeric(20, 2) NOT NULL,
    is_balanced   boolean NOT NULL,
    source_file   text CHECK (source_file IS NULL OR length(source_file) <= 255),
    uploaded_by   text,
    -- bumped each time the same entity + TB period is uploaded again
    version       integer NOT NULL DEFAULT 1,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    -- one TB per entity per TB period within a project period
    CONSTRAINT trial_balance_master_entity_period_uq UNIQUE (period_id, le_code, tb_period),
    -- the entity must be in this project period's Legal Entity Master; LE Code renames follow
    CONSTRAINT trial_balance_master_entity_fk FOREIGN KEY (period_id, le_code)
        REFERENCES legal_entity_master (period_id, le_code) ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS trial_balance_master_period_idx ON trial_balance_master (period_id, tb_period);
-- finds the TBs that carry an account, e.g. lines @> '[{"lcoa": "1010"}]'
CREATE INDEX IF NOT EXISTS trial_balance_master_lines_gin ON trial_balance_master USING gin (lines jsonb_path_ops);
