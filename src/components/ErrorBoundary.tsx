import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'เกิดข้อผิดพลาดระหว่างการทำงานของระบบ กรุณารีโหลดหน้าเว็บอีกครั้ง';
      if (this.state.message.includes('permission-denied') || this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้ หรืออีเมลยังไม่ได้รับการยืนยัน';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendly = 'โควต้าการใช้งานฐานข้อมูลรายวันเต็มแล้ว กรุณาลองใหม่ในวันถัดไป';
      }

      return (
        <div className="min-h-screen imperial-cloud-bg flex items-center justify-center p-gutter-lg font-body">
          <div className="w-full max-w-lg bg-light-surface paper-grain border-2 border-bronze-gold rounded-md p-gutter-xl shadow-lg flex flex-col gap-gutter-md text-center">
            <AlertTriangle className="w-10 h-10 text-light-tertiary mx-auto" aria-hidden="true" />
            <h1 className="font-headline text-headline-md text-light-on-surface">
              ไม่สามารถดำเนินการได้ในขณะนี้
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg mx-auto cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>รีโหลดหน้าเว็บ</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
