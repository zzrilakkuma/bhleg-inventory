"use client";

import { useId } from 'react';

/** 近期 end_total 迷你長條（oldest → newest）。 */
export function Sparkline({ values }: { values: number[] }) {
  if (!values.length) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const w = 200 / values.length;
  return (
    <svg viewBox="0 0 200 40" className="w-full h-10" role="img" aria-label="近期小結">
      {values.map((v, i) => {
        const h = Math.max(1, ((v - min) / span) * 38);
        return <rect key={i} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={h} fill={C.ink} />;
      })}
    </svg>
  );
}

// 只用 D 紋章 token；系列靠線型／填紋區分，不靠顏色。
const C = {
  ink: 'var(--md-sys-color-on-surface)',
  variant: 'var(--md-sys-color-on-surface-variant)',
  bg: 'var(--md-sys-color-surface)',
  grid: 'var(--md-sys-color-outline-variant)',
  rule: 'var(--md-sys-color-outline)',
  text: 'var(--md-sys-color-on-surface-variant)',
};
const MAIN_DASH = '6 3';
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export interface LinePoint { label: string; endTotal: number; endMain: number; minMain: number }

/** 小結（實線）與零用金（虛線）雙線；月內最低點以空心方點標示。 */
export function LineChart({ series }: { series: LinePoint[] }) {
  if (!series.length) return <div className="text-sm text-on-surface-variant">尚無資料</div>;
  const W = 340, H = 190, L = 60, R = 10, T = 12, B = 26;
  const vals = series.flatMap((p) => [p.endTotal, p.endMain, p.minMain]);
  const hi = Math.max(...vals, 0), lo = Math.min(...vals, 0);
  const span = hi - lo || 1;
  const x = (i: number) => L + (series.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (series.length - 1));
  const y = (v: number) => T + ((hi - v) / span) * (H - T - B);
  const line = (k: 'endTotal' | 'endMain') => series.map((p, i) => `${x(i)},${y(p[k])}`).join(' ');
  const step = Math.ceil(series.length / 5);
  const ticks = [hi, lo < 0 ? 0 : (hi + lo) / 2, lo];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="小結與零用金走勢">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={C.grid} />
          <text x={L - 4} y={y(t) + 4} textAnchor="end" fontSize="11" fill={C.text}>{fmt(t)}</text>
        </g>
      ))}
      {lo < 0 && <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke={C.rule} strokeDasharray="1 3" />}
      <polyline points={line('endTotal')} fill="none" stroke={C.ink} strokeWidth="2" />
      <polyline points={line('endMain')} fill="none" stroke={C.variant} strokeWidth="2" strokeDasharray={MAIN_DASH} />
      {series.map((p, i) => (
        <rect key={i} x={x(i) - 3.5} y={y(p.minMain) - 3.5} width="7" height="7" fill={C.bg} stroke={C.ink} strokeWidth="1.5" />
      ))}
      {series.map((p, i) => (i % step === 0 || i === series.length - 1) && (
        <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'} fontSize="11" fill={C.text}>
          {p.label.slice(2)}
        </text>
      ))}
    </svg>
  );
}

export function LineLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant mt-2">
      <span className="inline-flex items-center gap-1.5">
        <svg width="20" height="8" aria-hidden="true"><line x1="0" x2="20" y1="4" y2="4" stroke={C.ink} strokeWidth="2" /></svg>小結（實線）
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="20" height="8" aria-hidden="true"><line x1="0" x2="20" y1="4" y2="4" stroke={C.variant} strokeWidth="2" strokeDasharray={MAIN_DASH} /></svg>零用金（虛線）
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="9" height="9" aria-hidden="true"><rect x="1" y="1" width="7" height="7" fill={C.bg} stroke={C.ink} strokeWidth="1.5" /></svg>月內最低點
      </span>
    </div>
  );
}

/** 水平長條；單一骨白色，值寫在長條右側。 */
export function BarChart({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  const rowH = 28, W = 340, LW = 96, VW = 64;
  const bw = W - LW - VW;
  return (
    <svg viewBox={`0 0 ${W} ${items.length * rowH}`} className="w-full h-auto" role="img" aria-label="長條圖">
      {items.map((it, i) => {
        const w = Math.max(it.value > 0 ? 2 : 0, (it.value / max) * bw);
        return (
          <g key={it.label} transform={`translate(0 ${i * rowH})`}>
            <text x={LW - 6} y={18} textAnchor="end" fontSize="11" fill={C.text}>{it.label}</text>
            <rect x={LW} y={6} width={w} height={16} fill={C.ink} />
            <text x={LW + w + 5} y={18} fontSize="11" fill={C.ink} className="num">{fmt(it.value)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** 收入來源的填紋：實心、斜線、次要實心、交叉線、點、橫線、反斜線、空心；顏色只有 token。 */
const SHARE_KINDS = ['solid', 'hatch', 'variant', 'cross', 'dots', 'lines', 'back', 'hollow'] as const;
type ShareKind = (typeof SHARE_KINDS)[number];
const kindAt = (i: number): ShareKind => SHARE_KINDS[Math.min(i, SHARE_KINDS.length - 1)];

function SharePatterns({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={`${id}-hatch`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill={C.bg} />
        <line x1="0" y1="0" x2="0" y2="5" stroke={C.ink} strokeWidth="2" />
      </pattern>
      <pattern id={`${id}-cross`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill={C.bg} />
        <path d="M0 0L6 6M6 0L0 6" stroke={C.variant} strokeWidth="1" />
      </pattern>
      <pattern id={`${id}-dots`} width="4" height="4" patternUnits="userSpaceOnUse">
        <rect width="4" height="4" fill={C.bg} />
        <circle cx="2" cy="2" r="0.9" fill={C.ink} />
      </pattern>
      <pattern id={`${id}-lines`} width="4" height="4" patternUnits="userSpaceOnUse">
        <rect width="4" height="4" fill={C.bg} />
        <line x1="0" y1="2" x2="4" y2="2" stroke={C.variant} strokeWidth="1" />
      </pattern>
      <pattern id={`${id}-back`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="5" height="5" fill={C.bg} />
        <line x1="0" y1="0" x2="0" y2="5" stroke={C.variant} strokeWidth="1" />
      </pattern>
    </defs>
  );
}

const shareFill = (id: string, k: ShareKind) =>
  k === 'solid' ? C.ink : k === 'variant' ? C.variant : k === 'hollow' ? C.bg : `url(#${id}-${k})`;

/** 單條 100% 堆疊條 + 圖例（圖例同時標出名稱與 %）。 */
export function StackedBar({ shares }: { shares: { label: string; pct: number; amount: number }[] }) {
  const id = useId().replace(/:/g, '');
  if (!shares.length) return <div className="text-sm text-on-surface-variant">尚無資料</div>;
  let acc = 0;
  return (
    <div>
      <svg viewBox="0 0 340 26" className="w-full h-auto" role="img" aria-label="收入來源比例">
        <SharePatterns id={id} />
        {shares.map((s, i) => {
          const x = (acc / 100) * 340; acc += s.pct;
          return <rect key={s.label} x={x + 0.5} y={2.5} width={Math.max(0, (s.pct / 100) * 340 - 3)} height={21}
            fill={shareFill(id, kindAt(i))} stroke={C.rule} strokeWidth="1" />;
        })}
      </svg>
      <ul className="mt-2">
        {shares.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2 text-sm py-1 border-b border-outline-variant last:border-b-0">
            <svg width="14" height="14" className="shrink-0" aria-hidden="true">
              <SharePatterns id={`${id}-k${i}`} />
              <rect x="0.5" y="0.5" width="13" height="13" fill={shareFill(`${id}-k${i}`, kindAt(i))} stroke={C.rule} strokeWidth="1" />
            </svg>
            <span className="text-on-surface flex-1">{s.label}</span>
            <span className="num text-on-surface-variant">{fmt(s.amount)}</span>
            <span className="num text-on-surface w-14 text-right">{s.pct.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
