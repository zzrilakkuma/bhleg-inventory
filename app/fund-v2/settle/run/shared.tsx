"use client";

export const inputCls = 'field num';
export const digits = (v: string) => v.replace(/[^\d]/g, '');
export const signedDigits = (v: string) => v.replace(/[^\d-]/g, '').replace(/(?!^)-/g, '');

export interface WrittenRepayment { id: number; lender: string; amount: number; fee: number; remaining: number }
export interface Step1Written {
  claim: { id: number; count: number; sum: number } | null;
  repayments: WrittenRepayment[];
}

export function StepNav({ onBack, onNext, nextLabel = '下一步', disabled, busy, primary }: {
  onBack?: () => void; onNext: () => void; nextLabel?: string; disabled?: boolean; busy?: boolean; primary?: boolean;
}) {
  return (
    <div className="flex flex-col-reverse sm:flex-row gap-2 mt-6">
      {onBack && (
        <button type="button" onClick={onBack} disabled={busy}
          className="btn-secondary w-full sm:flex-1 min-h-[52px] text-base">
          上一步
        </button>
      )}
      <button type="button" onClick={onNext} disabled={disabled || busy}
        className={`btn-primary w-full sm:flex-1 ${primary ? "font-bold" : ""}`}>
        {busy ? '寫入中...' : nextLabel}
      </button>
    </div>
  );
}
