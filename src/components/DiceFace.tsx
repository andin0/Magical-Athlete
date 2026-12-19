import React from 'react';

interface DiceFaceProps {
  value: number; // 1..6
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'cream' | 'amber' | 'rose' | 'indigo' | 'emerald';
  rolling?: boolean;
  className?: string;
}

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const SIZE_CLASSES: Record<NonNullable<DiceFaceProps['size']>, string> = {
  xs: 'w-6 h-6 rounded-md border-[1.5px]',
  sm: 'w-9 h-9 rounded-lg border-2',
  md: 'w-12 h-12 rounded-xl border-2',
  lg: 'w-20 h-20 rounded-2xl border-[3px]',
  xl: 'w-24 h-24 rounded-3xl border-4',
};

const VARIANT_STYLES: Record<
  NonNullable<DiceFaceProps['variant']>,
  { body: string; border: string; pip: string; shadow: string }
> = {
  cream: {
    body: 'bg-gradient-to-br from-white via-amber-50 to-orange-100',
    border: 'border-slate-900',
    pip: '#111827',
    shadow: '0 6px 0 #1e293b, 0 12px 24px rgba(15, 23, 42, 0.25)',
  },
  amber: {
    body: 'bg-gradient-to-br from-yellow-200 via-amber-300 to-orange-400',
    border: 'border-slate-900',
    pip: '#111827',
    shadow: '0 6px 0 #92400e, 0 14px 28px rgba(245, 158, 11, 0.45)',
  },
  rose: {
    body: 'bg-gradient-to-br from-rose-400 via-rose-500 to-red-600',
    border: 'border-slate-900',
    pip: '#fff7ed',
    shadow: '0 6px 0 #881337, 0 14px 28px rgba(225, 29, 72, 0.38)',
  },
  indigo: {
    body: 'bg-gradient-to-br from-indigo-400 via-violet-500 to-purple-600',
    border: 'border-slate-900',
    pip: '#ffffff',
    shadow: '0 6px 0 #312e81, 0 14px 28px rgba(99, 102, 241, 0.4)',
  },
  emerald: {
    body: 'bg-gradient-to-br from-emerald-300 via-emerald-400 to-teal-500',
    border: 'border-slate-900',
    pip: '#0f172a',
    shadow: '0 6px 0 #065f46, 0 14px 28px rgba(16, 185, 129, 0.38)',
  },
};

export const DiceFace: React.FC<DiceFaceProps> = ({
  value,
  size = 'lg',
  variant = 'cream',
  rolling = false,
  className = '',
}) => {
  const clamped = Math.min(6, Math.max(1, Math.round(value)));
  const pips = PIP_LAYOUTS[clamped] ?? PIP_LAYOUTS[1];
  const st = VARIANT_STYLES[variant];
  const pipRadius = clamped === 1 ? 12.5 : size === 'xs' ? 10 : 9.2;
  const pipFill =
    variant === 'cream' && clamped === 1
      ? '#dc2626'
      : variant === 'cream' && clamped === 4
      ? '#dc2626'
      : st.pip;

  return (
    <div
      className={`relative select-none inline-flex items-center justify-center shrink-0 ${SIZE_CLASSES[size]} ${st.body} ${st.border} ${
        rolling ? 'animate-dice-shake' : ''
      } ${className}`}
      style={{ boxShadow: size === 'xs' || size === 'sm' ? '0 2px 0 rgba(15,23,42,0.55)' : st.shadow }}
    >
      {/* Top glossy bevel */}
      <div className="pointer-events-none absolute inset-x-[12%] top-[8%] h-[18%] rounded-full bg-white/45" />
      <svg viewBox="0 0 100 100" className="w-full h-full relative z-10">
        {pips.map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy + 1.5} r={pipRadius} fill="rgba(0,0,0,0.16)" />
            <circle cx={cx} cy={cy} r={pipRadius} fill={pipFill} />
          </g>
        ))}
      </svg>
    </div>
  );
};
