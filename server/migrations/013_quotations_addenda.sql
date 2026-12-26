-- dyar_migration: 013_quotations_addenda
-- Additive addendum line kinds, source links, and payment-schedule notes.
-- Not in production REQUIRED_MIGRATIONS. Does not overwrite original contract amounts.

ALTER TABLE public.contract_lines
  ADD COLUMN IF NOT EXISTS adjustment_kind text NOT NULL DEFAULT 'add',
  ADD COLUMN IF NOT EXISTS source_line_id uuid REFERENCES public.contract_lines(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source_quote_line_id uuid REFERENCES public.customer_quote_lines(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source_boq_line_id uuid REFERENCES public.boq_lines(id) ON DELETE RESTRICT;

ALTER TABLE public.contract_lines DROP CONSTRAINT IF EXISTS contract_lines_kind_chk;
ALTER TABLE public.contract_lines
  ADD CONSTRAINT contract_lines_kind_chk
  CHECK (adjustment_kind IN ('add', 'deduct', 'qty_adjust', 'replace'));

ALTER TABLE public.contract_addenda
  ADD COLUMN IF NOT EXISTS payment_schedule_impact text NOT NULL DEFAULT '';
