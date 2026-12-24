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
        src="/assets/aistudio/WhatsApp_Image_2026-12-23_at_13.47.36_fc033f3a.jpeg"
        alt="BaraPro"
        className={`w-auto object-contain rounded-[4px] ${
          compact ? 'h-8 max-w-[140px]' : 'h-10 sm:h-11 max-w-[205px]'
        }`}
      />
      {showSubtitle && !compact && (
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-300/85 mt-1">
          Gestion intégrée
        </span>
      )}
    </div>
  );
};
