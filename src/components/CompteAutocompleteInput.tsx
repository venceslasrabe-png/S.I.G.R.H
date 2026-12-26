import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { mergeWithSyscohadaCatalog } from '../lib/syscohadaCatalog';
import { normalizeCompteNumero } from '../lib/syscohadaPlanComptable';

export interface CompteOption {
  numero: string;
  intitule: string;
}

interface CompteAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  options: CompteOption[];
  placeholder?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  className?: string;
  inputClassName?: string;
  showHint?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
  digitsOnly?: boolean;
  includeSyscohadaCatalog?: boolean;
  catalogClasses?: number[];
}

function normalizeSearch(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export const CompteAutocompleteInput: React.FC<CompteAutocompleteInputProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Code (ex. 411) ou libellé...',
  allowEmpty = false,
  emptyLabel = '-- Aucun compte --',
  className = '',
  inputClassName = '',
  showHint = true,
  ariaLabel,
  disabled = false,
  digitsOnly = false,
  includeSyscohadaCatalog = true,
  catalogClasses,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const mergedOptions = useMemo(
    () =>
      includeSyscohadaCatalog
        ? mergeWithSyscohadaCatalog(options, catalogClasses)
        : options,
    [options, includeSyscohadaCatalog, catalogClasses]
  );

  const normalizedValue = useMemo(() => normalizeCompteNumero(value), [value]);

  const selectedOption = useMemo(
    () => mergedOptions.find((opt) => normalizeCompteNumero(opt.numero) === normalizedValue),
    [mergedOptions, normalizedValue]
  );

  // Sync display text when external value changes and user is not actively typing
  useEffect(() => {
    if (!isTyping) {
      setQuery(value);
    }
  }, [value, isTyping]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setIsTyping(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filteredOptions = useMemo(() => {
    const raw = (isTyping ? query : '').trim();
    if (!raw) return mergedOptions;
    const normQ = normalizeSearch(raw);
    const numQ = raw.replace(/\s+/g, '');
    return mergedOptions.filter((opt) => {
      const optNum = normalizeCompteNumero(opt.numero);
      if (/^\d+$/.test(numQ)) {
        return optNum.startsWith(numQ) || optNum.includes(numQ) || opt.numero.includes(numQ);
      }
      return (
        normalizeSearch(optNum).includes(normQ) ||
        normalizeSearch(opt.intitule).includes(normQ)
      );
    });
  }, [mergedOptions, query, isTyping]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const commitValue = (nextRaw: string) => {
    const cleaned = normalizeCompteNumero(nextRaw);
    onChange(cleaned);
    setQuery(cleaned);
    setIsTyping(false);
    setOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let next = e.target.value;
    if (digitsOnly) {
      next = next.replace(/[^0-9]/g, '');
    }
    setQuery(next);
    setIsTyping(true);
    setOpen(true);

    const trimmed = next.trim();
    if (!trimmed) {
      onChange('');
      return;
    }

    // If user types digits, update parent value immediately so direct code entry works without extra click
    if (/^[1-8][0-9]*$/.test(trimmed)) {
      onChange(trimmed);
    } else if (/^\d+$/.test(trimmed)) {
      onChange(trimmed);
    }
  };

  const handleBlur = () => {
    // Wait briefly so option mousedown fires before blur closes
    window.setTimeout(() => {
      if (containerRef.current?.contains(document.activeElement)) return;
      const trimmed = query.trim();
      if (!trimmed) {
        onChange('');
        setQuery('');
      } else if (/^[0-9]+$/.test(trimmed.replace(/\s+/g, ''))) {
        const norm = normalizeCompteNumero(trimmed);
        onChange(norm);
        setQuery(norm);
      } else {
        // Revert invalid non-numeric text to matched option or previous value
        setQuery(value);
      }
      setIsTyping(false);
      setOpen(false);
    }, 120);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, filteredOptions.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && open && filteredOptions.length > 0) {
      e.preventDefault();
      const pick = filteredOptions[Math.min(activeIndex, filteredOptions.length - 1)];
      if (pick) commitValue(pick.numero);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setIsTyping(false);
      setQuery(value);
    }
  };

  const displayIntitule = useMemo(() => {
    if (!selectedOption) return '';
    // Avoid duplicating code prefix if options already include "311 — Marchandises"
    const prefix = `${selectedOption.numero} — `;
    return selectedOption.intitule.startsWith(prefix)
      ? selectedOption.intitule.slice(prefix.length)
      : selectedOption.intitule;
  }, [selectedOption]);

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          disabled={disabled}
          value={isTyping ? query : value}
          onChange={handleInputChange}
          onFocus={() => {
            if (!disabled) {
              setQuery(value);
              setIsTyping(false);
              setOpen(true);
            }
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full pr-8 font-mono focus:outline-none focus:ring-2 focus:ring-[#e6590b] dark:focus:ring-[#ff7a33] disabled:opacity-60 ${
            inputClassName ||
            'min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100'
          }`}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Afficher la liste des comptes"
          onMouseDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            if (open) {
              setOpen(false);
              setIsTyping(false);
            } else {
              setQuery(value);
              setIsTyping(false);
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
          className="absolute right-0 top-0 bottom-0 px-2 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {showHint && !open && normalizedValue && (
        <p
          className={`mt-1 text-[10px] leading-tight truncate ${
            selectedOption
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-amber-700 dark:text-amber-400'
          }`}
          title={displayIntitule || `Compte ${normalizedValue} non trouvé dans la liste`}
        >
          {displayIntitule || `Code « ${normalizedValue} » hors liste`}
        </p>
      )}

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1 z-40 max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1"
        >
          {allowEmpty && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commitValue('');
              }}
              className="w-full px-3 py-2 text-left text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {emptyLabel}
            </button>
          )}
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
              Aucun compte correspondant.
            </div>
          ) : (
            <>
              {filteredOptions.slice(0, 150).map((opt, idx) => {
                const isSelected = normalizeCompteNumero(opt.numero) === normalizedValue;
                const isActive = idx === activeIndex;
                const prefix = `${opt.numero} — `;
                const labelText = opt.intitule.startsWith(prefix)
                  ? opt.intitule.slice(prefix.length)
                  : opt.intitule;
                return (
                  <button
                    key={`${opt.numero}_${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitValue(opt.numero);
                    }}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-baseline gap-2 transition-colors ${
                      isSelected
                        ? 'bg-orange-50 dark:bg-orange-950/50 text-[#c94705] dark:text-[#ff9254] font-semibold'
                        : isActive
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="font-mono font-semibold shrink-0">{opt.numero}</span>
                    <span className="truncate">{labelText}</span>
                  </button>
                );
              })}
              {filteredOptions.length > 150 && (
                <div className="px-3 py-1.5 text-[10px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
                  150 comptes affichés sur {filteredOptions.length} — tapez un code ou un libellé pour affiner.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
