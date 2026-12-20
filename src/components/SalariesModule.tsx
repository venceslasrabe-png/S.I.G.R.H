import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit2,
  Eye,
  FileText,
  ImagePlus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, STATUT_SALARIE_COLOR } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { resizeAvatarFileToDataUrl } from '../lib/imageUtils';
import { listDepartements } from '../services/departementService';
import { generateAttestationTravailPdf, generateSalariesListPdf } from '../services/pdfService';
import { deleteSalarie, listSalaries, SalarieFormPayload, saveSalarie } from '../services/salarieService';
import { EmployeeAvatar } from './EmployeeAvatar';
import { MontantFcfaInput } from './MontantFcfaInput';
import {
  Departement,
  formatDateFR,
  formatFCFA,
  ModePaiement,
  ROLE_PERMISSIONS,
  SalarieComplet,
  SituationMatrimoniale,
  StatutSalarie,
  TypeContrat,
} from '../types';

const CONTRATS: TypeContrat[] = ['CDI', 'CDD', 'Stage', 'Prestation', 'Journalier'];
const STATUTS: StatutSalarie[] = ['Actif', 'En congé', 'Suspendu', 'Sorti'];
const SITUATIONS: SituationMatrimoniale[] = ['Célibataire', 'Marié(e)', 'Divorcé(e)', 'Veuf(ve)'];
const MODES_PAIEMENT: ModePaiement[] = ['Virement', 'Mobile Money', 'Espèces', 'Chèque'];

function createEmptyForm(nextMatricule: string, defaultDepartement = ''): SalarieFormPayload {
  return {
    matricule: nextMatricule,
    nom: '',
    prenoms: '',
    sexe: 'M',
    dateNaissance: '',
    lieuNaissance: '',
    nationalite: '',
    situationMatrimoniale: 'Célibataire',
    nombreEnfants: 0,
    nombreParts: 1,
    poste: '',
    departement: defaultDepartement,
    typeContrat: 'CDI',
    dateEmbauche: new Date().toISOString().slice(0, 10),
    dateFinContrat: '',
    statut: 'Actif',
    telephone: '',
    email: '',
    adresse: '',
    numeroCnss: '',
    personneContactUrgence: '',
    photoDataUrl: '',
    salaireBase: 0,
    indemniteLogement: 0,
    indemniteTransport: 0,
    primeFonction: 0,
    modePaiement: 'Virement',
    banque: '',
    rib: '',
    numeroMobileMoney: '',
  };
}

interface SalariesModuleProps {
  onOpenDepartementsSettings?: () => void;
}

export function SalariesModule({ onOpenDepartementsSettings }: SalariesModuleProps) {
  const { session } = useAuth();
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [registeredDepartements, setRegisteredDepartements] = useState<Departement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statutFilter, setStatutFilter] = useState('ALL');
  const [contratFilter, setContratFilter] = useState('ALL');

  // Fiche consultation
  const [selected, setSelected] = useState<SalarieComplet | null>(null);

  // Formulaire création / modification (Admin & RH uniquement)
  const [formOpen, setFormOpen] = useState(false);
  const [formTab, setFormTab] = useState<'admin' | 'remuneration'>('admin');
  const [form, setForm] = useState<SalarieFormPayload>(() => createEmptyForm('MAT-001'));
  const [remStr, setRemStr] = useState({
    salaireBase: '',
    indemniteLogement: '0',
    indemniteTransport: '0',
    primeFonction: '0',
  });
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Confirmation suppression
  const [confirmDelete, setConfirmDelete] = useState<SalarieComplet | null>(null);
  const [deleting, setDeleting] = useState(false);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].salaries : 'none';
  const canWrite = access === 'write';
  const canViewSalaries = access === 'write' || access === 'read';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [data, depts] = await Promise.all([
        listSalaries(session.entreprise.id, canViewSalaries),
        listDepartements(session.entreprise.id),
      ]);
      setSalaries(data);
      setRegisteredDepartements(depts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les salariés.');
    } finally {
      setLoading(false);
    }
  }, [session, access, canViewSalaries]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    registeredDepartements.forEach((d) => {
      if (d.nom) set.add(d.nom);
    });
    salaries.forEach((s) => {
      if (s.departement) set.add(s.departement);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [registeredDepartements, salaries]);

  const filtered = useMemo(() => {
    return salaries.filter((s) => {
      if (deptFilter !== 'ALL' && s.departement !== deptFilter) return false;
      if (statutFilter !== 'ALL' && s.statut !== statutFilter) return false;
      if (contratFilter !== 'ALL' && s.typeContrat !== contratFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        s.matricule.toLowerCase().includes(q) ||
        s.nom.toLowerCase().includes(q) ||
        s.prenoms.toLowerCase().includes(q) ||
        s.poste.toLowerCase().includes(q) ||
        s.departement.toLowerCase().includes(q)
      );
    });
  }, [salaries, deptFilter, statutFilter, contratFilter, search]);

  const stats = useMemo(() => {
    const actifs = salaries.filter((s) => s.statut === 'Actif').length;
    const totalBrut = canViewSalaries
      ? salaries
          .filter((s) => s.statut !== 'Sorti')
          .reduce((sum, s) => {
            const r = s.remuneration;
            if (!r) return sum;
            return sum + r.salaireBase + r.indemniteLogement + r.indemniteTransport + r.primeFonction;
          }, 0)
      : 0;
    return { total: salaries.length, actifs, totalBrut };
  }, [salaries, canViewSalaries]);

  const expiringContracts = useMemo(() => {
    const todayMs = new Date().setHours(0, 0, 0, 0);
    return salaries
      .filter((s) => s.statut !== 'Sorti' && Boolean(s.dateFinContrat))
      .map((s) => {
        const endMs = new Date(`${s.dateFinContrat}T00:00:00`).getTime();
        const daysLeft = Number.isNaN(endMs) ? 999 : Math.ceil((endMs - todayMs) / 86_400_000);
        return { salarie: s, daysLeft };
      })
      .filter((x) => x.daysLeft <= 30)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [salaries]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
        Vous n’avez pas accès au module Salariés.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    const nextNum = String(salaries.length + 1).padStart(3, '0');
    const empty = createEmptyForm(`MAT-${nextNum}`, registeredDepartements[0]?.nom || '');
    setForm(empty);
    setRemStr({
      salaireBase: '',
      indemniteLogement: '0',
      indemniteTransport: '0',
      primeFonction: '0',
    });
    setFormTab('admin');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (sal: SalarieComplet) => {
    if (!canWrite) return;
    const base = sal.remuneration?.salaireBase ?? 0;
    const log = sal.remuneration?.indemniteLogement ?? 0;
    const tr = sal.remuneration?.indemniteTransport ?? 0;
    const pr = sal.remuneration?.primeFonction ?? 0;
    setForm({
      id: sal.id,
      matricule: sal.matricule,
      nom: sal.nom,
      prenoms: sal.prenoms,
      sexe: sal.sexe,
      dateNaissance: sal.dateNaissance || '',
      lieuNaissance: sal.lieuNaissance || '',
      nationalite: sal.nationalite || '',
      situationMatrimoniale: sal.situationMatrimoniale || 'Célibataire',
      nombreEnfants: sal.nombreEnfants || 0,
      nombreParts: sal.nombreParts ?? 1,
      poste: sal.poste,
      departement: sal.departement,
      typeContrat: sal.typeContrat,
      dateEmbauche: sal.dateEmbauche,
      dateFinContrat: sal.dateFinContrat || '',
      statut: sal.statut,
      telephone: sal.telephone || '',
      email: sal.email || '',
      adresse: sal.adresse || '',
      numeroCnss: sal.numeroCnss || '',
      personneContactUrgence: sal.personneContactUrgence || '',
      photoDataUrl: sal.photoDataUrl || '',
      salaireBase: base,
      indemniteLogement: log,
      indemniteTransport: tr,
      primeFonction: pr,
      modePaiement: sal.remuneration?.modePaiement ?? 'Virement',
      banque: sal.remuneration?.banque ?? '',
      rib: sal.remuneration?.rib ?? '',
      numeroMobileMoney: sal.remuneration?.numeroMobileMoney ?? '',
    });
    setRemStr({
      salaireBase: String(base),
      indemniteLogement: String(log),
      indemniteTransport: String(tr),
      primeFonction: String(pr),
    });
    setFormTab('admin');
    setFormError(null);
    setFormOpen(true);
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setPhotoProcessing(true);
    try {
      const resized = await resizeAvatarFileToDataUrl(file);
      setForm((f) => ({ ...f, photoDataUrl: resized }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Impossible de traiter la photo.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFormError(null);

    if (form.matricule.trim().length < 2) {
      setFormError('Le matricule doit comporter au moins 2 caractères.');
      return;
    }
    if (!form.nom.trim() || !form.prenoms.trim()) {
      setFormError('Le nom et les prénoms sont obligatoires.');
      return;
    }
    if (form.poste.trim().length < 2 || form.departement.trim().length < 2) {
      setFormError('Le poste et le département sont obligatoires.');
      return;
    }
    if (!form.dateEmbauche) {
      setFormError('La date d’embauche est obligatoire.');
      return;
    }

    const baseCheck = validateMontantFCFA(remStr.salaireBase, {
      allowZero: form.typeContrat === 'Stage',
    });
    if (!baseCheck.valid) {
      setFormError(`Salaire de base : ${baseCheck.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA'}`);
      return;
    }
    const logCheck = validateMontantFCFA(remStr.indemniteLogement, { allowZero: true });
    const trCheck = validateMontantFCFA(remStr.indemniteTransport, { allowZero: true });
    const prCheck = validateMontantFCFA(remStr.primeFonction, { allowZero: true });
    const invalidRem = [logCheck, trCheck, prCheck].find((r) => !r.valid);
    if (invalidRem) {
      setFormTab('remuneration');
      setFormError(invalidRem.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA');
      return;
    }

    setSaving(true);
    try {
      await saveSalarie({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        form: {
          ...form,
          salaireBase: baseCheck.value,
          indemniteLogement: logCheck.value,
          indemniteTransport: trCheck.value,
          primeFonction: prCheck.value,
        },
      });
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canWrite || !confirmDelete) return;
    setDeleting(true);
    try {
      await deleteSalarie({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        salarie: confirmDelete,
      });
      setConfirmDelete(null);
      if (selected?.id === confirmDelete.id) setSelected(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer le salarié.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Matricule',
      'Nom',
      'Prénoms',
      'Poste',
      'Département',
      'Contrat',
      'Embauche',
      'Statut',
      'Téléphone',
      ...(canViewSalaries ? ['Salaire de base (FCFA)', 'Brut mensuel fixe (FCFA)', 'Mode de paiement'] : []),
    ];
    const rows = filtered.map((s) => {
      const rem = s.remuneration;
      const brut = rem
        ? rem.salaireBase + rem.indemniteLogement + rem.indemniteTransport + rem.primeFonction
        : 0;
      const base = [
        s.matricule,
        s.nom,
        s.prenoms,
        s.poste,
        s.departement,
        s.typeContrat,
        formatDateFR(s.dateEmbauche),
        s.statut,
        s.telephone || '',
      ];
      if (canViewSalaries) {
        base.push(String(rem?.salaireBase ?? 0), String(brut), rem?.modePaiement || '');
      }
      return base.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';');
    });

    const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `salaries_${session.entreprise.nom.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalBrutForm =
    (Number(form.salaireBase) || 0) +
    (Number(form.indemniteLogement) || 0) +
    (Number(form.indemniteTransport) || 0) +
    (Number(form.primeFonction) || 0);

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Répertoire des salariés
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {canWrite
              ? 'Gérez les dossiers administratifs, contrats et rémunérations du personnel.'
              : canViewSalaries
                ? 'Consultation en lecture seule des dossiers salariés et rémunérations.'
                : 'Consultation de l’effectif et des affectations (données salariales masquées).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => generateSalariesListPdf(session.entreprise, filtered, canViewSalaries)}
            disabled={filtered.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Exporter CSV</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau salarié</span>
            </button>
          )}
        </div>
      </div>

      {expiringContracts.length > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <span>
              {expiringContracts.length} contrat(s) CDD / Stage à échéance proche (≤ 30 jours) ou dépassée
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {expiringContracts.slice(0, 6).map(({ salarie: s, daysLeft }) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelected(s)}
                className="text-left p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400 transition-colors text-xs"
              >
                <div className="font-semibold text-slate-900 dark:text-white truncate">
                  {s.prenoms} {s.nom}
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5 flex items-center justify-between gap-2">
                  <span>{s.typeContrat} · fin {formatDateFR(s.dateFinContrat)}</span>
                  <span
                    className={`font-semibold shrink-0 ${
                      daysLeft < 0 ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {daysLeft < 0 ? 'Expiré' : daysLeft === 0 ? 'Aujourd’hui' : `J-${daysLeft}`}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Indicateurs synthétiques */}
      <div className={`grid grid-cols-1 ${canViewSalaries ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Effectif total</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{stats.total}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Salariés actifs</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-emerald-700 dark:text-emerald-400">
            {stats.actifs}
          </p>
        </div>
        {canViewSalaries && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Masse brute mensuelle fixe
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1f4e93] dark:text-blue-300">
              {formatFCFA(stats.totalBrut)}
            </p>
          </div>
        )}
      </div>

      {/* Barre de recherche et filtres */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Matricule, nom, poste..."
            className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tous les départements</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={contratFilter}
          onChange={(e) => setContratFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tous les contrats</option>
          {CONTRATS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={statutFilter}
          onChange={(e) => setStatutFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tous les statuts</option>
          {STATUTS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {/* Liste / Tableau */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Chargement des dossiers salariés...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Aucun salarié ne correspond aux critères actuels.
            </p>
            {canWrite && salaries.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
              >
                <Plus className="w-4 h-4" />
                <span>Enregistrer le premier salarié</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Cartes mobiles */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((sal) => {
                const rem = sal.remuneration;
                const brut = rem
                  ? rem.salaireBase + rem.indemniteLogement + rem.indemniteTransport + rem.primeFonction
                  : 0;
                return (
                  <div key={sal.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <EmployeeAvatar
                          photoDataUrl={sal.photoDataUrl}
                          nom={sal.nom}
                          prenoms={sal.prenoms}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono text-slate-500">{sal.matricule}</p>
                          <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                            {sal.prenoms} {sal.nom}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {sal.poste} · {sal.departement}
                          </p>
                        </div>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${STATUT_SALARIE_COLOR[sal.statut]}`}>
                        {sal.statut}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        {sal.typeContrat} · {formatDateFR(sal.dateEmbauche)}
                      </span>
                      {canViewSalaries && (
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {formatFCFA(brut)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelected(sal)}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Fiche</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => generateAttestationTravailPdf(session.entreprise, sal)}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 text-[#1f4e93] dark:text-blue-300"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Attestation</span>
                      </button>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(sal)}
                            aria-label={`Modifier ${sal.prenoms} ${sal.nom}`}
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(sal)}
                            aria-label={`Supprimer ${sal.prenoms} ${sal.nom}`}
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tableau desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Matricule</th>
                    <th className="py-3 px-4">Salarié</th>
                    <th className="py-3 px-4">Poste &amp; Département</th>
                    <th className="py-3 px-4">Contrat · Embauche</th>
                    <th className="py-3 px-4">Statut</th>
                    {canViewSalaries && <th className="py-3 px-4 text-right">Brut mensuel</th>}
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filtered.map((sal) => {
                    const rem = sal.remuneration;
                    const brut = rem
                      ? rem.salaireBase + rem.indemniteLogement + rem.indemniteTransport + rem.primeFonction
                      : 0;
                    return (
                      <tr key={sal.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {sal.matricule}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <EmployeeAvatar
                              photoDataUrl={sal.photoDataUrl}
                              nom={sal.nom}
                              prenoms={sal.prenoms}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {sal.prenoms} {sal.nom}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {sal.telephone || sal.email || '—'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900 dark:text-slate-100">{sal.poste}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{sal.departement}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          <span>{sal.typeContrat}</span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="font-mono tabular-nums">{formatDateFR(sal.dateEmbauche)}</span>
                          {sal.dateFinContrat && (
                            <div className="text-[11px] text-slate-400 font-mono">
                              Fin : {formatDateFR(sal.dateFinContrat)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`text-xs font-semibold ${STATUT_SALARIE_COLOR[sal.statut]}`}>
                            {sal.statut}
                          </span>
                        </td>
                        {canViewSalaries && (
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                            {formatFCFA(brut)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelected(sal)}
                              aria-label={`Consulter ${sal.prenoms} ${sal.nom}`}
                              className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1 text-xs font-medium"
                            >
                              <Eye className="w-4 h-4" />
                              <span>Fiche</span>
                            </button>
                            {canWrite && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(sal)}
                                  aria-label={`Modifier ${sal.prenoms} ${sal.nom}`}
                                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(sal)}
                                  aria-label={`Supprimer ${sal.prenoms} ${sal.nom}`}
                                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modale Consultation Fiche Salarié */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-4 min-w-0">
                <EmployeeAvatar
                  photoDataUrl={selected.photoDataUrl}
                  nom={selected.nom}
                  prenoms={selected.prenoms}
                  size="xl"
                />
                <div className="min-w-0">
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {selected.matricule} ·{' '}
                    <span className={`font-sans font-semibold ${STATUT_SALARIE_COLOR[selected.statut]}`}>
                      {selected.statut}
                    </span>
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                    {selected.prenoms} {selected.nom}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
                    {selected.poste} · {selected.departement}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Type de contrat</p>
                <p className="font-medium mt-0.5">{selected.typeContrat}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Date d’embauche</p>
                <p className="font-medium font-mono tabular-nums mt-0.5">{formatDateFR(selected.dateEmbauche)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Téléphone</p>
                <p className="font-medium mt-0.5">{selected.telephone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">E-mail</p>
                <p className="font-medium mt-0.5">{selected.email || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">N° CNSS</p>
                <p className="font-medium font-mono mt-0.5">{selected.numeroCnss || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Situation matrimoniale</p>
                <p className="font-medium mt-0.5">
                  {selected.situationMatrimoniale || '—'} · {selected.nombreEnfants ?? 0} enfant(s) · {selected.nombreParts ?? 1} part(s) fiscale(s)
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">Adresse &amp; Contact d’urgence</p>
                <p className="font-medium mt-0.5">
                  {selected.adresse || '—'} {selected.personneContactUrgence ? `· Urgence : ${selected.personneContactUrgence}` : ''}
                </p>
              </div>
            </div>

            {canViewSalaries && selected.remuneration && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Rémunération &amp; règlement
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Salaire de base</p>
                    <p className="font-mono font-medium tabular-nums mt-0.5">
                      {formatFCFA(selected.remuneration.salaireBase)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Logement</p>
                    <p className="font-mono font-medium tabular-nums mt-0.5">
                      {formatFCFA(selected.remuneration.indemniteLogement)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Transport</p>
                    <p className="font-mono font-medium tabular-nums mt-0.5">
                      {formatFCFA(selected.remuneration.indemniteTransport)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Prime fonction</p>
                    <p className="font-mono font-medium tabular-nums mt-0.5">
                      {formatFCFA(selected.remuneration.primeFonction)}
                    </p>
                  </div>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Mode : {selected.remuneration.modePaiement}
                  {selected.remuneration.banque ? ` · ${selected.remuneration.banque}` : ''}
                  {selected.remuneration.rib ? ` · RIB : ${selected.remuneration.rib}` : ''}
                  {selected.remuneration.numeroMobileMoney ? ` · Mobile Money : ${selected.remuneration.numeroMobileMoney}` : ''}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => generateAttestationTravailPdf(session.entreprise, selected)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-2 text-[#1f4e93] dark:text-blue-300"
              >
                <FileText className="w-4 h-4" />
                <span>Attestation de travail PDF</span>
              </button>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selected;
                    setSelected(null);
                    openEdit(target);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  Modifier la fiche
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale Création / Édition Salarié (Admin & RH uniquement) */}
      {formOpen && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {form.id ? 'Modifier le dossier salarié' : 'Nouveau salarié'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setFormTab('admin')}
                className={`min-h-[40px] px-3 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  formTab === 'admin'
                    ? BRAND_COLORS.activeTabBorder
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                1. Identité &amp; Contrat
              </button>
              <button
                type="button"
                onClick={() => setFormTab('remuneration')}
                className={`min-h-[40px] px-3 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  formTab === 'remuneration'
                    ? BRAND_COLORS.activeTabBorder
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                2. Rémunération (FCFA)
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {formError}
                </div>
              )}

              {formTab === 'admin' ? (
                <div className="space-y-4">
                  {/* Bloc Photo de profil */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <EmployeeAvatar
                      photoDataUrl={form.photoDataUrl}
                      nom={form.nom}
                      prenoms={form.prenoms}
                      size="xl"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        Photo de profil du salarié
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Affichée sur la fiche RH, dans l’annuaire et à la guérite (PNG, JPG ou WebP, recadrage carré automatique).
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <label className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer">
                          <ImagePlus className="w-4 h-4 text-[#275195] dark:text-blue-400" />
                          <span>
                            {photoProcessing
                              ? 'Traitement...'
                              : form.photoDataUrl
                                ? 'Changer la photo'
                                : 'Importer une photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) => void handlePhotoChange(e)}
                            disabled={photoProcessing}
                            className="sr-only"
                          />
                        </label>
                        {form.photoDataUrl && (
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, photoDataUrl: '' }))}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Retirer</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Matricule *</label>
                    <input
                      type="text"
                      required
                      value={form.matricule}
                      onChange={(e) => setForm((f) => ({ ...f, matricule: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Statut *</label>
                    <select
                      value={form.statut}
                      onChange={(e) => setForm((f) => ({ ...f, statut: e.target.value as StatutSalarie }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {STATUTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Nom *</label>
                    <input
                      type="text"
                      required
                      value={form.nom}
                      onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Prénoms *</label>
                    <input
                      type="text"
                      required
                      value={form.prenoms}
                      onChange={(e) => setForm((f) => ({ ...f, prenoms: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Sexe *</label>
                    <select
                      value={form.sexe}
                      onChange={(e) => setForm((f) => ({ ...f, sexe: e.target.value as 'M' | 'F' }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="M">Masculin</option>
                      <option value="F">Féminin</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Date de naissance</label>
                    <input
                      type="date"
                      value={form.dateNaissance}
                      onChange={(e) => setForm((f) => ({ ...f, dateNaissance: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Poste occupé *</label>
                    <input
                      type="text"
                      required
                      value={form.poste}
                      onChange={(e) => setForm((f) => ({ ...f, poste: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-medium">Département / Service *</label>
                      {role === 'admin' && onOpenDepartementsSettings && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormOpen(false);
                            onOpenDepartementsSettings();
                          }}
                          className="text-[11px] font-medium text-[#275195] dark:text-blue-400 hover:underline"
                        >
                          Gérer les départements
                        </button>
                      )}
                    </div>
                    <select
                      required
                      value={form.departement}
                      onChange={(e) => setForm((f) => ({ ...f, departement: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {registeredDepartements.length === 0 ? (
                        <option value="">Aucun département enregistré</option>
                      ) : (
                        <option value="">Sélectionner un département...</option>
                      )}
                      {registeredDepartements.map((d) => (
                        <option key={d.id} value={d.nom}>
                          {d.code ? `${d.nom} (${d.code})` : d.nom}
                        </option>
                      ))}
                      {form.departement &&
                        !registeredDepartements.some((d) => d.nom === form.departement) && (
                          <option value={form.departement}>
                            {form.departement} (non répertorié)
                          </option>
                        )}
                    </select>
                    {registeredDepartements.length === 0 && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        {role === 'admin'
                          ? 'Veuillez d’abord enregistrer les départements dans Paramètres → Départements.'
                          : 'Aucun département disponible : demandez à l’administrateur de les enregistrer dans Paramètres.'}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Type de contrat *</label>
                    <select
                      value={form.typeContrat}
                      onChange={(e) => setForm((f) => ({ ...f, typeContrat: e.target.value as TypeContrat }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {CONTRATS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Date d’embauche *</label>
                    <input
                      type="date"
                      required
                      value={form.dateEmbauche}
                      onChange={(e) => setForm((f) => ({ ...f, dateEmbauche: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Date de fin (si CDD / Stage)</label>
                    <input
                      type="date"
                      value={form.dateFinContrat}
                      onChange={(e) => setForm((f) => ({ ...f, dateFinContrat: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Téléphone</label>
                    <input
                      type="tel"
                      value={form.telephone}
                      onChange={(e) => setForm((f) => ({ ...f, telephone: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">E-mail</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">
                      N° Immatriculation CNSS {form.statut !== 'Sorti' ? '*' : ''}
                    </label>
                    <input
                      type="text"
                      required={form.statut !== 'Sorti'}
                      value={form.numeroCnss}
                      onChange={(e) => setForm((f) => ({ ...f, numeroCnss: e.target.value }))}
                      placeholder="Ex. 123456-A"
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Situation matrimoniale</label>
                    <select
                      value={form.situationMatrimoniale}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          situationMatrimoniale: e.target.value as SituationMatrimoniale,
                        }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {SITUATIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Nombre d’enfants</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={form.nombreEnfants}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, nombreEnfants: Number(e.target.value) || 0 }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Nombre de parts fiscales (ITS)</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={form.nombreParts ?? 1}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          nombreParts: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="block text-xs font-medium">
                      Salaire de base mensuel (FCFA) {form.typeContrat !== 'Stage' ? '*' : ''}
                    </label>
                    <MontantFcfaInput
                      allowZero={form.typeContrat === 'Stage'}
                      required={form.typeContrat !== 'Stage'}
                      value={remStr.salaireBase}
                      placeholder={form.typeContrat === 'Stage' ? '0' : 'Ex. 150 000'}
                      onChange={(val) => {
                        setRemStr((s) => ({ ...s, salaireBase: val }));
                        const check = validateMontantFCFA(val, { allowZero: true });
                        if (check.valid) setForm((f) => ({ ...f, salaireBase: check.value }));
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="block text-xs font-medium">Adresse &amp; Personne à contacter en cas d’urgence</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Adresse domicile"
                        value={form.adresse}
                        onChange={(e) => setForm((f) => ({ ...f, adresse: e.target.value }))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Contact urgence (Nom + Tél)"
                        value={form.personneContactUrgence}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, personneContactUrgence: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">
                        Salaire de base mensuel (FCFA) {form.typeContrat !== 'Stage' ? '*' : ''}
                      </label>
                      <MontantFcfaInput
                        allowZero={form.typeContrat === 'Stage'}
                        required={form.typeContrat !== 'Stage'}
                        value={remStr.salaireBase}
                        placeholder={form.typeContrat === 'Stage' ? '0' : 'Ex. 150 000'}
                        onChange={(val) => {
                          setRemStr((s) => ({ ...s, salaireBase: val }));
                          const check = validateMontantFCFA(val, { allowZero: true });
                          if (check.valid) setForm((f) => ({ ...f, salaireBase: check.value }));
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Indemnité de logement (FCFA)</label>
                      <MontantFcfaInput
                        allowZero
                        value={remStr.indemniteLogement}
                        onChange={(val) => {
                          setRemStr((s) => ({ ...s, indemniteLogement: val }));
                          const check = validateMontantFCFA(val, { allowZero: true });
                          if (check.valid) setForm((f) => ({ ...f, indemniteLogement: check.value }));
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Indemnité de transport (FCFA)</label>
                      <MontantFcfaInput
                        allowZero
                        value={remStr.indemniteTransport}
                        onChange={(val) => {
                          setRemStr((s) => ({ ...s, indemniteTransport: val }));
                          const check = validateMontantFCFA(val, { allowZero: true });
                          if (check.valid) setForm((f) => ({ ...f, indemniteTransport: check.value }));
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Prime de fonction (FCFA)</label>
                      <MontantFcfaInput
                        allowZero
                        value={remStr.primeFonction}
                        onChange={(val) => {
                          setRemStr((s) => ({ ...s, primeFonction: val }));
                          const check = validateMontantFCFA(val, { allowZero: true });
                          if (check.valid) setForm((f) => ({ ...f, primeFonction: check.value }));
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                      Salaire brut mensuel fixe
                    </span>
                    <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatFCFA(totalBrutForm)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Mode de paiement *</label>
                      <select
                        value={form.modePaiement}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, modePaiement: e.target.value as ModePaiement }))
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        {MODES_PAIEMENT.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">N° Mobile Money (Wave / Orange / MTN / Moov)</label>
                      <input
                        type="text"
                        value={form.numeroMobileMoney}
                        onChange={(e) => setForm((f) => ({ ...f, numeroMobileMoney: e.target.value }))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Banque</label>
                      <input
                        type="text"
                        value={form.banque}
                        onChange={(e) => setForm((f) => ({ ...f, banque: e.target.value }))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">RIB / IBAN</label>
                      <input
                        type="text"
                        value={form.rib}
                        onChange={(e) => setForm((f) => ({ ...f, rib: e.target.value }))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`min-h-[44px] px-5 py-2 rounded-lg disabled:opacity-60 text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Enregistrement...' : form.id ? 'Mettre à jour' : 'Enregistrer le salarié'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation suppression */}
      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              Confirmer la suppression
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Voulez-vous vraiment supprimer définitivement le dossier de{' '}
              <strong className="text-slate-900 dark:text-white">
                {confirmDelete.prenoms} {confirmDelete.nom}
              </strong>{' '}
              ({confirmDelete.matricule}) ? Cette action sera enregistrée dans le journal d’audit.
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
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium"
              >
                {deleting ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
