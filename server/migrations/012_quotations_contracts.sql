-- dyar_migration: 012_quotations_contracts
-- Additive Quotations & Contracts. Requires 011_technical_office (handed_off BOQ).
-- Reuses customer_quotes, contracts, contract_addenda, contract_lines, communications.
-- Does not apply to production until the owner authorizes migrate.
-- Does not drop live data, weaken RLS, or grant CREATE on public.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'boq_versions'
       AND column_name = 'handed_off_at'
  ) THEN
    RAISE EXCEPTION '012_quotations_contracts requires 011_technical_office';
  END IF;
END $$;

INSERT INTO public.id_counters (entity, last_value, prefix, pad_width) VALUES
  ('pricing_requests', 0, 'PRQ-', 3),
  ('customer_quotes', 0, 'QT-', 3),
  ('contracts', 0, 'CNT-', 3),
  ('contract_addenda', 0, 'ADD-', 3)
ON CONFLICT (entity) DO NOTHING;

INSERT INTO public.crm_lookup_values (category, code, ar_name, en_name, sort_order) VALUES
  ('pricing_request_status', 'pending', 'بانتظار الإسناد', 'Pending', 10),
  ('pricing_request_status', 'assigned', 'مسند', 'Assigned', 20),
  ('pricing_request_status', 'in_progress', 'قيد الإعداد', 'In progress', 30),
  ('pricing_request_status', 'completed', 'مكتمل', 'Completed', 40),
  ('pricing_priority', 'low', 'منخفض', 'Low', 10),
  ('pricing_priority', 'normal', 'عادي', 'Normal', 20),
  ('pricing_priority', 'high', 'مرتفع', 'High', 30),
  ('pricing_priority', 'urgent', 'عاجل', 'Urgent', 40),
  ('pricing_version_status', 'draft', 'مسودة', 'Draft', 10),
  ('pricing_version_status', 'pending_approval', 'بانتظار الاعتماد', 'Pending approval', 20),
  ('pricing_version_status', 'approved', 'معتمد', 'Approved', 30),
  ('quote_status', 'draft', 'مسودة', 'Draft', 10),
  ('quote_status', 'pending_approval', 'بانتظار الاعتماد', 'Pending approval', 20),
  ('quote_status', 'approved', 'معتمد', 'Approved', 30),
  ('quote_status', 'sent', 'مُرسل', 'Sent', 40),
  ('quote_status', 'negotiation', 'تفاوض', 'Negotiation', 50),
  ('quote_status', 'accepted', 'مقبول', 'Accepted', 60),
  ('quote_status', 'rejected', 'مرفوض', 'Rejected', 70),
  ('quote_status', 'expired', 'منتهي', 'Expired', 80),
  ('quote_status', 'superseded', 'مستبدل', 'Superseded', 90),
  ('contract_status', 'draft', 'مسودة', 'Draft', 10),
  ('contract_status', 'pending_approval', 'بانتظار الاعتماد', 'Pending approval', 20),
  ('contract_status', 'approved', 'معتمد', 'Approved', 30),
  ('contract_status', 'confirmed', 'مؤكد', 'Confirmed', 40),
  ('contract_status', 'signed', 'موقع', 'Signed', 50)
ON CONFLICT (category, code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.pricing_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  boq_version_id uuid NOT NULL REFERENCES public.boq_versions(id) ON DELETE RESTRICT,
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.units(id) ON DELETE RESTRICT,
  lead_id bigint REFERENCES public.leads(id) ON DELETE RESTRICT,
  assigned_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  due_on date,
  priority text NOT NULL DEFAULT 'normal',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (boq_version_id),
  CONSTRAINT pricing_requests_status_chk CHECK (status IN ('pending', 'assigned', 'in_progress', 'completed')),
  CONSTRAINT pricing_requests_priority_chk CHECK (priority IN ('low', 'normal', 'high', 'urgent'))
);

CREATE INDEX IF NOT EXISTS pricing_requests_project_status_idx ON public.pricing_requests (project_id, status, due_on);
CREATE INDEX IF NOT EXISTS pricing_requests_assignee_idx ON public.pricing_requests (assigned_user_id, status);

CREATE TABLE IF NOT EXISTS public.pricing_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.pricing_requests(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pricing_request_events_req_idx ON public.pricing_request_events (request_id, created_at);

CREATE TABLE IF NOT EXISTS public.pricing_clarifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.pricing_requests(id) ON DELETE RESTRICT,
  asked_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  question text NOT NULL,
  answer text,
  answered_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pricing_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.pricing_requests(id) ON DELETE RESTRICT,
  version_no integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  notes text NOT NULL DEFAULT '',
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, version_no),
  CONSTRAINT pricing_versions_status_chk CHECK (status IN ('draft', 'pending_approval', 'approved'))
);

CREATE TABLE IF NOT EXISTS public.pricing_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.pricing_versions(id) ON DELETE RESTRICT,
  boq_line_id uuid REFERENCES public.boq_lines(id) ON DELETE RESTRICT,
  item_code text,
  description text NOT NULL,
  work_category text,
  quantity numeric(18,4) NOT NULL,
  uom_id uuid REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  material_cost numeric(20,6) NOT NULL DEFAULT 0,
  labor_cost numeric(20,6) NOT NULL DEFAULT 0,
  other_cost numeric(20,6) NOT NULL DEFAULT 0,
  unit_cost numeric(20,6) NOT NULL DEFAULT 0,
  line_cost numeric(20,6) NOT NULL DEFAULT 0,
  selling_unit_price numeric(20,6) NOT NULL DEFAULT 0,
  line_sell numeric(20,6) NOT NULL DEFAULT 0,
  discount_amount numeric(20,6) NOT NULL DEFAULT 0,
  tax_amount numeric(20,6) NOT NULL DEFAULT 0,
  estimated_profit numeric(20,6) NOT NULL DEFAULT 0,
  supplier_quote_ref text,
  notes text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pricing_lines_version_idx ON public.pricing_lines (version_id, sort_order);

ALTER TABLE public.customer_quotes
  ADD COLUMN IF NOT EXISTS pricing_version_id uuid REFERENCES public.pricing_versions(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS lead_id bigint REFERENCES public.leads(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS scope_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS exclusions_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terms_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS superseded_by_quote_id uuid REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS selling_total numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_total numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_total numeric(20,6) NOT NULL DEFAULT 0;

ALTER TABLE public.customer_quotes DROP CONSTRAINT IF EXISTS customer_quotes_status_chk;
ALTER TABLE public.customer_quotes
  ADD CONSTRAINT customer_quotes_status_chk
  CHECK (status IN (
    'draft', 'pending_approval', 'approved', 'sent', 'negotiation',
    'accepted', 'rejected', 'expired', 'superseded'
  ));

CREATE INDEX IF NOT EXISTS customer_quotes_project_status_idx ON public.customer_quotes (project_id, status);
CREATE INDEX IF NOT EXISTS customer_quotes_pricing_idx ON public.customer_quotes (pricing_version_id);

ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS lead_id bigint REFERENCES public.leads(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS unit_id uuid REFERENCES public.units(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS start_on date,
  ADD COLUMN IF NOT EXISTS expected_delivery_on date,
  ADD COLUMN IF NOT EXISTS scope_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terms_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS exclusions_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contractual_amount numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE public.contracts DROP CONSTRAINT IF EXISTS contracts_status_chk;
ALTER TABLE public.contracts
  ADD CONSTRAINT contracts_status_chk
  CHECK (status IN ('draft', 'pending_approval', 'approved', 'confirmed', 'signed'));

CREATE UNIQUE INDEX IF NOT EXISTS contracts_accepted_quote_uidx
  ON public.contracts (accepted_quote_id)
  WHERE accepted_quote_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.contract_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  sequence_no integer NOT NULL,
  name text NOT NULL,
  due_on date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS public.contract_payment_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  sequence_no integer NOT NULL,
  name text NOT NULL,
  amount numeric(20,6),
  percent numeric(9,4),
  due_on date,
  milestone_id uuid REFERENCES public.contract_milestones(id) ON DELETE RESTRICT,
  conditions text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, sequence_no),
  CONSTRAINT contract_payment_stages_amt_chk CHECK (amount IS NOT NULL OR percent IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS contract_payment_stages_contract_idx ON public.contract_payment_stages (contract_id, sequence_no);

ALTER TABLE public.contract_addenda
  ADD COLUMN IF NOT EXISTS selling_amount numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_amount numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS schedule_impact_days integer,
  ADD COLUMN IF NOT EXISTS customer_request_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE public.contract_addenda DROP CONSTRAINT IF EXISTS contract_addenda_status_chk;
ALTER TABLE public.contract_addenda
  ADD CONSTRAINT contract_addenda_status_chk
  CHECK (status IN ('draft', 'pending_approval', 'approved', 'accepted', 'rejected', 'signed'));

ALTER TABLE public.contract_lines
  ADD COLUMN IF NOT EXISTS cost_unit_price numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS line_cost numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS line_sell numeric(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS uom_id uuid REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS item_code text;

INSERT INTO public.permissions (code, module, action, ar_name, en_name, is_sensitive)
VALUES
  ('quotations.read', 'quotations', 'read', 'عرض عروض الأسعار', 'View quotations', false),
  ('quotations.manage', 'quotations', 'manage', 'إدارة عروض الأسعار', 'Manage quotations', false),
  ('quotations.approve', 'quotations', 'approve', 'اعتماد عروض الأسعار', 'Approve quotations', true),
  ('quotations.send', 'quotations', 'send', 'إرسال عروض الأسعار', 'Send quotations', false),
  ('pricing.read', 'pricing', 'read', 'عرض التسعير', 'View pricing', false),
  ('pricing.manage', 'pricing', 'manage', 'إدارة التسعير', 'Manage pricing', false),
  ('pricing.approve', 'pricing', 'approve', 'اعتماد التسعير', 'Approve pricing', true),
  ('finance.selling.read', 'finance', 'selling', 'عرض أسعار البيع', 'View selling prices', true),
  ('finance.selling.update', 'finance', 'selling_update', 'تعديل أسعار البيع', 'Update selling prices', true),
  ('finance.costs.update', 'finance', 'costs_update', 'تعديل التكاليف', 'Update costs', true)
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
JOIN public.permissions p ON p.code IN (
  'quotations.read', 'quotations.manage', 'quotations.approve', 'quotations.send',
  'pricing.read', 'pricing.manage', 'pricing.approve',
  'contracts.read', 'contracts.manage', 'contracts.approve'
)
WHERE r.code IN ('system_root', 'ceo', 'sales_mgr')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'finance.selling.read', 'finance.selling.update', 'finance.costs.read',
  'finance.costs.update', 'finance.profits.read', 'finance.balances.read'
)
WHERE r.code IN ('system_root', 'ceo', 'finance_mgr')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN ('pricing.read', 'quotations.read', 'contracts.read')
WHERE r.code IN ('tech_mgr', 'pm')
ON CONFLICT (role_id, permission_id) DO NOTHING;
