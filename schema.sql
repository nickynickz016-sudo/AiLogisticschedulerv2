-- ============================================================================
-- WRITER RELOCATIONS — CANONICAL SUPABASE SCHEMA REFERENCE
-- Synced with live production columns + integrity fixes (database_integrity_fix.sql)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.jobs (
  id text PRIMARY KEY,
  title text,
  shipper_name text NOT NULL,
  shipper_phone text,
  client_email text,
  job_date text NOT NULL,
  job_time text,
  original_date text,
  location text,
  volume_cbm numeric,
  loading_type text,
  vehicle text,
  vehicles text[] DEFAULT ARRAY[]::text[],
  truck_qty integer DEFAULT 1,
  writer_crew text[] DEFAULT ARRAY[]::text[],
  team_leader text,
  description text,
  priority text DEFAULT 'MEDIUM',
  status text NOT NULL DEFAULT 'ACTIVE',
  requester_id text,
  created_at bigint,
  is_warehouse_activity boolean DEFAULT false,
  is_import_clearance boolean DEFAULT false,
  is_transporter boolean DEFAULT false,
  activity_name text,
  special_requests jsonb DEFAULT '{}'::jsonb,
  assigned_team text,
  locked_by text,
  locked_at bigint,
  last_edited_by text,
  last_edited_at bigint,
  is_confirmed boolean DEFAULT false,
  sunday_handling text,
  drop_off_locations text[] DEFAULT ARRAY[]::text[],
  transporter_status text,
  branch text DEFAULT 'UAE'
);

CREATE TABLE IF NOT EXISTS public.personnel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text,
  emirates_id text,
  employee_id text,
  license_number text,
  status text DEFAULT 'Available',
  is_outsource boolean DEFAULT false,
  vendor_name text,
  branch text DEFAULT 'UAE'
);

CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  plate text NOT NULL,
  status text DEFAULT 'Available',
  is_outsource boolean DEFAULT false,
  vendor_name text,
  branch text DEFAULT 'UAE'
);

CREATE TABLE IF NOT EXISTS public.system_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id text UNIQUE NOT NULL,
  name text NOT NULL,
  role text NOT NULL,
  status text DEFAULT 'Active',
  password text,
  last_login bigint
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  id integer PRIMARY KEY,
  daily_job_limits jsonb DEFAULT '{}'::jsonb,
  warehouse_daily_job_limits jsonb DEFAULT '{}'::jsonb,
  warehouse_default_capacity integer DEFAULT 10,
  holidays text[] DEFAULT ARRAY[]::text[],
  company_logo text,
  system_alert text
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text,
  user_name text,
  action_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  entity_title text,
  details text,
  reason text,
  affected_summary text,
  previous_data jsonb,
  new_data jsonb,
  branch text DEFAULT 'UAE',
  timestamp bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS public.surveys (
  id text PRIMARY KEY,
  shipper_name text NOT NULL,
  survey_date text NOT NULL,
  survey_time text,
  location text,
  volume_cbm numeric,
  surveyor_name text,
  status text,
  lost_reason text,
  notes text,
  branch text DEFAULT 'UAE',
  created_at bigint
);

CREATE TABLE IF NOT EXISTS public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text UNIQUE NOT NULL,
  type text,
  contact_person text,
  phone text,
  email text,
  service_provided text,
  status text DEFAULT 'Active',
  notes text
);

CREATE INDEX IF NOT EXISTS idx_jobs_branch_job_date ON public.jobs (branch, job_date);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs (status);
CREATE INDEX IF NOT EXISTS idx_activity_logs_branch_ts ON public.activity_logs (branch, timestamp DESC);
