-- dyar_migration: 004_catalog_procurement
-- Additive catalog, supplier, RFQ, PO, and goods-receipt tables. No posting rules.

CREATE TABLE IF NOT EXISTS public.product_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, file_id)
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  phone text,
  email text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supplier_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  supplier_sku text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, product_id)
);

CREATE TABLE IF NOT EXISTS public.material_request_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id bigint NOT NULL REFERENCES public.material_requests(id) ON DELETE RESTRICT,
  boq_line_id uuid REFERENCES public.boq_lines(id) ON DELETE RESTRICT,
  product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  uom_id uuid REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rfqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft',
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rfq_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_id uuid NOT NULL REFERENCES public.rfqs(id) ON DELETE RESTRICT,
  material_request_line_id uuid REFERENCES public.material_request_lines(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  uom_id uuid NOT NULL REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rfq_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_id uuid NOT NULL REFERENCES public.rfqs(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  sent_at timestamptz,
  status text NOT NULL DEFAULT 'invited',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rfq_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS public.supplier_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_supplier_id uuid NOT NULL REFERENCES public.rfq_suppliers(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  source_file_id uuid REFERENCES public.files(id) ON DELETE RESTRICT,
  source_ai_run_id uuid REFERENCES public.ai_runs(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  valid_until date,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rfq_supplier_id, revision_no)
);

CREATE TABLE IF NOT EXISTS public.supplier_quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.supplier_quotes(id) ON DELETE RESTRICT,
  rfq_line_id uuid NOT NULL REFERENCES public.rfq_lines(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  delivery_days integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quote_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_quote_line_id uuid NOT NULL REFERENCES public.supplier_quote_lines(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  decided_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reason text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  delivery_location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  ordered_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  award_id uuid REFERENCES public.quote_awards(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  uom_id uuid NOT NULL REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  unit_price numeric(20,6) NOT NULL,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  purchase_order_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  received_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.goods_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  po_line_id uuid NOT NULL REFERENCES public.purchase_order_lines(id) ON DELETE RESTRICT,
  accepted_quantity numeric(18,4) NOT NULL DEFAULT 0,
  rejected_quantity numeric(18,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
