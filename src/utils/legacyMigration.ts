import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import legacyConfig from '../../firebase-applet-config.json';
import {
  Student,
  ConductLog,
  SystemSettings,
  AppUser,
  StudentAccessGrant,
  HomeroomAdvisor,
  StandardConductBehavior,
  Dormitory
} from '../types';
import {
  isSupabaseConfigured,
  isSupabaseStorageUrl,
  testSupabaseConnection,
  uploadStudentPhoto,
  uploadSchoolLogo,
  importDatabaseBackup,
  fetchAllStudents,
  fetchAllConductLogs,
  fetchAppUsers,
  fetchStudentAccessGrants,
  fetchHomeroomAdvisors,
  fetchStandardBehaviors,
  fetchDormitories,
  fetchSystemSettings
} from '../supabase';
import { clearAllSmartCache, setLastCloudSyncTime } from './supabaseCache';

export interface MigrationProgress {
  stage: 'CHECK' | 'READ_LEGACY' | 'UPLOAD_IMAGES' | 'WRITE_SUPABASE' | 'VERIFY' | 'DONE';
  percent: number;
  message: string;
  detail?: string;
}

export interface MigrationResult {
  studentsCount: number;
  photosMigratedCount: number;
  photosFailedCount: number;
  logoMigrated: boolean;
  logsCount: number;
  usersCount: number;
  grantsCount: number;
  advisorsCount: number;
  behaviorsCount: number;
  dormitoriesCount: number;
  settingsMigrated: boolean;
  warnings: string[];
}

function getLegacyReaderDb() {
  const appName = 'legacy-migration-source';
  const existing = getApps().find((a) => a.name === appName);
  const app = existing ? getApp(appName) : initializeApp(legacyConfig as Record<string, string>, appName);
  const dbId = (legacyConfig as Record<string, string>).firestoreDatabaseId;
  return dbId ? getFirestore(app, dbId) : getFirestore(app);
}

function normalizeTimestamp(val: unknown): string | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? undefined : val.toISOString();
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, any>;
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
    }
    const seconds = obj.seconds ?? obj._seconds;
    if (typeof seconds === 'number' && Number.isFinite(seconds)) {
      const nanos = Number(obj.nanoseconds ?? obj._nanoseconds ?? 0);
      return new Date(seconds * 1000 + Math.floor(nanos / 1e6)).toISOString();
    }
  }
  return undefined;
}

async function readLegacySettingsDoc(legacyDb: ReturnType<typeof getLegacyReaderDb>): Promise<Record<string, any> | undefined> {
  const globalSnap = await getDoc(doc(legacyDb, 'settings', 'global_config'));
  if (globalSnap.exists()) {
    return globalSnap.data() as Record<string, any>;
  }
  const allSettingsSnap = await getDocs(collection(legacyDb, 'settings'));
  if (!allSettingsSnap.empty) {
    return allSettingsSnap.docs[0].data() as Record<string, any>;
  }
  return undefined;
}

/**
 * ตรวจสอบจำนวนข้อมูลเบื้องต้นในฐานข้อมูลเดิมก่อนย้ายเข้า Supabase
 */
export async function previewLegacyDatabaseStats(): Promise<{
  reachable: boolean;
  studentsCount: number;
  studentsWithPhotoCount: number;
  logsCount: number;
  usersCount: number;
  advisorsCount: number;
  behaviorsCount: number;
  dormitoriesCount: number;
  grantsCount: number;
  hasSettings: boolean;
  error?: string;
}> {
  try {
    const legacyDb = getLegacyReaderDb();
    const [
      stuSnap,
      logSnap,
      usrSnap,
      advSnap,
      bhvSnap,
      dormSnap,
      grantSnap,
      settingsData
    ] = await Promise.all([
      getDocs(collection(legacyDb, 'students')),
      getDocs(collection(legacyDb, 'conduct_logs')),
      getDocs(collection(legacyDb, 'app_users')),
      getDocs(collection(legacyDb, 'homeroom_advisors')),
      getDocs(collection(legacyDb, 'standard_conduct_behaviors')),
      getDocs(collection(legacyDb, 'dormitories')),
      getDocs(collection(legacyDb, 'student_access_grants')),
      readLegacySettingsDoc(legacyDb)
    ]);

    let studentsWithPhotoCount = 0;
    stuSnap.docs.forEach((d) => {
      const data = d.data();
      const rawPhoto = data?.photoUrl ?? data?.photo_url;
      if (typeof rawPhoto === 'string' && rawPhoto.trim() !== '') {
        studentsWithPhotoCount++;
      }
    });

    return {
      reachable: true,
      studentsCount: stuSnap.size,
      studentsWithPhotoCount,
      logsCount: logSnap.size,
      usersCount: usrSnap.size,
      advisorsCount: advSnap.size,
      behaviorsCount: bhvSnap.size,
      dormitoriesCount: dormSnap.size,
      grantsCount: grantSnap.size,
      hasSettings: Boolean(settingsData)
    };
  } catch (err: any) {
    return {
      reachable: false,
      studentsCount: 0,
      studentsWithPhotoCount: 0,
      logsCount: 0,
      usersCount: 0,
      advisorsCount: 0,
      behaviorsCount: 0,
      dormitoriesCount: 0,
      grantsCount: 0,
      hasSettings: false,
      error: err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลคลาวด์เดิมได้'
    };
  }
}

/**
 * ย้ายข้อมูลทั้งหมด (8 ตาราง) และรูปภาพทั้งหมด (รูปนักเรียน + โลโก้โรงเรียน)
 * จากฐานข้อมูลเดิมเข้าสู่ Supabase PostgreSQL + Supabase Storage
 */
export async function migrateAllLegacyDataToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<MigrationResult> {
  const warnings: string[] = [];

  onProgress?.({
    stage: 'CHECK',
    percent: 5,
    message: 'กำลังตรวจสอบการเชื่อมต่อ Supabase และสิทธิ์เข้าถึงทั้ง 8 ตาราง / Storage...'
  });

  if (!isSupabaseConfigured()) {
    throw new Error('กรุณาตั้งค่า Supabase URL และ Anon Key ก่อนเริ่มการย้ายข้อมูล');
  }

  const conn = await testSupabaseConnection();
  if (!conn.connected) {
    throw new Error(conn.error || 'ไม่สามารถเชื่อมต่อ Supabase ได้ กรุณาตรวจสอบ URL, Anon Key และรันสคริปต์ SQL');
  }
  if (conn.storageReady === false) {
    warnings.push('ยังตรวจไม่พบ Storage Bucket (student-photos / school-assets) หากอัปโหลดรูปไม่สำเร็จ กรุณารันส่วน Storage ใน supabase/schema.sql');
  }

  onProgress?.({
    stage: 'READ_LEGACY',
    percent: 15,
    message: 'กำลังอ่านข้อมูลและรูปภาพทั้งหมดจากฐานข้อมูลคลาวด์เดิม...'
  });

  const legacyDb = getLegacyReaderDb();
  const [
    stuSnap,
    logSnap,
    usrSnap,
    grantSnap,
    advSnap,
    bhvSnap,
    dormSnap,
    rawSettings
  ] = await Promise.all([
    getDocs(collection(legacyDb, 'students')),
    getDocs(collection(legacyDb, 'conduct_logs')),
    getDocs(collection(legacyDb, 'app_users')),
    getDocs(collection(legacyDb, 'student_access_grants')),
    getDocs(collection(legacyDb, 'homeroom_advisors')),
    getDocs(collection(legacyDb, 'standard_conduct_behaviors')),
    getDocs(collection(legacyDb, 'dormitories')),
    readLegacySettingsDoc(legacyDb)
  ]);

  const students: Student[] = stuSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    const rawPhoto = raw.photoUrl ?? raw.photo_url ?? '';
    return {
      ...(raw as Student),
      id: String(raw?.id || d.id),
      photoUrl: typeof rawPhoto === 'string' ? rawPhoto.trim() : undefined,
      createdAt: normalizeTimestamp(raw.createdAt) || new Date().toISOString(),
      updatedAt: normalizeTimestamp(raw.updatedAt) || new Date().toISOString()
    };
  });

  const conductLogs: ConductLog[] = logSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as ConductLog),
      id: String(raw?.id || d.id),
      recordedAt: normalizeTimestamp(raw.recordedAt) || new Date().toISOString(),
      violationDate: normalizeTimestamp(raw.violationDate) ?? raw.violationDate
    };
  });

  const users: AppUser[] = usrSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as AppUser),
      id: String(raw?.id || d.id),
      createdAt: normalizeTimestamp(raw.createdAt) || new Date().toISOString(),
      updatedAt: normalizeTimestamp(raw.updatedAt),
      lastLoginAt: normalizeTimestamp(raw.lastLoginAt)
    };
  });

  const accessGrants: StudentAccessGrant[] = grantSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as StudentAccessGrant),
      id: String(raw?.id || d.id),
      grantedAt: normalizeTimestamp(raw.grantedAt) || new Date().toISOString(),
      expiresAt: normalizeTimestamp(raw.expiresAt)
    };
  });

  const advisors: HomeroomAdvisor[] = advSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as HomeroomAdvisor),
      id: String(raw?.id || d.id),
      createdAt: normalizeTimestamp(raw.createdAt) || new Date().toISOString(),
      updatedAt: normalizeTimestamp(raw.updatedAt) || new Date().toISOString()
    };
  });

  const standardBehaviors: StandardConductBehavior[] = bhvSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as StandardConductBehavior),
      id: String(raw?.id || d.id),
      createdAt: normalizeTimestamp(raw.createdAt),
      updatedAt: normalizeTimestamp(raw.updatedAt)
    };
  });

  const dormitories: Dormitory[] = dormSnap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return {
      ...(raw as Dormitory),
      id: String(raw?.id || d.id),
      createdAt: normalizeTimestamp(raw.createdAt),
      updatedAt: normalizeTimestamp(raw.updatedAt)
    };
  });

  const settings: SystemSettings | undefined = rawSettings
    ? {
        ...(rawSettings as SystemSettings),
        logoUrl: String(rawSettings.logoUrl ?? rawSettings.logo_url ?? '').trim(),
        allStudentsScoreCheckGrantedAt: normalizeTimestamp(rawSettings.allStudentsScoreCheckGrantedAt)
      }
    : undefined;

  // Step 3: Upload all images (student photos + school logo) into Supabase Storage
  const studentsWithPhoto = students.filter((s) => s.photoUrl && s.photoUrl.trim() !== '');
  const totalImages = studentsWithPhoto.length + (settings?.logoUrl?.trim() ? 1 : 0);
  let processedImages = 0;
  let photosMigratedCount = 0;
  let photosFailedCount = 0;
  let logoMigrated = false;

  onProgress?.({
    stage: 'UPLOAD_IMAGES',
    percent: 30,
    message: totalImages > 0
      ? `กำลังอัปโหลดรูปภาพเข้าสู่ Supabase Storage (0/${totalImages})...`
      : 'ไม่พบรูปภาพเพิ่มเติม ข้ามขั้นตอนอัปโหลดรูปภาพ...'
  });

  if (settings?.logoUrl && settings.logoUrl.trim() !== '') {
    try {
      const originalLogo = settings.logoUrl.trim();
      const uploadedLogo = await uploadSchoolLogo(originalLogo);
      if (isSupabaseStorageUrl(uploadedLogo)) {
        settings.logoUrl = uploadedLogo;
        logoMigrated = true;
      } else {
        warnings.push('ไม่สามารถดึงไฟล์โลโก้โรงเรียนจากลิงก์เดิมเพื่อย้ายเข้า Storage ได้ (คงลิงก์เดิมไว้)');
      }
    } catch (err: any) {
      warnings.push(`อัปโหลดโลโก้โรงเรียนไม่สำเร็จ: ${err?.message || 'Unknown error'}`);
    }
    processedImages++;
    onProgress?.({
      stage: 'UPLOAD_IMAGES',
      percent: 30 + Math.round((processedImages / Math.max(totalImages, 1)) * 40),
      message: `อัปโหลดโลโก้โรงเรียนเข้าสู่ Supabase Storage (${processedImages}/${totalImages})`
    });
  }

  for (let i = 0; i < students.length; i++) {
    const st = students[i];
    if (st.photoUrl && st.photoUrl.trim() !== '') {
      try {
        const uploadedUrl = await uploadStudentPhoto(st.id, st.photoUrl);
        students[i] = { ...st, photoUrl: uploadedUrl };
        if (isSupabaseStorageUrl(uploadedUrl)) {
          photosMigratedCount++;
        } else {
          photosFailedCount++;
          warnings.push(`รูปภาพนักเรียน ${st.id}: ไม่สามารถดึงภาพจากลิงก์ภายนอกเพื่ออัปโหลดเข้า Storage ได้ (คง URL เดิมไว้)`);
        }
      } catch (err: any) {
        photosFailedCount++;
        warnings.push(`รูปภาพนักเรียน ${st.id}: ${err?.message || 'อัปโหลดไม่สำเร็จ'}`);
      }
      processedImages++;
      onProgress?.({
        stage: 'UPLOAD_IMAGES',
        percent: 30 + Math.round((processedImages / Math.max(totalImages, 1)) * 40),
        message: `กำลังย้ายรูปภาพนักเรียนเข้าสู่ Supabase Storage (${processedImages}/${totalImages})`,
        detail: `รหัสนักเรียน ${st.id}`
      });
    }
  }

  // Step 4: Write all tables into Supabase PostgreSQL
  onProgress?.({
    stage: 'WRITE_SUPABASE',
    percent: 75,
    message: 'กำลังบันทึกข้อมูลทั้งหมดเข้าสู่ตาราง PostgreSQL บน Supabase...'
  });

  await importDatabaseBackup({
    version: '3.0-supabase-migration',
    exportedAt: new Date().toISOString(),
    data: {
      students,
      conductLogs,
      settings,
      users,
      accessGrants,
      advisors,
      standardBehaviors,
      dormitories
    }
  });

  // Step 5: Refresh smart cache from Supabase
  onProgress?.({
    stage: 'VERIFY',
    percent: 90,
    message: 'กำลังรีเฟรชแคชและตรวจสอบข้อมูลใน Supabase...'
  });

  await clearAllSmartCache();
  await Promise.all([
    fetchAllStudents(true),
    fetchAllConductLogs(true),
    fetchAppUsers(true),
    fetchStudentAccessGrants(true),
    fetchHomeroomAdvisors(undefined, true),
    fetchStandardBehaviors(true),
    fetchDormitories(true),
    fetchSystemSettings(true)
  ]);
  setLastCloudSyncTime(Date.now());

  onProgress?.({
    stage: 'DONE',
    percent: 100,
    message: 'ย้ายข้อมูลและรูปภาพทั้งหมดเข้าสู่ Supabase เสร็จสมบูรณ์!'
  });

  return {
    studentsCount: students.length,
    photosMigratedCount,
    photosFailedCount,
    logoMigrated,
    logsCount: conductLogs.length,
    usersCount: users.length,
    grantsCount: accessGrants.length,
    advisorsCount: advisors.length,
    behaviorsCount: standardBehaviors.length,
    dormitoriesCount: dormitories.length,
    settingsMigrated: Boolean(settings),
    warnings
  };
}
