-- Gas Academy: final-test results and certificates, one row per user and level.
-- Written and read only by server functions with service_role; never exposed to browser roles.
-- Rollback: DROP TABLE public.academy_certificates;

CREATE TABLE IF NOT EXISTS public.academy_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_code text NOT NULL UNIQUE,
  user_id text NOT NULL,
  email text,
  full_name text NOT NULL,
  level integer NOT NULL CHECK (level >= 1),
  score integer NOT NULL,
  total integer NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  passed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, level)
);

ALTER TABLE public.academy_certificates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academy_certificates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.academy_certificates TO service_role;

COMMENT ON TABLE public.academy_certificates IS
  'Gas Academy certificates; one row per user and level, written by the final-test server function.';
