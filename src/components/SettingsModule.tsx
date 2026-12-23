import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit2,
  FolderPlus,
  ImagePlus,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { resizeLogoFileToDataUrl } from '../lib/imageUtils';
import { isProductionEnvironment } from '../services/resetTestDataService';
import { MontantFcfaInput } from './MontantFcfaInput';
import { ResetTestDataModal } from './ResetTestDataModal';
import { updateEntrepriseProfile } from '../services/authService';
import {
  deleteDepartement,
  importDepartementsBatch,
  listDepartements,
  saveDepartement,
  STANDARD_DEPARTEMENTS_SUGGESTIONS,
} from '../services/departementService';
import { listSalaries } from '../services/salarieService';
import { CompanyLogo } from './CompanyLogo';
import {
  DEFAULT_PARAMETRES,
  Departement,
  EntrepriseParametres,
  OFFICIAL_CONGO_ITS_BAREME,
  SalarieComplet,
  TrancheIrpp,
} from '../types';

interface SettingsModuleProps {
  initialTab?: 'general' | 'departements';
}

export function SettingsModule({ initialTab = 'general' }: SettingsModuleProps) {
  const { session, refreshSession } = useAuth();
  const entreprise = session?.entreprise;
  const actor = session?.utilisateur;

  const [activeTab, setActiveTab] = useState<'general' | 'departements'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // --- Onglet 1 : Paramètres généraux & Paie ---
  const [nom, setNom] = useState(entreprise?.nom || '');
  const [secteur, setSecteur] = useState(entreprise?.secteur || '');
  const [telephone, setTelephone] = useState(entreprise?.telephone || '');
  const [email, setEmail] = useState(entreprise?.email || '');
  const [adresse, setAdresse] = useState(entreprise?.adresse || '');
  const [ifu, setIfu] = useState(entreprise?.ifu || '');
  const [rccm, setRccm] = useState(entreprise?.rccm || '');
  const [capitalSocial, setCapitalSocial] = useState(entreprise?.capitalSocial || '');
  const [banqueNom, setBanqueNom] = useState(entreprise?.banqueNom || '');
  const [ribIban, setRibIban] = useState(entreprise?.ribIban || '');
  const [conditionsPaiementDefaut, setConditionsPaiementDefaut] = useState(
    entreprise?.conditionsPaiementDefaut || '30 j'
  );
  const [logoDataUrl, setLogoDataUrl] = useState(entreprise?.logoDataUrl || '');
  const [logoProcessing, setLogoProcessing] = useState(false);

  const [parametres, setParametres] = useState<EntrepriseParametres>(
    entreprise?.parametres || DEFAULT_PARAMETRES
  );
  const [plafondCnssStr, setPlafondCnssStr] = useState(
    String((entreprise?.parametres || DEFAULT_PARAMETRES).plafondCnss)
  );
  const [irppBoundsStr, setIrppBoundsStr] = useState<{ min: string; max: string; forfait: string }[]>(() =>
    (entreprise?.parametres || DEFAULT_PARAMETRES).baremeIrpp.map((t) => ({
      min: String(t.min),
      max: String(t.max),
      forfait: t.forfait !== undefined ? String(t.forfait) : '',
    }))
  );
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --- Onglet 2 : Départements ---
  const [departements, setDepartements] = useState<Departement[]>([]);
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [loadingDepts, setLoadingDepts] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [deptMessage, setDeptMessage] = useState<string | null>(null);

  const [newDeptNom, setNewDeptNom] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptDesc, setNewDeptDesc] = useState('');
  const [savingDept, setSavingDept] = useState(false);

  const [editingDept, setEditingDept] = useState<Departement | null>(null);
  const [editNom, setEditNom] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [confirmDeleteDept, setConfirmDeleteDept] = useState<Departement | null>(null);
  const [deletingDept, setDeletingDept] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const isAdmin = Boolean(session && entreprise && actor && actor.role === 'admin');
  const isProd = isProductionEnvironment();

  const loadDepartements = useCallback(async () => {
    if (!entreprise || !isAdmin) return;
    setLoadingDepts(true);
    setDeptError(null);
    try {
      const [depts, sals] = await Promise.all([
        listDepartements(entreprise.id),
        listSalaries(entreprise.id, false),
      ]);
      setDepartements(depts);
      setSalaries(sals);
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Impossible de charger les départements.');
    } finally {
      setLoadingDepts(false);
    }
  }, [entreprise, isAdmin]);

  useEffect(() => {
    void loadDepartements();
  }, [loadDepartements]);

  const headcountByDept = useMemo(() => {
    const map = new Map<string, number>();
    salaries.forEach((s) => {
      if (s.statut !== 'Sorti' && s.departement) {
        map.set(s.departement, (map.get(s.departement) || 0) + 1);
      }
    });
    return map;
  }, [salaries]);

  const unregisteredEmployeeDepts = useMemo(() => {
    const registeredNorm = new Set(departements.map((d) => d.nom.trim().toLowerCase()));
    const missing = new Set<string>();
    salaries.forEach((s) => {
      const d = (s.departement || '').trim();
      if (d.length >= 2 && !registeredNorm.has(d.toLowerCase())) {
        missing.add(d);
      }
    });
    return Array.from(missing).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [departements, salaries]);

  if (!session || !entreprise || !actor || actor.role !== 'admin') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
        Les paramètres de l’entreprise et la gestion des départements sont réservés à l’administrateur.
      </div>
    );
  }

  const updateTranche = (idx: number, field: keyof TrancheIrpp, value: number) => {
    setParametres((prev) => ({
      ...prev,
      baremeIrpp: prev.baremeIrpp.map((t, i) => (i === idx ? { ...t, [field]: value } : t)),
    }));
  };

  const applyOfficialCongoIts = () => {
    const nextBareme = OFFICIAL_CONGO_ITS_BAREME.map((t) => ({ ...t }));
    setParametres((prev) => ({
      ...prev,
      modeCalculIts: 'annuel_par_part',
      cnssSalariePct: 4,
      cnssEmployeurPct: 16.5,
      abattementIrppPct: 20,
      baremeIrpp: nextBareme,
    }));
    setIrppBoundsStr(
      nextBareme.map((t) => ({
        min: String(t.min),
        max: String(t.max),
        forfait: t.forfait !== undefined ? String(t.forfait) : '',
      }))
    );
    setSavedOk(false);
    setError(null);
  };

  const addTranche = () => {
    if (parametres.baremeIrpp.length >= 10) return;
    const last = parametres.baremeIrpp[parametres.baremeIrpp.length - 1];
    const nextMin = (last?.max || 0) + 1;
    const nextMax = (last?.max || 0) + 500000;
    setParametres((prev) => ({
      ...prev,
      baremeIrpp: [
        ...prev.baremeIrpp,
        { min: nextMin, max: nextMax, taux: 30 },
      ],
    }));
    setIrppBoundsStr((prev) => [...prev, { min: String(nextMin), max: String(nextMax), forfait: '' }]);
  };

  const removeTranche = (idx: number) => {
    if (parametres.baremeIrpp.length <= 1) return;
    setParametres((prev) => ({
      ...prev,
      baremeIrpp: prev.baremeIrpp.filter((_, i) => i !== idx),
    }));
    setIrppBoundsStr((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSavedOk(false);
    setLogoProcessing(true);
    try {
      const resized = await resizeLogoFileToDataUrl(file);
      setLogoDataUrl(resized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de traiter le logo.');
    } finally {
      setLogoProcessing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedOk(false);

    if (nom.trim().length < 2) {
      setError('La raison sociale doit contenir au moins 2 caractères.');
      return;
    }

    const plafondCheck = validateMontantFCFA(plafondCnssStr, { allowZero: true });
    if (!plafondCheck.valid) {
      setError(`Plafond CNSS : ${plafondCheck.error}`);
      return;
    }

    const nextBareme: TrancheIrpp[] = [];
    for (let i = 0; i < parametres.baremeIrpp.length; i += 1) {
      const bStr = irppBoundsStr[i] || {
        min: String(parametres.baremeIrpp[i].min),
        max: String(parametres.baremeIrpp[i].max),
        forfait: parametres.baremeIrpp[i].forfait !== undefined ? String(parametres.baremeIrpp[i].forfait) : '',
      };
      const minCheck = validateMontantFCFA(bStr.min, { allowZero: true });
      const maxCheck = validateMontantFCFA(bStr.max, { allowZero: true });
      if (!minCheck.valid) {
        setError(`Tranche ITS ${i + 1} (Min) : ${minCheck.error}`);
        return;
      }
      if (!maxCheck.valid) {
        setError(`Tranche ITS ${i + 1} (Max) : ${maxCheck.error}`);
        return;
      }
      const nextTranche: TrancheIrpp = {
        min: minCheck.value,
        max: maxCheck.value,
        taux: parametres.baremeIrpp[i].taux,
      };
      if (bStr.forfait.trim() !== '') {
        const forfaitCheck = validateMontantFCFA(bStr.forfait, { allowZero: true });
        if (!forfaitCheck.valid) {
          setError(`Tranche ITS ${i + 1} (Forfait) : ${forfaitCheck.error}`);
          return;
        }
        nextTranche.forfait = forfaitCheck.value;
      }
      nextBareme.push(nextTranche);
    }

    const nextParametres: EntrepriseParametres = {
      ...parametres,
      modeCalculIts: parametres.modeCalculIts || 'annuel_par_part',
      plafondCnss: plafondCheck.value,
      baremeIrpp: nextBareme,
    };

    setSaving(true);
    try {
      await updateEntrepriseProfile({
        entrepriseId: entreprise.id,
        actor,
        updates: {
          nom,
          secteur,
          adresse,
          telephone,
          email,
          ifu,
          rccm,
          capitalSocial,
          banqueNom,
          ribIban,
          conditionsPaiementDefaut,
          logoDataUrl,
          parametres: nextParametres,
        },
      });
      await refreshSession();
      setSavedOk(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeptError(null);
    setDeptMessage(null);
    setSavingDept(true);
    try {
      const created = await saveDepartement({
        entrepriseId: entreprise.id,
        actor,
        nom: newDeptNom,
        code: newDeptCode,
        description: newDeptDesc,
        existingDepartements: departements,
      });
      setNewDeptNom('');
      setNewDeptCode('');
      setNewDeptDesc('');
      setDeptMessage(`Département « ${created.nom} » enregistré et tracé dans le journal d’audit.`);
      await loadDepartements();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setSavingDept(false);
    }
  };

  const openEditDept = (dept: Departement) => {
    setEditingDept(dept);
    setEditNom(dept.nom);
    setEditCode(dept.code || '');
    setEditDesc(dept.description || '');
    setDeptError(null);
  };

  const handleUpdateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDept) return;
    setDeptError(null);
    setDeptMessage(null);
    setSavingDept(true);
    try {
      const updated = await saveDepartement({
        entrepriseId: entreprise.id,
        actor,
        id: editingDept.id,
        nom: editNom,
        code: editCode,
        description: editDesc,
        previousNom: editingDept.nom,
        existingDepartements: departements,
      });
      setEditingDept(null);
      setDeptMessage(`Département « ${updated.nom} » mis à jour.`);
      await loadDepartements();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDept = async () => {
    if (!confirmDeleteDept) return;
    setDeletingDept(true);
    setDeptError(null);
    setDeptMessage(null);
    try {
      await deleteDepartement({
        entrepriseId: entreprise.id,
        actor,
        departement: confirmDeleteDept,
      });
      setDeptMessage(`Département « ${confirmDeleteDept.nom} » supprimé.`);
      setConfirmDeleteDept(null);
      await loadDepartements();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    } finally {
      setDeletingDept(false);
    }
  };

  const handleImportItems = async (
    items: Array<{ nom: string; code?: string; description?: string }>,
    successPrefix: string
  ) => {
    setDeptError(null);
    setDeptMessage(null);
    setSavingDept(true);
    try {
      const added = await importDepartementsBatch({
        entrepriseId: entreprise.id,
        actor,
        items,
        existingDepartements: departements,
      });
      setDeptMessage(`${successPrefix} : ${added} département(s) enregistré(s).`);
      await loadDepartements();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Importation impossible.');
    } finally {
      setSavingDept(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Paramètres de l’entreprise
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Configuration réservée à l’administrateur : identité, départements, horaires et paie (FCFA).
          </p>
        </div>
      </div>

      {/* Onglets */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('general')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'general'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Identité, horaires &amp; paie
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('departements')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'departements'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Départements ({departements.length})</span>
        </button>
      </div>

      {activeTab === 'general' ? (
        <form onSubmit={handleSave} className="space-y-6">
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className={`min-h-[44px] px-4 py-2 rounded-lg disabled:opacity-60 text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Enregistrement...' : 'Enregistrer les paramètres'}</span>
            </button>
          </div>

          {error && (
            <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
              {error}
            </div>
          )}

          {savedOk && (
            <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Paramètres mis à jour et tracés dans le journal d’audit.</span>
            </div>
          )}

          {/* Identité de l'entreprise & Logo */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
            <h3 className="text-base font-semibold">Identité, logo et coordonnées</h3>

            {/* Bloc Logo de l'entreprise */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <CompanyLogo
                logoDataUrl={logoDataUrl}
                companyName={nom || entreprise.nom}
                className="w-16 h-16 rounded-xl"
                fallbackClassName="bg-[#111827] text-white font-bold text-2xl"
              />
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Logo de l’entreprise
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Affiché dans l’interface et imprimé sur les bulletins de paie, reçus et rapports PDF (PNG, JPG ou WebP).
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#e8590c] dark:text-[#ff8547]" />
                    <span>{logoProcessing ? 'Traitement...' : logoDataUrl ? 'Changer le logo' : 'Importer un logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleLogoChange(e)}
                      disabled={logoProcessing}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoDataUrl('');
                        setSavedOk(false);
                      }}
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
                <label className="block text-sm font-medium">Raison sociale *</label>
                <input
                  type="text"
                  required
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Secteur d’activité</label>
                <input
                  type="text"
                  value={secteur}
                  onChange={(e) => setSecteur(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Téléphone</label>
                <input
                  type="tel"
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">E-mail de contact</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label className="block text-sm font-medium">Adresse physique</label>
                <input
                  type="text"
                  value={adresse}
                  onChange={(e) => setAdresse(e.target.value)}
                  placeholder="Quartier, Rue, Ville, Pays"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">IFU / NINEA / N° Contribuable</label>
                <input
                  type="text"
                  value={ifu}
                  onChange={(e) => setIfu(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">RCCM</label>
                <input
                  type="text"
                  value={rccm}
                  onChange={(e) => setRccm(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Capital social (mentions factures)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={capitalSocial}
                  onChange={(e) => setCapitalSocial(e.target.value)}
                  placeholder="Ex. 10 000 000 FCFA"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Conditions de paiement par défaut</label>
                <select
                  value={conditionsPaiementDefaut}
                  onChange={(e) => setConditionsPaiementDefaut(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="comptant">Comptant</option>
                  <option value="15 j">15 jours</option>
                  <option value="30 j">30 jours</option>
                  <option value="60 j">60 jours</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Banque (mentions légales factures)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={banqueNom}
                  onChange={(e) => setBanqueNom(e.target.value)}
                  placeholder="Ex. BGFI Bank Congo / LCB Bank"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Coordonnées bancaires (RIB / IBAN)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={ribIban}
                  onChange={(e) => setRibIban(e.target.value)}
                  placeholder="Ex. CG42 3000 1000 ..."
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
          </section>

          {/* Horaires Guérite & Présences */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold">Horaires de travail et guérite</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Heure d’arrivée attendue</label>
                <input
                  type="time"
                  value={parametres.heureArriveeAttendue}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, heureArriveeAttendue: e.target.value }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Tolérance retard (min)</label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={parametres.toleranceRetardMin}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, toleranceRetardMin: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Heure de fermeture du site</label>
                <input
                  type="time"
                  value={parametres.heureFermetureSite}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, heureFermetureSite: e.target.value }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
          </section>

          {/* Paramètres Paie CNSS & IRPP */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Taux sociaux et barème fiscal (Paie)</h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Valeurs indicatives par défaut — À faire valider par votre comptable selon la législation de votre pays.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">CNSS Salarié (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={50}
                  value={parametres.cnssSalariePct}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, cnssSalariePct: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">CNSS Employeur (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={60}
                  value={parametres.cnssEmployeurPct}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, cnssEmployeurPct: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Plafond CNSS (FCFA / mois)</label>
                <MontantFcfaInput
                  allowZero
                  value={plafondCnssStr}
                  onChange={(val) => {
                    setPlafondCnssStr(val);
                    const check = validateMontantFCFA(val, { allowZero: true });
                    if (check.valid) {
                      setParametres((p) => ({ ...p, plafondCnss: check.value }));
                    }
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Abattement IRPP (%)</label>
                <input
                  type="number"
                  step="1"
                  min={0}
                  max={80}
                  value={parametres.abattementIrppPct}
                  onChange={(e) =>
                    setParametres((p) => ({ ...p, abattementIrppPct: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="pt-2 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mode &amp; barème progressif ITS / IRPP (FCFA)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={parametres.modeCalculIts || 'annuel_par_part'}
                      onChange={(e) =>
                        setParametres((p) => ({
                          ...p,
                          modeCalculIts: e.target.value as 'annuel_par_part' | 'mensuel',
                        }))
                      }
                      className="min-h-[38px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="annuel_par_part">Annuel par part (ITS Congo — recommandé)</option>
                      <option value="mensuel">Mensuel direct (historique)</option>
                    </select>
                    <button
                      type="button"
                      onClick={applyOfficialCongoIts}
                      className="min-h-[38px] px-3 rounded-lg border border-[#c94705]/30 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/30 text-[#c94705] dark:text-[#ff9254] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-orange-100/70 dark:hover:bg-orange-950/50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Appliquer le barème officiel ITS Congo (annuel par part)</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addTranche}
                  className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter tranche</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Barème annuel par part Congo : 0–615 000 (forfait 1 200 FCFA), 10 % jusqu’à 1 500 000, 15 % jusqu’à 3 500 000, 20 % jusqu’à 5 000 000, 30 % au-delà. Laissez « Forfait » vide pour appliquer le taux %.
              </p>
              <div className="hidden sm:grid sm:grid-cols-5 gap-2 text-[11px] font-medium text-slate-500 px-1">
                <span>Min (FCFA)</span>
                <span>Max (FCFA)</span>
                <span>Taux (%)</span>
                <span>Forfait fixe (optionnel)</span>
                <span />
              </div>
              <div className="space-y-2">
                {parametres.baremeIrpp.map((t, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-start">
                    <MontantFcfaInput
                      allowZero
                      value={irppBoundsStr[idx]?.min ?? String(t.min)}
                      onChange={(val) => {
                        setIrppBoundsStr((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, min: val } : item))
                        );
                        const check = validateMontantFCFA(val, { allowZero: true });
                        if (check.valid) updateTranche(idx, 'min', check.value);
                      }}
                      placeholder="Min FCFA"
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <MontantFcfaInput
                      allowZero
                      value={irppBoundsStr[idx]?.max ?? String(t.max)}
                      onChange={(val) => {
                        setIrppBoundsStr((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, max: val } : item))
                        );
                        const check = validateMontantFCFA(val, { allowZero: true });
                        if (check.valid) updateTranche(idx, 'max', check.value);
                      }}
                      placeholder="Max FCFA"
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      type="number"
                      step="0.5"
                      value={t.taux}
                      onChange={(e) => updateTranche(idx, 'taux', Number(e.target.value) || 0)}
                      placeholder="Taux %"
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
                    />
                    <MontantFcfaInput
                      allowZero
                      value={irppBoundsStr[idx]?.forfait ?? (t.forfait !== undefined ? String(t.forfait) : '')}
                      onChange={(val) => {
                        setIrppBoundsStr((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, forfait: val } : item))
                        );
                      }}
                      placeholder="Ex. 1200"
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeTranche(idx)}
                      disabled={parametres.baremeIrpp.length <= 1}
                      className="min-h-[40px] px-3 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 inline-flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Retirer</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {isAdmin && (
            <section className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/50 rounded-xl p-4 sm:p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-red-700 dark:text-red-300">
                    Zone de test — Réinitialiser les données de test
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Remet la trésorerie et la comptabilité à zéro (écritures caisse, écritures partie double, factures tiers, documents commerciaux, tiers). Les utilisateurs, salariés, plan SYSCOHADA et journal d’audit sont conservés.
                    {isProd && ' (Désactivé en production.)'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isProd}
                  onClick={() => setShowResetModal(true)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-950 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold inline-flex items-center gap-2 shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Réinitialiser les données de test</span>
                </button>
              </div>
              {resetMsg && (
                <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200">
                  {resetMsg}
                </div>
              )}
            </section>
          )}
        </form>
      ) : (
        <div className="space-y-6">
          {deptError && (
            <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
              {deptError}
            </div>
          )}

          {deptMessage && (
            <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{deptMessage}</span>
            </div>
          )}

          {unregisteredEmployeeDepts.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-amber-900 dark:text-amber-200">
                <p className="font-semibold">
                  {unregisteredEmployeeDepts.length} département(s) présents sur des fiches salariés ne sont pas encore enregistrés :
                </p>
                <p className="text-xs mt-0.5 text-amber-800 dark:text-amber-300">
                  {unregisteredEmployeeDepts.join(', ')}
                </p>
              </div>
              <button
                type="button"
                disabled={savingDept}
                onClick={() =>
                  void handleImportItems(
                    unregisteredEmployeeDepts.map((n) => ({ nom: n })),
                    'Importation depuis les fiches salariés'
                  )
                }
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Enregistrer ces départements</span>
              </button>
            </div>
          )}

          {/* Formulaire d'enregistrement par l'admin */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Enregistrer un département
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Les départements créés ici alimentent les listes de choix des fiches salariés et du recrutement.
                </p>
              </div>
              {departements.length === 0 && (
                <button
                  type="button"
                  disabled={savingDept}
                  onClick={() =>
                    void handleImportItems(
                      STANDARD_DEPARTEMENTS_SUGGESTIONS,
                      'Initialisation standard'
                    )
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 self-start sm:self-auto"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#e8590c]" />
                  <span>Ajouter des départements types</span>
                </button>
              )}
            </div>

            <form onSubmit={handleCreateDept} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5 space-y-1.5">
                <label className="block text-xs font-medium">Nom du département *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newDeptNom}
                  onChange={(e) => setNewDeptNom(e.target.value)}
                  placeholder="Ex. Finance & Comptabilité"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-medium">Code</label>
                <input
                  type="text"
                  maxLength={20}
                  value={newDeptCode}
                  onChange={(e) => setNewDeptCode(e.target.value)}
                  placeholder="Ex. FIN"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
              </div>
              <div className="sm:col-span-3 space-y-1.5">
                <label className="block text-xs font-medium">Description</label>
                <input
                  type="text"
                  maxLength={250}
                  value={newDeptDesc}
                  onChange={(e) => setNewDeptDesc(e.target.value)}
                  placeholder="Mission principale..."
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingDept}
                  className={`w-full min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingDept ? 'Ajout...' : 'Ajouter'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Liste des départements enregistrés */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {loadingDepts ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chargement des départements...
              </div>
            ) : departements.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Aucun département enregistré pour le moment. Utilisez le formulaire ci-dessus pour créer vos départements.
              </div>
            ) : (
              <>
                {/* Vue cartes mobile */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {departements.map((dept) => {
                    const count = headcountByDept.get(dept.nom) || 0;
                    return (
                      <div key={dept.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                              {dept.nom}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {dept.code ? <span className="font-mono">{dept.code} · </span> : ''}
                              <span className="font-mono tabular-nums text-[#c94705] dark:text-[#ff9254] font-medium">
                                {count} actif(s)
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditDept(dept)}
                              aria-label={`Modifier ${dept.nom}`}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDept(dept)}
                              aria-label={`Supprimer ${dept.nom}`}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        {dept.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">{dept.description}</p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Vue tableau desktop */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Département</th>
                        <th className="py-3 px-4">Description</th>
                        <th className="py-3 px-4 text-right">Effectif actif</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {departements.map((dept) => {
                        const count = headcountByDept.get(dept.nom) || 0;
                        return (
                          <tr key={dept.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {dept.code || '—'}
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                              {dept.nom}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                              {dept.description || '—'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#c94705] dark:text-[#ff9254]">
                              {count}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditDept(dept)}
                                  aria-label={`Modifier ${dept.nom}`}
                                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDept(dept)}
                                  aria-label={`Supprimer ${dept.nom}`}
                                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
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
          </section>
        </div>
      )}

      {/* Modale Modification Département */}
      {editingDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Modifier le département</h3>
              <button
                type="button"
                onClick={() => setEditingDept(null)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateDept} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Nom du département *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={editNom}
                  onChange={(e) => setEditNom(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  En cas de renommage, les fiches salariés et candidatures associées sont automatiquement mises à jour.
                </p>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Code</label>
                <input
                  type="text"
                  maxLength={20}
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Description</label>
                <input
                  type="text"
                  maxLength={250}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingDept(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingDept}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingDept ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Confirmation Suppression Département */}
      {confirmDeleteDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer ce département ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Voulez-vous retirer « <strong>{confirmDeleteDept.nom}</strong> » de la liste officielle des départements ?
              {(headcountByDept.get(confirmDeleteDept.nom) || 0) > 0 && (
                <span className="block mt-2 text-amber-700 dark:text-amber-300 text-xs">
                  Attention : {headcountByDept.get(confirmDeleteDept.nom)} salarié(s) actif(s) y sont actuellement rattachés.
                </span>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDept(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingDept}
                onClick={() => void handleDeleteDept()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {deletingDept ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showResetModal && isAdmin && entreprise && actor && (
        <ResetTestDataModal
          entrepriseId={entreprise.id}
          entrepriseNom={entreprise.nom}
          actor={actor}
          onClose={() => setShowResetModal(false)}
          onResetDone={(report) => {
            setResetMsg(
              `Données de test réinitialisées (${report.ecrituresSupprimees} écriture(s) caisse, ${report.ecrituresComptaSupprimees} écriture(s) partie double, ${report.facturesTiersSupprimees} facture(s), ${report.tiersSupprimes} tiers). Trésorerie à 0 FCFA.`
            );
          }}
        />
      )}
    </div>
  );
}
