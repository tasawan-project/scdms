import React, { useState, useEffect, useRef } from 'react';
import {
  AppUser,
  Student,
  ConductLog,
  SystemSettings,
  HomeroomAdvisor,
  StandardConductBehavior,
  StudentAccessGrant
} from '../types';
import {
  testSupabaseConnection,
  getSupabaseConfigInfo,
  getSupabaseRuntimeConfig,
  saveSupabaseRuntimeConfig,
  clearSupabaseRuntimeConfig,
  isSupabaseConfigured,
  isQuotaExceededError,
  isPermissionDeniedError,
  SUPABASE_PERMISSION_FIX_SQL,
  DEFAULT_SUPABASE_OWNER_EMAIL,
  getSupabaseDashboardUrl
} from '../supabase';
import {
  previewLegacyDatabaseStats,
  migrateAllLegacyDataToSupabase,
  MigrationProgress,
  MigrationResult
} from '../utils/legacyMigration';
import supabaseSchemaSql from '../../supabase/schema.sql?raw';
import { formatThaiDate } from '../utils/thaiDate';
import { AdminPasswordConfirmModal } from './AdminPasswordConfirmModal';
import { ConductResetManager } from './ConductResetManager';
import {
  Database,
  Download,
  Upload,
  Sparkles,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Server,
  Cloud,
  HardDrive,
  Copy,
  Check,
  Activity,
  WifiOff,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Info,
  Clock,
  Layers,
  ExternalLink,
  KeyRound,
  ArrowRightLeft,
  Image as ImageIcon,
  FileCode2,
  Mail
} from 'lucide-react';

interface DatabaseSettingsProps {
  currentUser: AppUser;
  users?: AppUser[];
  students: Student[];
  conductLogs: ConductLog[];
  systemSettings?: SystemSettings;
  advisors?: HomeroomAdvisor[];
  standardBehaviors?: StandardConductBehavior[];
  accessGrants?: StudentAccessGrant[];
  currentAcademicYear?: number;
  isSyncingCloud?: boolean;
  lastSyncedAt?: number | null;
  onManualSync?: () => Promise<{ synced: boolean; reason?: string }>;
  onOpenQuotaModal?: () => void;
  onClose?: () => void;
  onExportBackup?: () => Promise<any>;
  onImportBackup?: (data: any) => Promise<void>;
  onSeedSampleData?: () => Promise<any>;
  onClearSampleData?: () => Promise<any>;
  onClearAllStudentPhotos?: () => Promise<any>;
  onClearIndividualStudentConduct?: (studentId: string) => Promise<any>;
  onClearAllConductData?: () => Promise<any>;
  onAuditAndReconcileConduct?: () => Promise<{ inspectedStudentsCount: number; fixedStudentsCount: number; fixedStudentIds: string[] }>;
  onResetToAdminOnly?: () => Promise<void>;
  onResetDatabase?: () => Promise<void>;
  onRefreshWorkspace?: () => Promise<void>;
}

export const DatabaseSettings: React.FC<DatabaseSettingsProps> = ({
  currentUser,
  users = [],
  students,
  conductLogs,
  systemSettings,
  advisors = [],
  standardBehaviors = [],
  accessGrants = [],
  currentAcademicYear,
  isSyncingCloud = false,
  lastSyncedAt = null,
  onManualSync,
  onOpenQuotaModal,
  onClose,
  onExportBackup,
  onImportBackup,
  onSeedSampleData,
  onClearSampleData,
  onClearAllStudentPhotos,
  onClearIndividualStudentConduct,
  onClearAllConductData,
  onAuditAndReconcileConduct,
  onResetToAdminOnly,
  onResetDatabase,
  onRefreshWorkspace
}) => {
  const [dbLoading, setDbLoading] = useState(false);
  const [dbStatusMsg, setDbStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  // Supabase Connection State
  const [connectionState, setConnectionState] = useState<'checking' | 'connected' | 'error'>('checking');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedTime, setLastCheckedTime] = useState<Date | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionIsQuotaExceeded, setConnectionIsQuotaExceeded] = useState<boolean>(false);
  const [connectionPermissionDenied, setConnectionPermissionDenied] = useState<boolean>(false);
  const [showPermissionFixSql, setShowPermissionFixSql] = useState<boolean>(false);
  const [schemaReady, setSchemaReady] = useState<boolean>(false);
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);

  // Supabase Runtime Connection Setup State
  const initialRuntimeConfig = getSupabaseRuntimeConfig();
  const [supabaseUrlInput, setSupabaseUrlInput] = useState<string>(initialRuntimeConfig.url);
  const [supabaseAnonKeyInput, setSupabaseAnonKeyInput] = useState<string>(initialRuntimeConfig.anonKey);
  const [supabaseOwnerEmailInput, setSupabaseOwnerEmailInput] = useState<string>(
    initialRuntimeConfig.ownerEmail || DEFAULT_SUPABASE_OWNER_EMAIL
  );
  const [showSqlScript, setShowSqlScript] = useState<boolean>(false);
  const [configInfo, setConfigInfo] = useState(() => getSupabaseConfigInfo());

  // Legacy Data + Image Migration State
  const [legacyPreview, setLegacyPreview] = useState<{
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
  } | null>(null);
  const [isCheckingLegacy, setIsCheckingLegacy] = useState<boolean>(false);
  const [isMigrating, setIsMigrating] = useState<boolean>(false);
  const [migrationProgress, setMigrationProgress] = useState<MigrationProgress | null>(null);
  const [migrationResult, setMigrationResult] = useState<MigrationResult | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  // Test Supabase Connection
  const runConnectionTest = async () => {
    setIsTestingConnection(true);
    setConnectionError(null);
    setConfigInfo(getSupabaseConfigInfo());
    try {
      const res = await testSupabaseConnection();
      setSchemaReady(Boolean(res.schemaReady));
      setStorageReady(Boolean(res.storageReady));
      if (res.connected) {
        setConnectionState('connected');
        setConnectionIsQuotaExceeded(false);
        setConnectionPermissionDenied(false);
        setLatencyMs(res.latencyMs);
        setLastCheckedTime(new Date());
      } else {
        setConnectionState('error');
        setConnectionIsQuotaExceeded(Boolean(res.isQuotaExceeded));
        setConnectionPermissionDenied(Boolean(res.permissionDenied || isPermissionDeniedError(res.error)));
        setConnectionError(res.error || 'ไม่สามารถติดต่อเซิร์ฟเวอร์ Supabase ได้');
        setLatencyMs(res.latencyMs);
        setLastCheckedTime(new Date());
      }
    } catch (err: any) {
      setConnectionState('error');
      setConnectionIsQuotaExceeded(isQuotaExceededError(err));
      setConnectionPermissionDenied(isPermissionDeniedError(err));
      setConnectionError(err?.message || 'เกิดข้อผิดพลาดในการตรวจสอบ');
      setLastCheckedTime(new Date());
    } finally {
      setIsTestingConnection(false);
    }
  };

  useEffect(() => {
    runConnectionTest();
  }, []);

  const handleSaveSupabaseConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = supabaseUrlInput.trim();
    const key = supabaseAnonKeyInput.trim();
    if (!url.startsWith('https://')) {
      setDbStatusMsg({ type: 'error', text: 'กรุณาระบุ Supabase Project URL ที่ขึ้นต้นด้วย https:// (เช่น https://xxxx.supabase.co)' });
      return;
    }
    if (!key) {
      setDbStatusMsg({ type: 'error', text: 'กรุณาระบุ Supabase Anon Public Key' });
      return;
    }
    saveSupabaseRuntimeConfig({
      url,
      anonKey: key,
      ownerEmail: supabaseOwnerEmailInput.trim() || DEFAULT_SUPABASE_OWNER_EMAIL
    });
    setConfigInfo(getSupabaseConfigInfo());
    setDbStatusMsg({ type: 'success', text: 'บันทึกการตั้งค่า Supabase เรียบร้อยแล้ว กำลังทดสอบการเชื่อมต่อ...' });
    await runConnectionTest();
    if (onRefreshWorkspace) {
      await onRefreshWorkspace();
    }
  };

  const handleClearCustomSupabaseConfig = async () => {
    clearSupabaseRuntimeConfig();
    const fallback = getSupabaseRuntimeConfig();
    setSupabaseUrlInput(fallback.url);
    setSupabaseAnonKeyInput(fallback.anonKey);
    setSupabaseOwnerEmailInput(fallback.ownerEmail || DEFAULT_SUPABASE_OWNER_EMAIL);
    setConfigInfo(getSupabaseConfigInfo());
    await runConnectionTest();
    setDbStatusMsg({ type: 'success', text: 'รีเซ็ตการตั้งค่าเชื่อมต่อในเครื่องกลับเป็นค่า Environment แล้ว' });
  };

  const handleDownloadSqlSchema = () => {
    const blob = new Blob([supabaseSchemaSql], { type: 'text/sql;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supabase_schema.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreviewLegacyData = async () => {
    setIsCheckingLegacy(true);
    setMigrationError(null);
    try {
      const stats = await previewLegacyDatabaseStats();
      setLegacyPreview(stats);
      if (!stats.reachable && stats.error) {
        setMigrationError(stats.error);
      }
    } catch (err: any) {
      setMigrationError(err?.message || 'ไม่สามารถตรวจสอบข้อมูลเดิมได้');
    } finally {
      setIsCheckingLegacy(false);
    }
  };

  const handleStartMigration = async () => {
    if (!isSupabaseConfigured()) {
      setMigrationError('กรุณากรอกและบันทึก Supabase URL + Anon Key ก่อนเริ่มย้ายข้อมูล');
      return;
    }
    setIsMigrating(true);
    setMigrationError(null);
    setMigrationResult(null);
    setMigrationProgress({
      stage: 'CHECK',
      percent: 2,
      message: 'กำลังเตรียมความพร้อมในการย้ายข้อมูลเข้าสู่ Supabase...'
    });
    try {
      const result = await migrateAllLegacyDataToSupabase((prog) => {
        setMigrationProgress(prog);
      });
      setMigrationResult(result);
      if (onRefreshWorkspace) {
        await onRefreshWorkspace();
      }
      await runConnectionTest();
      setDbStatusMsg({
        type: 'success',
        text: `ย้ายข้อมูลเข้าสู่ Supabase สำเร็จแล้ว (นักเรียน ${result.studentsCount} คน, รูปถ่าย ${result.photosMigratedCount} รูป, ประวัติ ${result.logsCount} รายการ)`
      });
    } catch (err: any) {
      setMigrationError(err?.message || 'เกิดข้อผิดพลาดระหว่างการย้ายข้อมูลเข้าสู่ Supabase');
    } finally {
      setIsMigrating(false);
    }
  };

  const handleCopy = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Admin Password Confirmation Popup State
  const [confirmAction, setConfirmAction] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    targetName?: string;
    dangerLevel?: 'danger' | 'warning';
    confirmButtonText?: string;
    onConfirm: () => Promise<void> | void;
  }>({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: () => {}
  });

  const academicYear = currentAcademicYear || systemSettings?.currentAcademicYear || 2568;

  const handleExportBackupClick = async () => {
    setDbLoading(true);
    setDbStatusMsg(null);
    try {
      if (onExportBackup) {
        const data = await onExportBackup();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `conduct_backup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setDbStatusMsg({ type: 'success', text: 'ส่งออกไฟล์สำรองข้อมูล JSON เรียบร้อยแล้ว' });
      }
    } catch (err: any) {
      setDbStatusMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการส่งออก: ' + (err?.message || '') });
    } finally {
      setDbLoading(false);
    }
  };

  const handleBackupFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setDbLoading(true);
    setDbStatusMsg(null);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const json = JSON.parse(ev.target?.result as string);
        if (onImportBackup) {
          await onImportBackup(json);
          setDbStatusMsg({
            type: 'success',
            text: 'นำเข้าฐานข้อมูลสำเร็จ ข้อมูลได้รับการกู้คืนเรียบร้อยแล้ว'
          });
        }
      } catch (err: any) {
        setDbStatusMsg({
          type: 'error',
          text: 'นำเข้าฐานข้อมูลไม่สำเร็จ: ' + (err?.message || 'รูปแบบไฟล์ไม่ถูกต้อง')
        });
      } finally {
        setDbLoading(false);
        if (backupFileInputRef.current) {
          backupFileInputRef.current.value = '';
        }
      }
    };
    reader.readAsText(file);
  };

  const handleSeedSampleDataClick = async () => {
    setDbLoading(true);
    setDbStatusMsg(null);
    try {
      if (onSeedSampleData) {
        const result = await onSeedSampleData();
        const studentCount = typeof result === 'object' && result !== null ? (result.seededStudents || 8) : 8;
        const logCount = typeof result === 'object' && result !== null ? (result.seededLogs || 9) : 9;
        setDbStatusMsg({
          type: 'success',
          text: `โหลดข้อมูลตัวอย่างเริ่มต้นสำเร็จ (นักเรียน ${studentCount} คน, ประวัติ ${logCount} รายการ)`
        });
      }
    } catch (err: any) {
      setDbStatusMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการโหลดข้อมูลตัวอย่าง: ' + (err?.message || '') });
    } finally {
      setDbLoading(false);
    }
  };

  const handleClearSampleDataClick = () => {
    setConfirmAction({
      isOpen: true,
      title: 'ยืนยันการลบข้อมูลตัวอย่างทั้งหมด (8 คน)',
      description: 'ระบบจะลบข้อมูลนักเรียนตัวอย่างทั้ง 8 คน (รหัส 05505 - 05512), ประวัติการตัด/เพิ่มคะแนนตัวอย่างทั้งหมด และสิทธิ์การเข้าดูของนักเรียนตัวอย่าง ออกจากฐานข้อมูลทั้งหมดอย่างสมบูรณ์ ข้อมูลที่สร้างขึ้นใหม่จะไม่ได้รับผลกระทบ',
      targetName: 'ลบข้อมูลตัวอย่าง 8 คนและประวัติทั้งหมดออกจากระบบ',
      dangerLevel: 'warning',
      confirmButtonText: 'ยืนยันลบข้อมูลตัวอย่างทั้งหมด',
      onConfirm: async () => {
        setDbLoading(true);
        setDbStatusMsg(null);
        try {
          if (onClearSampleData) {
            const result = await onClearSampleData();
            const count = typeof result === 'object' && result !== null ? (result.deletedStudents || 0) : (typeof result === 'number' ? result : 0);
            const logsCount = typeof result === 'object' && result !== null ? (result.deletedLogs || 0) : 0;
            setDbStatusMsg({
              type: 'success',
              text: `ลบข้อมูลตัวอย่างเรียบร้อยแล้ว (นักเรียน ${count} คน, ประวัติ ${logsCount} รายการ)`
            });
          }
        } catch (err: any) {
          setDbStatusMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการลบข้อมูลตัวอย่าง: ' + (err?.message || '') });
        } finally {
          setDbLoading(false);
        }
      }
    });
  };

  const handleResetDatabaseClick = () => {
    setConfirmAction({
      isOpen: true,
      title: 'ยืนยันการล้างข้อมูลทั้งระบบ (Reset to Admin Only)',
      description: 'ระบบจะลบข้อมูลนักเรียนทั้งหมด ประวัติการตัด/เพิ่มคะแนน สิทธิ์การดู และบัญชีผู้ใช้อื่นๆ ทั้งหมด โดยจะคืนค่าเหลือเฉพาะบัญชีผู้ดูแลระบบ (admin : 213894120)',
      targetName: 'ล้างฐานข้อมูลทั้งหมด -> คืนค่าเหลือ admin : 213894120',
      dangerLevel: 'danger',
      confirmButtonText: 'ยืนยันล้างข้อมูลทั้งระบบ',
      onConfirm: async () => {
        setDbLoading(true);
        setDbStatusMsg(null);
        try {
          const resetFn = onResetToAdminOnly || onResetDatabase;
          if (resetFn) await resetFn();
          setDbStatusMsg({
            type: 'success',
            text: 'ล้างฐานข้อมูลสำเร็จ ระบบถูกรีเซ็ตเหลือเฉพาะบัญชีผู้ดูแลระบบ (admin : 213894120)'
          });
        } catch (err: any) {
          setDbStatusMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการล้างฐานข้อมูล: ' + err?.message });
        } finally {
          setDbLoading(false);
        }
      }
    });
  };

  const handleRequestClearIndividualConduct = (targetStudent: Student, logsCount: number) => {
    setConfirmAction({
      isOpen: true,
      title: `ยืนยันลบประวัติและร่องรอยคะแนน (${targetStudent.id} ${targetStudent.firstName})`,
      description: `ระบบจะลบประวัติการเพิ่ม/หักคะแนนความประพฤติทั้งหมด (${logsCount} รายการ) และคืนคะแนนความประพฤติของนักเรียนกลับเป็น 100 คะแนนเต็ม พร้อมล้างคะแนนสะสมสำรองเป็น 0 และคืนสถานะไม่เคยถูกหักคะแนนอย่างถาวร ข้อมูลนักเรียนและห้องเรียนจะไม่สูญหาย`,
      targetName: `ลบประวัติและคืนคะแนน 100 ให้นักเรียน ${targetStudent.title || ''}${targetStudent.firstName} ${targetStudent.lastName} (${targetStudent.id})`,
      dangerLevel: 'warning',
      confirmButtonText: 'ยืนยันลบประวัติและคืนคะแนน 100',
      onConfirm: async () => {
        setDbLoading(true);
        setDbStatusMsg(null);
        try {
          if (onClearIndividualStudentConduct) {
            const res = await onClearIndividualStudentConduct(targetStudent.id);
            setDbStatusMsg({
              type: 'success',
              text: `ลบประวัติและคืนคะแนน 100 ให้นักเรียน ${targetStudent.firstName} ${targetStudent.lastName} เรียบร้อยแล้ว (ลบประวัติ ${res.deletedLogsCount} รายการ, คะแนนกลับเป็น 100 เต็ม)`
            });
          }
        } catch (err: any) {
          setDbStatusMsg({
            type: 'error',
            text: 'เกิดข้อผิดพลาดในการลบประวัติคะแนน: ' + (err?.message || '')
          });
        } finally {
          setDbLoading(false);
        }
      }
    });
  };

  const handleRequestClearAllConduct = (totalStudents: number, totalLogs: number) => {
    setConfirmAction({
      isOpen: true,
      title: `ยืนยันการลบประวัติและร่องรอยคะแนนนักเรียนทั้งหมด (${totalStudents} คน)`,
      description: `คำเตือนระดับสูง: การกระทำนี้จะลบประวัติการตัดและเพิ่มคะแนนความประพฤติทั้งหมดในระบบ (${totalLogs} รายการ) และปรับคืนคะแนนความประพฤติของนักเรียนทุกคน (${totalStudents} คน) กลับเป็น 100 คะแนนเต็ม พร้อมล้างคะแนนสะสมสำรองและคืนสถานะไม่เคยถูกตัดคะแนน ข้อมูลนักเรียนและบัญชีครูจะไม่ถูกลบ`,
      targetName: `ลบประวัติความประพฤติทั้งหมด ${totalLogs} รายการ และคืนคะแนน 100 เต็มให้นักเรียน ${totalStudents} คน`,
      dangerLevel: 'danger',
      confirmButtonText: 'ยืนยันลบประวัติและรีเซ็ตคะแนนทุกคน',
      onConfirm: async () => {
        setDbLoading(true);
        setDbStatusMsg(null);
        try {
          if (onClearAllConductData) {
            const res = await onClearAllConductData();
            setDbStatusMsg({
              type: 'success',
              text: `ลบประวัติและคืนคะแนน 100 ให้นักเรียนทั้งหมดเรียบร้อยแล้ว (ลบประวัติ ${res.deletedLogsCount} รายการ, ปรับคะแนนนักเรียน ${res.updatedStudentsCount} คน)`
            });
          }
        } catch (err: any) {
          setDbStatusMsg({
            type: 'error',
            text: 'เกิดข้อผิดพลาดในการล้างประวัติคะแนนทั้งหมด: ' + (err?.message || '')
          });
        } finally {
          setDbLoading(false);
        }
      }
    });
  };

  return (
    <div className="w-full space-y-6 pb-12">
      {/* Header Breadcrumb Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-start sm:items-center gap-3.5">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-900 flex items-center gap-1">
                <Database className="w-3.5 h-3.5 text-purple-600" />
                การกำหนดค่าระบบ
              </span>
              <span className="text-xs text-slate-500 font-medium">Supabase PostgreSQL & Storage</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
              ฐานข้อมูล & สำรอง (Supabase)
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              ตั้งค่าเชื่อมต่อ Supabase ({DEFAULT_SUPABASE_OWNER_EMAIL}) ย้ายข้อมูลและรูปภาพ อัปโหลดสำรอง JSON และรีเซ็ตข้อมูล
            </p>
          </div>
        </div>
        <div className="text-xs text-slate-500 font-medium">
          ผู้ใช้งาน: <strong className="text-slate-800">{currentUser.name}</strong> ({currentUser.role === 'admin' ? '🛡️ ผู้ดูแลระบบ' : currentUser.role === 'staff' ? '👤 เจ้าหน้าที่' : 'ครู'})
        </div>
      </div>

      {/* 1. Database Connection Status Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 sm:p-7 space-y-5">
        {/* Card Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0 border ${
              connectionState === 'connected'
                ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                : connectionState === 'error'
                ? 'bg-rose-50 text-rose-600 border-rose-100'
                : 'bg-amber-50 text-amber-600 border-amber-100'
            }`}>
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  สถานะการเชื่อมต่อฐานข้อมูล Supabase
                </h2>
                {connectionState === 'connected' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                    เชื่อมต่อสำเร็จ (ออนไลน์)
                  </span>
                ) : connectionState === 'error' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                    <WifiOff className="w-3 h-3 text-rose-600" />
                    {connectionIsQuotaExceeded
                      ? 'ออฟไลน์ (เกินขีดจำกัด Supabase ชั่วคราว)'
                      : !configInfo.isConfigured
                      ? 'ยังไม่ได้เชื่อมต่อโปรเจกต์ Supabase'
                      : 'ไม่สามารถเชื่อมต่อได้'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    <RefreshCw className="w-3 h-3 text-amber-600 animate-spin" />
                    กำลังตรวจสอบการเชื่อมต่อ...
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                ใช้ฐานข้อมูล Supabase PostgreSQL ร่วมกับ Supabase Storage (เก็บรูปถ่ายนักเรียนและโลโก้แยกจากตาราง) และ Smart IndexedDB Cache
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onManualSync && (
              <button
                type="button"
                onClick={async () => {
                  const res = await onManualSync();
                  if (res.synced) {
                    setDbStatusMsg({ type: 'success', text: 'ซิงค์ข้อมูลล่าสุดจาก Supabase เรียบร้อยแล้ว' });
                  } else if (res.reason) {
                    setDbStatusMsg({ type: 'error', text: res.reason });
                  }
                }}
                disabled={isSyncingCloud}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                <span>{isSyncingCloud ? 'กำลังซิงค์ข้อมูล...' : 'ซิงค์ข้อมูลล่าสุดจาก Supabase'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={runConnectionTest}
              disabled={isTestingConnection}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTestingConnection ? 'animate-spin text-indigo-600' : 'text-slate-600'}`} />
              <span>{isTestingConnection ? 'กำลังทดสอบ...' : 'ทดสอบการเชื่อมต่อใหม่'}</span>
            </button>
            <a
              href={getSupabaseDashboardUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200 flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-600" />
              <span>เปิด Supabase</span>
            </a>
          </div>
        </div>

        {/* Error Notification if any */}
        {connectionState === 'error' && connectionError && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-rose-900">
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                <span>
                  {connectionIsQuotaExceeded
                    ? 'สาเหตุที่ระบบออฟไลน์: เกินขีดจำกัดการใช้งาน Supabase ชั่วคราว'
                    : connectionPermissionDenied
                    ? 'พบปัญหาสิทธิ์เข้าถึงตาราง Supabase (Permission Denied)'
                    : 'สถานะการเชื่อมต่อ Supabase'}
                </span>
              </div>
              {connectionIsQuotaExceeded && onOpenQuotaModal && (
                <button
                  type="button"
                  onClick={onOpenQuotaModal}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer self-start sm:self-auto"
                >
                  เปิดดูรายละเอียดสาเหตุ & วิธีแก้ไข
                </button>
              )}
            </div>
            <p className="text-rose-700 pl-6 break-words">{connectionError}</p>
            {connectionPermissionDenied ? (
              <div className="ml-6 p-3 rounded-xl bg-white border border-rose-200/80 space-y-2">
                <div className="text-[11px] font-bold text-slate-800">
                  วิธีแก้ไข (ใช้เวลา 10 วินาที): คัดลอกคำสั่ง SQL ด้านล่างไปวางใน Supabase SQL Editor แล้วกด Run จากนั้นกด "ทดสอบการเชื่อมต่อใหม่"
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(SUPABASE_PERMISSION_FIX_SQL, 'permFixSql')}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedField === 'permFixSql' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'permFixSql' ? 'คัดลอก SQL แก้ไขสิทธิ์แล้ว' : 'คัดลอก SQL แก้ไขสิทธิ์ (GRANT)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPermissionFixSql(!showPermissionFixSql)}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-lg cursor-pointer"
                  >
                    {showPermissionFixSql ? 'ซ่อนคำสั่ง SQL' : 'ดูคำสั่ง SQL'}
                  </button>
                  <a
                    href={`${getSupabaseDashboardUrl()}/sql/new`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold rounded-lg border border-indigo-200 inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>เปิด SQL Editor</span>
                  </a>
                </div>
                {showPermissionFixSql && (
                  <pre className="max-h-48 overflow-auto text-[11px] font-mono bg-slate-950 text-emerald-300 p-3 rounded-lg border border-slate-800 leading-relaxed">
                    {SUPABASE_PERMISSION_FIX_SQL}
                  </pre>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-rose-600 pl-6">
                หมายเหตุ: กรุณากรอก Supabase URL และ Anon Key ด้านล่าง และรันสคริปต์ SQL (`supabase/schema.sql`) ใน SQL Editor ของโปรเจกต์ภายใต้บัญชี {DEFAULT_SUPABASE_OWNER_EMAIL}
              </p>
            )}
          </div>
        )}

        {/* 4 Status Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Cloud Link & Latency */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-bold flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-indigo-600" />
                สถานะการเชื่อมโยง
              </span>
              <span className={`w-2 h-2 rounded-full ${connectionState === 'connected' ? 'bg-emerald-500' : connectionState === 'error' ? 'bg-rose-500' : 'bg-amber-400 animate-pulse'}`}></span>
            </div>
            <div className="text-base font-black text-slate-900 flex items-baseline gap-2">
              <span>
                {connectionState === 'connected'
                  ? 'ออนไลน์สมบูรณ์'
                  : connectionState === 'error'
                  ? connectionIsQuotaExceeded
                    ? 'ออฟไลน์ (ขีดจำกัดเต็ม)'
                    : 'รอตั้งค่า / ออฟไลน์'
                  : 'กำลังเชื่อมต่อ'}
              </span>
              {latencyMs !== null && connectionState === 'connected' && (
                <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60">
                  {latencyMs} ms
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>ตรวจสอบ: {lastCheckedTime ? formatThaiDate(lastCheckedTime, 'time') : 'กำลังโหลด'}</span>
            </div>
          </div>

          {/* Card 2: Database Instance */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-bold flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-600" />
                ฐานข้อมูล Supabase
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                {schemaReady ? 'Schema พร้อม' : 'PostgreSQL'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1">
              <div className="text-xs font-mono font-bold text-slate-800 truncate" title={configInfo.projectRef}>
                {configInfo.projectRef}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(configInfo.projectRef, 'projectRef')}
                className="p-1 text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer flex-shrink-0"
                title="คัดลอก Project Ref"
              >
                {copiedField === 'projectRef' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="text-[11px] text-slate-500">
              {configInfo.mode}
            </div>
          </div>

          {/* Card 3: Owner Account & Storage Buckets */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-bold flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-sky-600" />
                บัญชี & Storage
              </span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${storageReady ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-sky-50 text-sky-700 border-sky-200'}`}>
                {storageReady ? 'Buckets พร้อม' : 'Storage'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1">
              <div className="text-xs font-mono font-bold text-slate-800 truncate" title={configInfo.ownerEmail}>
                {configInfo.ownerEmail}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(configInfo.ownerEmail, 'ownerEmail')}
                className="p-1 text-slate-400 hover:text-sky-600 transition-colors cursor-pointer flex-shrink-0"
                title="คัดลอกอีเมลเชื่อมต่อ"
              >
                {copiedField === 'ownerEmail' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="text-[11px] text-slate-500 truncate" title={configInfo.storageBuckets}>
              Buckets: {configInfo.storageBuckets}
            </div>
          </div>

          {/* Card 4: Local Cache Persistence */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-bold flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-amber-600" />
                แคชเครื่อง (Offline Storage)
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                IndexedDB
              </span>
            </div>
            <div className="text-base font-black text-slate-900">
              Multi-Tab Cache
            </div>
            <div className="text-[11px] text-slate-500">
              รองรับเปิดหลายแท็บและทำงานได้ลื่นไหล
            </div>
          </div>
        </div>

        {/* Stored Data Summary (Supabase Tables Inventory) */}
        <div className="p-4 rounded-2xl bg-slate-50/60 border border-slate-200 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-indigo-600" />
              สรุปจำนวนข้อมูลในระบบปัจจุบัน (Supabase Tables)
            </span>
            <span className="text-[11px] text-emerald-700 font-semibold">
              Smart Cache + On-Demand Sync (ซิงค์ล่าสุด: {lastSyncedAt ? formatThaiDate(new Date(lastSyncedAt), 'time') : 'แคชในเครื่อง'})
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">นักเรียน</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{students.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">คน</div>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">บันทึกประพฤติ</div>
              <div className="text-lg font-black text-indigo-700 mt-0.5">{conductLogs.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">รายการ</div>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">ผู้ใช้งานระบบ</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{users.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">บัญชี</div>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">ครูที่ปรึกษา</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{advisors.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">ท่าน</div>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">เกณฑ์พฤติกรรม</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{standardBehaviors.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">หัวข้อ</div>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200/80 text-center shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">สิทธิ์ดูคะแนน</div>
              <div className="text-lg font-black text-slate-900 mt-0.5">{accessGrants.length.toLocaleString()}</div>
              <div className="text-[10px] text-slate-400">สิทธิ์</div>
            </div>
          </div>
        </div>

        {/* Collapsible Technical Specifications */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowTechDetails(!showTechDetails)}
            className="text-xs text-slate-500 hover:text-slate-800 font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Info className="w-3.5 h-3.5 text-indigo-500" />
            <span>{showTechDetails ? 'ซ่อนข้อมูลจำเพาะเชิงเทคนิค' : 'ดูข้อมูลจำเพาะเชิงเทคนิคและความปลอดภัย (Technical Specs)'}</span>
            {showTechDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showTechDetails && (
            <div className="mt-3 p-4 rounded-2xl bg-slate-900 text-slate-200 text-xs font-mono space-y-2 border border-slate-800">
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2 border-b border-slate-800 pb-1.5 flex items-center justify-between">
                <span>Supabase PostgreSQL & Storage Architecture</span>
                <span className="text-emerald-400 font-normal">
                  {connectionState === 'connected' ? 'Active & Connected' : 'Awaiting Connection'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
                <div><span className="text-slate-400">Project Ref:</span> <span className="text-emerald-300 ml-1">{configInfo.projectRef}</span></div>
                <div><span className="text-slate-400">Account Email:</span> <span className="text-sky-300 ml-1">{configInfo.ownerEmail}</span></div>
                <div className="md:col-span-2 truncate"><span className="text-slate-400">Supabase URL:</span> <span className="text-indigo-300 ml-1">{configInfo.supabaseUrl}</span></div>
                <div><span className="text-slate-400">Storage Buckets:</span> <span className="text-emerald-300 ml-1">{configInfo.storageBuckets}</span></div>
                <div><span className="text-slate-400">Transport:</span> <span className="text-slate-300 ml-1">{configInfo.transport}</span></div>
                <div><span className="text-slate-400">Persistence Cache:</span> <span className="text-amber-300 ml-1">{configInfo.cache}</span></div>
                <div><span className="text-slate-400">Security Model:</span> <span className="text-emerald-300 ml-1">PostgreSQL RLS + Public Anon Key</span></div>
                <div><span className="text-slate-400">Last Verified Ping:</span> <span className="text-slate-300 ml-1">{latencyMs ? `${latencyMs} ms` : '-'}</span></div>
                <div><span className="text-slate-400">Timestamp:</span> <span className="text-slate-300 ml-1">{lastCheckedTime ? formatThaiDate(lastCheckedTime, 'full-with-time') : '-'}</span></div>
              </div>
            </div>
          )}
        </div>

        {/* Optimization Guide */}
        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/90 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>จุดเด่นสถาปัตยกรรม Supabase (PostgreSQL + Storage CDN)</span>
          </div>
          <ul className="text-xs text-emerald-900/90 space-y-1.5 pl-5 list-disc leading-relaxed">
            <li>
              <strong>แยกรูปภาพไว้ใน Supabase Storage:</strong> รูปถ่ายนักเรียนทั้งหมดจะถูกอัปโหลดเข้า Bucket <code>student-photos</code> และโลโก้โรงเรียนเข้า Bucket <code>school-assets</code> เพื่อเก็บเฉพาะ Public URL ในตาราง ทำให้ฐานข้อมูล PostgreSQL เบาและเร็วขึ้นมาก
            </li>
            <li>
              <strong>ระบบแคชอัจฉริยะ (Smart IndexedDB Cache):</strong> แคชข้อมูลตารางในเครื่องผู้ใช้พร้อม Request Deduplication และ Cooldown เพื่อลด Bandwidth Egress
            </li>
            <li>
              <strong>ความปลอดภัย:</strong> เชื่อมต่อผ่าน <code>anon public key</code> และนโยบาย Row Level Security (RLS) โดยไม่มีการเก็บหรือเปิดเผย <code>service_role</code> key บนฝั่งเบราว์เซอร์
            </li>
          </ul>
        </div>
      </div>

      {/* 1.5 Supabase Connection Config & SQL Schema Setup */}
      <div className="bg-white rounded-3xl border border-emerald-200/90 shadow-xs p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  ตั้งค่าการเชื่อมต่อโปรเจกต์ Supabase
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                  <Mail className="w-3 h-3" />
                  <span>{DEFAULT_SUPABASE_OWNER_EMAIL}</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                นำ <strong>Project URL</strong> และ <strong>anon public key</strong> จาก Supabase Dashboard (Project Settings → API) ภายใต้บัญชี <strong>{DEFAULT_SUPABASE_OWNER_EMAIL}</strong> มากรอกที่นี่ (หรือตั้งใน Secrets: <code className="font-mono">VITE_SUPABASE_URL</code> / <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSqlScript(!showSqlScript)}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <FileCode2 className="w-4 h-4 text-emerald-400" />
            <span>{showSqlScript ? 'ซ่อนคำสั่ง SQL สร้างตาราง' : 'ดู/คัดลอก SQL สร้างตาราง & Storage'}</span>
          </button>
        </div>

        {/* Collapsible SQL Script Box */}
        {showSqlScript && (
          <div className="p-4 rounded-2xl bg-slate-950 text-slate-100 border border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-bold text-emerald-300">
                สคริปต์ SQL สำหรับรันใน Supabase SQL Editor (สร้าง 8 ตาราง + RLS + Storage Buckets: student-photos, school-assets)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(supabaseSchemaSql, 'schemaSql')}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedField === 'schemaSql' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'schemaSql' ? 'คัดลอก SQL แล้ว' : 'คัดลอก SQL ทั้งหมด'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSqlSchema}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center gap-1.5 cursor-pointer border border-slate-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ดาวน์โหลด .sql</span>
                </button>
              </div>
            </div>
            <pre className="max-h-72 overflow-auto text-[11px] font-mono bg-slate-900/90 p-3 rounded-xl border border-slate-800 text-slate-300 leading-relaxed">
              {supabaseSchemaSql}
            </pre>
          </div>
        )}

        <form onSubmit={handleSaveSupabaseConnection} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Supabase Project URL <span className="text-rose-500">*</span>
              </label>
              <input
                type="url"
                value={supabaseUrlInput}
                onChange={(e) => setSupabaseUrlInput(e.target.value)}
                placeholder="https://your-project-ref.supabase.co"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                อีเมลบัญชีผู้ดูแลโปรเจกต์ Supabase
              </label>
              <input
                type="email"
                value={supabaseOwnerEmailInput}
                onChange={(e) => setSupabaseOwnerEmailInput(e.target.value)}
                placeholder={DEFAULT_SUPABASE_OWNER_EMAIL}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Supabase Anon Public Key (Public Key เท่านั้น — ห้ามใช้ service_role key) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={supabaseAnonKeyInput}
              onChange={(e) => setSupabaseAnonKeyInput(e.target.value)}
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={isTestingConnection}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>บันทึกและทดสอบการเชื่อมต่อ Supabase</span>
            </button>
            <button
              type="button"
              onClick={handleClearCustomSupabaseConfig}
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 transition-colors cursor-pointer"
            >
              รีเซ็ตค่าเชื่อมต่อในเครื่อง
            </button>
          </div>
        </form>
      </div>

      {/* 1.8 One-Click Legacy Data & Image Migration to Supabase */}
      <div className="bg-white rounded-3xl border border-indigo-200/90 shadow-xs p-6 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                ย้ายข้อมูลและรูปภาพทั้งหมดเข้าสู่ Supabase (One-Click Migration)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                ดึงข้อมูลทั้ง 8 ตาราง พร้อมรูปถ่ายนักเรียนและโลโก้โรงเรียนจากฐานข้อมูลเดิม อัปโหลดเข้า Supabase Storage และบันทึกเข้าตาราง PostgreSQL โดยอัตโนมัติ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handlePreviewLegacyData}
              disabled={isCheckingLegacy || isMigrating}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingLegacy ? 'animate-spin text-indigo-600' : ''}`} />
              <span>{isCheckingLegacy ? 'กำลังตรวจสอบ...' : 'ตรวจสอบข้อมูลเดิม'}</span>
            </button>
            <button
              type="button"
              onClick={handleStartMigration}
              disabled={isMigrating || !configInfo.isConfigured}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{isMigrating ? 'กำลังย้ายข้อมูลและรูปภาพ...' : 'ย้ายข้อมูลและรูปภาพทั้งหมดเข้าสู่ Supabase'}</span>
            </button>
          </div>
        </div>

        {legacyPreview && legacyPreview.reachable && (
          <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
            <div className="text-xs font-bold text-indigo-950">
              พบข้อมูลในฐานข้อมูลเดิมพร้อมย้ายเข้าสู่ Supabase:
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="bg-white p-2.5 rounded-xl border border-indigo-100">
                <span className="text-slate-500">นักเรียน:</span>{' '}
                <strong className="text-slate-900">{legacyPreview.studentsCount.toLocaleString()} คน</strong>
                <div className="text-[11px] text-indigo-700 font-semibold">มีรูปถ่าย {legacyPreview.studentsWithPhotoCount.toLocaleString()} รูป</div>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-indigo-100">
                <span className="text-slate-500">ประวัติคะแนน:</span>{' '}
                <strong className="text-slate-900">{legacyPreview.logsCount.toLocaleString()} รายการ</strong>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-indigo-100">
                <span className="text-slate-500">ครูที่ปรึกษา / หอพัก:</span>{' '}
                <strong className="text-slate-900">{legacyPreview.advisorsCount} / {legacyPreview.dormitoriesCount}</strong>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-indigo-100">
                <span className="text-slate-500">ผู้ใช้ / เกณฑ์ / สิทธิ์:</span>{' '}
                <strong className="text-slate-900">{legacyPreview.usersCount} / {legacyPreview.behaviorsCount} / {legacyPreview.grantsCount}</strong>
              </div>
            </div>
          </div>
        )}

        {migrationProgress && isMigrating && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800">
              <span>{migrationProgress.message}</span>
              <span className="text-indigo-700 font-mono">{migrationProgress.percent}%</span>
            </div>
            {migrationProgress.detail && (
              <div className="text-[11px] text-slate-500">{migrationProgress.detail}</div>
            )}
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, migrationProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {migrationError && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2.5">
            <div className="font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{migrationError}</span>
            </div>
            {isPermissionDeniedError(migrationError) && (
              <div className="p-3 rounded-xl bg-white border border-rose-200/80 space-y-2">
                <div className="text-[11px] font-bold text-slate-800">
                  สาเหตุ: ตารางบน Supabase ยังไม่ได้รับสิทธิ์ GRANT สำหรับบทบาท <code>anon</code> / <code>authenticated</code> — คัดลอกคำสั่ง SQL ด้านล่างไปรันใน SQL Editor แล้วกดปุ่มย้ายข้อมูลอีกครั้ง
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(SUPABASE_PERMISSION_FIX_SQL, 'permFixSqlMigration')}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedField === 'permFixSqlMigration' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'permFixSqlMigration' ? 'คัดลอก SQL แก้ไขสิทธิ์แล้ว' : 'คัดลอก SQL แก้ไขสิทธิ์ (GRANT)'}</span>
                  </button>
                  <a
                    href={`${getSupabaseDashboardUrl()}/sql/new`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold rounded-lg border border-indigo-200 inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>เปิด SQL Editor</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}

        {migrationResult && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-emerald-950">
            <div className="font-bold flex items-center gap-2 text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>ย้ายข้อมูลและรูปภาพเข้าสู่ Supabase สำเร็จครบถ้วน!</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div>นักเรียน: <strong>{migrationResult.studentsCount}</strong> คน</div>
              <div>รูปถ่ายใน Storage: <strong>{migrationResult.photosMigratedCount}</strong> รูป</div>
              <div>ประวัติคะแนน: <strong>{migrationResult.logsCount}</strong> รายการ</div>
              <div>โลโก้โรงเรียน: <strong>{migrationResult.logoMigrated ? 'อัปโหลดแล้ว' : 'ไม่มี/คงเดิม'}</strong></div>
              <div>ผู้ใช้งาน: <strong>{migrationResult.usersCount}</strong> บัญชี</div>
              <div>ครูที่ปรึกษา: <strong>{migrationResult.advisorsCount}</strong> ท่าน</div>
              <div>เกณฑ์พฤติกรรม: <strong>{migrationResult.behaviorsCount}</strong> หัวข้อ</div>
              <div>หอพัก / สิทธิ์ดู: <strong>{migrationResult.dormitoriesCount} / {migrationResult.grantsCount}</strong></div>
            </div>
            {migrationResult.warnings.length > 0 && (
              <div className="pt-1 text-[11px] text-amber-800 space-y-0.5">
                {migrationResult.warnings.map((w, idx) => (
                  <div key={idx}>• {w}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Content Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 sm:p-8 space-y-6">
        {dbStatusMsg && (
          <div
            className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2.5 ${
              dbStatusMsg.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {dbStatusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            )}
            <span>{dbStatusMsg.text}</span>
          </div>
        )}

        {/* Export & Import Backup */}
        <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <div className="flex items-center gap-2.5 font-bold text-slate-800 text-sm">
            <Database className="w-4 h-4 text-indigo-600" />
            <span>สำรองและกู้คืนฐานข้อมูล (Backup & Restore JSON)</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            ส่งออกข้อมูลทั้งหมดในระบบเป็นไฟล์ JSON เพื่อเก็บสำรองไว้ หรือนำเข้าไฟล์ที่สำรองไว้เพื่อกู้คืนข้อมูลนักเรียน บัญชีผู้ใช้ และประวัติความประพฤติ
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleExportBackupClick}
              disabled={dbLoading}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ส่งออกไฟล์สำรอง (JSON)</span>
            </button>

            <input
              type="file"
              ref={backupFileInputRef}
              onChange={handleBackupFileSelect}
              accept=".json"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              disabled={dbLoading}
              className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>นำเข้าไฟล์กู้คืน (JSON)</span>
            </button>
          </div>
        </div>

        {/* 2. Load Sample Data */}
        <div className="p-5 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 font-bold text-indigo-950 text-sm">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>โหลดข้อมูลตัวอย่างเริ่มต้น (Load Sample Data)</span>
              </div>
              <p className="text-xs text-indigo-800 leading-relaxed">
                โหลดข้อมูลนักเรียนตัวอย่าง 8 คน (รหัส 05505 - 05512) พร้อมประวัติการตัดและเพิ่มคะแนนตัวอย่างเข้าสู่ระบบ เพื่อทดลองและสาธิตการใช้งาน
              </p>
            </div>
            <button
              type="button"
              onClick={handleSeedSampleDataClick}
              disabled={dbLoading}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 flex items-center gap-1.5 flex-shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>โหลดข้อมูลตัวอย่าง (8 คน)</span>
            </button>
          </div>
        </div>

        {/* 3. Clear Sample Data */}
        <div className="p-5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 font-bold text-amber-950 text-sm">
                <Trash2 className="w-4 h-4 text-amber-600" />
                <span>ลบข้อมูลตัวอย่างทั้งหมดออกจากระบบ (Clear Sample Data)</span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                ลบข้อมูลนักเรียนตัวอย่างทั้ง 8 คน (รหัส 05505 - 05512), ประวัติการตัด/เพิ่มคะแนนตัวอย่างทั้งหมด และสิทธิ์เข้าดูของนักเรียนตัวอย่าง ออกจากฐานข้อมูลจริงทั้งหมดอย่างสมบูรณ์ (ต้องยืนยันรหัสผ่าน Admin)
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearSampleDataClick}
              disabled={dbLoading}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 flex items-center gap-1.5 flex-shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>ลบข้อมูลตัวอย่างทั้งหมด</span>
            </button>
          </div>
        </div>

        {/* 3.5 Conduct Logs and Traces Reset Manager (Individual or All) */}
        <ConductResetManager
          students={students}
          conductLogs={conductLogs}
          currentAcademicYear={academicYear}
          dbLoading={dbLoading}
          onRequestClearIndividual={handleRequestClearIndividualConduct}
          onRequestClearAll={handleRequestClearAllConduct}
          onAuditAndReconcile={onAuditAndReconcileConduct}
        />

        {/* 4. Reset to Admin Only */}
        <div className="p-5 bg-rose-50/60 border border-rose-200 rounded-2xl space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-rose-900 text-sm">
            <Trash2 className="w-4 h-4 text-rose-600" />
            <span>ล้างฐานข้อมูลเริ่มต้นใหม่ทั้งหมด (Reset to Admin Only)</span>
          </div>
          <p className="text-xs text-rose-800 leading-relaxed">
            คำเตือน: การกระทำนี้จะลบข้อมูลนักเรียน ประวัติการตัด/เพิ่มคะแนน และบัญชีครูทั้งหมด เหลือเพียงบัญชีผู้ดูแลระบบ (admin : 213894120) บัญชีเดียวเท่านั้น (ต้องใช้รหัสผ่าน Admin ยืนยัน)
          </p>
          <button
            type="button"
            onClick={handleResetDatabaseClick}
            disabled={dbLoading}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            ล้างฐานข้อมูลเริ่มต้นใหม่
          </button>
        </div>
      </div>

      {/* Admin Password Confirm Modal */}
      <AdminPasswordConfirmModal
        isOpen={confirmAction.isOpen}
        title={confirmAction.title}
        description={confirmAction.description}
        targetName={confirmAction.targetName}
        dangerLevel={confirmAction.dangerLevel}
        confirmButtonText={confirmAction.confirmButtonText}
        currentUser={currentUser}
        users={users}
        onClose={() => setConfirmAction(prev => ({ ...prev, isOpen: false }))}
        onConfirm={confirmAction.onConfirm}
      />
    </div>
  );
};
