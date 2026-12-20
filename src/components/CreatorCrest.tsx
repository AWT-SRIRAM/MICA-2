import React from 'react';

interface CreatorCrestProps {
  variant?: 'sidebar' | 'footer' | 'about';
}

export const CreatorCrest: React.FC<CreatorCrestProps> = ({ variant = 'footer' }) => {
  if (variant === 'sidebar') {
    return (
      <div className="w-full flex flex-col items-center gap-1.5 select-none px-2 pt-3 pb-1">
        <div
          className="h-px w-full opacity-40"
          style={{ background: 'linear-gradient(90deg, transparent, var(--mica-accent), transparent)' }}
        />
        <span className="font-display text-[11px] font-black tracking-[0.26em] uppercase text-[var(--mica-accent)] opacity-85">
          MICA
        </span>
        <div className="flex items-center justify-center gap-1 text-[8.5px] font-bold uppercase tracking-[0.14em] text-[var(--mica-text-muted)] whitespace-nowrap">
          <span aria-hidden="true">✦</span>
          <span>CREATED BY SRIRAM S</span>
          <span aria-hidden="true">✦</span>
        </div>
      </div>
    );
  }

  const paddingClass = variant === 'about' ? 'pt-2 pb-1' : 'py-8 px-4';

  return (
    <div className={`w-full flex flex-col items-center text-center select-none ${paddingClass}`}>
      <div
        className="h-px w-full max-w-[360px] mb-5 opacity-35"
        style={{ background: 'linear-gradient(90deg, transparent, var(--mica-accent), transparent)' }}
      />

      {/* Line 1: MICA (Matches Android intro heavy wide tracking + active theme accent) */}
      <div className="font-display text-[32px] sm:text-[38px] leading-none font-black uppercase tracking-[0.22em] text-[var(--mica-text)]">
        MICA
      </div>

      {/* Line 2: THE UNIVERSE OF ENTERTAINMENT */}
      <div className="mt-2.5 flex items-center justify-center gap-2.5">
        <span
          className="h-px w-6 sm:w-8 opacity-75"
          style={{ background: 'linear-gradient(90deg, transparent, var(--mica-accent))' }}
          aria-hidden="true"
        />
        <span className="text-[9.5px] sm:text-[10.5px] font-semibold uppercase tracking-[0.26em] text-[var(--mica-accent)] opacity-90">
          THE UNIVERSE OF ENTERTAINMENT
        </span>
        <span
          className="h-px w-6 sm:w-8 opacity-75"
          style={{ background: 'linear-gradient(270deg, transparent, var(--mica-accent))' }}
          aria-hidden="true"
        />
      </div>

      {/* Line 3: ✦ CREATED BY SRIRAM S ✦ glass pill */}
      <div className="mt-4 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--mica-accent-soft)] border border-[var(--mica-selected-border)] backdrop-blur-md">
        <span className="text-[10px] text-[var(--mica-accent)]" aria-hidden="true">✦</span>
        <span className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--mica-text)] whitespace-nowrap">
          CREATED BY SRIRAM S
        </span>
        <span className="text-[10px] text-[var(--mica-accent)]" aria-hidden="true">✦</span>
      </div>
    </div>
  );
};
