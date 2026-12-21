-- dyar_migration: 006_finance
-- Additive finance tables only. No posting, tax, or recognition rules.

CREATE TABLE IF NOT EXISTS public.gl_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  parent_id uuid REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,
  name text NOT NULL,
  account_type text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fiscal_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stage_budget_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  currency char(3) NOT NULL,
  estimated_cost numeric(20,4) NOT NULL,
  approved_customer_amount numeric(20,4),
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stage_id, revision_no)
);

CREATE TABLE IF NOT EXISTS public.stage_cost_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_stage_id uuid NOT NULL REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  target_stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  source_budget_id uuid NOT NULL REFERENCES public.stage_budget_versions(id) ON DELETE RESTRICT,
  amount numeric(20,4) NOT NULL,
  currency char(3) NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  stage_id uuid NOT NULL REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  issued_on date,
  due_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.customer_invoices(id) ON DELETE RESTRICT,
  contract_line_id uuid REFERENCES public.contract_lines(id) ON DELETE RESTRICT,
  description text NOT NULL,
  quantity numeric(18,4) NOT NULL,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supplier_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  invoice_number text NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  issued_on date NOT NULL,
  due_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS public.supplier_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.supplier_invoices(id) ON DELETE RESTRICT,
  po_line_id uuid REFERENCES public.purchase_order_lines(id) ON DELETE RESTRICT,
  receipt_line_id uuid REFERENCES public.goods_receipt_lines(id) ON DELETE RESTRICT,
  description text NOT NULL,
  quantity numeric(18,4) NOT NULL,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contractor_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  amount numeric(20,4) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  campaign_id uuid REFERENCES public.ad_campaigns(id) ON DELETE RESTRICT,
  description text NOT NULL,
  currency char(3) NOT NULL,
  amount numeric(20,4) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  incurred_on date NOT NULL,
  source_file_id uuid REFERENCES public.files(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gl_account_id uuid NOT NULL REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,
  name text NOT NULL,
  account_kind text NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  contractor_id uuid REFERENCES public.contractors(id) ON DELETE RESTRICT,
  direction text NOT NULL,
  currency char(3) NOT NULL,
  amount numeric(20,4) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  paid_at timestamptz,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  customer_invoice_id uuid REFERENCES public.customer_invoices(id) ON DELETE RESTRICT,
  supplier_invoice_id uuid REFERENCES public.supplier_invoices(id) ON DELETE RESTRICT,
  contractor_claim_id uuid REFERENCES public.contractor_claims(id) ON DELETE RESTRICT,
  expense_id uuid REFERENCES public.expenses(id) ON DELETE RESTRICT,
  amount numeric(20,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  period_id uuid NOT NULL REFERENCES public.fiscal_periods(id) ON DELETE RESTRICT,
  entry_date date NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  reversal_of_id uuid REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  posted_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  contractor_id uuid REFERENCES public.contractors(id) ON DELETE RESTRICT,
  debit numeric(20,4) NOT NULL DEFAULT 0,
  credit numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_valuations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_movement_id uuid NOT NULL REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  value numeric(20,4) NOT NULL,
  valuation_method text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
