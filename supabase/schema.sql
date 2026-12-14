-- ============================================================================
-- Supabase PostgreSQL Schema & Storage Setup
-- ระบบบริหารจัดการคะแนนความประพฤตินักเรียน (Student Conduct Scoring System)
-- บัญชีเชื่อมต่อที่กำหนด: tasawan@pcccr.ac.th
-- วิธีใช้งาน: คัดลอกคำสั่ง SQL ทั้งหมดนี้ไปวางใน Supabase Dashboard -> SQL Editor แล้วกด Run
-- ============================================================================

-- 1. ตารางข้อมูลนักเรียน (students)
CREATE TABLE IF NOT EXISTS public.students (
  id TEXT PRIMARY KEY,
  national_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  entry_year INTEGER NOT NULL,
  entry_level TEXT NOT NULL,
  level_code TEXT,
  room INTEGER NOT NULL,
  number INTEGER,
  gender TEXT,
  dormitory_id TEXT,
  dormitory_name TEXT,
  current_score INTEGER NOT NULL DEFAULT 100,
  banked_points INTEGER NOT NULL DEFAULT 0,
  total_deductions_count INTEGER NOT NULL DEFAULT 0,
  total_deducted_points INTEGER NOT NULL DEFAULT 0,
  total_added_points INTEGER NOT NULL DEFAULT 0,
  has_never_been_deducted BOOLEAN NOT NULL DEFAULT true,
  phone TEXT,
  guardian_phone TEXT,
  guardian_name TEXT,
  advisor_name TEXT,
  photo_url TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  is_sample_data BOOLEAN NOT NULL DEFAULT false,
  graduated_year INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_students_room ON public.students (room);
CREATE INDEX IF NOT EXISTS idx_students_status ON public.students (status);
CREATE INDEX IF NOT EXISTS idx_students_dormitory_id ON public.students (dormitory_id);

-- 2. ตารางประวัติการหักและเพิ่มคะแนนความประพฤติ (conduct_logs)
CREATE TABLE IF NOT EXISTS public.conduct_logs (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  type TEXT NOT NULL,
  points INTEGER NOT NULL,
  applied_to_score INTEGER NOT NULL DEFAULT 0,
  banked_points_delta INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  behavior_title TEXT,
  behavior_id TEXT,
  description TEXT,
  violation_date TEXT,
  recorded_by TEXT NOT NULL,
  recorded_by_name TEXT,
  recorded_by_role TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  academic_year INTEGER NOT NULL,
  term INTEGER NOT NULL,
  score_before INTEGER,
  banked_before INTEGER,
  score_after INTEGER,
  banked_after INTEGER,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_conduct_logs_student_id ON public.conduct_logs (student_id);
CREATE INDEX IF NOT EXISTS idx_conduct_logs_recorded_at ON public.conduct_logs (recorded_at DESC);

-- 3. ตารางบัญชีผู้ใช้งานระบบ (app_users)
CREATE TABLE IF NOT EXISTS public.app_users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  department TEXT,
  email TEXT,
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_super_admin BOOLEAN NOT NULL DEFAULT false,
  allowed_classrooms JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ
);

-- 4. ตารางสิทธิ์การเข้าดูคะแนนนักเรียน (student_access_grants)
CREATE TABLE IF NOT EXISTS public.student_access_grants (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  granted_by_user_id TEXT NOT NULL,
  granted_by_user_name TEXT NOT NULL,
  granted_by_user_role TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  reason TEXT,
  notes TEXT,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_student_access_grants_student_id ON public.student_access_grants (student_id);
CREATE INDEX IF NOT EXISTS idx_student_access_grants_granted_at ON public.student_access_grants (granted_at DESC);

-- 5. ตารางครูที่ปรึกษาประจำชั้น (homeroom_advisors)
CREATE TABLE IF NOT EXISTS public.homeroom_advisors (
  id TEXT PRIMARY KEY,
  prefix TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  room INTEGER NOT NULL,
  classroom TEXT NOT NULL,
  academic_year INTEGER NOT NULL,
  advisor_order INTEGER DEFAULT 1,
  phone TEXT,
  email TEXT,
  department TEXT,
  notes TEXT,
  is_sample_data BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. ตารางพฤติกรรมมาตรฐาน (standard_conduct_behaviors)
CREATE TABLE IF NOT EXISTS public.standard_conduct_behaviors (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  points INTEGER NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. ตารางหอพักนักเรียน 1-6 (dormitories)
CREATE TABLE IF NOT EXISTS public.dormitories (
  id TEXT PRIMARY KEY,
  dorm_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,
  assigned_grades JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_rooms JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_classrooms JSONB DEFAULT '[]'::jsonb,
  grade_gender_rules JSONB DEFAULT '[]'::jsonb,
  supervisors JSONB DEFAULT '[]'::jsonb,
  supervisor_name TEXT,
  supervisor_phone TEXT,
  capacity INTEGER,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. ตารางการตั้งค่าระบบและโรงเรียน (system_settings)
CREATE TABLE IF NOT EXISTS public.system_settings (
  id TEXT PRIMARY KEY,
  school_name_th TEXT NOT NULL DEFAULT 'โรงเรียนตัวอย่างวิทยา',
  school_name_en TEXT NOT NULL DEFAULT '',
  app_name_th TEXT NOT NULL DEFAULT 'ระบบบริหารจัดการคะแนนความประพฤตินักเรียน',
  app_name_en TEXT NOT NULL DEFAULT 'Student Conduct & Discipline Management System',
  logo_url TEXT DEFAULT '',
  current_academic_year INTEGER NOT NULL DEFAULT 2569,
  current_term INTEGER NOT NULL DEFAULT 1,
  require_login_before_access BOOLEAN NOT NULL DEFAULT true,
  allow_all_students_score_check BOOLEAN NOT NULL DEFAULT false,
  all_students_score_check_granted_by TEXT,
  all_students_score_check_granted_at TIMESTAMPTZ,
  menu_permissions JSONB,
  critical_score_threshold INTEGER NOT NULL DEFAULT 70,
  watch_score_threshold INTEGER NOT NULL DEFAULT 30,
  caution_score_threshold INTEGER NOT NULL DEFAULT 20,
  max_banked_points_cap INTEGER NOT NULL DEFAULT 50,
  warning_score_threshold INTEGER,
  warning_threshold INTEGER,
  critical_threshold INTEGER,
  school_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 9. กำหนดสิทธิ์ (GRANT) และเปิดใช้งาน Row Level Security (RLS) ให้แอปเชื่อมต่อได้
-- (ป้องกัน error: permission denied for table system_settings / students ฯลฯ)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conduct_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homeroom_advisors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.standard_conduct_behaviors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dormitories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'students',
    'conduct_logs',
    'app_users',
    'student_access_grants',
    'homeroom_advisors',
    'standard_conduct_behaviors',
    'dormitories',
    'system_settings'
  ]
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated, service_role;', t);
    EXECUTE format('DROP POLICY IF EXISTS "Allow app full access" ON public.%I;', t);
    EXECUTE format('CREATE POLICY "Allow app full access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);', t);
  END LOOP;
END $$;

-- ============================================================================
-- 10. สร้าง Supabase Storage Buckets สำหรับเก็บรูปภาพนักเรียน และโลโก้โรงเรียน
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('student-photos', 'student-photos', true, 5242880, ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']),
  ('school-assets', 'school-assets', true, 5242880, ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/svg+xml'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- นโยบาย Storage Objects สำหรับอ่าน/อัปโหลด/แก้ไข/ลบรูปภาพใน Bucket
DROP POLICY IF EXISTS "Public Read Student Photos and School Assets" ON storage.objects;
CREATE POLICY "Public Read Student Photos and School Assets"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id IN ('student-photos', 'school-assets'));

DROP POLICY IF EXISTS "Allow Upload Student Photos and School Assets" ON storage.objects;
CREATE POLICY "Allow Upload Student Photos and School Assets"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id IN ('student-photos', 'school-assets'));

DROP POLICY IF EXISTS "Allow Update Student Photos and School Assets" ON storage.objects;
CREATE POLICY "Allow Update Student Photos and School Assets"
  ON storage.objects FOR UPDATE
  TO anon, authenticated
  USING (bucket_id IN ('student-photos', 'school-assets'))
  WITH CHECK (bucket_id IN ('student-photos', 'school-assets'));

DROP POLICY IF EXISTS "Allow Delete Student Photos and School Assets" ON storage.objects;
CREATE POLICY "Allow Delete Student Photos and School Assets"
  ON storage.objects FOR DELETE
  TO anon, authenticated
  USING (bucket_id IN ('student-photos', 'school-assets'));
