import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, RefreshCw } from 'lucide-react';
import { AdminSecurityConfig } from '../types';

interface AdminPasscodeGateProps {
  adminEmail: string;
  adminSecurityConfig: AdminSecurityConfig | null;
  onVerifyPasscode: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onReloadConfig: () => Promise<void>;
  onBackToWelcome: () => void;
}

export const AdminPasscodeGate: React.FC<AdminPasscodeGateProps> = ({
  adminEmail,
  adminSecurityConfig,
  onVerifyPasscode,
  onReloadConfig,
  onBackToWelcome,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) {
      setErrorMsg('กรุณากรอกรหัสยืนยันผู้ดูแลที่เจ้าของระบบกำหนด');
      return;
    }
    setIsVerifying(true);
    setErrorMsg('');
    try {
      const result = await onVerifyPasscode(codeInput);
      if (result.ok) {
        setCodeInput('');
      } else {
        setErrorMsg(result.error || 'รหัสยืนยันผู้ดูแลไม่ถูกต้อง');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto py-gutter-lg flex flex-col gap-gutter-lg">
      <div className="flex flex-col items-center text-center gap-gutter-xs">
        <div className="w-12 h-12 rounded-full bg-light-secondary-container border border-bronze-gold flex items-center justify-center text-light-on-secondary-container">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          ยืนยันรหัสผ่านเข้าสู่แผงผู้ดูแลระบบ
        </h1>
        <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
          บัญชี <strong>{adminEmail}</strong> ได้รับการแต่งตั้งจากเจ้าของระบบแล้ว กรุณากรอกรหัสยืนยันลับที่เจ้าของระบบกำหนดเพื่อเข้าใช้งาน
        </p>
      </div>

      {!adminSecurityConfig?.configured ? (
        <div className="p-gutter-lg rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-md text-center">
          <p className="font-title text-title-md text-light-on-secondary-container">
            เจ้าของระบบยังไม่ได้ตั้งค่ารหัสยืนยันผู้ดูแล
          </p>
          <p className="font-body text-body-md text-light-on-secondary-container">
            กรุณาแจ้งให้เจ้าของระบบตั้งค่ารหัสยืนยันในแผงเจ้าของระบบก่อน จากนั้นกดปุ่มตรวจสอบอีกครั้ง
          </p>
          <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
            <button
              type="button"
              disabled={isReloading}
              onClick={async () => {
                setIsReloading(true);
                try {
                  await onReloadConfig();
                } finally {
                  setIsReloading(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isReloading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>ตรวจสอบอีกครั้ง</span>
            </button>
            <button
              type="button"
              onClick={onBackToWelcome}
              className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer"
            >
              กลับหน้าห้องสอบ
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="p-gutter-lg rounded bg-light-surface-container-low border border-bronze-gold flex flex-col gap-gutter-md"
          noValidate
        >
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-lg text-light-on-surface">
              รหัสยืนยันผู้ดูแล (รู้เฉพาะเจ้าของและผู้ดูแล)
            </span>
            <div className="relative flex items-center">
              <input
                type={showCode ? 'text' : 'password'}
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="กรอกรหัสยืนยันที่ได้รับจากเจ้าของระบบ"
                autoComplete="off"
                autoFocus
                className="w-full pr-11 px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
              <button
                type="button"
                onClick={() => setShowCode((prev) => !prev)}
                aria-label={showCode ? 'ซ่อนรหัสยืนยัน' : 'แสดงรหัสยืนยัน'}
                className="absolute right-2 p-gutter-xs text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
              >
                {showCode ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </label>

          {errorMsg && (
            <p className="font-label text-label-sm text-light-error">{errorMsg}</p>
          )}

          <div className="flex flex-wrap items-center gap-gutter-sm pt-1">
            <button
              type="submit"
              disabled={isVerifying}
              className="flex-1 inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isVerifying ? 'กำลังตรวจสอบรหัส...' : 'ยืนยันรหัสเข้าแผงผู้ดูแล'}</span>
            </button>
            <button
              type="button"
              onClick={onBackToWelcome}
              className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer"
            >
              กลับหน้าห้องสอบ
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
