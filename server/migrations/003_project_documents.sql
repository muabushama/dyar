-- dyar_migration: 003_project_documents
-- Additive ERD v0.2 project, survey, document, AI, and BOQ tables.
-- Prototype projects/leads/drawing_requests stay bigint; new FKs follow those keys.

CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id, role_id)
);

CREATE TABLE IF NOT EXISTS public.project_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  sequence_no integer NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'planned',
  planned_start date,
  planned_end date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS public.site_surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  engineer_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  completed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.survey_schedule_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id uuid NOT NULL REFERENCES public.site_surveys(id) ON DELETE RESTRICT,
  previous_at timestamptz,
  proposed_at timestamptz NOT NULL,
  requested_by_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  request_source text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  decided_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  name text NOT NULL,
  room_type text,
  area_m2 numeric(18,4),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL,
  sha256 text,
  uploaded_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  scan_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.project_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  document_type text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.project_documents(id) ON DELETE RESTRICT,
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, revision_no)
);

CREATE TABLE IF NOT EXISTS public.survey_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id uuid NOT NULL REFERENCES public.site_surveys(id) ON DELETE RESTRICT,
  document_version_id uuid NOT NULL REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (survey_id, document_version_id)
);

CREATE TABLE IF NOT EXISTS public.drawing_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drawing_request_id bigint NOT NULL REFERENCES public.drawing_requests(id) ON DELETE RESTRICT,
  document_version_id uuid NOT NULL REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (drawing_request_id, revision_no)
);

CREATE TABLE IF NOT EXISTS public.ai_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint REFERENCES public.projects(id) ON DELETE RESTRICT,
  initiated_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  task_type text NOT NULL,
  model_name text,
  status text NOT NULL DEFAULT 'queued',
  input_fingerprint text,
  output_summary jsonb,
  error_summary text,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_run_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ai_run_id uuid NOT NULL REFERENCES public.ai_runs(id) ON DELETE RESTRICT,
  document_version_id uuid NOT NULL REFERENCES public.document_versions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ai_run_id, document_version_id)
);

CREATE TABLE IF NOT EXISTS public.units_of_measure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES public.product_categories(id) ON DELETE RESTRICT,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL UNIQUE,
  category_id uuid NOT NULL REFERENCES public.product_categories(id) ON DELETE RESTRICT,
  base_uom_id uuid NOT NULL REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  name text NOT NULL,
  brand text,
  specifications jsonb,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.room_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  trade text NOT NULL,
  description text NOT NULL,
  location_detail text,
  quantity numeric(18,4),
  uom_id uuid REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.boq_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id bigint NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  stage_id uuid REFERENCES public.project_stages(id) ON DELETE RESTRICT,
  version_no integer NOT NULL,
  source_ai_run_id uuid REFERENCES public.ai_runs(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft',
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version_no)
);

CREATE TABLE IF NOT EXISTS public.boq_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  boq_version_id uuid NOT NULL REFERENCES public.boq_versions(id) ON DELETE RESTRICT,
  room_requirement_id uuid REFERENCES public.room_requirements(id) ON DELETE RESTRICT,
  product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  description text NOT NULL,
  uom_id uuid NOT NULL REFERENCES public.units_of_measure(id) ON DELETE RESTRICT,
  quantity numeric(18,4) NOT NULL,
  confidence numeric(5,4),
  measurement_basis text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.units_of_measure (code, name)
VALUES
  ('EA', 'Each'),
  ('M', 'Meter'),
  ('M2', 'Square meter'),
  ('M3', 'Cubic meter'),
  ('KG', 'Kilogram'),
  ('TON', 'Tonne'),
  ('L', 'Liter'),
  ('SET', 'Set')
ON CONFLICT (code) DO NOTHING;
