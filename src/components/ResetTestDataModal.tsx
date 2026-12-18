import React, { useState } from 'react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import {
  isProductionEnvironment,
  RESET_CONFIRM_WORD,
  resetTestDataForEntreprise,
  ResetTestDataReport,
} from '../services/resetTestDataService';
import { UtilisateurEntreprise } from '../types';

interface ResetTestDataModalProps {
  entrepriseId: string;
  entrepriseNom: string;
  actor: UtilisateurEntreprise;
  onClose: () => void;
  onResetDone: (report: ResetTestDataReport) => Promise<void> | void;
}

export function ResetTestDataModal({
  entrepriseId,
  entrepriseNom,
  actor,
  onClose,
  onResetDone,
}: ResetTestDataModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isProd = isProductionEnvironment();

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const report = await resetTestDataForEntreprise({
        entrepriseId,
        actor,
        confirmText,
      });
      await onResetDone(report);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la réinitialisation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Réinitialiser les données de test
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Dossier : <strong>{entrepriseNom}</strong> · Réservé à l’administrateur
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isProd ? (
          <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-200">
            Cette opération est strictement désactivée en environnement de production.
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div className="p-3.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-800 dark:text-red-200 space-y-2">
              <p className="font-semibold">
                Cette action est irréversible et repartira d’une trésorerie à 0 FCFA :
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Suppression des écritures de caisse et paiements</li>
                <li>Suppression des écritures comptables en partie double (y compris validées)</li>
                <li>Suppression des factures tiers, documents commerciaux, compteurs et relances</li>
                <li>Suppression des tiers et de leurs comptes auxiliaires 401/411 créés</li>
                <li>Décomptabilisation des bulletins de paie (les bulletins restent conservés)</li>
              </ul>
              <p className="pt-1 text-red-700 dark:text-red-300">
                Conservés : l’entreprise, les utilisateurs, les départements, les salariés, le plan comptable SYSCOHADA, les journaux, les exercices et le journal d’audit.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200"
              >
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Tapez <span className="font-mono font-bold text-red-600 dark:text-red-400">{RESET_CONFIRM_WORD}</span> pour confirmer :
              </label>
              <input
                type="text"
                autoFocus
                required
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={RESET_CONFIRM_WORD}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  confirmText.trim().toUpperCase() !== RESET_CONFIRM_WORD
                }
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{submitting ? 'Réinitialisation...' : 'Confirmer la réinitialisation'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
