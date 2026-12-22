import React from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { SessionState, ViewMode } from '../types';
import { AcademySeal } from './AcademyArtwork';

interface AcademyShellProps {
  activeView: ViewMode;
  onNavigate: (view: ViewMode) => void;
  session: SessionState | null;
  onLogout: () => void;
  totalQuestions: number;
  passThreshold: number;
  children: React.ReactNode;
}

const VIEW_SUBTITLES: Record<ViewMode, string> = {
  login: 'ลงทะเบียนเข้าสอบและระบบผู้ดูแล',
  welcome: 'การสอบเลื่อนขั้นขุนนางระดับ 9',
  exam: 'การสอบเลื่อนขั้นขุนนางระดับ 9 (เวลา 5 นาที)',
  result: 'ประกาศผลสอบเลื่อนขั้นขุนนางระดับ 9',
  admin: 'ระบบจัดการและตรวจสอบผลสอบ',
};

const ROLE_LABELS: Record<SessionState['role'], string> = {
  owner: 'เจ้าของระบบ',
  admin: 'ผู้ดูแลระบบ',
  candidate: 'สมาชิก',
};

export const AcademyShell: React.FC<AcademyShellProps> = ({
  activeView,
  onNavigate,
  session,
  onLogout,
  totalQuestions,
  passThreshold,
  children,
}) => {
  const isStaff = session?.role === 'admin' || session?.role === 'owner';

  return (
    <div className="min-h-screen imperial-cloud-bg text-light-on-surface font-body antialiased py-gutter-lg px-gutter-md md:py-section md:px-gutter-xl flex flex-col items-center justify-start gap-gutter-lg">
      {/* Top Ceremonial Masthead */}
      <header className="no-print w-full max-w-4xl flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded bg-jade-deep border border-bronze-gold text-light-on-primary-container">
        <button
          type="button"
          onClick={() => onNavigate(isStaff ? 'admin' : session ? 'welcome' : 'login')}
          className="flex items-center gap-gutter-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold rounded-sm shrink-0 cursor-pointer"
        >
          <AcademySeal sizeClass="w-10 h-10" />
          <span className="flex flex-col">
            <span className="font-headline text-label-lg text-light-on-primary-container whitespace-nowrap">
              สำนักศึกษาหลวง
            </span>
            <span className="font-label text-label-sm text-light-secondary-container whitespace-nowrap hidden sm:inline">
              {VIEW_SUBTITLES[activeView]}
            </span>
          </span>
        </button>

        <nav
          aria-label="เมนูหลักสำนักศึกษาหลวง"
          className="flex items-center gap-gutter-sm sm:gap-gutter-md shrink-0"
        >
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className={`font-label text-label-sm whitespace-nowrap shrink-0 py-1 px-1.5 border-b transition-colors cursor-pointer ${
              activeView === 'login'
                ? 'text-light-secondary-container border-bronze-gold'
                : 'text-light-on-primary-container/85 border-transparent hover:text-light-secondary-container hover:border-bronze-gold/60'
            }`}
          >
            บัญชีผู้ใช้
          </button>

          <button
            type="button"
            onClick={() => onNavigate('welcome')}
            className={`font-label text-label-sm whitespace-nowrap shrink-0 py-1 px-1.5 border-b transition-colors cursor-pointer ${
              activeView === 'welcome' || activeView === 'exam'
                ? 'text-light-secondary-container border-bronze-gold'
                : 'text-light-on-primary-container/85 border-transparent hover:text-light-secondary-container hover:border-bronze-gold/60'
            }`}
          >
            ห้องสอบ
          </button>

          {isStaff && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className={`font-label text-label-sm whitespace-nowrap shrink-0 py-1 px-1.5 border-b transition-colors cursor-pointer ${
                activeView === 'admin'
                  ? 'text-light-secondary-container border-bronze-gold'
                  : 'text-light-on-primary-container/85 border-transparent hover:text-light-secondary-container hover:border-bronze-gold/60'
              }`}
            >
              {session.role === 'owner' ? 'แผงเจ้าของ' : 'ผู้ดูแล'}
            </button>
          )}

          <div className="hidden md:flex items-center gap-1.5 px-gutter-md py-1 rounded-sm border border-bronze-gold bg-jade-field shrink-0">
            {session?.discordAvatarUrl ? (
              <img
                src={session.discordAvatarUrl}
                alt=""
                className="w-4 h-4 rounded-full object-cover shrink-0"
              />
            ) : (
              <ShieldCheck className="w-4 h-4 text-light-secondary-container shrink-0" aria-hidden="true" />
            )}
            <span className="font-mono text-mono-md text-light-secondary-container tabular-nums whitespace-nowrap">
              {session ? ROLE_LABELS[session.role] : `เกณฑ์ผ่าน ${passThreshold}/${totalQuestions}`}
            </span>
          </div>

          {session && (
            <button
              type="button"
              onClick={onLogout}
              title={`ออกจากระบบ (@${session.discordUsername})`}
              aria-label="ออกจากระบบ"
              className="inline-flex items-center justify-center w-8 h-8 rounded-sm border border-bronze-gold/60 text-light-secondary-container hover:bg-jade-field hover:border-bronze-gold focus-visible:outline-2 focus-visible:outline-bronze-gold cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </nav>
      </header>

      {/* Main Xuan-Paper Examination Sheet */}
      <main className="w-full max-w-4xl bg-light-surface paper-grain border-2 border-bronze-gold rounded-md p-gutter-md sm:p-gutter-lg md:p-gutter-xl shadow-lg">
        <div className="border border-light-outline-variant rounded p-gutter-md md:p-gutter-xl">
          {children}
        </div>
      </main>

      {/* Subtle Footer */}
      <footer className="no-print w-full max-w-4xl flex flex-col sm:flex-row items-center justify-between gap-gutter-sm px-gutter-sm text-light-on-background/90">
        <span className="font-label text-label-sm">
          สำนักศึกษาหลวง · ระบบทดสอบเลื่อนขั้นขุนนางขั้น 9
        </span>
        <span className="font-label text-label-sm tabular-nums">
          {totalQuestions} ข้อ · เวลา 5 นาที · เว้นระยะสอบใหม่ 7 วัน · เกณฑ์ผ่าน {passThreshold} คะแนน
        </span>
      </footer>
    </div>
  );
};
