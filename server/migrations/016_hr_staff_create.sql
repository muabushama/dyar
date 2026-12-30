-- dyar_migration: 016_hr_staff_create
-- Additive: staff display codes and create permission. Does not alter existing staff rows.

INSERT INTO public.id_counters (entity, last_value, prefix, pad_width)
VALUES ('staff', 0, 'STF-', 3)
ON CONFLICT (entity) DO NOTHING;

INSERT INTO public.permissions (code, module, action, ar_name, en_name, is_sensitive)
VALUES ('hr.create', 'hr', 'create', 'إضافة موظف', 'Create staff', false)
ON CONFLICT (code) DO UPDATE SET
  module = excluded.module,
  action = excluded.action,
  ar_name = excluded.ar_name,
  en_name = excluded.en_name,
  is_sensitive = excluded.is_sensitive,
  updated_at = now();
