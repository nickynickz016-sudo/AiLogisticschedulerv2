-- ============================================================================
-- WRITER RELOCATIONS — DATABASE INTEGRITY & SCHEMA REPAIR MIGRATION (IDEMPOTENT)
-- Safe to run multiple times in Supabase SQL Editor.
-- Fixes confirmed live issues:
--   1. Missing columns causing silent save/audit failures (jobs.last_edited_by, etc.)
--   2. Trailing spaces / newline characters breaking crew & vehicle matching (881+ rows)
--   3. NULL branch values hidden by branch filters
--   4. Missing indexes on hot query paths (jobs, activity_logs)
--   5. Unsafe ON DELETE CASCADE on inventory item child tables
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADD MISSING COLUMNS (prevents PGRST204 / 42703 schema-mismatch failures)
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.jobs
  ADD COLUMN IF NOT EXISTS last_edited_by text,
  ADD COLUMN IF NOT EXISTS last_edited_at bigint,
  ADD COLUMN IF NOT EXISTS truck_qty integer DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_confirmed boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS sunday_handling text,
  ADD COLUMN IF NOT EXISTS branch text DEFAULT 'UAE';

ALTER TABLE IF EXISTS public.activity_logs
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS affected_summary text,
  ADD COLUMN IF NOT EXISTS branch text DEFAULT 'UAE';

ALTER TABLE IF EXISTS public.surveys
  ADD COLUMN IF NOT EXISTS lost_reason text,
  ADD COLUMN IF NOT EXISTS branch text DEFAULT 'UAE';

ALTER TABLE IF EXISTS public.system_settings
  ADD COLUMN IF NOT EXISTS system_alert text,
  ADD COLUMN IF NOT EXISTS warehouse_daily_job_limits jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS warehouse_default_capacity integer DEFAULT 10;

ALTER TABLE IF EXISTS public.personnel
  ADD COLUMN IF NOT EXISTS branch text DEFAULT 'UAE',
  ADD COLUMN IF NOT EXISTS is_outsource boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS vendor_name text;

ALTER TABLE IF EXISTS public.vehicles
  ADD COLUMN IF NOT EXISTS branch text DEFAULT 'UAE',
  ADD COLUMN IF NOT EXISTS is_outsource boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS vendor_name text;

-- ----------------------------------------------------------------------------
-- 2. CLEAN TRAILING WHITESPACE & NEWLINES ON PERSONNEL, VEHICLES & JOBS
--    Fixes exact-match failures where "ANUJ " or "GIRISH\n" dropped crew highlights
-- ----------------------------------------------------------------------------
UPDATE public.personnel
SET
  name = regexp_replace(btrim(name), '\s+', ' ', 'g'),
  type = CASE
    WHEN type IS NULL THEN NULL
    ELSE regexp_replace(btrim(type), '\s+', ' ', 'g')
  END
WHERE
  name <> regexp_replace(btrim(name), '\s+', ' ', 'g')
  OR (type IS NOT NULL AND type <> regexp_replace(btrim(type), '\s+', ' ', 'g'));

UPDATE public.vehicles
SET
  name = regexp_replace(btrim(name), '\s+', ' ', 'g'),
  plate = CASE
    WHEN plate IS NULL THEN NULL
    ELSE regexp_replace(btrim(plate), '\s+', ' ', 'g')
  END
WHERE
  name <> regexp_replace(btrim(name), '\s+', ' ', 'g')
  OR (plate IS NOT NULL AND plate <> regexp_replace(btrim(plate), '\s+', ' ', 'g'));

-- Normalize scalar team_leader on jobs
UPDATE public.jobs
SET team_leader = regexp_replace(btrim(team_leader), '\s+', ' ', 'g')
WHERE team_leader IS NOT NULL
  AND team_leader <> regexp_replace(btrim(team_leader), '\s+', ' ', 'g');

-- Normalize text[] arrays (writer_crew & vehicles) on jobs (trim + collapse spaces + deduplicate)
UPDATE public.jobs j
SET writer_crew = COALESCE((
  SELECT array_agg(cleaned ORDER BY min_ord)
  FROM (
    SELECT regexp_replace(btrim(elem), '\s+', ' ', 'g') AS cleaned, MIN(ord) AS min_ord
    FROM unnest(j.writer_crew) WITH ORDINALITY AS t(elem, ord)
    WHERE elem IS NOT NULL AND btrim(elem) <> ''
    GROUP BY regexp_replace(btrim(elem), '\s+', ' ', 'g')
  ) sub
), ARRAY[]::text[])
WHERE j.writer_crew IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM unnest(j.writer_crew) AS raw_elem
    WHERE raw_elem IS NULL OR btrim(raw_elem) = '' OR raw_elem <> regexp_replace(btrim(raw_elem), '\s+', ' ', 'g')
  );

UPDATE public.jobs j
SET vehicles = COALESCE((
  SELECT array_agg(cleaned ORDER BY min_ord)
  FROM (
    SELECT regexp_replace(btrim(elem), '\s+', ' ', 'g') AS cleaned, MIN(ord) AS min_ord
    FROM unnest(j.vehicles) WITH ORDINALITY AS t(elem, ord)
    WHERE elem IS NOT NULL AND btrim(elem) <> ''
    GROUP BY regexp_replace(btrim(elem), '\s+', ' ', 'g')
  ) sub
), ARRAY[]::text[])
WHERE j.vehicles IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM unnest(j.vehicles) AS raw_elem
    WHERE raw_elem IS NULL OR btrim(raw_elem) = '' OR raw_elem <> regexp_replace(btrim(raw_elem), '\s+', ' ', 'g')
  );

-- ----------------------------------------------------------------------------
-- 3. BACKFILL NULL BRANCH COLUMNS TO 'UAE' SO RECORDS NEVER DISAPPEAR
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  tables_to_backfill text[] := ARRAY[
    'jobs', 'personnel', 'vehicles', 'surveys', 'activity_logs',
    'inventory_items', 'job_cost_sheets', 'import_clearance_cost_sheets',
    'quotations', 'groupage_shipper_entries', 'groupage_container_bookings',
    'warehouse_checklists', 'night_patrolling_checklists',
    'safety_monitoring_checklists', 'surprise_visit_checklists',
    'daily_monitoring_checklists'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables_to_backfill LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'branch'
    ) THEN
      EXECUTE format('UPDATE public.%I SET branch = ''UAE'' WHERE branch IS NULL', tbl);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. PROTECT HISTORICAL INVENTORY TRANSACTIONS FROM CASCADE DELETES
--    Converts ON DELETE CASCADE foreign keys pointing at inventory_items -> RESTRICT
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT
      c.conname,
      rel.relname AS child_table,
      att.attname AS child_column
    FROM pg_constraint c
    JOIN pg_class rel ON rel.oid = c.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_class parent ON parent.oid = c.confrelid
    JOIN unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = k.attnum
    WHERE c.contype = 'f'
      AND nsp.nspname = 'public'
      AND parent.relname = 'inventory_items'
      AND c.confdeltype = 'c' -- CASCADE
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.inventory_items(id) ON DELETE RESTRICT',
      fk.child_table, fk.conname, fk.conname, fk.child_column
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 5. PERFORMANCE INDEXES ON HOT DISPATCH & AUDIT QUERIES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_jobs_branch_job_date ON public.jobs (branch, job_date);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs (status);
CREATE INDEX IF NOT EXISTS idx_activity_logs_branch_ts ON public.activity_logs (branch, timestamp DESC);

COMMIT;

-- Ask PostgREST to reload schema cache immediately after migration
NOTIFY pgrst, 'reload schema';
