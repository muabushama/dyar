-- dyar_migration: 018_project_management_core
-- Additive Project Management core. Numbered 018 because 017_core_values_acknowledgements
-- is on main. Does not invent payment actuals or alter contracts/BOQ/addenda.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS planned_start date,
  ADD COLUMN IF NOT EXISTS planned_end date;

ALTER TABLE public.project_stages
  ADD COLUMN IF NOT EXISTS ar_name text,
  ADD COLUMN IF NOT EXISTS en_name text,
  ADD COLUMN IF NOT EXISTS responsible_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS progress numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS blocker_note text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS handed_over_at timestamptz,
  ADD COLUMN IF NOT EXISTS handed_over_by_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

UPDATE public.project_stages
   SET ar_name = coalesce(nullif(ar_name, ''), name),
       en_name = coalesce(nullif(en_name, ''), name)
 WHERE ar_name IS NULL OR en_name IS NULL OR ar_name = '' OR en_name = '';

UPDATE public.project_stages
   SET status = 'pending'
 WHERE status IS NULL OR status = 'planned' OR status NOT IN ('pending', 'in_progress', 'completed', 'blocked');

ALTER TABLE public.project_stages
  ALTER COLUMN ar_name SET NOT NULL,
  ALTER COLUMN en_name SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_stages_status_check'
  ) THEN
    ALTER TABLE public.project_stages
      ADD CONSTRAINT project_stages_status_check
      CHECK (status = ANY (ARRAY['pending','in_progress','completed','blocked']));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_stages_progress_check'
  ) THEN
    ALTER TABLE public.project_stages
      ADD CONSTRAINT project_stages_progress_check
      CHECK (progress >= 0 AND progress <= 100);
  END IF;
END
$$;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS project_id bigint REFERENCES public.projects(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS assignee_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS project_stages_project_seq_idx
  ON public.project_stages (project_id, sequence_no);
CREATE INDEX IF NOT EXISTS project_stages_responsible_idx
  ON public.project_stages (responsible_user_id);
CREATE INDEX IF NOT EXISTS tasks_project_id_idx
  ON public.tasks (project_id);
CREATE INDEX IF NOT EXISTS tasks_assignee_user_idx
  ON public.tasks (assignee_user_id);
CREATE INDEX IF NOT EXISTS projects_planned_start_idx
  ON public.projects (planned_start);
