import React, { useEffect, useState } from 'react';

interface EmployeeAvatarProps {
  photoDataUrl?: string | null;
  nom?: string;
  prenoms?: string;
  nomComplet?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg' | 'xl', string> = {
  sm: 'w-9 h-9 text-xs rounded-full',
  md: 'w-11 h-11 text-sm rounded-full',
  lg: 'w-14 h-14 text-base rounded-xl',
  xl: 'w-20 h-20 text-xl rounded-2xl',
};

function computeInitials(prenoms?: string, nom?: string, nomComplet?: string): string {
  const full = nomComplet?.trim() || `${prenoms || ''} ${nom || ''}`.trim();
  if (!full) return 'SA';
  const parts = full.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export function EmployeeAvatar({
  photoDataUrl,
  nom,
  prenoms,
  nomComplet,
  size = 'md',
  className = '',
}: EmployeeAvatarProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [photoDataUrl]);

  const displayName = (nomComplet || `${prenoms || ''} ${nom || ''}`).trim() || 'Salarié';
  const sizeCls = SIZE_CLASSES[size];

  const validSrc =
    !hasError &&
    typeof photoDataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(photoDataUrl)
      ? photoDataUrl
      : null;

  if (validSrc) {
    return (
      <div
        className={`${sizeCls} overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 ${className}`}
      >
        <img
          src={validSrc}
          alt={`Photo de ${displayName}`}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const initials = computeInitials(prenoms, nom, nomComplet);
  return (
    <div
      className={`${sizeCls} shrink-0 flex items-center justify-center font-semibold select-none bg-[#e6590b]/10 text-[#c94705] dark:bg-[#e6590b]/20 dark:text-orange-200 border border-[#e6590b]/20 dark:border-orange-400/25 ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}
