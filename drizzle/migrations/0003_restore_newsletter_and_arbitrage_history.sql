CREATE TABLE IF NOT EXISTS public.hub_price_history (
  hub text NOT NULL,
  delivery_date date NOT NULL,
  price_eur_mwh numeric(12,4) NOT NULL CHECK (price_eur_mwh > 0 AND price_eur_mwh < 1000),
  final boolean NOT NULL,
  label text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hub, delivery_date)
);
GRANT SELECT, INSERT, UPDATE ON public.hub_price_history TO service_role;
ALTER TABLE public.hub_price_history DROP CONSTRAINT IF EXISTS hub_price_history_hub_check;
ALTER TABLE public.hub_price_history
  ADD CONSTRAINT hub_price_history_hub_check CHECK (
    hub IN ('TTF', 'CEGH', 'BGH', 'CEEGEX', 'TTF_MA', 'CEGH_MA', 'BGH_MA', 'CEEGEX_MA')
  );
ALTER TABLE public.hub_price_history
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'fetched'
  CHECK (source IN ('fetched', 'import'));

CREATE TABLE IF NOT EXISTS public.newsletter_d1_forecasts (
  made_on date NOT NULL,
  forecast_for date NOT NULL,
  net_mcm numeric(10,3) NOT NULL,
  demand_mcm numeric(10,3),
  temperature_c numeric(6,2),
  kkd_booked_mcm numeric(10,3),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (made_on, forecast_for)
);
GRANT SELECT, INSERT, UPDATE ON public.newsletter_d1_forecasts TO service_role;

CREATE TABLE IF NOT EXISTS public.arbitrage_forecasts (
  made_on date NOT NULL,
  target_date date NOT NULL,
  series text NOT NULL CHECK (series IN ('spread', 'BGH', 'CEEGEX')),
  model text NOT NULL,
  p50 numeric(12,4) NOT NULL,
  lo numeric(12,4) NOT NULL,
  hi numeric(12,4) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (made_on, target_date, series, model)
);
GRANT SELECT, INSERT, UPDATE ON public.arbitrage_forecasts TO service_role;

ALTER TABLE public.hub_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_d1_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arbitrage_forecasts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hub_price_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.newsletter_d1_forecasts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.arbitrage_forecasts FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';