-- dyar_migration: 017_core_values_acknowledgements
-- Additive daily Core Values acknowledgement. Numbered 017 because 016_hr_staff_create
-- is already on main and origin/feature/hr. Project Management branches still sit at 011.

CREATE TABLE IF NOT EXISTS public.core_values_acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  business_date date NOT NULL,
  values_version text NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT core_values_acknowledgements_user_date_version_key
    UNIQUE (user_id, business_date, values_version)
);

CREATE INDEX IF NOT EXISTS core_values_acknowledgements_user_date_idx
  ON public.core_values_acknowledgements (user_id, business_date DESC);
