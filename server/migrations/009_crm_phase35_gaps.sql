-- dyar_migration: 009_crm_phase35_gaps
-- Additive CRM API support for Phase 3.5 milestone 2.
-- Does not alter 000–008. Engineering must not reuse 009. Coordinate later numbers from 010.

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS leads_archived_idx ON public.leads (archived_at);

INSERT INTO public.permissions (code, module, action, ar_name, en_name, is_sensitive)
VALUES ('leads.archive', 'leads', 'archive', 'أرشفة عميل محتمل', 'Archive leads', false)
ON CONFLICT (code) DO UPDATE SET
  module = excluded.module,
  action = excluded.action,
  ar_name = excluded.ar_name,
  en_name = excluded.en_name,
  is_sensitive = excluded.is_sensitive,
  updated_at = now();

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'leads.archive'
WHERE r.code IN ('system_root', 'ceo', 'sales_mgr')
ON CONFLICT (role_id, permission_id) DO NOTHING;
