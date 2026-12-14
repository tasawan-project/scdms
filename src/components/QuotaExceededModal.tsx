import React, { useState } from 'react';
import {
  WifiOff,
  AlertTriangle,
  Database,
  ExternalLink,
  X,
  Clock,
  ShieldCheck,
  RefreshCw,
  Eye,
  Repeat,
  Radio,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { QuotaExceededInfo, getSupabaseDashboardUrl } from '../supabase';

interface QuotaExceededModalProps {
  isOpen: boolean;
  info: QuotaExceededInfo | null;
  onClose: () => void;
  onRetryConnection?: () => Promise<void> | void;
  isRetrying?: boolean;
}

const QUOTA_TYPE_LABELS: Record<QuotaExceededInfo['quotaType'], string> = {
  READ: 'ขีดจำกัดการอ่านข้อมูล Supabase (API Read / Rate Limit)',
  WRITE: 'ขีดจำกัดการบันทึกข้อมูล Supabase (API Write / Storage Limit)',
  DELETE: 'ขีดจำกัดการลบข้อมูล Supabase (API Delete Limit)',
  GENERAL: 'ขีดจำกัดการใช้งาน Supabase (Supabase Free Plan)'
};

export const QuotaExceededModal: React.FC<QuotaExceededModalProps> = ({
  isOpen,
  info,
  onClose,
  onRetryConnection,
  isRetrying = false
}) => {
  const [showRawError, setShowRawError] = useState(false);

  if (!isOpen) return null;

  const detectedTimeText = info?.detectedAt
    ? new Date(info.detectedAt).toLocaleString('th-TH', {
        dateStyle: 'medium',
        timeStyle: 'medium'
      })
    : new Date().toLocaleString('th-TH', {
        dateStyle: 'medium',
        timeStyle: 'medium'
      });

  const quotaLabel = info
    ? QUOTA_TYPE_LABELS[info.quotaType]
    : QUOTA_TYPE_LABELS.READ;

  const upgradeUrl = info?.upgradeUrl || getSupabaseDashboardUrl();
  const pricingUrl = info?.pricingUrl || 'https://supabase.com/pricing';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quota-exceeded-modal-title"
    >
      <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-rose-200/80 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-rose-600 via-rose-600 to-amber-600 px-6 py-5 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 shadow-inner">
              <WifiOff className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold tracking-wide mb-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>ตรวจพบสถานะออฟไลน์หรือขีดจำกัดการใช้งาน Supabase</span>
              </div>
              <h2
                id="quota-exceeded-modal-title"
                className="text-lg sm:text-xl font-black leading-snug"
              >
                สาเหตุที่ระบบออฟไลน์: การเชื่อมต่อ Supabase ชั่วคราวหรือโควต้าเต็ม
              </h2>
              <p className="text-xs sm:text-sm text-rose-100 mt-1">
                ข้อมูลทั้งหมดยังคงปลอดภัยใน Supabase PostgreSQL และ Supabase Storage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างแจ้งเตือน"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-5 overflow-y-auto text-slate-800">
          {/* Diagnostic Box */}
          <div className="rounded-2xl bg-rose-50/90 border border-rose-200 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-rose-900 font-black text-sm">
              <Database className="w-4 h-4 text-rose-600 shrink-0" />
              <span>รายละเอียดการตรวจพบล่าสุด (Diagnostic)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="bg-white rounded-xl p-2.5 border border-rose-100">
                <div className="text-slate-500 font-medium">ประเภทโควต้าที่เต็ม</div>
                <div className="font-bold text-rose-800 mt-0.5">{quotaLabel}</div>
              </div>
              <div className="bg-white rounded-xl p-2.5 border border-rose-100">
                <div className="text-slate-500 font-medium">คำสั่งที่ระบบกำลังทำงาน</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {info?.operation || 'ซิงค์ข้อมูลจาก Supabase'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-rose-700">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-rose-500" />
                ตรวจพบเมื่อ: {detectedTimeText}
              </span>
              {info?.rawMessage && (
                <button
                  type="button"
                  onClick={() => setShowRawError((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-bold text-rose-800 hover:text-rose-950 underline cursor-pointer"
                >
                  <span>{showRawError ? 'ซ่อนข้อความจากระบบ' : 'ดูข้อความ Error จาก Supabase'}</span>
                  {showRawError ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
            {showRawError && info?.rawMessage && (
              <pre className="text-[11px] bg-slate-900 text-rose-200 p-3 rounded-xl overflow-x-auto whitespace-pre-wrap break-words font-mono">
                {info.rawMessage}
              </pre>
            )}
          </div>

          {/* Safe Fallback Status */}
          <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="text-xs sm:text-sm space-y-1">
              <p className="font-bold text-emerald-950">
                ระบบยังทำงานต่อได้ด้วยโหมดแคชออฟไลน์ (Smart IndexedDB Cache)
              </p>
              <p className="text-emerald-800 text-xs leading-relaxed">
                คุณยังสามารถเปิดดูรายชื่อนักเรียน คะแนนความประพฤติ และประวัติที่ซิงค์ไว้ก่อนหน้านี้ได้โดยไม่กระทบข้อมูลในฐานข้อมูล
                หากเป็นข้อจำกัด Rate Limit ชั่วคราวบน <strong>Supabase Free Plan</strong> ระบบจะกลับมาเชื่อมต่อได้ในไม่ช้า
              </p>
            </div>
          </div>

          {/* 3 Common Causes */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-black text-slate-900">
              สาเหตุที่พบบ่อยซึ่งทำให้เกิดข้อจำกัดการใช้งาน Supabase
            </h3>
            <div className="grid grid-cols-1 gap-2.5 text-xs">
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Repeat className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900">
                    1. มีการยิงคำสั่งดึงข้อมูลซ้ำหรือรีเฟรชหน้าเว็บบ่อยเกินจำเป็น
                  </p>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    เช่น การกด F5 รีเฟรชหน้าซ้ำๆ หรือกดปุ่มซิงค์หลายครั้ง ซึ่งระบบปัจจุบันได้ติดตั้ง Smart Cache + Cooldown ช่วยป้องกัน Loop ดึงซ้ำให้แล้ว
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Radio className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900">
                    2. การใช้งานหลายอุปกรณ์พร้อมกันหรืออัปโหลดรูปจำนวนมากในคราวเดียว
                  </p>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    แผนฟรีของ Supabase จำกัดพื้นที่ฐานข้อมูล PostgreSQL 500 MB, File Storage 1 GB และ Egress 5 GB/เดือน
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Eye className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900">
                    3. โปรเจกต์ Supabase ถูก Pause ชั่วคราวเมื่อไม่มีการใช้งานเกิน 7 วัน
                  </p>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    ในแผนฟรีของ Supabase หากไม่มีการเชื่อมต่อเกิน 7 วัน ระบบจะพักฐานข้อมูลไว้ชั่วคราว สามารถเข้าไปกด Restore Project ใน Supabase Dashboard ได้ทันที
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
            >
              <span>เปิด Supabase Dashboard</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={pricingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors"
            >
              <span>ดูรายละเอียดแผน Supabase</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex items-center justify-end gap-2">
            {onRetryConnection && (
              <button
                type="button"
                onClick={onRetryConnection}
                disabled={isRetrying}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin text-indigo-600' : ''}`} />
                <span>{isRetrying ? 'กำลังตรวจสอบ...' : 'ลองเชื่อมต่อใหม่'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              รับทราบ / ใช้งานต่อด้วยแคช
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
