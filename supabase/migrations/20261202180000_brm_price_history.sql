-- Arbitrage tab: allow BRM (Romania) day-ahead prices in hub_price_history, imported from a
-- user's file and converted from RON to EUR/MWh at the BNR rate of each trading day.
-- Only widens the allowed hub list; no existing row changes.
-- Rollback: delete the BRM / BRM_MA rows, then restore the previous list
-- ('TTF', 'CEGH', 'BGH', 'CEEGEX', 'TTF_MA', 'CEGH_MA', 'BGH_MA', 'CEEGEX_MA').

ALTER TABLE public.hub_price_history DROP CONSTRAINT IF EXISTS hub_price_history_hub_check;
ALTER TABLE public.hub_price_history
  ADD CONSTRAINT hub_price_history_hub_check CHECK (
    hub IN (
      'TTF', 'CEGH', 'BGH', 'CEEGEX', 'BRM',
      'TTF_MA', 'CEGH_MA', 'BGH_MA', 'CEEGEX_MA', 'BRM_MA'
    )
  );
