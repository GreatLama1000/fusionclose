-- Every trial balance carries its client's tenant_id, taken from the project_details row of its period_id.
-- New and re-uploaded TBs get it on save (server/repositories/trialBalanceRepository.ts).

ALTER TABLE trial_balance_master ADD COLUMN tenant_id uuid;

-- backfill the TBs already filed, across all periods
UPDATE trial_balance_master tb
   SET tenant_id = pd.tenant_id
  FROM project_details pd
 WHERE pd.period_id = tb.period_id;

ALTER TABLE trial_balance_master
    ALTER COLUMN tenant_id SET NOT NULL,
    -- the tenant must be the one that owns the period
    ADD CONSTRAINT trial_balance_master_tenant_period_fk FOREIGN KEY (tenant_id, period_id)
        REFERENCES project_details (tenant_id, period_id);

CREATE INDEX trial_balance_master_tenant_idx ON trial_balance_master (tenant_id, period_id);
