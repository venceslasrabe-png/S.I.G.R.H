import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit2, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, TIERS_TYPE_COLOR } from '../lib/colorCodes';
import { deleteTiers, listEcritures, listTiers, saveTiers } from '../services/financeService';
import { EcritureComptable, formatDateFR, formatFCFA, ROLE_PERMISSIONS, Tiers, TypeTiers } from '../types';

export function TiersModule() {
  const { session } = useAuth();
  const [tiers, setTiers] = useState<Tiers[]>([]);
  const [ecritures, setEcritures] = useState<EcritureComptable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<'ALL' | TypeTiers>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Tiers | null>(null);

  // Formulaire
  const [showForm, setShowForm] = useState(false);
  const [tId, setTId] = useState<string | undefined>(undefined);
  const [tType, setTType] = useState<TypeTiers>('Client');
  const [tNom, setTNom] = useState('');
  const [tContact, setTContact] = useState('');
  const [tTel, setTTel] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tAdresse, setTAdresse] = useState('');
  const [tIfu, setTIfu] = useState('');
  const [tNotes, setTNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Tiers | null>(null);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].tiers : 'none';
  const canWrite = access === 'write';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [tList, eList] = await Promise.all([
        listTiers(session.entreprise.id),
        listEcritures(session.entreprise.id),
      ]);
      setTiers(tList);
      setEcritures(eList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des tiers.');
    } finally {
      setLoading(false);
    }
  }, [session, access]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totalsByTiers = useMemo(() => {
    const map = new Map<string, { encaisse: number; paye: number; count: number }>();
    for (const e of ecritures) {
      if (!e.tiersId) continue;
      const cur = map.get(e.tiersId) || { encaisse: 0, paye: 0, count: 0 };
      if (e.type === 'Entrée') cur.encaisse += e.montant;
      else cur.paye += e.montant;
      cur.count += 1;
      map.set(e.tiersId, cur);
    }
    return map;
  }, [ecritures]);

  const filtered = useMemo(() => {
    return tiers.filter((t) => {
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        t.nom.toLowerCase().includes(q) ||
        (t.contactNom || '').toLowerCase().includes(q) ||
        (t.telephone || '').toLowerCase().includes(q) ||
        (t.ifu || '').toLowerCase().includes(q)
      );
    });
  }, [tiers, typeFilter, search]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès aux Clients et Fournisseurs.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    setTId(undefined);
    setTType('Client');
    setTNom('');
    setTContact('');
    setTTel('');
    setTEmail('');
    setTAdresse('');
    setTIfu('');
    setTNotes('');
    setShowForm(true);
  };

  const openEdit = (t: Tiers) => {
    if (!canWrite) return;
    setTId(t.id);
    setTType(t.type);
    setTNom(t.nom);
    setTContact(t.contactNom || '');
    setTTel(t.telephone || '');
    setTEmail(t.email || '');
    setTAdresse(t.adresse || '');
    setTIfu(t.ifu || '');
    setTNotes(t.notes || '');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setSaving(true);
    try {
      await saveTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        id: tId,
        type: tType,
        nom: tNom,
        contactNom: tContact,
        telephone: tTel,
        email: tEmail,
        adresse: tAdresse,
        ifu: tIfu,
        notes: tNotes,
      });
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canWrite || !confirmDelete) return;
    try {
      await deleteTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        tiers: confirmDelete,
      });
      setConfirmDelete(null);
      if (selected?.id === confirmDelete.id) setSelected(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const selectedOps = selected ? ecritures.filter((e) => e.tiersId === selected.id) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Clients &amp; Fournisseurs
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Répertoire des tiers, historique des opérations et totaux encaissés / payés en FCFA.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 self-start sm:self-auto ${BRAND_COLORS.primaryBtn}`}
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau tiers</span>
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto">
          {(['ALL', 'Client', 'Fournisseur'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                typeFilter === t
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t === 'ALL' ? 'Tous' : `${t}s`}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nom, contact, IFU..."
            className="w-full sm:w-64 min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Vue mobile */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loading ? (
            <div className="p-6 text-center text-sm text-slate-500">Chargement...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Aucun client ou fournisseur enregistré.
            </div>
          ) : (
            filtered.map((t) => {
              const tot = totalsByTiers.get(t.id) || { encaisse: 0, paye: 0, count: 0 };
              return (
                <div key={t.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{t.nom}</p>
                      <p className="text-xs text-slate-500">
                        {t.contactNom ? `${t.contactNom} · ` : ''}
                        {t.telephone || t.email || '—'}
                      </p>
                      {t.ifu && <p className="text-xs font-mono text-slate-400">IFU : {t.ifu}</p>}
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${TIERS_TYPE_COLOR[t.type]}`}>
                      {t.type}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                      <p className="text-slate-400">Total encaissé</p>
                      <p className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatFCFA(tot.encaisse)}
                      </p>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                      <p className="text-slate-400">Total payé</p>
                      <p className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                        {formatFCFA(tot.paye)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelected(t)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Historique ({tot.count})</span>
                    </button>
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          aria-label="Modifier"
                          className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(t)}
                          aria-label="Supprimer"
                          className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Vue bureau */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Tiers</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 hidden md:table-cell">Contact &amp; IFU</th>
                <th className="py-3 px-4 text-right">Total encaissé</th>
                <th className="py-3 px-4 text-right">Total payé</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Chargement...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Aucun client ou fournisseur enregistré.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const tot = totalsByTiers.get(t.id) || { encaisse: 0, paye: 0, count: 0 };
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium">{t.nom}</div>
                        <div className="text-xs text-slate-500">
                          {t.telephone || t.email || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={TIERS_TYPE_COLOR[t.type]}>
                          {t.type}
                        </span>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-600 dark:text-slate-300">
                        <div>{t.contactNom || '—'}</div>
                        {t.ifu && <div className="font-mono text-slate-400">IFU : {t.ifu}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatFCFA(tot.encaisse)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                        {formatFCFA(tot.paye)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelected(t)}
                            className="min-h-[40px] px-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-medium"
                          >
                            <Eye className="w-4 h-4" />
                            <span className="hidden sm:inline">Historique ({tot.count})</span>
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(t)}
                                className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(t)}
                                className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Historique des opérations du tiers */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <p className={`text-xs font-semibold ${TIERS_TYPE_COLOR[selected.type]}`}>{selected.type}</p>
                <h3 className="text-lg font-bold">{selected.nom}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[selected.contactNom, selected.telephone, selected.ifu ? `IFU ${selected.ifu}` : '']
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedOps.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Aucune écriture comptable liée à ce tiers.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                {selectedOps.map((op) => (
                  <div key={op.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium">{op.libelle}</p>
                      <p className="text-xs text-slate-500">
                        {formatDateFR(op.dateOperation)} · {op.numeroPiece} · {op.modePaiement}
                      </p>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        op.type === 'Entrée'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {op.type === 'Entrée' ? '+' : '-'}
                      {formatFCFA(op.montant)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {tId ? 'Modifier le tiers' : 'Nouveau client / fournisseur'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type *</label>
                  <select
                    value={tType}
                    onChange={(e) => setTType(e.target.value as TypeTiers)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Client">Client</option>
                    <option value="Fournisseur">Fournisseur</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Raison sociale / Nom *</label>
                  <input
                    type="text"
                    required
                    value={tNom}
                    onChange={(e) => setTNom(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Interlocuteur</label>
                  <input
                    type="text"
                    value={tContact}
                    onChange={(e) => setTContact(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Téléphone</label>
                  <input
                    type="tel"
                    value={tTel}
                    onChange={(e) => setTTel(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">E-mail</label>
                  <input
                    type="email"
                    value={tEmail}
                    onChange={(e) => setTEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">IFU / NINEA</label>
                  <input
                    type="text"
                    value={tIfu}
                    onChange={(e) => setTIfu(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Adresse</label>
                <input
                  type="text"
                  value={tAdresse}
                  onChange={(e) => setTAdresse(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer ce tiers ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nom} ({confirmDelete.type}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
