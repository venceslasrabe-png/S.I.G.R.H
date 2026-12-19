import React, { useEffect, useRef, useState } from 'react';
import {
  formatDigitsWithSpaces,
  formatMontantInputPreviewFCFA,
  MONTANT_MIN_0_ERROR,
  MONTANT_MIN_1_ERROR,
  stripMontantFormatting,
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

function normalizeMontantInput(raw: string): string {
  const withoutUnitAndSpaces = stripMontantFormatting(raw);
  if (!withoutUnitAndSpaces) return '';
  // Si la valeur nettoyée ne contient que des chiffres, renvoyer la chaîne entière pure (sans zéros superflus devant).
  // Sinon (décimale, signe négatif, lettres), conserver la saisie brute pour afficher l'erreur explicite.
  if (/^\d+$/.test(withoutUnitAndSpaces)) {
    return withoutUnitAndSpaces.replace(/^0+(?=\d)/, '');
  }
  return raw;
}

function toDisplayValue(raw: string): string {
  const stripped = stripMontantFormatting(raw);
  if (!stripped) return '';
  if (/^\d+$/.test(stripped)) {
    return formatDigitsWithSpaces(stripped);
  }
  return raw;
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

  const displayValue = toDisplayValue(value);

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
        value={displayValue}
        placeholder={placeholder ?? (allowZero ? '0' : 'Ex. 10 000')}
        onChange={(e) => {
          const rawInput = e.target.value;
          const selStart = e.target.selectionStart ?? rawInput.length;
          const digitsBeforeCursor = rawInput.slice(0, selStart).replace(/\D/g, '').length;

          const next = normalizeMontantInput(rawInput);
          const nextIsPureDigits = next === '' || /^\d+$/.test(next);

          const res = validateMontantFCFA(next, { allowZero });
          if ((next.trim().length > 0 && !res.valid) || (required && !next.trim())) {
            e.currentTarget.setCustomValidity(errMsg);
          } else {
            e.currentTarget.setCustomValidity('');
          }

          onChange(next);

          if (nextIsPureDigits) {
            const nextFormatted = formatDigitsWithSpaces(next);
            const rawDigits = next.length;
            const leadingZerosRemoved = Math.max(
              0,
              stripMontantFormatting(rawInput).length - rawDigits
            );
            const targetDigitIdx = Math.max(0, digitsBeforeCursor - leadingZerosRemoved);
            requestAnimationFrame(() => {
              const el = inputRef.current;
              if (!el || document.activeElement !== el) return;
              let seen = 0;
              let pos = 0;
              while (pos < nextFormatted.length && seen < targetDigitIdx) {
                if (/\d/.test(nextFormatted[pos])) seen += 1;
                pos += 1;
              }
              try {
                el.setSelectionRange(pos, pos);
              } catch {
                // ignore selection errors
              }
            });
          }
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
