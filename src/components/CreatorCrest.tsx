import React from 'react';

interface CreatorCrestProps {
  variant?: 'sidebar' | 'footer' | 'about';
}

export const CreatorCrest: React.FC<CreatorCrestProps> = ({ variant = 'footer' }) => {
  if (variant === 'sidebar') {
    return (
      <div className="w-full flex flex-col items-center gap-1.5 select-none px-2 pt-3 pb-1">
        <div className="h-px w-full bg-gradient-to-r from-transparent via-sky-400/45 to-transparent" />
        <span className="font-display text-[11px] font-black tracking-[0.26em] uppercase bg-gradient-to-r from-[var(--mica-text)] via-sky-400 to-indigo-400 bg-clip-text text-transparent">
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

  const paddingClass = variant === 'about' ? 'pt-4 pb-2' : 'py-8 px-4';

  return (
    <div className={`w-full flex flex-col items-center text-center select-none ${paddingClass}`}>
      <div className="h-px w-full max-w-[360px] mb-5 bg-gradient-to-r from-transparent via-sky-400/35 to-transparent" />

      {/* Line 1: MICA (Matches Android intro gradient & heavy wide tracking) */}
      <div className="font-display text-[32px] sm:text-[38px] leading-none font-black uppercase tracking-[0.22em] bg-gradient-to-r from-[var(--mica-text)] via-[#7DD3FC] to-[#A5B4FC] [data-theme='light']_&:from-[#0F172A] [data-theme='light']_&:via-[#0284C7] [data-theme='light']_&:to-[#4F46E5] [data-theme='white-liquid-glass']_&:from-[#1C1C1E] [data-theme='white-liquid-glass']_&:via-[#007AFF] [data-theme='white-liquid-glass']_&:to-[#5856D6] bg-clip-text text-transparent">
        MICA
      </div>

      {/* Line 2: THE UNIVERSE OF ENTERTAINMENT */}
      <div className="mt-2.5 flex items-center justify-center gap-2.5">
        <span className="h-px w-6 sm:w-8 bg-gradient-to-r from-transparent to-sky-400/80" aria-hidden="true" />
        <span className="text-[9.5px] sm:text-[10.5px] font-semibold uppercase tracking-[0.26em] text-sky-200/90 [data-theme='light']_&:text-sky-700 [data-theme='white-liquid-glass']_&:text-[#3C3C43]/80">
          THE UNIVERSE OF ENTERTAINMENT
        </span>
        <span className="h-px w-6 sm:w-8 bg-gradient-to-l from-transparent to-indigo-400/80" aria-hidden="true" />
      </div>

      {/* Line 3: ✦ CREATED BY SRIRAM S ✦ glass pill */}
      <div className="mt-4 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 border border-white/30 [data-theme='light']_&:bg-black/[0.04] [data-theme='light']_&:border-black/15 [data-theme='white-liquid-glass']_&:bg-white/75 [data-theme='white-liquid-glass']_&:border-[#3C3C43]/15 backdrop-blur-md">
        <span className="text-[10px] text-[var(--mica-text)]" aria-hidden="true">✦</span>
        <span className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--mica-text)] whitespace-nowrap">
          CREATED BY SRIRAM S
        </span>
        <span className="text-[10px] text-[var(--mica-text)]" aria-hidden="true">✦</span>
      </div>
    </div>
  );
};
