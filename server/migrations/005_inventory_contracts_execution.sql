-- dyar_migration: 005_inventory_contracts_execution
-- Additive stock, customer-quote, contract, workflow, and QC tables.
-- Does not recreate prototype tasks, notifications, snags, daily_site_reports, or inspection_requests.

CREATE TABLE IF NOT EXISTS public.stock_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  transaction_type text NOT NULL,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  receipt_id uuid REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  reversal_of_id uuid REFERENCES public.stock_transactions(id) ON DELETE RESTRICT,
  posted_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  status text NOT NULL DEFAULT 'draft',
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.stock_transactions(id) ON DELETE RESTRICT,
  receipt_line_id uuid REFERENCES public.goods_receipt_lines(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  from_location_id uuid REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  to_location_id uuid REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  quantity_base numeric(18,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  counted_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  counted_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id uuid NOT NULL REFERENCES public.stock_counts(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  expected_quantity numeric(18,4) NOT NULL,
  counted_quantity numeric(18,4) NOT NULL,
  adjustment_transaction_id uuid REFERENCES public.stock_transactions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (count_id, product_id)
);

CREATE TABLE IF NOT EXISTS public.customer_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  boq_version_id uuid REFERENCES public.boq_versions(id) ON DELETE RESTRICT,
  quote_code text NOT NULL,
  revision_no integer NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  valid_until date,
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  sent_document_version_id uuid REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quote_code, revision_no)
);

CREATE TABLE IF NOT EXISTS public.customer_quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  boq_line_id uuid REFERENCES public.boq_lines(id) ON DELETE RESTRICT,
  description text NOT NULL,
  quantity numeric(18,4) NOT NULL,
  uom_id uuid REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  project_id bigint REFERENCES public.projects(id) ON DELETE RESTRICT,
  quote_id uuid REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  channel text NOT NULL,
  direction text NOT NULL,
  external_message_id text,
  evidence_file_id uuid REFERENCES public.files(id) ON DELETE RESTRICT,
  recorded_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_quote_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  communication_id uuid NOT NULL REFERENCES public.customer_communications(id) ON DELETE RESTRICT,
  decision text NOT NULL,
  recorded_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  source_ai_run_id uuid REFERENCES public.ai_runs(id) ON DELETE RESTRICT,
  decided_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  accepted_quote_id uuid REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  signed_document_version_id uuid REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  signed_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contract_addenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  addendum_no integer NOT NULL,
  accepted_quote_id uuid REFERENCES public.customer_quotes(id) ON DELETE RESTRICT,
  signed_document_version_id uuid REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft',
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, addendum_no)
);

CREATE TABLE IF NOT EXISTS public.contract_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE RESTRICT,
  addendum_id uuid REFERENCES public.contract_addenda(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  description text NOT NULL,
  quantity numeric(18,4) NOT NULL,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  contractor_id uuid NOT NULL REFERENCES public.contractors(id) ON DELETE RESTRICT,
  scope text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inspection_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id bigint NOT NULL REFERENCES public.inspection_requests(id) ON DELETE RESTRICT,
  description text NOT NULL,
  result text NOT NULL DEFAULT 'na',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stage_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  document_version_id uuid REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  handed_over_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stage_id, revision_no)
);

CREATE TABLE IF NOT EXISTS public.workflow_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint REFERENCES public.projects(id) ON DELETE RESTRICT,
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  subject_revision integer,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workflow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.workflow_cases(id) ON DELETE RESTRICT,
  sequence_no integer NOT NULL,
  required_role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  assigned_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending',
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS public.approval_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  step_id uuid NOT NULL REFERENCES public.workflow_steps(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  decision text NOT NULL,
  notes text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
