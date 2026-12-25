-- dyar_migration: 011_technical_office
-- Additive Technical Office on existing drawing_requests / drawing_revisions,
-- site_surveys, rooms, room_requirements, boq_versions, and boq_lines.
-- Does not create a parallel drawings family. Historical drawing_requests rows stay.
-- Do not apply to production until the owner authorizes migrate.
-- Does not drop live data, weaken RLS, or grant CREATE on public.

INSERT INTO public.id_counters (entity, last_value, prefix, pad_width) VALUES
  ('site_surveys', 0, 'SRV-', 3),
  ('boq_documents', 0, 'BOQ-', 3)
ON CONFLICT (entity) DO NOTHING;

INSERT INTO public.crm_lookup_values (category, code, ar_name, en_name, sort_order) VALUES
  ('drawing_kind', '2d', 'ثنائي الأبعاد', '2D', 10),
  ('drawing_kind', '3d', 'ثلاثي الأبعاد', '3D', 20),
  ('drawing_discipline', 'architectural', 'معماري', 'Architectural', 10),
  ('drawing_discipline', 'electrical', 'كهرباء', 'Electrical', 20),
  ('drawing_discipline', 'plumbing', 'صحي', 'Plumbing', 30),
  ('drawing_discipline', 'interior', 'تصميم داخلي', 'Interior design', 40),
  ('drawing_discipline', 'other', 'أخرى', 'Other', 90),
  ('survey_status', 'proposed', 'موعد مقترح', 'Proposed', 10),
  ('survey_status', 'pending_approval', 'بانتظار الاعتماد', 'Pending approval', 20),
  ('survey_status', 'scheduled', 'معتمد ومجدول', 'Approved scheduled', 30),
  ('survey_status', 'completed', 'مكتمل', 'Completed', 40),
  ('survey_status', 'cancelled', 'ملغى', 'Cancelled', 50),
  ('room_type', 'living', 'معيشة', 'Living', 10),
  ('room_type', 'bedroom', 'غرفة نوم', 'Bedroom', 20),
  ('room_type', 'kitchen', 'مطبخ', 'Kitchen', 30),
  ('room_type', 'bathroom', 'حمام', 'Bathroom', 40),
  ('room_type', 'other', 'أخرى', 'Other', 90),
  ('requirement_category', 'finishing', 'تشطيب', 'Finishing', 10),
  ('requirement_category', 'furniture', 'أثاث', 'Furniture', 20),
  ('requirement_category', 'mep', 'كهرباء وسباكة', 'MEP', 30),
  ('requirement_category', 'other', 'أخرى', 'Other', 90),
  ('quantity_source', 'drawing', 'من الرسمة', 'From drawing', 10),
  ('quantity_source', 'survey', 'من المعاينة', 'From survey', 20),
  ('quantity_source', 'requirement', 'من المتطلبات', 'From requirement', 30),
  ('quantity_source', 'manual', 'إدخال يدوي', 'Manual', 40),
  ('boq_work_category', 'finishing', 'تشطيب', 'Finishing', 10),
  ('boq_work_category', 'civil', 'مدني', 'Civil', 20),
  ('boq_work_category', 'electrical', 'كهرباء', 'Electrical', 30),
  ('boq_work_category', 'plumbing', 'صحي', 'Plumbing', 40)
ON CONFLICT (category, code) DO NOTHING;

ALTER TABLE public.site_surveys
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS registered_area_m2 numeric(18,4),
  ADD COLUMN IF NOT EXISTS measured_area_m2 numeric(18,4),
  ADD COLUMN IF NOT EXISTS floor_notes text,
  ADD COLUMN IF NOT EXISTS wall_notes text,
  ADD COLUMN IF NOT EXISTS electrical_notes text,
  ADD COLUMN IF NOT EXISTS plumbing_notes text,
  ADD COLUMN IF NOT EXISTS general_notes text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

UPDATE public.site_surveys
   SET code = 'SRV-LEGACY-' || id::text
 WHERE code IS NULL;

ALTER TABLE public.site_surveys ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS site_surveys_code_uidx ON public.site_surveys (code);
CREATE INDEX IF NOT EXISTS site_surveys_project_status_idx ON public.site_surveys (project_id, status, scheduled_at);

ALTER TABLE public.site_surveys DROP CONSTRAINT IF EXISTS site_surveys_status_check;
ALTER TABLE public.site_surveys DROP CONSTRAINT IF EXISTS site_surveys_status_chk;
ALTER TABLE public.site_surveys
  ADD CONSTRAINT site_surveys_status_chk
  CHECK (status IN ('proposed', 'pending_approval', 'scheduled', 'completed', 'cancelled'));

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS unit_id uuid REFERENCES public.units(id) ON DELETE RESTRICT;

ALTER TABLE public.room_requirements
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS drawing_request_id bigint REFERENCES public.drawing_requests(id) ON DELETE RESTRICT;

ALTER TABLE public.boq_versions
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS handed_off_at timestamptz,
  ADD COLUMN IF NOT EXISTS handed_off_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

UPDATE public.boq_versions
   SET code = 'BOQ-LEGACY-' || id::text
 WHERE code IS NULL;

ALTER TABLE public.boq_versions ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS boq_versions_code_uidx ON public.boq_versions (code);

ALTER TABLE public.boq_versions DROP CONSTRAINT IF EXISTS boq_versions_status_check;
ALTER TABLE public.boq_versions DROP CONSTRAINT IF EXISTS boq_versions_status_chk;
ALTER TABLE public.boq_versions
  ADD CONSTRAINT boq_versions_status_chk
  CHECK (status IN ('draft', 'in_review', 'approved', 'handed_off'));

ALTER TABLE public.boq_lines
  ADD COLUMN IF NOT EXISTS item_code text,
  ADD COLUMN IF NOT EXISTS work_category text,
  ADD COLUMN IF NOT EXISTS drawing_request_id bigint REFERENCES public.drawing_requests(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS notes text;

-- Extend CRM drawing_requests instead of a second drawings table.
ALTER TABLE public.drawing_requests
  ADD COLUMN IF NOT EXISTS project_id bigint REFERENCES public.projects(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS drawing_kind text,
  ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS current_revision_no integer NOT NULL DEFAULT 0;

ALTER TABLE public.drawing_requests ALTER COLUMN lead_id DROP NOT NULL;

UPDATE public.drawing_requests d
   SET project_id = p.id
  FROM public.projects p
 WHERE d.project_id IS NULL
   AND d.lead_id IS NOT NULL
   AND p.lead_id = d.lead_id;

ALTER TABLE public.drawing_requests DROP CONSTRAINT IF EXISTS drawing_requests_status_check;
ALTER TABLE public.drawing_requests DROP CONSTRAINT IF EXISTS drawing_requests_status_chk;
ALTER TABLE public.drawing_requests
  ADD CONSTRAINT drawing_requests_status_chk
  CHECK (status IN ('pending', 'in_review', 'issued', 'draft', 'revision_requested', 'approved'));

ALTER TABLE public.drawing_requests DROP CONSTRAINT IF EXISTS drawing_requests_kind_chk;
ALTER TABLE public.drawing_requests
  ADD CONSTRAINT drawing_requests_kind_chk
  CHECK (drawing_kind IS NULL OR drawing_kind IN ('2d', '3d'));

CREATE INDEX IF NOT EXISTS drawing_requests_project_idx ON public.drawing_requests (project_id, status);

ALTER TABLE public.drawing_revisions
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

-- Runtime grants/RLS are applied by npm run migrate (protectTable), not here.
