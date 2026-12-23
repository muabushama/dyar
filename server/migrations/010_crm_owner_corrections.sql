-- dyar_migration: 010_crm_owner_corrections
-- Additive CRM attribution and follow-up fields for owner UX corrections.
-- Does not rewrite 000–009. Does not backfill or alter historical business rows.
-- Engineering must not reuse 010. Coordinate later numbers from 011.
-- Apply only after explicit owner approval: npm run migrate --prefix server

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.ad_campaigns(id);

CREATE INDEX IF NOT EXISTS customers_campaign_idx ON public.customers (campaign_id);

ALTER TABLE public.ad_campaigns
  ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.lead_follow_ups
  ADD COLUMN IF NOT EXISTS follow_time time,
  ADD COLUMN IF NOT EXISTS channel text,
  ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id);

CREATE INDEX IF NOT EXISTS lead_follow_ups_assigned_idx ON public.lead_follow_ups (assigned_user_id);
