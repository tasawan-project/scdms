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
import { QuotaExceededInfo } from '../firebase';

interface QuotaExceededModalProps {
  isOpen: boolean;
  info: QuotaExceededInfo | null;
  onClose: () => void;
  onRetryConnection?: () => Promise<void> | void;
  isRetrying?: boolean;
}

const QUOTA_TYPE_LABELS: Record<QuotaExceededInfo['quotaType'], string> = {
  READ: 'โควต้าการอ่านข้อมูลรายวัน (Daily Read Units)',
  WRITE: 'โควต้าการบันทึกข้อมูลรายวัน (Daily Write Units)',
  DELETE: 'โควต้าการลบข้อมูลรายวัน (Daily Delete Units)',
  GENERAL: 'โควต้าการใช้งาน Cloud Firestore รายวัน (Spark Plan)'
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

  const upgradeUrl =
    info?.upgradeUrl ||
    'https://console.firebase.google.com/project/gen-lang-client-0777093391/firestore/databases/ai-studio-smartconductscor-4396ee42-1c9a-4d27-9a07-793753d38de1/data?openUpgradeDialog=true';
  const pricingUrl =
    info?.pricingUrl || 'https://firebase.google.com/pricing#cloud-firestore';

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
                <span>ตรวจพบสถานะออฟไลน์จากโควต้าฐานข้อมูลเต็ม</span>
              </div>
              <h2
                id="quota-exceeded-modal-title"
                className="text-lg sm:text-xl font-black leading-snug"
              >
                สาเหตุที่ระบบออฟไลน์: โควต้า Firestore รายวันเต็มแล้ว
              </h2>
              <p className="text-xs sm:text-sm text-rose-100 mt-1">
                ไม่ได้เกิดจากเซิร์ฟเวอร์ล่มหรือข้อมูลสูญหาย ข้อมูลทั้งหมดยังคงปลอดภัยบน Cloud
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
                  {info?.operation || 'ซิงค์ข้อมูลจาก Cloud Firestore'}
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
                  <span>{showRawError ? 'ซ่อนข้อความจากระบบ' : 'ดูข้อความ Error จาก Firebase'}</span>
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
                โดยโควต้าฟรี (Spark Plan - Enterprise Edition) จะ <strong>รีเซ็ตอัตโนมัติในวันถัดไป</strong>
              </p>
            </div>
          </div>

          {/* 3 Common Causes */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-black text-slate-900">
              สาเหตุที่พบบ่อยซึ่งทำให้โควต้า Firestore เต็มเร็ว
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
                    2. การใช้งานหลายอุปกรณ์พร้อมกันหรือดึงข้อมูลทั้ง Collection ขนาดใหญ่
                  </p>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    ทุกครั้งที่เปิดโหลดข้อมูลใหม่ทั้งโรงเรียน ระบบจะนับยอด Read ตามจำนวนเอกสารทั้งหมดที่ส่งกลับมา
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Eye className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900">
                    3. เปิดหน้าเว็บ Firebase / Google Cloud Firestore Console ทิ้งไว้
                  </p>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    หน้าจัดการเอกสารใน Firebase Console ก็นับยอด Read ทุกครั้งที่เปิดดู กดเลื่อนดูเอกสาร หรือรีเฟรชรายการ (แนะนำให้ปิดแท็บ Console เมื่อไม่ได้ใช้งาน)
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
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors"
            >
              <span>อัปเกรดแพ็กเกจใน Firebase Console</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={pricingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors"
            >
              <span>ดูรายละเอียดโควต้า Spark Plan</span>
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
