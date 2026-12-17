import React, { useEffect, useState } from 'react';

interface CompanyLogoProps {
  logoDataUrl?: string | null;
  companyName?: string;
  fallbackLetter?: string;
  className?: string;
  fallbackClassName?: string;
}

export function CompanyLogo({
  logoDataUrl,
  companyName = 'Entreprise',
  fallbackLetter,
  className = 'w-9 h-9 rounded-lg',
  fallbackClassName = 'bg-white/15 border border-white/15 text-white font-bold text-base',
}: CompanyLogoProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [logoDataUrl]);

  const validSrc =
    !hasError &&
    typeof logoDataUrl === 'string' &&
    logoDataUrl.startsWith('data:image/')
      ? logoDataUrl
      : null;

  if (validSrc) {
    return (
      <div
        className={`${className} bg-white border border-slate-200/60 dark:border-slate-700/60 overflow-hidden flex items-center justify-center shrink-0 p-0.5`}
      >
        <img
          src={validSrc}
          alt={`Logo ${companyName}`}
          onError={() => setHasError(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  const initial = (fallbackLetter || companyName.trim().charAt(0) || 'S').toUpperCase();
  return (
    <div
      className={`${className} ${fallbackClassName} flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}
