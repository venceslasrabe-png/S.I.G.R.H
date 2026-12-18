import React, { useEffect, useRef, useState } from 'react';
import {
  formatMontantInputPreviewFCFA,
  MONTANT_MIN_0_ERROR,
  MONTANT_MIN_1_ERROR,
  validateMontantFCFA,
} from '../lib/fcfa';

interface MontantFcfaInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  allowZero?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  showFormattedPreview?: boolean;
  hidePreviewWhenZero?: boolean;
}

function normalizePastedMontant(raw: string): string {
  const withoutUnitAndSpaces = raw
    .trim()
    .replace(/(?:fcfa|xaf)\s*$/i, '')
    .replace(/[\s\u00A0\u202F]+/g, '');
  // Si la valeur nettoyée ne contient que des chiffres, renvoyer la chaîne entière propre.
  // Sinon (décimale, signe négatif, lettres), conserver la saisie pour afficher l'erreur explicite.
  return /^\d+$/.test(withoutUnitAndSpaces) ? withoutUnitAndSpaces : raw;
}

export function MontantFcfaInput({
  value,
  onChange,
  allowZero = false,
  required = !allowZero,
  placeholder,
  className = '',
  disabled = false,
  id,
  ariaLabel,
  showFormattedPreview = true,
  hidePreviewWhenZero = false,
}: MontantFcfaInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [touched, setTouched] = useState(false);

  const errMsg = allowZero ? MONTANT_MIN_0_ERROR : MONTANT_MIN_1_ERROR;
  const trimmed = value.trim();
  const validation = validateMontantFCFA(value, { allowZero });
  const hasVisibleValue = trimmed.length > 0;
  const isInvalidNow =
    (hasVisibleValue && !validation.valid) ||
    (touched && required && !hasVisibleValue);

  // Synchronise le message de validité HTML5 natif sans jamais déclencher de stepMismatch
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if ((hasVisibleValue && !validation.valid) || (required && !hasVisibleValue)) {
      el.setCustomValidity(errMsg);
    } else {
      el.setCustomValidity('');
    }
  }, [hasVisibleValue, validation.valid, required, errMsg]);

  const preview = formatMontantInputPreviewFCFA(value);
  const shouldShowPreview =
    showFormattedPreview &&
    !isInvalidNow &&
    preview !== null &&
    (!hidePreviewWhenZero || validation.value > 0);

  return (
    <div className="w-full">
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={isInvalidNow || undefined}
        value={value}
        placeholder={placeholder ?? (allowZero ? '0' : 'Ex. 10000')}
        onChange={(e) => {
          const next = normalizePastedMontant(e.target.value);
          const res = validateMontantFCFA(next, { allowZero });
          if ((next.trim().length > 0 && !res.valid) || (required && !next.trim())) {
            e.currentTarget.setCustomValidity(errMsg);
          } else {
            e.currentTarget.setCustomValidity('');
          }
          onChange(next);
        }}
        onBlur={() => setTouched(true)}
        onInvalid={(e) => {
          e.currentTarget.setCustomValidity(errMsg);
          setTouched(true);
        }}
        className={`w-full font-mono tabular-nums placeholder:text-slate-400 ${
          isInvalidNow
            ? 'border-red-500 focus:ring-red-500 dark:border-red-500'
            : ''
        } ${className}`}
      />
      {isInvalidNow ? (
        <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400 leading-tight">
          {errMsg}
        </p>
      ) : shouldShowPreview ? (
        <p className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-tight">
          {preview}
        </p>
      ) : null}
    </div>
  );
}
