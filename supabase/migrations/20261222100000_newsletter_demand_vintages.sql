-- Full demand-forecast curve of every sent newsletter (today .. D+6), insert-only: the first
-- stored vintage of a day is kept, so a retry or re-render never overwrites what was sent.
-- Read by the next issue to show forecast revisions for the same target gas day.
CREATE TABLE IF NOT EXISTS public.newsletter_demand_vintages (
  made_on date NOT NULL,
  target_day date NOT NULL,
  horizon smallint NOT NULL CHECK (horizon BETWEEN 0 AND 14),
  demand_mcm numeric(10,3) NOT NULL,
  temperature_c numeric(6,2),
  model_version text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (made_on, target_day)
);
GRANT SELECT, INSERT ON public.newsletter_demand_vintages TO service_role;
ALTER TABLE public.newsletter_demand_vintages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_demand_vintages FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.newsletter_demand_vintages IS
  'Serbian demand forecast curve as sent in the newsletter on made_on (insert-only vintages).';

NOTIFY pgrst, 'reload schema';
