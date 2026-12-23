import React from 'react';

interface BaraProLogoProps {
  compact?: boolean;
  showSubtitle?: boolean;
  className?: string;
}

export const BaraProLogo: React.FC<BaraProLogoProps> = ({
  compact = false,
  showSubtitle = false,
  className = '',
}) => {
  return (
    <div className={`inline-flex flex-col items-start select-none ${className}`}>
      <img
        src="/assets/aistudio/barapro-blanc_b2797f58.png"
        alt="BaraPro"
        className={`w-auto object-contain ${
          compact ? 'h-7 max-w-[140px]' : 'h-9 sm:h-10 max-w-[200px]'
        }`}
      />
      {showSubtitle && !compact && (
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400 mt-1">
          Gestion intégrée
        </span>
      )}
    </div>
  );
};
