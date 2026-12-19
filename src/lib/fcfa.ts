import { formatFCFA } from '../types';

export const MONTANT_MIN_1_ERROR = 'Le montant doit être un entier supérieur ou égal à 1 FCFA';
export const MONTANT_MIN_0_ERROR = 'Le montant doit être un entier positif ou nul en FCFA';

export interface MontantValidationResult {
  valid: boolean;
  value: number;
  error?: string;
}

export function stripMontantFormatting(raw: string): string {
  return raw
    .trim()
    .replace(/(?:fcfa|xaf)\s*$/i, '')
    .replace(/[\s\u00A0\u202F]+/g, '');
}

/**
 * Arrondit un montant FCFA à l'entier le plus proche (le FCFA n'a pas de décimales).
 */
export function roundFCFA(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num);
}

/**
 * Formate une chaîne composée uniquement de chiffres avec des espaces comme séparateurs de milliers.
 * Ex. "50000" -> "50 000", "118000" -> "118 000", "0" -> "0".
 */
export function formatDigitsWithSpaces(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (!clean) return '';
  // Supprime les zéros de tête superflus sauf si la chaîne vaut "0"
  const normalized = clean.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Valide strictement un montant en FCFA :
 * - entiers uniquement (aucune décimale autorisée)
 * - accepte 10000, 10 000, 5000, 100000, etc.
 * - refuse 0 (sauf allowZero), les négatifs et les décimales
 */
export function validateMontantFCFA(
  raw: string | number | undefined | null,
  options?: { allowZero?: boolean }
): MontantValidationResult {
  const allowZero = Boolean(options?.allowZero);
  const errMsg = allowZero ? MONTANT_MIN_0_ERROR : MONTANT_MIN_1_ERROR;

  if (raw === undefined || raw === null) {
    return allowZero
      ? { valid: true, value: 0 }
      : { valid: false, value: 0, error: errMsg };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { valid: false, value: 0, error: errMsg };
    }
    if (allowZero ? raw < 0 : raw < 1) {
      return { valid: false, value: 0, error: errMsg };
    }
    return { valid: true, value: raw };
  }

  const trimmed = stripMontantFormatting(raw);
  if (!trimmed) {
    return allowZero
      ? { valid: true, value: 0 }
      : { valid: false, value: 0, error: errMsg };
  }

  // Entiers stricts uniquement (refuse "-", ".", ",", "e", etc.)
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, value: 0, error: errMsg };
  }

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || (allowZero ? num < 0 : num < 1)) {
    return { valid: false, value: 0, error: errMsg };
  }

  return { valid: true, value: num };
}

export function formatMontantInputPreviewFCFA(
  raw: string | number | undefined | null
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return null;
    return formatFCFA(raw);
  }
  const trimmed = stripMontantFormatting(raw);
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num)) return null;
  return formatFCFA(num);
}
