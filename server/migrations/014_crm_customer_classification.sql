-- dyar_migration: 014_crm_customer_classification
-- Seed missing customer classification lookups used by CRM intake.
-- Additive. Not in production REQUIRED_MIGRATIONS.

INSERT INTO public.crm_lookup_values (category, code, ar_name, en_name, sort_order) VALUES
  ('customer_classification', 'individual', 'فرد', 'Individual', 10),
  ('customer_classification', 'company', 'شركة', 'Company', 20),
  ('finishing_condition', 'plaster', 'على المحارة', 'Plastered', 15)
ON CONFLICT (category, code) DO NOTHING;
