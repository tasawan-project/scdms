import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  Student,
  ConductLog,
  SystemSettings,
  AppUser,
  StudentAccessGrant,
  HomeroomAdvisor,
  GradeLevel,
  StandardConductBehavior,
  Dormitory,
  StudentGender,
  EntryLevel,
  LevelCode
} from './types';
import { calculateStudentGrade } from './utils/conductLogic';
import { INITIAL_SAMPLE_STUDENTS, INITIAL_SAMPLE_LOGS, INITIAL_SAMPLE_ADVISORS } from './data/mockSampleData';
import { DEFAULT_DORMITORIES, syncAllStudentsWithDormitories } from './utils/dormitoryLogic';
import { recordRealOperation } from './utils/actualUsageTracker';
import {
  dedupeRequest,
  getCachedCollection,
  setCachedCollection,
  isCacheFresh
} from './utils/supabaseCache';

export const DEFAULT_SUPABASE_OWNER_EMAIL = 'tasawan@pcccr.ac.th';
export const DEFAULT_SUPABASE_URL = 'https://xnxhrtrpkvlrtbtspweh.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhueGhydHJwa3ZscnRidHNwd2VoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyMDU3MDQsImV4cCI6MjExMjc4MTcwNH0.hIZ9_Mc2kykUVxLJO14-vdNaHAgYN_HfEkMaVBWYaHU';
const RUNTIME_CONFIG_STORAGE_KEY = 'supabase_runtime_config_v1';

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
  ownerEmail: string;
}

export function getSupabaseRuntimeConfig(): SupabaseRuntimeConfig {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
  const envAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

  if (envUrl && envAnonKey) {
    return {
      url: envUrl.replace(/\/+$/, ''),
      anonKey: envAnonKey,
      ownerEmail: DEFAULT_SUPABASE_OWNER_EMAIL
    };
  }

  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const customUrl = String(parsed?.url || '').trim().replace(/\/+$/, '');
      const customKey = String(parsed?.anonKey || '').trim();
      if (customUrl && customKey) {
        return {
          url: customUrl,
          anonKey: customKey,
          ownerEmail: String(parsed?.ownerEmail || DEFAULT_SUPABASE_OWNER_EMAIL).trim()
        };
      }
    }
  } catch {
    // ignore storage parse error
  }

  return {
    url: (envUrl || DEFAULT_SUPABASE_URL).replace(/\/+$/, ''),
    anonKey: envAnonKey || DEFAULT_SUPABASE_ANON_KEY,
    ownerEmail: DEFAULT_SUPABASE_OWNER_EMAIL
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedClientKey = '';

export function isSupabaseConfigured(): boolean {
  const cfg = getSupabaseRuntimeConfig();
  return Boolean(cfg.url && cfg.anonKey && cfg.url.startsWith('https://'));
}

export function saveSupabaseRuntimeConfig(config: {
  url: string;
  anonKey: string;
  ownerEmail?: string;
}): SupabaseRuntimeConfig {
  const normalized: SupabaseRuntimeConfig = {
    url: config.url.trim().replace(/\/+$/, ''),
    anonKey: config.anonKey.trim(),
    ownerEmail: (config.ownerEmail || DEFAULT_SUPABASE_OWNER_EMAIL).trim()
  };
  localStorage.setItem(RUNTIME_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  cachedClient = null;
  cachedClientKey = '';
  return normalized;
}

export function clearSupabaseRuntimeConfig(): void {
  try {
    localStorage.removeItem(RUNTIME_CONFIG_STORAGE_KEY);
  } catch {}
  cachedClient = null;
  cachedClientKey = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.anonKey || !cfg.url.startsWith('http')) {
    return null;
  }
  const key = `${cfg.url}::${cfg.anonKey}`;
  if (!cachedClient || cachedClientKey !== key) {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });
    cachedClientKey = key;
  }
  return cachedClient;
}

function requireSupabaseClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      `ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase (${DEFAULT_SUPABASE_OWNER_EMAIL}) กรุณาระบุ Supabase URL และ Anon Key ในเมนู ฐานข้อมูล & สำรอง`
    );
  }
  return client;
}

export function extractSupabaseProjectRef(url: string): string {
  try {
    const parsed = new URL(url);
    const hostParts = parsed.hostname.split('.');
    return hostParts[0] || 'your-project';
  } catch {
    return 'not-configured';
  }
}

export function getSupabaseDashboardUrl(): string {
  const cfg = getSupabaseRuntimeConfig();
  const ref = extractSupabaseProjectRef(cfg.url);
  if (ref && ref !== 'not-configured' && ref !== 'your-project') {
    return `https://supabase.com/dashboard/project/${ref}`;
  }
  return 'https://supabase.com/dashboard/projects';
}

// Table & Bucket constants
export const STUDENTS_TABLE = 'students';
export const CONDUCT_LOGS_TABLE = 'conduct_logs';
export const SETTINGS_TABLE = 'system_settings';
export const USERS_TABLE = 'app_users';
export const ACCESS_GRANTS_TABLE = 'student_access_grants';
export const ADVISORS_TABLE = 'homeroom_advisors';
export const STANDARD_BEHAVIORS_TABLE = 'standard_conduct_behaviors';
export const DORMITORIES_TABLE = 'dormitories';

export const STUDENT_PHOTOS_BUCKET = 'student-photos';
export const SCHOOL_ASSETS_BUCKET = 'school-assets';

const BEHAVIORS_CACHE_KEY = 'conduct_cached_behaviors';
const USERS_CACHE_KEY = 'conduct_cached_users';

export interface QuotaExceededInfo {
  quotaType: 'READ' | 'WRITE' | 'DELETE' | 'GENERAL';
  operation: string;
  rawMessage: string;
  detectedAt: string;
  upgradeUrl: string;
  pricingUrl: string;
}

const SUPABASE_PRICING_URL = 'https://supabase.com/pricing';

const quotaExceededListeners = new Set<(info: QuotaExceededInfo) => void>();
let latestQuotaExceededInfo: QuotaExceededInfo | null = null;

export const SUPABASE_PERMISSION_FIX_SQL = `-- แก้ไข error: permission denied for table system_settings และตารางทั้ง 8 ตาราง
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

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
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS "Allow app full access" ON public.%I;', t);
    EXECUTE format('CREATE POLICY "Allow app full access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);', t);
  END LOOP;
END $$;`;

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === 'object' ? String((err as { code?: string })?.code || '') : '';
  const raw =
    typeof err === 'string'
      ? err
      : `${code} ${(err as { message?: string })?.message || ''} ${(err as { details?: string })?.details || ''}`;
  const msg = raw.toLowerCase();
  return (
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('insufficient_privilege') ||
    msg.includes('row-level security')
  );
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const raw =
    typeof err === 'string'
      ? err
      : `${(err as { code?: string })?.code || ''} ${(err as { message?: string })?.message || ''}`;
  const msg = raw.toLowerCase();
  return (
    msg.includes('quota') ||
    msg.includes('429') ||
    msg.includes('too many requests') ||
    msg.includes('rate limit') ||
    msg.includes('egress') ||
    msg.includes('storage limit') ||
    msg.includes('database size')
  );
}

function detectQuotaType(
  err: unknown,
  fallbackType: QuotaExceededInfo['quotaType'] = 'GENERAL'
): QuotaExceededInfo['quotaType'] {
  const raw =
    typeof err === 'string'
      ? err
      : (err as { message?: string })?.message || '';
  const lower = raw.toLowerCase();
  if (lower.includes('write') || lower.includes('insert') || lower.includes('upsert')) return 'WRITE';
  if (lower.includes('delete')) return 'DELETE';
  if (lower.includes('read') || lower.includes('select')) return 'READ';
  return fallbackType;
}

export function notifyQuotaExceeded(
  err: unknown,
  operation: string = 'เชื่อมต่อฐานข้อมูล Supabase',
  fallbackType: QuotaExceededInfo['quotaType'] = 'GENERAL'
): boolean {
  if (!isQuotaExceededError(err)) return false;

  const rawMessage =
    typeof err === 'string'
      ? err
      : (err as { message?: string })?.message || String(err);

  const info: QuotaExceededInfo = {
    quotaType: detectQuotaType(err, fallbackType),
    operation,
    rawMessage,
    detectedAt: new Date().toISOString(),
    upgradeUrl: `${getSupabaseDashboardUrl()}/settings/billing/subscription`,
    pricingUrl: SUPABASE_PRICING_URL
  };

  latestQuotaExceededInfo = info;
  quotaExceededListeners.forEach((listener) => {
    try {
      listener(info);
    } catch (listenerErr) {
      console.warn('quotaExceeded listener error:', listenerErr);
    }
  });
  return true;
}

export function onQuotaExceeded(listener: (info: QuotaExceededInfo) => void): () => void {
  quotaExceededListeners.add(listener);
  return () => {
    quotaExceededListeners.delete(listener);
  };
}

export function getLatestQuotaExceededInfo(): QuotaExceededInfo | null {
  return latestQuotaExceededInfo;
}

export function clearLatestQuotaExceededInfo(): void {
  latestQuotaExceededInfo = null;
}

export function getLocalCachedBehaviors(): StandardConductBehavior[] {
  try {
    const cached = localStorage.getItem(BEHAVIORS_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('Error reading cached behaviors:', e);
  }
  return [];
}

export function setLocalCachedBehaviors(behaviors: StandardConductBehavior[]): void {
  try {
    localStorage.setItem(BEHAVIORS_CACHE_KEY, JSON.stringify(behaviors));
  } catch (e) {
    console.warn('Error saving cached behaviors:', e);
  }
}

export function getLocalCachedUsers(): AppUser[] {
  try {
    const cached = localStorage.getItem(USERS_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('Error reading cached users:', e);
  }
  return [];
}

export function setLocalCachedUsers(users: AppUser[]): void {
  try {
    localStorage.setItem(USERS_CACHE_KEY, JSON.stringify(users));
  } catch (e) {
    console.warn('Error saving cached users:', e);
  }
}

/**
 * Default Initial Admin Credentials
 */
export const DEFAULT_ADMIN_USER: AppUser = {
  id: 'admin',
  username: 'admin',
  password: '213894120',
  name: 'ผู้ดูแลระบบสูงสุด (Super Admin)',
  role: 'admin',
  department: 'ศูนย์เทคโนโลยีและงานกิจการนักเรียน',
  email: 'admin@school.ac.th',
  isActive: true,
  isSuperAdmin: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};

export const DEFAULT_INITIAL_USERS: AppUser[] = [
  DEFAULT_ADMIN_USER,
  {
    id: 'staff01',
    username: 'staff01',
    password: 'staff1234',
    name: 'เจ้าหน้าที่สมศักดิ์ วินัยดี',
    role: 'staff',
    department: 'ฝ่ายกิจการนักเรียนและระเบียบวินัย',
    email: 'staff01@school.ac.th',
    isActive: true,
    isSuperAdmin: false,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'eakapon',
    username: 'eakapon',
    password: 'password1234',
    name: 'เอกพล ภักดีวินัย',
    role: 'staff',
    department: 'ฝ่ายกิจการนักเรียนและวินัย',
    email: 'eakapon@school.ac.th',
    isActive: true,
    isSuperAdmin: false,
    allowedClassrooms: ['ม.1/5', 'ม.2/5', 'ม.3/5'],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'teacher01',
    username: 'teacher01',
    password: 'teacher1234',
    name: 'ครูสมพร สอนดี',
    role: 'teacher',
    department: 'กลุ่มสาระการเรียนรู้ภาษาไทย',
    email: 'somporn@school.ac.th',
    isActive: true,
    isSuperAdmin: false,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

export const DEFAULT_SETTINGS: SystemSettings = {
  schoolNameTh: 'โรงเรียนตัวอย่างวิทยา',
  schoolNameEn: 'Samplename Wittaya School',
  appNameTh: 'ระบบบริหารจัดการคะแนนความประพฤตินักเรียน',
  appNameEn: 'Student Conduct & Discipline Management System',
  logoUrl: '',
  currentAcademicYear: 2569,
  currentTerm: 1,
  requireLoginBeforeAccess: true,
  allowAllStudentsScoreCheck: false,
  criticalScoreThreshold: 70,
  watchScoreThreshold: 30,
  cautionScoreThreshold: 20,
  maxBankedPointsCap: 50,
  warningScoreThreshold: 30,
  schoolName: 'โรงเรียนตัวอย่างวิทยา'
};

// ============================================================================
// Row Mappers: PostgreSQL snake_case <-> TypeScript camelCase
// ============================================================================

function studentToRow(s: Student): Record<string, any> {
  return {
    id: s.id,
    national_id: s.nationalId ?? null,
    title: s.title ?? '',
    first_name: s.firstName,
    last_name: s.lastName,
    entry_year: Number(s.entryYear) || 2569,
    entry_level: s.entryLevel || 'ม.1',
    level_code: s.levelCode ?? null,
    room: Number(s.room) || 1,
    number: s.number !== undefined && s.number !== null ? Number(s.number) : null,
    gender: s.gender ?? null,
    dormitory_id: s.dormitoryId ?? null,
    dormitory_name: s.dormitoryName ?? null,
    current_score: Number(s.currentScore ?? 100),
    banked_points: Number(s.bankedPoints ?? 0),
    total_deductions_count: Number(s.totalDeductionsCount ?? 0),
    total_deducted_points: Number(s.totalDeductedPoints ?? 0),
    total_added_points: Number(s.totalAddedPoints ?? 0),
    has_never_been_deducted: s.hasNeverBeenDeducted !== false,
    phone: s.phone ?? null,
    guardian_phone: s.guardianPhone ?? null,
    guardian_name: s.guardianName ?? null,
    advisor_name: s.advisorName ?? null,
    photo_url: s.photoUrl ?? null,
    status: s.status || 'ACTIVE',
    is_sample_data: Boolean(s.isSampleData),
    graduated_year: s.graduatedYear !== undefined && s.graduatedYear !== null ? Number(s.graduatedYear) : null,
    created_at: s.createdAt || new Date().toISOString(),
    updated_at: s.updatedAt || new Date().toISOString()
  };
}

function rowToStudent(r: Record<string, any>): Student {
  const st: Student = {
    id: String(r.id),
    title: r.title ?? '',
    firstName: r.first_name ?? '',
    lastName: r.last_name ?? '',
    entryYear: Number(r.entry_year ?? 2569),
    entryLevel: (r.entry_level || 'ม.1') as EntryLevel,
    room: Number(r.room ?? 1),
    currentScore: Number(r.current_score ?? 100),
    bankedPoints: Number(r.banked_points ?? 0),
    totalDeductionsCount: Number(r.total_deductions_count ?? 0),
    totalDeductedPoints: Number(r.total_deducted_points ?? 0),
    totalAddedPoints: Number(r.total_added_points ?? 0),
    hasNeverBeenDeducted: r.has_never_been_deducted !== false,
    status: (r.status || 'ACTIVE') as Student['status'],
    createdAt: r.created_at || new Date().toISOString(),
    updatedAt: r.updated_at || new Date().toISOString()
  };
  if (r.national_id) st.nationalId = r.national_id;
  if (r.level_code) st.levelCode = r.level_code as LevelCode;
  if (r.number !== null && r.number !== undefined) st.number = Number(r.number);
  if (r.gender) st.gender = r.gender as StudentGender;
  if (r.dormitory_id) st.dormitoryId = r.dormitory_id;
  if (r.dormitory_name) st.dormitoryName = r.dormitory_name;
  if (r.phone) st.phone = r.phone;
  if (r.guardian_phone) st.guardianPhone = r.guardian_phone;
  if (r.guardian_name) st.guardianName = r.guardian_name;
  if (r.advisor_name) st.advisorName = r.advisor_name;
  if (r.photo_url) st.photoUrl = r.photo_url;
  if (r.is_sample_data) st.isSampleData = Boolean(r.is_sample_data);
  if (r.graduated_year !== null && r.graduated_year !== undefined) st.graduatedYear = Number(r.graduated_year);
  return st;
}

function conductLogToRow(l: ConductLog): Record<string, any> {
  return {
    id: l.id,
    student_id: l.studentId,
    type: l.type,
    points: Number(l.points) || 0,
    applied_to_score: Number(l.appliedToScore ?? 0),
    banked_points_delta: Number(l.bankedPointsDelta ?? 0),
    reason: l.reason || '',
    category: l.category || '',
    behavior_title: l.behaviorTitle ?? null,
    behavior_id: l.behaviorId ?? null,
    description: l.description ?? null,
    violation_date: l.violationDate ?? null,
    recorded_by: l.recordedBy || '',
    recorded_by_name: l.recordedByName ?? null,
    recorded_by_role: l.recordedByRole ?? null,
    recorded_at: l.recordedAt || new Date().toISOString(),
    academic_year: Number(l.academicYear) || 2569,
    term: Number(l.term) || 1,
    score_before: l.scoreBefore !== undefined && l.scoreBefore !== null ? Number(l.scoreBefore) : null,
    banked_before: l.bankedBefore !== undefined && l.bankedBefore !== null ? Number(l.bankedBefore) : null,
    score_after: l.scoreAfter !== undefined && l.scoreAfter !== null ? Number(l.scoreAfter) : null,
    banked_after: l.bankedAfter !== undefined && l.bankedAfter !== null ? Number(l.bankedAfter) : null,
    notes: l.notes ?? null
  };
}

function rowToConductLog(r: Record<string, any>): ConductLog {
  const log: ConductLog = {
    id: String(r.id),
    studentId: String(r.student_id),
    type: r.type,
    points: Number(r.points ?? 0),
    appliedToScore: Number(r.applied_to_score ?? 0),
    bankedPointsDelta: Number(r.banked_points_delta ?? 0),
    reason: r.reason ?? '',
    category: r.category ?? '',
    recordedBy: r.recorded_by ?? '',
    recordedAt: r.recorded_at || new Date().toISOString(),
    academicYear: Number(r.academic_year ?? 2569),
    term: Number(r.term ?? 1)
  };
  if (r.behavior_title) log.behaviorTitle = r.behavior_title;
  if (r.behavior_id) log.behaviorId = r.behavior_id;
  if (r.description) log.description = r.description;
  if (r.violation_date) log.violationDate = r.violation_date;
  if (r.recorded_by_name) log.recordedByName = r.recorded_by_name;
  if (r.recorded_by_role) log.recordedByRole = r.recorded_by_role;
  if (r.score_before !== null && r.score_before !== undefined) log.scoreBefore = Number(r.score_before);
  if (r.banked_before !== null && r.banked_before !== undefined) log.bankedBefore = Number(r.banked_before);
  if (r.score_after !== null && r.score_after !== undefined) log.scoreAfter = Number(r.score_after);
  if (r.banked_after !== null && r.banked_after !== undefined) log.bankedAfter = Number(r.banked_after);
  if (r.notes) log.notes = r.notes;
  return log;
}

function userToRow(u: AppUser): Record<string, any> {
  return {
    id: u.id,
    username: u.username,
    password: u.password ?? null,
    name: u.name,
    role: u.role,
    department: u.department ?? null,
    email: u.email ?? null,
    phone: u.phone ?? null,
    is_active: u.isActive !== false,
    is_super_admin: Boolean(u.isSuperAdmin),
    allowed_classrooms: Array.isArray(u.allowedClassrooms) ? u.allowedClassrooms : [],
    created_at: u.createdAt || new Date().toISOString(),
    updated_at: u.updatedAt || new Date().toISOString(),
    last_login_at: u.lastLoginAt ?? null
  };
}

function rowToUser(r: Record<string, any>): AppUser {
  const user: AppUser = {
    id: String(r.id),
    username: String(r.username),
    name: r.name ?? '',
    role: r.role,
    isActive: r.is_active !== false,
    isSuperAdmin: Boolean(r.is_super_admin),
    createdAt: r.created_at || new Date().toISOString()
  };
  if (r.password) user.password = r.password;
  if (r.department) user.department = r.department;
  if (r.email) user.email = r.email;
  if (r.phone) user.phone = r.phone;
  if (Array.isArray(r.allowed_classrooms) && r.allowed_classrooms.length > 0) {
    user.allowedClassrooms = r.allowed_classrooms;
  }
  if (r.updated_at) user.updatedAt = r.updated_at;
  if (r.last_login_at) user.lastLoginAt = r.last_login_at;
  return user;
}

function grantToRow(g: StudentAccessGrant): Record<string, any> {
  return {
    id: g.id,
    student_id: g.studentId,
    student_name: g.studentName,
    granted_by_user_id: g.grantedByUserId,
    granted_by_user_name: g.grantedByUserName,
    granted_by_user_role: g.grantedByUserRole,
    granted_at: g.grantedAt || new Date().toISOString(),
    expires_at: g.expiresAt ?? null,
    is_active: g.isActive !== false,
    reason: g.reason ?? null,
    notes: g.notes ?? null
  };
}

function rowToGrant(r: Record<string, any>): StudentAccessGrant {
  const grant: StudentAccessGrant = {
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: r.student_name ?? '',
    grantedByUserId: r.granted_by_user_id ?? '',
    grantedByUserName: r.granted_by_user_name ?? '',
    grantedByUserRole: r.granted_by_user_role || 'staff',
    grantedAt: r.granted_at || new Date().toISOString(),
    isActive: r.is_active !== false
  };
  if (r.expires_at) grant.expiresAt = r.expires_at;
  if (r.reason) grant.reason = r.reason;
  if (r.notes) grant.notes = r.notes;
  return grant;
}

function advisorToRow(a: HomeroomAdvisor): Record<string, any> {
  return {
    id: a.id,
    prefix: a.prefix ?? null,
    first_name: a.firstName,
    last_name: a.lastName,
    full_name: a.fullName,
    grade_level: a.gradeLevel,
    room: Number(a.room) || 1,
    classroom: a.classroom,
    academic_year: Number(a.academicYear) || 2569,
    advisor_order: Number(a.advisorOrder ?? 1),
    phone: a.phone ?? null,
    email: a.email ?? null,
    department: a.department ?? null,
    notes: a.notes ?? null,
    is_sample_data: Boolean(a.isSampleData),
    created_at: a.createdAt || new Date().toISOString(),
    updated_at: a.updatedAt || new Date().toISOString()
  };
}

function rowToAdvisor(r: Record<string, any>): HomeroomAdvisor {
  const adv: HomeroomAdvisor = {
    id: String(r.id),
    firstName: r.first_name ?? '',
    lastName: r.last_name ?? '',
    fullName: r.full_name ?? '',
    gradeLevel: r.grade_level as GradeLevel,
    room: Number(r.room ?? 1),
    classroom: r.classroom ?? '',
    academicYear: Number(r.academic_year ?? 2569),
    advisorOrder: Number(r.advisor_order ?? 1),
    createdAt: r.created_at || new Date().toISOString(),
    updatedAt: r.updated_at || new Date().toISOString()
  };
  if (r.prefix) adv.prefix = r.prefix;
  if (r.phone) adv.phone = r.phone;
  if (r.email) adv.email = r.email;
  if (r.department) adv.department = r.department;
  if (r.notes) adv.notes = r.notes;
  if (r.is_sample_data) adv.isSampleData = Boolean(r.is_sample_data);
  return adv;
}

function behaviorToRow(b: StandardConductBehavior): Record<string, any> {
  return {
    id: b.id,
    title: b.title,
    type: b.type,
    points: Number(b.points) || 0,
    category: b.category || '',
    description: b.description || '',
    is_active: b.isActive !== false,
    created_at: b.createdAt || new Date().toISOString(),
    updated_at: b.updatedAt || new Date().toISOString()
  };
}

function rowToBehavior(r: Record<string, any>): StandardConductBehavior {
  return {
    id: String(r.id),
    title: r.title ?? '',
    type: r.type,
    points: Number(r.points ?? 0),
    category: r.category ?? '',
    description: r.description ?? '',
    isActive: r.is_active !== false,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

function dormitoryToRow(d: Dormitory): Record<string, any> {
  return {
    id: d.id,
    dorm_number: Number(d.dormNumber) || 1,
    name: d.name,
    gender: d.gender,
    assigned_grades: Array.isArray(d.assignedGrades) ? d.assignedGrades : [],
    assigned_rooms: Array.isArray(d.assignedRooms) ? d.assignedRooms : [],
    assigned_classrooms: Array.isArray(d.assignedClassrooms) ? d.assignedClassrooms : [],
    grade_gender_rules: Array.isArray(d.gradeGenderRules) ? d.gradeGenderRules : [],
    supervisors: Array.isArray(d.supervisors) ? d.supervisors : [],
    supervisor_name: d.supervisorName ?? null,
    supervisor_phone: d.supervisorPhone ?? null,
    capacity: d.capacity !== undefined && d.capacity !== null ? Number(d.capacity) : null,
    notes: d.notes ?? null,
    created_at: d.createdAt || new Date().toISOString(),
    updated_at: d.updatedAt || new Date().toISOString()
  };
}

function rowToDormitory(r: Record<string, any>): Dormitory {
  const dorm: Dormitory = {
    id: String(r.id),
    dormNumber: Number(r.dorm_number ?? 1),
    name: r.name ?? '',
    gender: r.gender,
    assignedGrades: Array.isArray(r.assigned_grades) ? r.assigned_grades : [],
    assignedRooms: Array.isArray(r.assigned_rooms) ? r.assigned_rooms : []
  };
  if (Array.isArray(r.assigned_classrooms)) dorm.assignedClassrooms = r.assigned_classrooms;
  if (Array.isArray(r.grade_gender_rules)) dorm.gradeGenderRules = r.grade_gender_rules;
  if (Array.isArray(r.supervisors)) dorm.supervisors = r.supervisors;
  if (r.supervisor_name) dorm.supervisorName = r.supervisor_name;
  if (r.supervisor_phone) dorm.supervisorPhone = r.supervisor_phone;
  if (r.capacity !== null && r.capacity !== undefined) dorm.capacity = Number(r.capacity);
  if (r.notes) dorm.notes = r.notes;
  if (r.created_at) dorm.createdAt = r.created_at;
  if (r.updated_at) dorm.updatedAt = r.updated_at;
  return dorm;
}

function settingsToRow(s: SystemSettings): Record<string, any> {
  return {
    id: 'global_config',
    school_name_th: s.schoolNameTh || s.schoolName || DEFAULT_SETTINGS.schoolNameTh,
    school_name_en: s.schoolNameEn || '',
    app_name_th: s.appNameTh || DEFAULT_SETTINGS.appNameTh,
    app_name_en: s.appNameEn || DEFAULT_SETTINGS.appNameEn,
    logo_url: s.logoUrl || '',
    current_academic_year: Number(s.currentAcademicYear) || 2569,
    current_term: Number(s.currentTerm) || 1,
    require_login_before_access: s.requireLoginBeforeAccess !== false,
    allow_all_students_score_check: Boolean(s.allowAllStudentsScoreCheck),
    all_students_score_check_granted_by: s.allStudentsScoreCheckGrantedBy ?? null,
    all_students_score_check_granted_at: s.allStudentsScoreCheckGrantedAt ?? null,
    menu_permissions: s.menuPermissions ?? null,
    critical_score_threshold: Number(s.criticalScoreThreshold ?? 70),
    watch_score_threshold: Number(s.watchScoreThreshold ?? 30),
    caution_score_threshold: Number(s.cautionScoreThreshold ?? 20),
    max_banked_points_cap: Number(s.maxBankedPointsCap ?? 50),
    warning_score_threshold: Number(s.warningScoreThreshold ?? s.watchScoreThreshold ?? 30),
    warning_threshold: s.warningThreshold ?? null,
    critical_threshold: s.criticalThreshold ?? null,
    school_name: s.schoolNameTh || s.schoolName || DEFAULT_SETTINGS.schoolNameTh,
    updated_at: new Date().toISOString()
  };
}

function rowToSettings(r: Record<string, any>): SystemSettings {
  return {
    ...DEFAULT_SETTINGS,
    schoolNameTh: r.school_name_th || r.school_name || DEFAULT_SETTINGS.schoolNameTh,
    schoolNameEn: r.school_name_en || DEFAULT_SETTINGS.schoolNameEn,
    appNameTh: r.app_name_th || DEFAULT_SETTINGS.appNameTh,
    appNameEn: r.app_name_en || DEFAULT_SETTINGS.appNameEn,
    logoUrl: r.logo_url || '',
    currentAcademicYear: Number(r.current_academic_year ?? DEFAULT_SETTINGS.currentAcademicYear),
    currentTerm: Number(r.current_term ?? DEFAULT_SETTINGS.currentTerm),
    requireLoginBeforeAccess: r.require_login_before_access !== false,
    allowAllStudentsScoreCheck: Boolean(r.allow_all_students_score_check),
    allStudentsScoreCheckGrantedBy: r.all_students_score_check_granted_by || undefined,
    allStudentsScoreCheckGrantedAt: r.all_students_score_check_granted_at || undefined,
    menuPermissions: r.menu_permissions || undefined,
    criticalScoreThreshold: Number(r.critical_score_threshold ?? DEFAULT_SETTINGS.criticalScoreThreshold),
    watchScoreThreshold: Number(r.watch_score_threshold ?? DEFAULT_SETTINGS.watchScoreThreshold),
    cautionScoreThreshold: Number(r.caution_score_threshold ?? DEFAULT_SETTINGS.cautionScoreThreshold),
    maxBankedPointsCap: Number(r.max_banked_points_cap ?? DEFAULT_SETTINGS.maxBankedPointsCap),
    warningScoreThreshold: Number(r.warning_score_threshold ?? r.watch_score_threshold ?? 30),
    warningThreshold: r.warning_threshold ?? undefined,
    criticalThreshold: r.critical_threshold ?? undefined,
    schoolName: r.school_name_th || r.school_name || DEFAULT_SETTINGS.schoolNameTh
  };
}

// ============================================================================
// Supabase Storage Helpers (Student Photos & School Logo)
// ============================================================================

function parseDataUrl(dataUrl: string): { blob: Blob; contentType: string; ext: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const contentType = match[1] || 'image/jpeg';
  const base64 = match[2];
  const byteString = atob(base64);
  const arrayBuffer = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    arrayBuffer[i] = byteString.charCodeAt(i);
  }
  let ext = 'jpg';
  if (contentType.includes('png')) ext = 'png';
  else if (contentType.includes('webp')) ext = 'webp';
  else if (contentType.includes('svg')) ext = 'svg';
  return {
    blob: new Blob([arrayBuffer], { type: contentType }),
    contentType,
    ext
  };
}

export function isSupabaseStorageUrl(url: string): boolean {
  const cfg = getSupabaseRuntimeConfig();
  if (!url) return false;
  return (
    url.includes('/storage/v1/object/public/') ||
    (Boolean(cfg.url) && url.startsWith(cfg.url))
  );
}

/**
 * Upload a data URL or external image URL to Supabase Storage and return its public URL.
 * Falls back gracefully if an external URL cannot be fetched due to third-party CORS.
 */
export async function uploadImageToSupabaseStorage(
  bucket: string,
  basePath: string,
  imageInput: string
): Promise<string> {
  const trimmed = (imageInput || '').trim();
  if (!trimmed) return '';
  if (isSupabaseStorageUrl(trimmed)) return trimmed;

  const client = getSupabaseClient();
  if (!client) {
    return trimmed;
  }

  let blob: Blob | null = null;
  let contentType = 'image/jpeg';
  let ext = 'jpg';

  if (trimmed.startsWith('data:')) {
    const parsed = parseDataUrl(trimmed);
    if (!parsed) return trimmed;
    blob = parsed.blob;
    contentType = parsed.contentType;
    ext = parsed.ext;
  } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const response = await fetch(trimmed);
      if (!response.ok) return trimmed;
      blob = await response.blob();
      contentType = blob.type || 'image/jpeg';
      if (contentType.includes('png')) ext = 'png';
      else if (contentType.includes('webp')) ext = 'webp';
      else if (contentType.includes('svg')) ext = 'svg';
    } catch {
      // Third-party CORS blocked fetch; keep external URL intact
      return trimmed;
    }
  } else {
    return trimmed;
  }

  const safePath = `${basePath}.${ext}`;
  const { error } = await client.storage.from(bucket).upload(safePath, blob, {
    upsert: true,
    contentType,
    cacheControl: '3600'
  });

  if (error) {
    throw new Error(`อัปโหลดรูปภาพไปยัง Supabase Storage (${bucket}) ไม่สำเร็จ: ${error.message}`);
  }

  const { data } = client.storage.from(bucket).getPublicUrl(safePath);
  return `${data.publicUrl}?v=${Date.now()}`;
}

export async function uploadStudentPhoto(studentId: string, photoInput: string): Promise<string> {
  const trimmed = (photoInput || '').trim();
  if (!trimmed) {
    await deleteStudentPhotoFromStorage(studentId);
    return '';
  }
  const safeId = studentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return uploadImageToSupabaseStorage(STUDENT_PHOTOS_BUCKET, `students/${safeId}`, trimmed);
}

export async function uploadSchoolLogo(logoInput: string): Promise<string> {
  const trimmed = (logoInput || '').trim();
  if (!trimmed) return '';
  return uploadImageToSupabaseStorage(SCHOOL_ASSETS_BUCKET, 'branding/school-logo', trimmed);
}

export async function deleteStudentPhotoFromStorage(studentId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeId = studentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  try {
    await client.storage.from(STUDENT_PHOTOS_BUCKET).remove([
      `students/${safeId}.jpg`,
      `students/${safeId}.png`,
      `students/${safeId}.webp`,
      `${safeId}.jpg`,
      `${safeId}.png`,
      `${safeId}.webp`
    ]);
  } catch (err) {
    console.warn('deleteStudentPhotoFromStorage warning:', err);
  }
}

// ============================================================================
// Pagination Helper (Handles > 1,000 rows safely)
// ============================================================================

async function fetchAllPaginated(
  client: SupabaseClient,
  table: string,
  orderByCol?: { column: string; ascending: boolean }
): Promise<Record<string, any>[]> {
  const pageSize = 1000;
  const allRows: Record<string, any>[] = [];
  let from = 0;

  while (true) {
    let q = client.from(table).select('*').range(from, from + pageSize - 1);
    if (orderByCol) {
      q = q.order(orderByCol.column, { ascending: orderByCol.ascending });
    }
    const { data, error } = await q;
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
}

async function upsertInChunks(
  client: SupabaseClient,
  table: string,
  rows: Record<string, any>[],
  chunkSize: number = 300
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from(table).upsert(chunk, { onConflict: 'id' });
    if (error) throw error;
  }
}

async function deleteByIdsInChunks(
  client: SupabaseClient,
  table: string,
  ids: string[],
  chunkSize: number = 300
): Promise<void> {
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const { error } = await client.from(table).delete().in('id', chunk);
    if (error) throw error;
  }
}

// ============================================================================
// App Users
// ============================================================================

export async function initDefaultAdminUser(): Promise<AppUser[]> {
  const client = getSupabaseClient();
  if (!client) {
    const cached = getLocalCachedUsers();
    return cached.length > 0 ? cached : [...DEFAULT_INITIAL_USERS];
  }

  try {
    const rows = await fetchAllPaginated(client, USERS_TABLE);
    if (rows.length === 0) {
      await upsertInChunks(client, USERS_TABLE, DEFAULT_INITIAL_USERS.map(userToRow));
      setLocalCachedUsers([...DEFAULT_INITIAL_USERS]);
      return [...DEFAULT_INITIAL_USERS];
    }

    const users = rows.map(rowToUser);
    const adminExists = users.some(u => u.username === 'admin');
    if (!adminExists) {
      await client.from(USERS_TABLE).upsert(userToRow(DEFAULT_ADMIN_USER), { onConflict: 'id' });
      users.push(DEFAULT_ADMIN_USER);
    }

    const cached = getLocalCachedUsers();
    for (const c of cached) {
      if (!users.some(u => u.id === c.id || u.username?.toLowerCase() === c.username?.toLowerCase())) {
        users.push(c);
      }
    }
    setLocalCachedUsers(users);
    return users;
  } catch (err) {
    console.warn('initDefaultAdminUser error:', err);
    notifyQuotaExceeded(err, 'ตรวจสอบบัญชีผู้ดูแลระบบเริ่มต้น', 'READ');
    const cached = getLocalCachedUsers();
    return cached.length > 0 ? cached : [...DEFAULT_INITIAL_USERS];
  }
}

export async function fetchAppUsers(forceRefresh: boolean = false): Promise<AppUser[]> {
  return dedupeRequest(`fetchAppUsers:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<AppUser[]>('app_users');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'app_users') && cachedEntry.data.length > 0) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        const cached = getLocalCachedUsers();
        return cached.length > 0 ? cached : [...DEFAULT_INITIAL_USERS];
      }

      const rows = await fetchAllPaginated(client, USERS_TABLE);
      recordRealOperation('READ', Math.max(rows.length, 1), USERS_TABLE, 'FETCH_APP_USERS', `โหลดบัญชีผู้ใช้งาน ${rows.length} บัญชี`);

      if (rows.length === 0) {
        const seeded = await initDefaultAdminUser();
        await setCachedCollection('app_users', seeded);
        return seeded;
      }

      const users = rows.map(rowToUser);
      const cached = getLocalCachedUsers();
      for (const c of cached) {
        if (!users.some(u => u.id === c.id || u.username?.toLowerCase() === c.username?.toLowerCase())) {
          users.push(c);
        }
      }

      setLocalCachedUsers(users);
      await setCachedCollection('app_users', users);
      return users;
    } catch (e) {
      console.warn('fetchAppUsers error:', e);
      notifyQuotaExceeded(e, 'โหลดข้อมูลบัญชีผู้ใช้งานระบบ', 'READ');
      const cached = getLocalCachedUsers();
      return cached.length > 0 ? cached : [...DEFAULT_INITIAL_USERS];
    }
  });
}

export async function saveAppUser(user: AppUser): Promise<void> {
  const nowIso = new Date().toISOString();
  const updatedUser: AppUser = { ...user, updatedAt: nowIso };

  try {
    const cached = getLocalCachedUsers();
    const idx = cached.findIndex(u => u.id === user.id || u.username?.toLowerCase() === user.username?.toLowerCase());
    const updated = idx >= 0
      ? cached.map((u, i) => (i === idx ? { ...u, ...updatedUser } : u))
      : [...cached, updatedUser];
    setLocalCachedUsers(updated);
  } catch (localErr) {
    console.warn('Failed to update local user cache:', localErr);
  }

  try {
    const client = getSupabaseClient();
    if (!client) return;
    const { error } = await client.from(USERS_TABLE).upsert(userToRow(updatedUser), { onConflict: 'id' });
    if (error) throw error;
    recordRealOperation('WRITE', 1, USERS_TABLE, 'SAVE_APP_USER', `บันทึกผู้ใช้ ${user.username}`);
  } catch (err: any) {
    console.warn('saveAppUser Supabase error:', err);
    notifyQuotaExceeded(err, `บันทึกข้อมูลผู้ใช้งาน ${user.username}`, 'WRITE');
  }
}

export async function deleteAppUser(userId: string): Promise<void> {
  if (userId === 'admin') {
    throw new Error('ไม่สามารถลบบัญชีผู้ดูแลระบบหลัก (admin) ได้');
  }

  try {
    const cached = getLocalCachedUsers();
    setLocalCachedUsers(cached.filter(u => u.id !== userId));
  } catch {}

  try {
    const client = getSupabaseClient();
    if (!client) return;
    const { error } = await client.from(USERS_TABLE).delete().eq('id', userId);
    if (error) throw error;
    recordRealOperation('DELETE', 1, USERS_TABLE, 'DELETE_APP_USER', `ลบผู้ใช้ ${userId}`);
  } catch (err) {
    console.warn('deleteAppUser Supabase error:', err);
    notifyQuotaExceeded(err, `ลบบัญชีผู้ใช้งาน ${userId}`, 'DELETE');
  }
}

// ============================================================================
// Student Access Grants
// ============================================================================

export async function saveStudentAccessGrant(grant: StudentAccessGrant): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from(ACCESS_GRANTS_TABLE).upsert(grantToRow(grant), { onConflict: 'id' });
  if (error) throw error;
  recordRealOperation('WRITE', 1, ACCESS_GRANTS_TABLE, 'SAVE_GRANT', `ออกสิทธิ์ให้นักเรียน ${grant.studentId}`);
}

export async function revokeStudentAccessGrant(grantId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from(ACCESS_GRANTS_TABLE)
    .update({ is_active: false, revoked_at: new Date().toISOString() })
    .eq('id', grantId);
  if (error) throw error;
  recordRealOperation('WRITE', 1, ACCESS_GRANTS_TABLE, 'REVOKE_GRANT', `ยกเลิกสิทธิ์ ${grantId}`);
}

export async function batchSaveStudentAccessGrants(grants: StudentAccessGrant[]): Promise<void> {
  if (!grants || grants.length === 0) return;
  const client = requireSupabaseClient();
  await upsertInChunks(client, ACCESS_GRANTS_TABLE, grants.map(grantToRow));
  recordRealOperation('WRITE', grants.length, ACCESS_GRANTS_TABLE, 'BATCH_SAVE_GRANTS', `ออกสิทธิ์กลุ่ม ${grants.length} รายการ`);
}

export async function batchRevokeAllStudentAccessGrants(grantIds: string[]): Promise<void> {
  if (!grantIds || grantIds.length === 0) return;
  const client = requireSupabaseClient();
  const now = new Date().toISOString();
  for (let i = 0; i < grantIds.length; i += 300) {
    const chunk = grantIds.slice(i, i + 300);
    const { error } = await client
      .from(ACCESS_GRANTS_TABLE)
      .update({ is_active: false, revoked_at: now })
      .in('id', chunk);
    if (error) throw error;
  }
  recordRealOperation('WRITE', grantIds.length, ACCESS_GRANTS_TABLE, 'BATCH_REVOKE_GRANTS', `ยกเลิกสิทธิ์กลุ่ม ${grantIds.length} รายการ`);
}

export async function fetchStudentAccessGrants(forceRefresh: boolean = false): Promise<StudentAccessGrant[]> {
  return dedupeRequest(`fetchStudentAccessGrants:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<StudentAccessGrant[]>('student_access_grants');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'student_access_grants')) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        const cachedEntry = await getCachedCollection<StudentAccessGrant[]>('student_access_grants');
        return cachedEntry?.data || [];
      }

      const rows = await fetchAllPaginated(client, ACCESS_GRANTS_TABLE, { column: 'granted_at', ascending: false });
      recordRealOperation('READ', Math.max(rows.length, 1), ACCESS_GRANTS_TABLE, 'FETCH_ACCESS_GRANTS', `โหลดสิทธิ์เข้าดูนักเรียน ${rows.length} รายการ`);
      const list = rows.map(rowToGrant);
      await setCachedCollection('student_access_grants', list);
      return list;
    } catch (e) {
      console.warn('fetchStudentAccessGrants error:', e);
      notifyQuotaExceeded(e, 'โหลดสิทธิ์การเข้าดูข้อมูลนักเรียน', 'READ');
      const cachedEntry = await getCachedCollection<StudentAccessGrant[]>('student_access_grants');
      return cachedEntry?.data || [];
    }
  });
}

// ============================================================================
// Students & Photos (Supabase PostgreSQL + Supabase Storage)
// ============================================================================

async function normalizeStudentWithStoragePhoto(student: Student): Promise<Student> {
  const nowIso = new Date().toISOString();
  let finalPhotoUrl = student.photoUrl;

  if (student.photoUrl && student.photoUrl.trim().startsWith('data:')) {
    try {
      finalPhotoUrl = await uploadStudentPhoto(student.id, student.photoUrl);
    } catch (err) {
      console.warn(`Photo upload to Supabase Storage skipped for ${student.id}:`, err);
    }
  } else if (student.photoUrl === '') {
    await deleteStudentPhotoFromStorage(student.id);
    finalPhotoUrl = undefined;
  }

  return {
    ...student,
    photoUrl: finalPhotoUrl,
    updatedAt: nowIso
  };
}

export async function saveStudentToDb(student: Student): Promise<void> {
  const client = requireSupabaseClient();
  const normalized = await normalizeStudentWithStoragePhoto(student);
  const { error } = await client.from(STUDENTS_TABLE).upsert(studentToRow(normalized), { onConflict: 'id' });
  if (error) throw error;
  recordRealOperation('WRITE', 1, STUDENTS_TABLE, 'SAVE_STUDENT', `บันทึกข้อมูลนักเรียน ${student.id} ${student.title || ''}${student.firstName} ${student.lastName}`);
}

export async function batchSaveStudents(students: Student[]): Promise<number> {
  if (!students || students.length === 0) return 0;
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();

  const normalizedList: Student[] = [];
  for (const s of students) {
    if (s.photoUrl && s.photoUrl.trim().startsWith('data:')) {
      const uploaded = await uploadStudentPhoto(s.id, s.photoUrl).catch(() => s.photoUrl);
      normalizedList.push({ ...s, photoUrl: uploaded, updatedAt: nowIso });
    } else if (s.photoUrl === '') {
      await deleteStudentPhotoFromStorage(s.id);
      const copy = { ...s, updatedAt: nowIso };
      delete copy.photoUrl;
      normalizedList.push(copy);
    } else {
      normalizedList.push({ ...s, updatedAt: nowIso });
    }
  }

  await upsertInChunks(client, STUDENTS_TABLE, normalizedList.map(studentToRow), 250);
  recordRealOperation('WRITE', normalizedList.length, STUDENTS_TABLE, 'BATCH_SAVE_STUDENTS', `บันทึกข้อมูลนักเรียน ${normalizedList.length} คน`);
  return normalizedList.length;
}

export async function recordConductLogTransaction(
  log: ConductLog,
  updatedStudent: Student
): Promise<void> {
  try {
    const client = requireSupabaseClient();
    const nowIso = new Date().toISOString();
    const { error: logErr } = await client.from(CONDUCT_LOGS_TABLE).upsert(conductLogToRow(log), { onConflict: 'id' });
    if (logErr) throw logErr;

    const { error: stuErr } = await client
      .from(STUDENTS_TABLE)
      .upsert(studentToRow({ ...updatedStudent, updatedAt: nowIso }), { onConflict: 'id' });
    if (stuErr) throw stuErr;

    recordRealOperation('WRITE', 2, CONDUCT_LOGS_TABLE, 'RECORD_CONDUCT_LOG', `บันทึกคะแนน ${log.studentId} (${log.type === 'DEDUCT' ? 'หัก' : 'เพิ่ม'} ${log.points} คะแนน)`);
  } catch (err) {
    notifyQuotaExceeded(err, `บันทึกคะแนนความประพฤตินักเรียน ${log.studentId}`, 'WRITE');
    throw err;
  }
}

export async function batchRecordConductLogsTransaction(
  logs: ConductLog[],
  updatedStudents: Student[]
): Promise<{ successLogsCount: number; affectedStudentsCount: number }> {
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();

  if (logs.length > 0) {
    await upsertInChunks(client, CONDUCT_LOGS_TABLE, logs.map(conductLogToRow), 250);
  }
  if (updatedStudents.length > 0) {
    await upsertInChunks(
      client,
      STUDENTS_TABLE,
      updatedStudents.map(s => studentToRow({ ...s, updatedAt: nowIso })),
      250
    );
  }

  recordRealOperation('WRITE', logs.length + updatedStudents.length, CONDUCT_LOGS_TABLE, 'BATCH_RECORD_CONDUCT_LOGS', `บันทึกคะแนนกลุ่ม ${logs.length} รายการ (ปรับปรุงนักเรียน ${updatedStudents.length} คน)`);
  return {
    successLogsCount: logs.length,
    affectedStudentsCount: updatedStudents.length
  };
}

export async function updateConductLogTransaction(
  updatedLog: ConductLog,
  updatedStudent: Student
): Promise<void> {
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();

  const { error: logErr } = await client.from(CONDUCT_LOGS_TABLE).upsert(conductLogToRow(updatedLog), { onConflict: 'id' });
  if (logErr) throw logErr;

  const { error: stuErr } = await client
    .from(STUDENTS_TABLE)
    .upsert(studentToRow({ ...updatedStudent, updatedAt: nowIso }), { onConflict: 'id' });
  if (stuErr) throw stuErr;

  recordRealOperation('WRITE', 2, CONDUCT_LOGS_TABLE, 'UPDATE_CONDUCT_LOG', `แก้ไขรายการคะแนน ${updatedLog.id}`);
}

export async function deleteConductLogTransaction(
  logId: string,
  updatedStudent: Student
): Promise<void> {
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();

  const { error: delErr } = await client.from(CONDUCT_LOGS_TABLE).delete().eq('id', logId);
  if (delErr) throw delErr;

  const { error: stuErr } = await client
    .from(STUDENTS_TABLE)
    .upsert(studentToRow({ ...updatedStudent, updatedAt: nowIso }), { onConflict: 'id' });
  if (stuErr) throw stuErr;

  recordRealOperation('DELETE', 1, CONDUCT_LOGS_TABLE, 'DELETE_CONDUCT_LOG', `ลบรายการคะแนน ${logId}`);
  recordRealOperation('WRITE', 1, STUDENTS_TABLE, 'UPDATE_STUDENT_ON_DELETE_LOG', `คืนคะแนนนักเรียน ${updatedStudent.id}`);
}

export async function deleteStudentFromDb(studentId: string): Promise<void> {
  const client = requireSupabaseClient();
  await deleteStudentPhotoFromStorage(studentId);
  const { error } = await client.from(STUDENTS_TABLE).delete().eq('id', studentId);
  if (error) throw error;
  recordRealOperation('DELETE', 1, STUDENTS_TABLE, 'DELETE_STUDENT', `ลบนักเรียน ${studentId}`);
}

export async function batchDeleteStudents(studentIds: string[]): Promise<number> {
  if (!studentIds || studentIds.length === 0) return 0;
  const client = requireSupabaseClient();
  for (const id of studentIds) {
    await deleteStudentPhotoFromStorage(id);
  }
  await deleteByIdsInChunks(client, STUDENTS_TABLE, studentIds);
  recordRealOperation('DELETE', studentIds.length, STUDENTS_TABLE, 'BATCH_DELETE_STUDENTS', `ลบนักเรียนกลุ่ม ${studentIds.length} คน`);
  return studentIds.length;
}

export async function clearAllStudentPhotos(): Promise<{ clearedCount: number }> {
  try {
    const client = requireSupabaseClient();
    const { data: withPhotos, error: fetchErr } = await client
      .from(STUDENTS_TABLE)
      .select('id, photo_url')
      .not('photo_url', 'is', null)
      .neq('photo_url', '');
    if (fetchErr) throw fetchErr;

    const ids = (withPhotos || []).map((r: any) => String(r.id));
    for (const id of ids) {
      await deleteStudentPhotoFromStorage(id);
    }

    if (ids.length > 0) {
      const nowIso = new Date().toISOString();
      for (let i = 0; i < ids.length; i += 300) {
        const chunk = ids.slice(i, i + 300);
        const { error: upErr } = await client
          .from(STUDENTS_TABLE)
          .update({ photo_url: null, updated_at: nowIso })
          .in('id', chunk);
        if (upErr) throw upErr;
      }
    }

    // Also remove any orphaned objects in student-photos/students
    try {
      const { data: files } = await client.storage.from(STUDENT_PHOTOS_BUCKET).list('students', { limit: 1000 });
      if (files && files.length > 0) {
        const paths = files.map(f => `students/${f.name}`);
        await client.storage.from(STUDENT_PHOTOS_BUCKET).remove(paths);
      }
    } catch {}

    return { clearedCount: ids.length };
  } catch (err) {
    console.error('clearAllStudentPhotos error:', err);
    notifyQuotaExceeded(err, 'ล้างรูปภาพนักเรียนทั้งหมด', 'WRITE');
    return { clearedCount: 0 };
  }
}

export async function deleteStudentConductLogs(studentId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from(CONDUCT_LOGS_TABLE).delete().eq('student_id', studentId);
  if (error) throw error;
}

export async function fetchAllStudents(forceRefresh: boolean = false): Promise<Student[]> {
  return dedupeRequest(`fetchAllStudents:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<Student[]>('students');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'students')) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        const cachedEntry = await getCachedCollection<Student[]>('students');
        return cachedEntry?.data || [];
      }

      const rows = await fetchAllPaginated(client, STUDENTS_TABLE, { column: 'id', ascending: true });
      const students = rows.map(rowToStudent);
      recordRealOperation('READ', Math.max(students.length, 1), STUDENTS_TABLE, 'FETCH_ALL_STUDENTS', `โหลดรายชื่อนักเรียน ${students.length} คน`);
      await setCachedCollection('students', students);
      return students;
    } catch (err) {
      if (notifyQuotaExceeded(err, 'โหลดรายชื่อนักเรียนทั้งหมด', 'READ')) {
        const cachedEntry = await getCachedCollection<Student[]>('students');
        if (cachedEntry && Array.isArray(cachedEntry.data)) return cachedEntry.data;
      }
      throw err;
    }
  });
}

export async function fetchAllConductLogs(forceRefresh: boolean = false): Promise<ConductLog[]> {
  return dedupeRequest(`fetchAllConductLogs:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<ConductLog[]>('conduct_logs');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'conduct_logs')) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        const cachedEntry = await getCachedCollection<ConductLog[]>('conduct_logs');
        return cachedEntry?.data || [];
      }

      const rows = await fetchAllPaginated(client, CONDUCT_LOGS_TABLE, { column: 'recorded_at', ascending: false });
      const logs = rows.map(rowToConductLog);
      recordRealOperation('READ', Math.max(logs.length, 1), CONDUCT_LOGS_TABLE, 'FETCH_ALL_CONDUCT_LOGS', `โหลดประวัติคะแนน ${logs.length} รายการ`);
      await setCachedCollection('conduct_logs', logs);
      return logs;
    } catch (err) {
      if (notifyQuotaExceeded(err, 'โหลดประวัติบันทึกคะแนนความประพฤติ', 'READ')) {
        const cachedEntry = await getCachedCollection<ConductLog[]>('conduct_logs');
        if (cachedEntry && Array.isArray(cachedEntry.data)) return cachedEntry.data;
      }
      throw err;
    }
  });
}

export async function lookupStudentForPortal(studentId: string): Promise<{
  student: Student | null;
  logs: ConductLog[];
  grants: StudentAccessGrant[];
}> {
  const cleanId = studentId.trim();
  if (!cleanId) return { student: null, logs: [], grants: [] };

  return dedupeRequest(`lookupStudentForPortal:${cleanId.toLowerCase()}`, async () => {
    try {
      let student: Student | null = null;
      let totalReads = 0;

      const cachedStudents = await getCachedCollection<Student[]>('students');
      if (cachedStudents && isCacheFresh(cachedStudents.cachedAt, 'students')) {
        const found = cachedStudents.data.find(
          s => s && (s.id.trim() === cleanId || s.id.trim().toLowerCase() === cleanId.toLowerCase())
        );
        if (found) student = found;
      }

      const client = getSupabaseClient();
      if (!client) {
        return { student, logs: [], grants: [] };
      }

      if (!student) {
        const { data: stuData, error: stuErr } = await client
          .from(STUDENTS_TABLE)
          .select('*')
          .eq('id', cleanId)
          .maybeSingle();
        if (stuErr) throw stuErr;
        totalReads += 1;
        if (stuData) {
          student = rowToStudent(stuData);
        }
      }

      if (!student) {
        if (totalReads > 0) {
          recordRealOperation('READ', totalReads, STUDENTS_TABLE, 'PORTAL_STUDENT_LOOKUP_MISS', `ค้นหานักเรียนรหัส ${cleanId} (ไม่พบ)`);
        }
        return { student: null, logs: [], grants: [] };
      }

      const [logsRes, grantsRes] = await Promise.all([
        client.from(CONDUCT_LOGS_TABLE).select('*').eq('student_id', student.id).order('recorded_at', { ascending: false }),
        client.from(ACCESS_GRANTS_TABLE).select('*').eq('student_id', student.id).order('granted_at', { ascending: false })
      ]);

      if (logsRes.error) throw logsRes.error;
      if (grantsRes.error) throw grantsRes.error;

      const logs = (logsRes.data || []).map(rowToConductLog);
      const grants = (grantsRes.data || []).map(rowToGrant);
      totalReads += logs.length + grants.length;
      recordRealOperation('READ', Math.max(totalReads, 1), STUDENTS_TABLE, 'PORTAL_STUDENT_LOOKUP', `ตรวจสอบคะแนนนักเรียน ${student.id} (แบบเจาะจงรายคน)`);

      return { student, logs, grants };
    } catch (err) {
      notifyQuotaExceeded(err, `ค้นหาข้อมูลคะแนนนักเรียนรหัส ${cleanId}`, 'READ');
      throw err;
    }
  });
}

export async function fetchStudentConductLogs(studentId: string): Promise<ConductLog[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from(CONDUCT_LOGS_TABLE)
    .select('*')
    .eq('student_id', studentId)
    .order('recorded_at', { ascending: false });
  if (error) throw error;
  const logs = (data || []).map(rowToConductLog);
  recordRealOperation('READ', Math.max(logs.length, 1), CONDUCT_LOGS_TABLE, 'FETCH_STUDENT_LOGS', `โหลดประวัตินักเรียน ${studentId} (${logs.length} รายการ)`);
  return logs;
}

// ============================================================================
// System Settings & School Logo
// ============================================================================

export async function saveSystemSettings(settings: SystemSettings): Promise<void> {
  const client = requireSupabaseClient();
  let finalLogoUrl = settings.logoUrl || '';
  if (finalLogoUrl.startsWith('data:')) {
    try {
      finalLogoUrl = await uploadSchoolLogo(finalLogoUrl);
    } catch (err) {
      console.warn('Logo upload to Supabase Storage warning:', err);
    }
  }

  const normalized: SystemSettings = {
    ...settings,
    logoUrl: finalLogoUrl,
    schoolName: settings.schoolNameTh || settings.schoolName || DEFAULT_SETTINGS.schoolNameTh
  };

  const { error } = await client.from(SETTINGS_TABLE).upsert(settingsToRow(normalized), { onConflict: 'id' });
  if (error) throw error;

  await setCachedCollection('settings_global_config', normalized);
  try {
    localStorage.setItem('conduct_cached_settings', JSON.stringify(normalized));
  } catch {}
  recordRealOperation('WRITE', 1, SETTINGS_TABLE, 'SAVE_SETTINGS', 'บันทึกการตั้งค่าระบบ');
}

export async function fetchSystemSettings(forceRefresh: boolean = false): Promise<SystemSettings> {
  return dedupeRequest(`fetchSystemSettings:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<SystemSettings>('settings_global_config');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'settings_global_config')) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        const cachedEntry = await getCachedCollection<SystemSettings>('settings_global_config');
        return cachedEntry?.data || DEFAULT_SETTINGS;
      }

      const { data, error } = await client
        .from(SETTINGS_TABLE)
        .select('*')
        .eq('id', 'global_config')
        .maybeSingle();

      if (error) throw error;
      recordRealOperation('READ', 1, SETTINGS_TABLE, 'FETCH_SETTINGS', 'โหลดการตั้งค่าระบบ');

      if (data) {
        const merged = rowToSettings(data);
        await setCachedCollection('settings_global_config', merged);
        try {
          localStorage.setItem('conduct_cached_settings', JSON.stringify(merged));
        } catch {}
        return merged;
      }
    } catch (e) {
      console.warn('fetchSystemSettings error:', e);
      notifyQuotaExceeded(e, 'โหลดการตั้งค่าระบบ', 'READ');
    }
    const cachedEntry = await getCachedCollection<SystemSettings>('settings_global_config');
    return cachedEntry?.data || DEFAULT_SETTINGS;
  });
}

// ============================================================================
// Homeroom Advisors
// ============================================================================

export async function fetchHomeroomAdvisors(academicYear?: number, forceRefresh: boolean = false): Promise<HomeroomAdvisor[]> {
  return dedupeRequest(`fetchHomeroomAdvisors:${academicYear || 'ALL'}:${forceRefresh}`, async () => {
    try {
      let allList: HomeroomAdvisor[] | null = null;
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<HomeroomAdvisor[]>('homeroom_advisors');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'homeroom_advisors')) {
          allList = cachedEntry.data;
        }
      }

      if (!allList) {
        const client = getSupabaseClient();
        if (!client) {
          const cachedEntry = await getCachedCollection<HomeroomAdvisor[]>('homeroom_advisors');
          allList = cachedEntry?.data || [];
        } else {
          const rows = await fetchAllPaginated(client, ADVISORS_TABLE);
          recordRealOperation('READ', Math.max(rows.length, 1), ADVISORS_TABLE, 'FETCH_ADVISORS', `โหลดข้อมูลครูที่ปรึกษา ${rows.length} รายการ`);
          allList = rows.map(rowToAdvisor);
          await setCachedCollection('homeroom_advisors', allList);
        }
      }

      let list = [...allList];
      if (academicYear) {
        list = list.filter(a => a.academicYear === academicYear);
      }
      return list.sort((a, b) => {
        if (a.gradeLevel !== b.gradeLevel) return a.gradeLevel.localeCompare(b.gradeLevel);
        if (a.room !== b.room) return a.room - b.room;
        return (a.advisorOrder || 1) - (b.advisorOrder || 1);
      });
    } catch (e) {
      console.warn('fetchHomeroomAdvisors error:', e);
      notifyQuotaExceeded(e, 'โหลดข้อมูลครูที่ปรึกษา', 'READ');
      const cachedEntry = await getCachedCollection<HomeroomAdvisor[]>('homeroom_advisors');
      return cachedEntry?.data || [];
    }
  });
}

export async function deleteAllHomeroomAdvisors(clearStudentAdvisorNames: boolean = true): Promise<{
  deletedAdvisors: number;
  clearedStudents: number;
}> {
  try {
    const client = requireSupabaseClient();
    const advRows = await fetchAllPaginated(client, ADVISORS_TABLE);
    const advIds = advRows.map(r => String(r.id));
    if (advIds.length > 0) {
      await deleteByIdsInChunks(client, ADVISORS_TABLE, advIds);
    }

    let clearedStudents = 0;
    if (clearStudentAdvisorNames) {
      const { data: withAdv, error: stErr } = await client
        .from(STUDENTS_TABLE)
        .select('id')
        .not('advisor_name', 'is', null)
        .neq('advisor_name', '');
      if (stErr) throw stErr;

      const ids = (withAdv || []).map((r: any) => String(r.id));
      const nowIso = new Date().toISOString();
      for (let i = 0; i < ids.length; i += 300) {
        const chunk = ids.slice(i, i + 300);
        const { error: upErr } = await client
          .from(STUDENTS_TABLE)
          .update({ advisor_name: '', updated_at: nowIso })
          .in('id', chunk);
        if (upErr) throw upErr;
        clearedStudents += chunk.length;
      }
    }

    return { deletedAdvisors: advIds.length, clearedStudents };
  } catch (err) {
    console.error('deleteAllHomeroomAdvisors error:', err);
    notifyQuotaExceeded(err, 'ลบข้อมูลครูที่ปรึกษาทั้งหมด', 'DELETE');
    return { deletedAdvisors: 0, clearedStudents: 0 };
  }
}

export async function saveHomeroomAdvisor(advisor: HomeroomAdvisor, syncToStudents: boolean = true): Promise<void> {
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();
  const payload: HomeroomAdvisor = {
    ...advisor,
    updatedAt: nowIso,
    createdAt: advisor.createdAt || nowIso
  };
  const { error } = await client.from(ADVISORS_TABLE).upsert(advisorToRow(payload), { onConflict: 'id' });
  if (error) throw error;

  if (syncToStudents) {
    await syncClassroomAdvisorToStudents(advisor.gradeLevel, advisor.room, advisor.academicYear, advisor.fullName);
  }
}

export async function batchSaveHomeroomAdvisors(
  advisors: HomeroomAdvisor[],
  syncToStudents: boolean = true
): Promise<{ savedCount: number; syncedStudentsCount: number }> {
  if (!advisors || advisors.length === 0) return { savedCount: 0, syncedStudentsCount: 0 };
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();
  const rows = advisors.map(adv =>
    advisorToRow({
      ...adv,
      updatedAt: nowIso,
      createdAt: adv.createdAt || nowIso
    })
  );
  await upsertInChunks(client, ADVISORS_TABLE, rows);

  let syncedStudentsCount = 0;
  if (syncToStudents && advisors.length > 0) {
    const year = advisors[0].academicYear || 2569;
    syncedStudentsCount = await syncAllAdvisorsToStudents(advisors, year);
  }

  return { savedCount: advisors.length, syncedStudentsCount };
}

export async function deleteHomeroomAdvisor(advisorId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from(ADVISORS_TABLE).delete().eq('id', advisorId);
  if (error) throw error;
}

export async function syncClassroomAdvisorToStudents(
  gradeLevel: GradeLevel,
  room: number,
  academicYear: number = 2569,
  advisorName: string
): Promise<number> {
  try {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from(STUDENTS_TABLE)
      .select('*')
      .eq('room', Number(room))
      .eq('status', 'ACTIVE');
    if (error) throw error;

    const students = (data || []).map(rowToStudent);
    recordRealOperation('READ', Math.max(students.length, 1), STUDENTS_TABLE, 'SYNC_CLASSROOM_ADVISOR', `ตรวจสอบนักเรียนห้อง ${room} เพื่ออัปเดตครูที่ปรึกษา`);

    const matchingIds: string[] = [];
    for (const st of students) {
      const { grade } = calculateStudentGrade(st.entryYear, st.entryLevel, academicYear);
      if (grade === gradeLevel) matchingIds.push(st.id);
    }

    if (matchingIds.length === 0) return 0;

    const nowIso = new Date().toISOString();
    for (let i = 0; i < matchingIds.length; i += 300) {
      const chunk = matchingIds.slice(i, i + 300);
      const { error: upErr } = await client
        .from(STUDENTS_TABLE)
        .update({ advisor_name: advisorName, updated_at: nowIso })
        .in('id', chunk);
      if (upErr) throw upErr;
    }

    return matchingIds.length;
  } catch (err) {
    console.error('syncClassroomAdvisorToStudents error:', err);
    notifyQuotaExceeded(err, `อัปเดตครูที่ปรึกษาห้อง ${room}`, 'READ');
    return 0;
  }
}

export async function syncAllAdvisorsToStudents(
  advisors: HomeroomAdvisor[],
  academicYear: number = 2569
): Promise<number> {
  try {
    const client = requireSupabaseClient();
    const advisorMap = new Map<string, HomeroomAdvisor[]>();
    advisors.forEach(a => {
      const key = `${a.gradeLevel}_${a.room}`;
      const current = advisorMap.get(key) || [];
      current.push(a);
      advisorMap.set(key, current);
    });

    const rows = await fetchAllPaginated(client, STUDENTS_TABLE);
    const students = rows.map(rowToStudent);
    const toUpdate: Student[] = [];
    const nowIso = new Date().toISOString();

    for (const st of students) {
      if (st.status === 'ACTIVE') {
        const { grade } = calculateStudentGrade(st.entryYear, st.entryLevel, academicYear);
        const key = `${grade}_${st.room}`;
        const advList = advisorMap.get(key);
        if (advList && advList.length > 0) {
          const sorted = [...advList].sort((a, b) => (Number(a.advisorOrder) || 1) - (Number(b.advisorOrder) || 1));
          const combined = sorted.map(a => a.fullName || `${a.prefix || ''}${a.firstName} ${a.lastName}`.trim()).join(', ');
          if (st.advisorName !== combined) {
            toUpdate.push({ ...st, advisorName: combined, updatedAt: nowIso });
          }
        }
      }
    }

    if (toUpdate.length === 0) return 0;
    await upsertInChunks(client, STUDENTS_TABLE, toUpdate.map(studentToRow), 250);
    return toUpdate.length;
  } catch (err) {
    console.error('syncAllAdvisorsToStudents error:', err);
    notifyQuotaExceeded(err, 'ซิงค์รายชื่อครูที่ปรึกษาทั้งโรงเรียน', 'READ');
    return 0;
  }
}

// ============================================================================
// Sample Data, Reset, & Conduct Reconciliation
// ============================================================================

export async function clearSampleMockData(): Promise<{
  deletedStudents: number;
  deletedLogs: number;
  deletedGrants: number;
  deletedAdvisors: number;
}> {
  const client = requireSupabaseClient();
  const sampleStudentIds = ['05505', '05506', '05507', '05508', '05509', '05510', '05511', '05512'];
  const sampleLogIds = ['log-001', 'log-002', 'log-003', 'log-004', 'log-005', 'log-006', 'log-007', 'log-008', 'log-009'];

  const [stuRows, logRows, grantRows, advRows] = await Promise.all([
    fetchAllPaginated(client, STUDENTS_TABLE),
    fetchAllPaginated(client, CONDUCT_LOGS_TABLE),
    fetchAllPaginated(client, ACCESS_GRANTS_TABLE),
    fetchAllPaginated(client, ADVISORS_TABLE)
  ]);

  const delStuIds = stuRows
    .filter(r => r.is_sample_data || sampleStudentIds.includes(r.id))
    .map(r => String(r.id));
  const delLogIds = logRows
    .filter(r => sampleLogIds.includes(r.id) || sampleStudentIds.includes(r.student_id))
    .map(r => String(r.id));
  const delGrantIds = grantRows
    .filter(r => sampleStudentIds.includes(r.student_id))
    .map(r => String(r.id));
  const delAdvIds = advRows
    .filter(r => r.is_sample_data || String(r.id).startsWith('adv-2569-'))
    .map(r => String(r.id));

  if (delStuIds.length > 0) await deleteByIdsInChunks(client, STUDENTS_TABLE, delStuIds);
  if (delLogIds.length > 0) await deleteByIdsInChunks(client, CONDUCT_LOGS_TABLE, delLogIds);
  if (delGrantIds.length > 0) await deleteByIdsInChunks(client, ACCESS_GRANTS_TABLE, delGrantIds);
  if (delAdvIds.length > 0) await deleteByIdsInChunks(client, ADVISORS_TABLE, delAdvIds);

  return {
    deletedStudents: delStuIds.length,
    deletedLogs: delLogIds.length,
    deletedGrants: delGrantIds.length,
    deletedAdvisors: delAdvIds.length
  };
}

export async function seedSampleMockData(): Promise<{
  seededStudents: number;
  seededLogs: number;
  seededAdvisors: number;
}> {
  const client = requireSupabaseClient();
  const seededStudents = await batchSaveStudents(INITIAL_SAMPLE_STUDENTS);
  await upsertInChunks(client, CONDUCT_LOGS_TABLE, INITIAL_SAMPLE_LOGS.map(conductLogToRow));
  const { savedCount: seededAdvisors } = await batchSaveHomeroomAdvisors(INITIAL_SAMPLE_ADVISORS, true);
  return {
    seededStudents,
    seededLogs: INITIAL_SAMPLE_LOGS.length,
    seededAdvisors
  };
}

export async function resetDatabaseToAdminOnly(): Promise<void> {
  const client = requireSupabaseClient();

  const [stuRows, logRows, grantRows, advRows, userRows] = await Promise.all([
    fetchAllPaginated(client, STUDENTS_TABLE),
    fetchAllPaginated(client, CONDUCT_LOGS_TABLE),
    fetchAllPaginated(client, ACCESS_GRANTS_TABLE),
    fetchAllPaginated(client, ADVISORS_TABLE),
    fetchAllPaginated(client, USERS_TABLE)
  ]);

  for (const r of stuRows) {
    if (r.photo_url) await deleteStudentPhotoFromStorage(String(r.id));
  }

  if (stuRows.length > 0) await deleteByIdsInChunks(client, STUDENTS_TABLE, stuRows.map(r => String(r.id)));
  if (logRows.length > 0) await deleteByIdsInChunks(client, CONDUCT_LOGS_TABLE, logRows.map(r => String(r.id)));
  if (grantRows.length > 0) await deleteByIdsInChunks(client, ACCESS_GRANTS_TABLE, grantRows.map(r => String(r.id)));
  if (advRows.length > 0) await deleteByIdsInChunks(client, ADVISORS_TABLE, advRows.map(r => String(r.id)));

  const nonAdminIds = userRows.filter(r => r.id !== 'admin').map(r => String(r.id));
  if (nonAdminIds.length > 0) await deleteByIdsInChunks(client, USERS_TABLE, nonAdminIds);

  await client.from(USERS_TABLE).upsert(userToRow(DEFAULT_ADMIN_USER), { onConflict: 'id' });
  await saveSystemSettings(DEFAULT_SETTINGS);
}

export async function clearIndividualStudentConduct(studentId: string): Promise<{
  deletedLogsCount: number;
  studentId: string;
}> {
  const client = requireSupabaseClient();
  const { data: logs, error: logReadErr } = await client
    .from(CONDUCT_LOGS_TABLE)
    .select('id')
    .eq('student_id', studentId);
  if (logReadErr) throw logReadErr;

  const logIds = (logs || []).map((r: any) => String(r.id));
  if (logIds.length > 0) {
    await deleteByIdsInChunks(client, CONDUCT_LOGS_TABLE, logIds);
  }

  const { error: stuErr } = await client
    .from(STUDENTS_TABLE)
    .update({
      current_score: 100,
      banked_points: 0,
      total_deductions_count: 0,
      total_deducted_points: 0,
      total_added_points: 0,
      has_never_been_deducted: true,
      updated_at: new Date().toISOString()
    })
    .eq('id', studentId);
  if (stuErr) throw stuErr;

  return { deletedLogsCount: logIds.length, studentId };
}

export async function clearAllConductData(): Promise<{
  deletedLogsCount: number;
  updatedStudentsCount: number;
}> {
  const client = requireSupabaseClient();
  const logRows = await fetchAllPaginated(client, CONDUCT_LOGS_TABLE);
  const logIds = logRows.map(r => String(r.id));
  if (logIds.length > 0) {
    await deleteByIdsInChunks(client, CONDUCT_LOGS_TABLE, logIds);
  }

  const stuRows = await fetchAllPaginated(client, STUDENTS_TABLE);
  const stuIds = stuRows.map(r => String(r.id));
  const nowIso = new Date().toISOString();
  for (let i = 0; i < stuIds.length; i += 300) {
    const chunk = stuIds.slice(i, i + 300);
    const { error } = await client
      .from(STUDENTS_TABLE)
      .update({
        current_score: 100,
        banked_points: 0,
        total_deductions_count: 0,
        total_deducted_points: 0,
        total_added_points: 0,
        has_never_been_deducted: true,
        updated_at: nowIso
      })
      .in('id', chunk);
    if (error) throw error;
  }

  return { deletedLogsCount: logIds.length, updatedStudentsCount: stuIds.length };
}

export async function auditAndReconcileClearedStudentsConduct(options?: {
  studentIds?: string[];
  silentOnQuota?: boolean;
}): Promise<{
  inspectedStudentsCount: number;
  fixedStudentsCount: number;
  fixedStudentIds: string[];
}> {
  try {
    const client = requireSupabaseClient();
    const targetIds = options?.studentIds?.filter(Boolean);
    const studentsToReset: string[] = [];
    let inspectedStudentsCount = 0;

    if (targetIds && targetIds.length > 0) {
      const { data: logs, error: lErr } = await client
        .from(CONDUCT_LOGS_TABLE)
        .select('student_id')
        .in('student_id', targetIds);
      if (lErr) throw lErr;
      const withLogs = new Set((logs || []).map((r: any) => String(r.student_id)));

      const { data: students, error: sErr } = await client
        .from(STUDENTS_TABLE)
        .select('*')
        .in('id', targetIds);
      if (sErr) throw sErr;

      for (const row of students || []) {
        inspectedStudentsCount++;
        const st = rowToStudent(row);
        if (!withLogs.has(st.id)) {
          const isPristine =
            Number(st.currentScore) === 100 &&
            Number(st.bankedPoints || 0) === 0 &&
            Number(st.totalDeductionsCount || 0) === 0 &&
            Number(st.totalDeductedPoints || 0) === 0 &&
            Number(st.totalAddedPoints || 0) === 0 &&
            st.hasNeverBeenDeducted === true;
          if (!isPristine) studentsToReset.push(st.id);
        }
      }
    } else {
      const [stuRows, logRows] = await Promise.all([
        fetchAllPaginated(client, STUDENTS_TABLE),
        fetchAllPaginated(client, CONDUCT_LOGS_TABLE)
      ]);
      inspectedStudentsCount = stuRows.length;
      const withLogs = new Set(logRows.map(r => String(r.student_id)));

      for (const row of stuRows) {
        const st = rowToStudent(row);
        if (!withLogs.has(st.id)) {
          const isPristine =
            Number(st.currentScore) === 100 &&
            Number(st.bankedPoints || 0) === 0 &&
            Number(st.totalDeductionsCount || 0) === 0 &&
            Number(st.totalDeductedPoints || 0) === 0 &&
            Number(st.totalAddedPoints || 0) === 0 &&
            st.hasNeverBeenDeducted === true;
          if (!isPristine) studentsToReset.push(st.id);
        }
      }
    }

    const nowIso = new Date().toISOString();
    for (let i = 0; i < studentsToReset.length; i += 300) {
      const chunk = studentsToReset.slice(i, i + 300);
      const { error } = await client
        .from(STUDENTS_TABLE)
        .update({
          current_score: 100,
          banked_points: 0,
          total_deductions_count: 0,
          total_deducted_points: 0,
          total_added_points: 0,
          has_never_been_deducted: true,
          updated_at: nowIso
        })
        .in('id', chunk);
      if (error) throw error;
    }

    return {
      inspectedStudentsCount,
      fixedStudentsCount: studentsToReset.length,
      fixedStudentIds: studentsToReset
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      notifyQuotaExceeded(err, 'ตรวจสอบความสอดคล้องคะแนนความประพฤติ', 'READ');
      if (options?.silentOnQuota) {
        return { inspectedStudentsCount: 0, fixedStudentsCount: 0, fixedStudentIds: [] };
      }
      throw new Error('เกินขีดจำกัดการใช้งาน Supabase ชั่วคราว กรุณารอสักครู่หรือตรวจสอบแผนการใช้งาน');
    }
    throw err;
  }
}

// ============================================================================
// Backup & Restore (with automatic Supabase Storage upload for embedded images)
// ============================================================================

export async function exportDatabaseBackup(): Promise<any> {
  const [students, logs, settings, users, grants, advisors, standardBehaviors, dormitories] = await Promise.all([
    fetchAllStudents(true),
    fetchAllConductLogs(true),
    fetchSystemSettings(true),
    fetchAppUsers(true),
    fetchStudentAccessGrants(true),
    fetchHomeroomAdvisors(undefined, true),
    fetchStandardBehaviors(true),
    fetchDormitories(true)
  ]);

  return {
    version: '3.0-supabase',
    exportedAt: new Date().toISOString(),
    schoolName: settings.schoolNameTh || settings.schoolName,
    data: {
      students,
      conductLogs: logs,
      settings,
      users,
      accessGrants: grants,
      advisors,
      standardBehaviors,
      dormitories
    }
  };
}

export async function importDatabaseBackup(backup: any): Promise<{
  studentsCount: number;
  logsCount: number;
  usersCount: number;
  advisorsCount: number;
  standardBehaviorsCount?: number;
}> {
  if (!backup || !backup.data) {
    throw new Error('รูปแบบไฟล์สำรองข้อมูลไม่ถูกต้อง (Invalid Backup Structure)');
  }

  const client = requireSupabaseClient();
  const {
    students = [],
    conductLogs = [],
    settings,
    users = [],
    accessGrants = [],
    advisors = [],
    standardBehaviors = [],
    dormitories = []
  } = backup.data;

  if (Array.isArray(students) && students.length > 0) {
    await batchSaveStudents(students);
  }
  if (Array.isArray(conductLogs) && conductLogs.length > 0) {
    await upsertInChunks(client, CONDUCT_LOGS_TABLE, conductLogs.map(conductLogToRow), 250);
  }
  if (Array.isArray(users) && users.length > 0) {
    // Deduplicate incoming users by username (case-insensitive) to satisfy UNIQUE(username)
    const dedupedUsersMap = new Map<string, AppUser>();
    for (const u of users) {
      if (!u || !u.username) continue;
      const unameKey = String(u.username).trim().toLowerCase();
      if (!unameKey) continue;
      const existing = dedupedUsersMap.get(unameKey);
      if (!existing || u.id === 'admin') {
        dedupedUsersMap.set(unameKey, u);
      }
    }
    const dedupedUsers = Array.from(dedupedUsersMap.values());

    // Remove any pre-existing rows whose username collides with an incoming user of a different id
    const { data: existingUserRows, error: existingUsersErr } = await client
      .from(USERS_TABLE)
      .select('id, username');
    if (existingUsersErr) throw existingUsersErr;

    const conflictingIds: string[] = [];
    for (const row of existingUserRows || []) {
      const unameKey = String(row.username || '').trim().toLowerCase();
      const incoming = dedupedUsersMap.get(unameKey);
      if (incoming && String(row.id) !== String(incoming.id)) {
        conflictingIds.push(String(row.id));
      }
    }
    if (conflictingIds.length > 0) {
      await deleteByIdsInChunks(client, USERS_TABLE, conflictingIds);
    }

    await upsertInChunks(client, USERS_TABLE, dedupedUsers.map(userToRow), 250);
  }
  if (Array.isArray(accessGrants) && accessGrants.length > 0) {
    await batchSaveStudentAccessGrants(accessGrants);
  }
  if (Array.isArray(advisors) && advisors.length > 0) {
    await batchSaveHomeroomAdvisors(advisors, false);
    const year = settings?.currentAcademicYear || advisors[0]?.academicYear || 2569;
    await syncAllAdvisorsToStudents(advisors, year);
  }
  if (Array.isArray(dormitories) && dormitories.length > 0) {
    await batchSaveDormitories(dormitories);
  }
  if (settings) {
    await saveSystemSettings(settings);
  }

  let standardBehaviorsCount = 0;
  if (Array.isArray(standardBehaviors) && standardBehaviors.length > 0) {
    standardBehaviorsCount = await batchSaveStandardBehaviors(standardBehaviors);
  }

  return {
    studentsCount: students.length,
    logsCount: conductLogs.length,
    usersCount: users.length,
    advisorsCount: advisors.length,
    standardBehaviorsCount
  };
}

// ============================================================================
// Standard Conduct Behaviors
// ============================================================================

export async function fetchStandardBehaviors(forceRefresh: boolean = false): Promise<StandardConductBehavior[]> {
  return dedupeRequest(`fetchStandardBehaviors:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<StandardConductBehavior[]>('standard_conduct_behaviors');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'standard_conduct_behaviors')) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        return getLocalCachedBehaviors();
      }

      const rows = await fetchAllPaginated(client, STANDARD_BEHAVIORS_TABLE);
      recordRealOperation('READ', Math.max(rows.length, 1), STANDARD_BEHAVIORS_TABLE, 'FETCH_STANDARD_BEHAVIORS', `โหลดเกณฑ์พฤติกรรมมาตรฐาน ${rows.length} หัวข้อ`);

      if (rows.length === 0) {
        setLocalCachedBehaviors([]);
        await setCachedCollection('standard_conduct_behaviors', []);
        return [];
      }

      const items = rows.map(rowToBehavior);
      const sorted = items.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'DEDUCT' ? -1 : 1;
        const titleCompare = (a.title || '').localeCompare(b.title || '', 'th');
        if (titleCompare !== 0) return titleCompare;
        return (a.points || 0) - (b.points || 0);
      });
      setLocalCachedBehaviors(sorted);
      await setCachedCollection('standard_conduct_behaviors', sorted);
      return sorted;
    } catch (error) {
      console.warn('Unable to fetch standard behaviors from Supabase, using local cache:', error);
      notifyQuotaExceeded(error, 'โหลดเกณฑ์พฤติกรรมมาตรฐาน', 'READ');
      return getLocalCachedBehaviors();
    }
  });
}

export async function saveStandardBehavior(behavior: StandardConductBehavior): Promise<void> {
  const client = requireSupabaseClient();
  const payload: StandardConductBehavior = {
    ...behavior,
    updatedAt: new Date().toISOString()
  };
  const { error } = await client.from(STANDARD_BEHAVIORS_TABLE).upsert(behaviorToRow(payload), { onConflict: 'id' });
  if (error) throw error;
}

export async function deleteStandardBehavior(behaviorId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from(STANDARD_BEHAVIORS_TABLE).delete().eq('id', behaviorId);
  if (error) throw error;
}

export async function batchSaveStandardBehaviors(behaviors: StandardConductBehavior[]): Promise<number> {
  if (!behaviors || behaviors.length === 0) return 0;
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();
  await upsertInChunks(
    client,
    STANDARD_BEHAVIORS_TABLE,
    behaviors.map(b => behaviorToRow({ ...b, updatedAt: nowIso }))
  );
  return behaviors.length;
}

export async function clearSampleStandardBehaviors(): Promise<number> {
  const client = requireSupabaseClient();
  const rows = await fetchAllPaginated(client, STANDARD_BEHAVIORS_TABLE);
  const sampleIds = rows
    .filter(r => String(r.id).startsWith('bhv-deduct-') || String(r.id).startsWith('bhv-add-'))
    .map(r => String(r.id));
  if (sampleIds.length > 0) {
    await deleteByIdsInChunks(client, STANDARD_BEHAVIORS_TABLE, sampleIds);
  }
  return sampleIds.length;
}

// ============================================================================
// Dormitories
// ============================================================================

export async function fetchDormitories(forceRefresh: boolean = false): Promise<Dormitory[]> {
  return dedupeRequest(`fetchDormitories:${forceRefresh}`, async () => {
    try {
      if (!forceRefresh) {
        const cachedEntry = await getCachedCollection<Dormitory[]>('dormitories');
        if (cachedEntry && isCacheFresh(cachedEntry.cachedAt, 'dormitories') && cachedEntry.data.length > 0) {
          return cachedEntry.data;
        }
      }

      const client = getSupabaseClient();
      if (!client) {
        return DEFAULT_DORMITORIES;
      }

      const rows = await fetchAllPaginated(client, DORMITORIES_TABLE, { column: 'dorm_number', ascending: true });
      recordRealOperation('READ', Math.max(rows.length, 1), DORMITORIES_TABLE, 'FETCH_DORMITORIES', `โหลดข้อมูลหอพัก ${rows.length} แห่ง`);

      if (rows.length === 0) {
        await batchSaveDormitories(DEFAULT_DORMITORIES);
        await setCachedCollection('dormitories', DEFAULT_DORMITORIES);
        return DEFAULT_DORMITORIES;
      }

      const sorted = rows.map(rowToDormitory).sort((a, b) => a.dormNumber - b.dormNumber);
      await setCachedCollection('dormitories', sorted);
      try {
        localStorage.setItem('conduct_cached_dormitories', JSON.stringify(sorted));
      } catch {}
      return sorted;
    } catch (error) {
      console.warn('Error fetching dormitories from Supabase, using cache/defaults:', error);
      notifyQuotaExceeded(error, 'โหลดข้อมูลหอพักนักเรียน', 'READ');
      try {
        const cached = localStorage.getItem('conduct_cached_dormitories');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return DEFAULT_DORMITORIES;
    }
  });
}

export async function saveDormitory(dorm: Dormitory): Promise<void> {
  const client = requireSupabaseClient();
  const payload: Dormitory = { ...dorm, updatedAt: new Date().toISOString() };
  const { error } = await client.from(DORMITORIES_TABLE).upsert(dormitoryToRow(payload), { onConflict: 'id' });
  if (error) throw error;
}

export async function batchSaveDormitories(dorms: Dormitory[]): Promise<number> {
  if (!dorms || dorms.length === 0) return 0;
  const client = requireSupabaseClient();
  const now = new Date().toISOString();
  await upsertInChunks(
    client,
    DORMITORIES_TABLE,
    dorms.map(d => dormitoryToRow({ ...d, updatedAt: now }))
  );
  try {
    localStorage.setItem('conduct_cached_dormitories', JSON.stringify(dorms));
  } catch {}
  return dorms.length;
}

export async function deleteDormitory(dormId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client.from(DORMITORIES_TABLE).delete().eq('id', dormId);
  if (error) throw error;
}

export async function resetDefaultDormitories(): Promise<Dormitory[]> {
  await batchSaveDormitories(DEFAULT_DORMITORIES);
  return DEFAULT_DORMITORIES;
}

export async function syncStudentsToDormitoriesInDb(
  students: Student[],
  dormitories: Dormitory[],
  currentAcademicYear: number
): Promise<{ updatedCount: number; unassignedCount: number }> {
  const client = requireSupabaseClient();
  const result = syncAllStudentsWithDormitories(students, dormitories, currentAcademicYear);
  const nowIso = new Date().toISOString();

  await upsertInChunks(
    client,
    STUDENTS_TABLE,
    result.updatedStudents.map(st =>
      studentToRow({
        ...st,
        gender: st.gender || 'M',
        updatedAt: nowIso
      })
    ),
    250
  );

  return {
    updatedCount: result.assignedCount,
    unassignedCount: result.unassignedCount
  };
}

export async function clearAllStudentDormitoriesInDb(
  students: Student[]
): Promise<{ clearedCount: number }> {
  const client = requireSupabaseClient();
  const targetStudents = students.filter(s => s.dormitoryId || s.dormitoryName);
  const studentsToProcess = targetStudents.length > 0 ? targetStudents : students;
  const ids = studentsToProcess.map(s => s.id);
  const nowIso = new Date().toISOString();

  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300);
    const { error } = await client
      .from(STUDENTS_TABLE)
      .update({ dormitory_id: null, dormitory_name: null, updated_at: nowIso })
      .in('id', chunk);
    if (error) throw error;
  }

  recordRealOperation(
    'WRITE',
    ids.length,
    STUDENTS_TABLE,
    'CLEAR_ALL_STUDENT_DORMITORIES',
    `เคลียร์นักเรียนออกจากหอพักทั้งหมด (${ids.length} คน)`
  );

  return { clearedCount: ids.length };
}

export async function assignStudentDormitoryInDb(
  studentId: string,
  dormitoryId?: string,
  dormitoryName?: string
): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from(STUDENTS_TABLE)
    .update({
      dormitory_id: dormitoryId && dormitoryName ? dormitoryId : null,
      dormitory_name: dormitoryId && dormitoryName ? dormitoryName : null,
      updated_at: new Date().toISOString()
    })
    .eq('id', studentId);
  if (error) throw error;

  recordRealOperation(
    'WRITE',
    1,
    STUDENTS_TABLE,
    'ASSIGN_STUDENT_DORMITORY',
    `กำหนดหอพักนักเรียน ${studentId} -> ${dormitoryName || 'ไม่มีหอพัก'}`
  );
}

export async function batchAssignStudentsDormitoryInDb(
  studentIds: string[],
  dormitoryId?: string,
  dormitoryName?: string
): Promise<number> {
  if (!studentIds || studentIds.length === 0) return 0;
  const client = requireSupabaseClient();
  const nowIso = new Date().toISOString();

  for (let i = 0; i < studentIds.length; i += 300) {
    const chunk = studentIds.slice(i, i + 300);
    const { error } = await client
      .from(STUDENTS_TABLE)
      .update({
        dormitory_id: dormitoryId && dormitoryName ? dormitoryId : null,
        dormitory_name: dormitoryId && dormitoryName ? dormitoryName : null,
        updated_at: nowIso
      })
      .in('id', chunk);
    if (error) throw error;
  }

  recordRealOperation(
    'WRITE',
    studentIds.length,
    STUDENTS_TABLE,
    'BATCH_ASSIGN_STUDENT_DORMITORY',
    `กำหนดหอพักกลุ่มนักเรียน ${studentIds.length} คน -> ${dormitoryName || 'ไม่มีหอพัก'}`
  );

  return studentIds.length;
}

// ============================================================================
// Supabase Connection Metadata & Diagnostics
// ============================================================================

export function getSupabaseConfigInfo() {
  const cfg = getSupabaseRuntimeConfig();
  const projectRef = extractSupabaseProjectRef(cfg.url);
  return {
    isConfigured: isSupabaseConfigured(),
    supabaseUrl: cfg.url || '(ยังไม่ได้ตั้งค่า)',
    projectRef,
    ownerEmail: cfg.ownerEmail || DEFAULT_SUPABASE_OWNER_EMAIL,
    dashboardUrl: getSupabaseDashboardUrl(),
    storageBuckets: `${STUDENT_PHOTOS_BUCKET}, ${SCHOOL_ASSETS_BUCKET}`,
    mode: 'Supabase PostgreSQL + Storage',
    syncMode: 'Smart Cache + On-Demand Sync',
    transport: 'HTTPS REST / PostgREST + Supabase Storage CDN',
    cache: 'Persistent Multi-Tab Local Storage (IndexedDB + TTL)'
  };
}

export async function testSupabaseConnection(): Promise<{
  connected: boolean;
  latencyMs: number;
  error?: string;
  isQuotaExceeded?: boolean;
  permissionDenied?: boolean;
  missingPermissionTables?: string[];
  schemaReady?: boolean;
  storageReady?: boolean;
  timestamp: string;
}> {
  const startTime = performance.now();
  const allTables = [
    SETTINGS_TABLE,
    STUDENTS_TABLE,
    CONDUCT_LOGS_TABLE,
    USERS_TABLE,
    ACCESS_GRANTS_TABLE,
    ADVISORS_TABLE,
    STANDARD_BEHAVIORS_TABLE,
    DORMITORIES_TABLE
  ];

  try {
    const client = getSupabaseClient();
    if (!client) {
      return {
        connected: false,
        latencyMs: 0,
        error: `ยังไม่ได้ตั้งค่า Supabase URL และ Anon Key (บัญชี ${DEFAULT_SUPABASE_OWNER_EMAIL})`,
        isQuotaExceeded: false,
        permissionDenied: false,
        schemaReady: false,
        storageReady: false,
        timestamp: new Date().toISOString()
      };
    }

    const tableChecks = await Promise.all(
      allTables.map(async (table) => {
        const { error } = await client.from(table).select('id').limit(1);
        return { table, error };
      })
    );

    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));

    const firstSchemaMissing = tableChecks.find(({ error }) => {
      if (!error) return false;
      const msg = (error.message || String(error)).toLowerCase();
      return (
        msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        error.code === '42P01' ||
        error.code === 'PGRST205'
      );
    });

    if (firstSchemaMissing && firstSchemaMissing.error) {
      const quotaHit = notifyQuotaExceeded(firstSchemaMissing.error, 'ทดสอบการเชื่อมต่อ Supabase (Ping)', 'READ');
      return {
        connected: false,
        latencyMs,
        error: `เชื่อมต่อ Supabase สำเร็จ แต่ยังไม่ได้สร้างตาราง "${firstSchemaMissing.table}" (กรุณารันสคริปต์ supabase/schema.sql ใน SQL Editor)`,
        isQuotaExceeded: quotaHit,
        permissionDenied: false,
        schemaReady: false,
        storageReady: false,
        timestamp: new Date().toISOString()
      };
    }

    const permErrors = tableChecks.filter(({ error }) => error && isPermissionDeniedError(error));
    if (permErrors.length > 0) {
      const deniedTables = permErrors.map((p) => p.table);
      const rawMsg = permErrors[0].error?.message || `permission denied for table ${deniedTables[0]}`;
      return {
        connected: false,
        latencyMs,
        error: `${rawMsg} — ตาราง (${deniedTables.join(', ')}) ยังไม่ได้กำหนดสิทธิ์ GRANT ให้ anon/authenticated กรุณารันคำสั่ง SQL แก้ไขสิทธิ์ (GRANT) ใน Supabase SQL Editor`,
        isQuotaExceeded: false,
        permissionDenied: true,
        missingPermissionTables: deniedTables,
        schemaReady: true,
        storageReady: false,
        timestamp: new Date().toISOString()
      };
    }

    const otherError = tableChecks.find(({ error }) => Boolean(error));
    if (otherError && otherError.error) {
      const msg = otherError.error.message || String(otherError.error);
      const quotaHit = notifyQuotaExceeded(otherError.error, 'ทดสอบการเชื่อมต่อ Supabase (Ping)', 'READ');
      return {
        connected: false,
        latencyMs,
        error: msg,
        isQuotaExceeded: quotaHit,
        permissionDenied: false,
        schemaReady: true,
        storageReady: false,
        timestamp: new Date().toISOString()
      };
    }

    let storageReady = false;
    try {
      const [photosCheck, assetsCheck] = await Promise.all([
        client.storage.from(STUDENT_PHOTOS_BUCKET).list('students', { limit: 1 }),
        client.storage.from(SCHOOL_ASSETS_BUCKET).list('branding', { limit: 1 })
      ]);
      storageReady = !photosCheck.error && !assetsCheck.error;
    } catch {
      storageReady = false;
    }

    recordRealOperation('READ', 1, SETTINGS_TABLE, 'CONNECTION_PING', 'ทดสอบการเชื่อมต่อเซิร์ฟเวอร์ Supabase');

    return {
      connected: true,
      latencyMs,
      isQuotaExceeded: false,
      permissionDenied: false,
      schemaReady: true,
      storageReady,
      timestamp: new Date().toISOString()
    };
  } catch (error: any) {
    const latencyMs = Math.round(performance.now() - startTime);
    const msg = error?.message || String(error);
    const quotaHit = notifyQuotaExceeded(error, 'ทดสอบการเชื่อมต่อ Supabase (Ping)', 'READ');
    const permDenied = isPermissionDeniedError(error);
    return {
      connected: false,
      latencyMs,
      error: permDenied
        ? `${msg} — กรุณารันคำสั่ง SQL กำหนดสิทธิ์ (GRANT) ให้ anon/authenticated ใน Supabase SQL Editor`
        : msg,
      isQuotaExceeded: quotaHit,
      permissionDenied: permDenied,
      schemaReady: !msg.toLowerCase().includes('does not exist'),
      storageReady: false,
      timestamp: new Date().toISOString()
    };
  }
}
