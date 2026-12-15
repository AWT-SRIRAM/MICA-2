import React from 'react';

interface CreatorCrestProps {
  variant?: 'sidebar' | 'footer' | 'about';
}

export const CreatorCrest: React.FC<CreatorCrestProps> = ({ variant = 'footer' }) => {
  const paddingClass =
    variant === 'sidebar'
      ? 'px-3 pt-3 pb-1'
      : variant === 'about'
      ? 'pt-4 pb-2'
      : 'py-6 px-4';

  const trackingClass =
    variant === 'sidebar'
      ? 'text-[9.5px] tracking-[0.15em]'
      : 'text-[10px] tracking-[0.26em]';

  return (
    <div className={`w-full flex flex-col items-center gap-2 select-none ${paddingClass}`}>
      <div className="h-px w-full bg-gradient-to-r from-transparent via-rose-500/45 to-transparent" />
      <div
        className={`flex items-center justify-center gap-1.5 font-semibold uppercase text-[var(--mica-text-muted)] whitespace-nowrap ${trackingClass}`}
      >
        <span className="w-1 h-1 rotate-45 bg-rose-500/80 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">
          CREATED BY{' '}
          <span className="text-rose-400 [data-theme='light']_&:text-rose-600 [data-theme='white-liquid-glass']_&:text-rose-600 font-bold">
            SRIRAM S
          </span>
        </span>
        <span className="w-1 h-1 rotate-45 bg-rose-500/80 shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
};
