-- dyar_migration: 015_crm_unit_types
-- Seed unit types used by CRM intake. Additive. Not in REQUIRED_MIGRATIONS.

INSERT INTO public.crm_lookup_values (category, code, ar_name, en_name, sort_order) VALUES
  ('unit_type', 'villa', 'فيلا', 'Villa', 10),
  ('unit_type', 'townhouse', 'تاون هاوس', 'Townhouse', 20),
  ('unit_type', 'apartment', 'شقة', 'Apartment', 30),
  ('unit_type', 'duplex', 'دوبلكس', 'Duplex', 40)
ON CONFLICT (category, code) DO UPDATE SET
  ar_name = excluded.ar_name,
  en_name = excluded.en_name,
  sort_order = excluded.sort_order;
