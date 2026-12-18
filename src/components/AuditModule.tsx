import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AUDIT_ACTION_COLOR, ROLE_COLOR_CLASSES } from '../lib/colorCodes';
import { listAuditEntries } from '../services/auditService';
import { exportToCsv } from '../services/pdfService';
import { AuditEntry, formatDateTimeFR, ROLE_META, ROLE_PERMISSIONS } from '../types';

export function AuditModule() {
  const { session } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');

  const canReadAudit = Boolean(session && ROLE_PERMISSIONS[session.utilisateur.role].audit === 'read');

  const loadAudit = useCallback(async () => {
    if (!session || !canReadAudit) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listAuditEntries(session.entreprise.id, 150);
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement du journal.');
    } finally {
      setLoading(false);
    }
  }, [session, canReadAudit]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  if (!session || !canReadAudit) {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
        Le journal d’audit est réservé à l’administrateur, à l’auditeur comptable et au lecteur.
      </div>
    );
  }

  const filtered = entries.filter((item) => {
    if (actionFilter !== 'ALL' && item.action !== actionFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.acteurNom.toLowerCase().includes(q) ||
      item.module.toLowerCase().includes(q) ||
      item.cibleLabel.toLowerCase().includes(q) ||
      (item.details || '').toLowerCase().includes(q)
    );
  });

  const handleExportCsv = () => {
    exportToCsv(
      `journal_audit_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date et heure', 'Auteur', 'Rôle', 'Action', 'Module', 'Élément', 'Détails', 'Avant', 'Après'],
      filtered.map((item) => [
        formatDateTimeFR(item.createdAt),
        item.acteurNom,
        ROLE_META[item.acteurRole]?.shortLabel || item.acteurRole,
        item.action,
        item.module,
        item.cibleLabel,
        item.details || '',
        item.avant || '',
        item.apres || '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Journal d’audit immuable
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Traçabilité complète (qui, quoi, quand) de toutes les créations, modifications et suppressions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Exporter CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAudit()}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par auteur, module, élément..."
            className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Toutes les actions</option>
          <option value="CREATION">Créations</option>
          <option value="MODIFICATION">Modifications</option>
          <option value="SUPPRESSION">Suppressions</option>
          <option value="ACTIVATION">Activations</option>
          <option value="DESACTIVATION">Désactivations</option>
          <option value="CORRECTION">Corrections</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Chargement du journal d’audit...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucune trace correspondant aux critères.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((item) => (
                <div key={item.id} className="p-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs text-slate-500">
                      {formatDateTimeFR(item.createdAt)}
                    </span>
                    <span className={`text-xs font-semibold shrink-0 ${AUDIT_ACTION_COLOR[item.action]}`}>
                      {item.action}
                    </span>
                  </div>
                  <p className="font-medium text-sm text-slate-900 dark:text-white">
                    {item.cibleLabel}
                  </p>
                  <p className="text-xs text-slate-500">
                    {item.module} · {item.acteurNom} (
                    <span className={ROLE_COLOR_CLASSES[item.acteurRole] || 'text-slate-500'}>
                      {ROLE_META[item.acteurRole]?.shortLabel || item.acteurRole}
                    </span>
                    )
                  </p>
                  {item.details && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.details}</p>
                  )}
                  {(item.avant || item.apres) && (
                    <div className="pt-1 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                      {item.avant && <p><span className="font-semibold">Avant :</span> {item.avant}</p>}
                      {item.apres && <p><span className="font-semibold">Après :</span> {item.apres}</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Date &amp; heure</th>
                    <th className="py-3 px-4">Auteur</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Module &amp; Élément</th>
                    <th className="py-3 px-4">Détails</th>
                    <th className="py-3 px-4">Avant / Après</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTimeFR(item.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.acteurNom}</div>
                        <div className={`text-xs font-medium ${ROLE_COLOR_CLASSES[item.acteurRole] || 'text-slate-500'}`}>
                          {ROLE_META[item.acteurRole]?.shortLabel || item.acteurRole}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-xs font-semibold ${AUDIT_ACTION_COLOR[item.action]}`}>
                          {item.action}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.cibleLabel}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{item.module}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-md">
                        {item.details || '—'}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs space-y-0.5">
                        {item.avant || item.apres ? (
                          <>
                            {item.avant && (
                              <div><span className="font-semibold text-slate-500">Avant :</span> {item.avant}</div>
                            )}
                            {item.apres && (
                              <div><span className="font-semibold text-emerald-700 dark:text-emerald-400">Après :</span> {item.apres}</div>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
