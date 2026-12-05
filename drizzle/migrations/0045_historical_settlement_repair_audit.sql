CREATE TABLE public.historical_settlement_repairs (
 campaign text NOT NULL,
 round_id uuid NOT NULL,
 authorized_by_profile_id uuid NOT NULL REFERENCES public.profiles(id),
 authorization_note text NOT NULL,
 snapshot_before jsonb NOT NULL,
 snapshot_after jsonb NOT NULL,
 ledger_before jsonb NOT NULL,
 inserted_ledger_ids uuid[] NOT NULL DEFAULT '{}',
 evidence jsonb NOT NULL,
 applied_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (campaign, round_id)
);
GRANT ALL ON TABLE public.historical_settlement_repairs TO service_role;
REVOKE ALL ON TABLE public.historical_settlement_repairs FROM PUBLIC, anon, authenticated;
ALTER TABLE public.historical_settlement_repairs ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_only ON public.historical_settlement_repairs FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMENT ON TABLE public.historical_settlement_repairs IS 'Private before/after evidence for explicitly owner-authorized, scoped legacy settlement repairs. Not a client mutation API.';