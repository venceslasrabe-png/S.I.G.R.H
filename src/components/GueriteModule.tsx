import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Edit2,
  FileText,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  corrigerPassageGuerite,
  enregistrerEntreeGuerite,
  enregistrerSortieGuerite,
  listAnnuaireGuerite,
  subscribePassagesGuerite,
  supprimerPassageGuerite,
} from '../services/gueriteService';
import { exportToCsv, generateGueritePdf } from '../services/pdfService';
import { BRAND_COLORS, GUERITE_CATEGORIE_STYLE } from '../lib/colorCodes';
import { EmployeeAvatar } from './EmployeeAvatar';
import {
  AnnuaireGueriteItem,
  CategoriePassage,
  formatDateFR,
  formatDateTimeFR,
  formatTimeFR,
  getTodayISO,
  PassageGuerite,
  ROLE_PERMISSIONS,
} from '../types';

const CATEGORIES: CategoriePassage[] = ['Salarié', 'Visiteur', 'Prestataire/Livreur', 'Véhicule'];
const TYPES_PIECE = ['', 'CNI', 'Passeport', 'Carte Consulaire', 'Permis de conduire', 'Autre'];
const TYPES_VEHICULE = ['', 'Voiture', 'Moto', 'Camionnette / Utilitaire', 'Camion', 'Autre'];

type GueriteView = 'entree' | 'sortie' | 'journal';

function isAfterClosingTime(passage: PassageGuerite, closingTime: string): boolean {
  if (passage.statut !== 'sur_site') return false;
  const today = getTodayISO();
  if (passage.dateJour < today) return true;
  if (passage.dateJour > today) return false;
  const now = new Date();
  const [ch, cm] = closingTime.split(':').map(Number);
  const closing = new Date(now);
  closing.setHours(ch || 19, cm || 0, 0, 0);
  return now.getTime() >= closing.getTime();
}

export function GueriteModule() {
  const { session } = useAuth();
  const [passages, setPassages] = useState<PassageGuerite[]>([]);
  const [annuaire, setAnnuaire] = useState<AnnuaireGueriteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].guerite : 'none';
  const canEntryExit = access === 'entry_only' || access === 'write' || access === 'correct';
  const canCorrect = access === 'write' || access === 'correct';
  const canDelete = access === 'write';

  const [view, setView] = useState<GueriteView>(canEntryExit ? 'entree' : 'journal');

  // Formulaire Entrée
  const [categorie, setCategorie] = useState<CategoriePassage>('Visiteur');
  const [salarieSearch, setSalarieSearch] = useState('');
  const [selectedSalarie, setSelectedSalarie] = useState<AnnuaireGueriteItem | null>(null);
  const [nom, setNom] = useState('');
  const [societe, setSociete] = useState('');
  const [personneVisitee, setPersonneVisitee] = useState('');
  const [motif, setMotif] = useState('');
  const [typePiece, setTypePiece] = useState('');
  const [numeroPiece, setNumeroPiece] = useState('');
  const [numeroBadge, setNumeroBadge] = useState('');
  const [plaqueVehicule, setPlaqueVehicule] = useState('');
  const [typeVehicule, setTypeVehicule] = useState('');
  const [observations, setObservations] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Sortie & Journal filtres
  const [sortieSearch, setSortieSearch] = useState('');
  const [journalSearch, setJournalSearch] = useState('');
  const [journalDate, setJournalDate] = useState(getTodayISO());
  const [journalCategorie, setJournalCategorie] = useState('ALL');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Modale Correction (RH / Admin)
  const [editing, setEditing] = useState<PassageGuerite | null>(null);
  const [editNom, setEditNom] = useState('');
  const [editSociete, setEditSociete] = useState('');
  const [editPersonne, setEditPersonne] = useState('');
  const [editMotif, setEditMotif] = useState('');
  const [editPlaque, setEditPlaque] = useState('');
  const [editObs, setEditObs] = useState('');
  const [editStatut, setEditStatut] = useState<'sur_site' | 'sorti'>('sur_site');
  const [motifCorrection, setMotifCorrection] = useState('');

  // Confirmation suppression (Admin)
  const [confirmDelete, setConfirmDelete] = useState<PassageGuerite | null>(null);

  useEffect(() => {
    if (!session || access === 'none') return;
    setLoading(true);
    const entrepriseId = session.entreprise.id;

    listAnnuaireGuerite(entrepriseId)
      .then((items) => setAnnuaire(items.filter((i) => i.statut !== 'Sorti')))
      .catch(() => {
        // annuaire vide si aucun salarié
      });

    const unsub = subscribePassagesGuerite(entrepriseId, (items) => {
      setPassages(items);
      setLoading(false);
    });

    return () => unsub();
  }, [session, access]);

  const surSite = useMemo(
    () => passages.filter((p) => p.statut === 'sur_site'),
    [passages]
  );

  const closingTime = session?.entreprise.parametres.heureFermetureSite || '19:00';

  const overduePassages = useMemo(
    () => surSite.filter((p) => isAfterClosingTime(p, closingTime)),
    [surSite, closingTime]
  );

  const annuaireById = useMemo(() => {
    const map = new Map<string, AnnuaireGueriteItem>();
    annuaire.forEach((a) => map.set(a.salarieId, a));
    return map;
  }, [annuaire]);

  const filteredAnnuaire = useMemo(() => {
    const q = salarieSearch.trim().toLowerCase();
    if (!q) return annuaire.slice(0, 12);
    return annuaire.filter(
      (s) =>
        s.nomComplet.toLowerCase().includes(q) ||
        s.matricule.toLowerCase().includes(q) ||
        s.departement.toLowerCase().includes(q)
    );
  }, [annuaire, salarieSearch]);

  const filteredSurSite = useMemo(() => {
    const q = sortieSearch.trim().toLowerCase();
    if (!q) return surSite;
    return surSite.filter(
      (p) =>
        p.nom.toLowerCase().includes(q) ||
        (p.plaqueVehicule || '').toLowerCase().includes(q) ||
        (p.societe || '').toLowerCase().includes(q) ||
        (p.numeroBadge || '').toLowerCase().includes(q)
    );
  }, [surSite, sortieSearch]);

  const filteredJournal = useMemo(() => {
    return passages.filter((p) => {
      if (journalDate && p.dateJour !== journalDate) return false;
      if (journalCategorie !== 'ALL' && p.categorie !== journalCategorie) return false;
      if (!journalSearch.trim()) return true;
      const q = journalSearch.toLowerCase();
      return (
        p.nom.toLowerCase().includes(q) ||
        (p.plaqueVehicule || '').toLowerCase().includes(q) ||
        (p.societe || '').toLowerCase().includes(q) ||
        (p.personneVisitee || '').toLowerCase().includes(q)
      );
    });
  }, [passages, journalDate, journalCategorie, journalSearch]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Guérite.
      </div>
    );
  }

  const resetEntryForm = () => {
    setSelectedSalarie(null);
    setSalarieSearch('');
    setNom('');
    setSociete('');
    setPersonneVisitee('');
    setMotif('');
    setTypePiece('');
    setNumeroPiece('');
    setNumeroBadge('');
    setPlaqueVehicule('');
    setTypeVehicule('');
    setObservations('');
  };

  const handleSubmitEntree = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEntryExit) return;
    setError(null);
    setSuccessMsg(null);

    if (categorie === 'Salarié' && !selectedSalarie) {
      setError('Veuillez sélectionner un salarié dans la liste.');
      return;
    }
    if (categorie !== 'Salarié' && nom.trim().length < 2) {
      setError('Veuillez renseigner le nom complet (ou le conducteur / responsable).');
      return;
    }

    setSubmitting(true);
    try {
      await enregistrerEntreeGuerite({
        entreprise: session.entreprise,
        actor: session.utilisateur,
        categorie,
        salarie: selectedSalarie,
        nom,
        societe,
        personneVisitee,
        motif,
        typePiece,
        numeroPiece,
        numeroBadge,
        plaqueVehicule,
        typeVehicule,
        observations,
      });
      const label = categorie === 'Salarié' && selectedSalarie ? selectedSalarie.nomComplet : nom.trim();
      resetEntryForm();
      setSuccessMsg(`Entrée enregistrée pour ${label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSortie = async (passage: PassageGuerite) => {
    if (!canEntryExit) return;
    setError(null);
    setSuccessMsg(null);
    setProcessingId(passage.id);
    try {
      await enregistrerSortieGuerite({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        passage,
      });
      setSuccessMsg(`Sortie enregistrée pour ${passage.nom}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer la sortie.');
    } finally {
      setProcessingId(null);
    }
  };

  const openCorrection = (p: PassageGuerite) => {
    if (!canCorrect) return;
    setEditing(p);
    setEditNom(p.nom);
    setEditSociete(p.societe || '');
    setEditPersonne(p.personneVisitee || '');
    setEditMotif(p.motif || '');
    setEditPlaque(p.plaqueVehicule || '');
    setEditObs(p.observations || '');
    setEditStatut(p.statut);
    setMotifCorrection('');
  };

  const handleCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCorrect || !editing) return;
    if (motifCorrection.trim().length < 3) {
      setError('Veuillez indiquer le motif de la correction (pour le journal d’audit).');
      return;
    }
    setSubmitting(true);
    try {
      await corrigerPassageGuerite({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        passage: editing,
        nom: editNom,
        societe: editSociete,
        personneVisitee: editPersonne,
        motif: editMotif,
        plaqueVehicule: editPlaque,
        observations: editObs,
        statut: editStatut,
        motifCorrection,
      });
      setEditing(null);
      setSuccessMsg('Correction enregistrée et tracée dans le journal d’audit.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la correction.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete || !confirmDelete) return;
    setProcessingId(confirmDelete.id);
    try {
      await supprimerPassageGuerite({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        passage: confirmDelete,
      });
      setConfirmDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cet enregistrement.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `guerite_${journalDate || 'tous'}.csv`,
      ['Date', 'Catégorie', 'Nom', 'Société / Service', 'Personne visitée', 'Motif', 'Plaque', 'Badge', 'Entrée', 'Sortie', 'Statut'],
      filteredJournal.map((p) => [
        formatDateFR(p.dateJour),
        p.categorie,
        p.nom,
        p.societe || '',
        p.personneVisitee || '',
        p.motif || '',
        p.plaqueVehicule || '',
        p.numeroBadge || '',
        formatDateTimeFR(p.heureEntree),
        p.heureSortie ? formatDateTimeFR(p.heureSortie) : '',
        p.statut === 'sur_site' ? 'Sur site' : 'Sorti',
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Bandeau compteur en direct & alerte fermeture */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Actuellement sur site
            </p>
            <p className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
              {loading ? '—' : surSite.length}
            </p>
          </div>
          <Users className="w-8 h-8 text-emerald-700/30 dark:text-emerald-400/30" />
        </div>

        <div
          className={`rounded-xl p-4 border flex items-center justify-between ${
            overduePassages.length > 0
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div>
            <p className="text-xs font-medium opacity-80">
              Alerte après fermeture ({closingTime})
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-0.5">
              {overduePassages.length > 0
                ? `${overduePassages.length} toujours sur site`
                : 'Aucune alerte'}
            </p>
          </div>
          <AlertTriangle
            className={`w-7 h-7 shrink-0 ${
              overduePassages.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-300 dark:text-slate-700'
            }`}
          />
        </div>
      </div>

      {/* Gros boutons ENTRÉE / SORTIE + Journal (usage à une main) */}
      {canEntryExit ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setView('entree')}
            className={`min-h-[60px] px-4 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2.5 transition-colors border ${
              view === 'entree'
                ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                : 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 border-slate-200 dark:border-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
            }`}
          >
            <ArrowDownLeft className="w-6 h-6 shrink-0" />
            <span>ENTRÉE</span>
          </button>

          <button
            type="button"
            onClick={() => setView('sortie')}
            className={`min-h-[60px] px-4 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2.5 transition-colors border ${
              view === 'sortie'
                ? 'bg-sky-700 dark:bg-sky-600 text-white border-sky-700 dark:border-sky-600'
                : 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 border-slate-200 dark:border-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/30'
            }`}
          >
            <ArrowUpRight className="w-6 h-6 shrink-0" />
            <span>SORTIE ({surSite.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setView('journal')}
            className={`col-span-2 sm:col-span-1 min-h-[52px] sm:min-h-[60px] px-4 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors border ${
              view === 'journal'
                ? 'bg-[#e8590c] dark:bg-[#e8590c] text-white border-[#e8590c] dark:border-[#e8590c]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <FileText className="w-5 h-5 shrink-0" />
            <span>Journal &amp; Exports</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView('sortie')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium border ${
              view === 'sortie'
                ? 'bg-sky-700 dark:bg-sky-600 text-white border-sky-700 dark:border-sky-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            Sur site ({surSite.length})
          </button>
          <button
            type="button"
            onClick={() => setView('journal')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium border ${
              view === 'journal'
                ? 'bg-[#e8590c] dark:bg-[#e8590c] text-white border-[#e8590c] dark:border-[#e8590c]'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            Journal complet
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm font-medium text-emerald-800 dark:text-emerald-200">
          {successMsg}
        </div>
      )}

      {/* VUE 1 : ENREGISTRER UNE ENTRÉE */}
      {view === 'entree' && canEntryExit && (
        <form
          onSubmit={handleSubmitEntree}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
        >
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Catégorie de passage
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategorie(cat);
                    setError(null);
                  }}
                  className={`min-h-[48px] px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    categorie === cat
                      ? GUERITE_CATEGORIE_STYLE[cat].activeBtn
                      : `bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 ${GUERITE_CATEGORIE_STYLE[cat].labelText}`
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {categorie === 'Salarié' ? (
            <div className="space-y-3">
              <label className="block text-sm font-medium">
                Sélectionner le salarié (alimente automatiquement les présences) *
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={salarieSearch}
                  onChange={(e) => setSalarieSearch(e.target.value)}
                  placeholder="Taper nom, prénom ou matricule..."
                  className="w-full min-h-[48px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base"
                />
              </div>

              {selectedSalarie ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <EmployeeAvatar
                      photoDataUrl={selectedSalarie.photoDataUrl}
                      nomComplet={selectedSalarie.nomComplet}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                        {selectedSalarie.nomComplet}
                      </p>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono truncate">
                        {selectedSalarie.matricule} · {selectedSalarie.poste} ({selectedSalarie.departement})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSalarie(null)}
                    className="min-h-[44px] px-3 rounded-lg border border-emerald-300 dark:border-emerald-700 text-xs font-medium self-start sm:self-auto shrink-0"
                  >
                    Changer
                  </button>
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                  {filteredAnnuaire.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">Aucun salarié trouvé.</p>
                  ) : (
                    filteredAnnuaire.map((s) => (
                      <button
                        key={s.salarieId}
                        type="button"
                        onClick={() => setSelectedSalarie(s)}
                        className="w-full min-h-[56px] px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <EmployeeAvatar
                            photoDataUrl={s.photoDataUrl}
                            nomComplet={s.nomComplet}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{s.nomComplet}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {s.matricule} · {s.departement}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-[#c94705] dark:text-[#ff9254] shrink-0">
                          Choisir
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <input
                  type="text"
                  value={plaqueVehicule}
                  onChange={(e) => setPlaqueVehicule(e.target.value)}
                  placeholder="Plaque véhicule (optionnel)"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
                <input
                  type="text"
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Observations (optionnel)"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">
                  {categorie === 'Véhicule' ? 'Conducteur / Chauffeur *' : 'Nom complet *'}
                </label>
                <input
                  type="text"
                  required
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="Nom et prénoms"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Société / Provenance</label>
                <input
                  type="text"
                  value={societe}
                  onChange={(e) => setSociete(e.target.value)}
                  placeholder="Entreprise ou organisme"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Personne ou service visité</label>
                <input
                  type="text"
                  value={personneVisitee}
                  onChange={(e) => setPersonneVisitee(e.target.value)}
                  placeholder="Ex. Direction, Comptabilité, M. Koné..."
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Motif</label>
                <input
                  type="text"
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  placeholder="Rendez-vous, livraison, maintenance..."
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Type de pièce (optionnel)</label>
                <select
                  value={typePiece}
                  onChange={(e) => setTypePiece(e.target.value)}
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {TYPES_PIECE.map((t) => (
                    <option key={t} value={t}>
                      {t || '— Aucune —'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">N° de pièce (optionnel)</label>
                <input
                  type="text"
                  value={numeroPiece}
                  onChange={(e) => setNumeroPiece(e.target.value)}
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">N° de badge attribué</label>
                <input
                  type="text"
                  value={numeroBadge}
                  onChange={(e) => setNumeroBadge(e.target.value)}
                  placeholder="Ex. V-04"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Plaque d’immatriculation</label>
                <input
                  type="text"
                  value={plaqueVehicule}
                  onChange={(e) => setPlaqueVehicule(e.target.value)}
                  placeholder="Ex. AA-123-BC"
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Type de véhicule</label>
                <select
                  value={typeVehicule}
                  onChange={(e) => setTypeVehicule(e.target.value)}
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {TYPES_VEHICULE.map((t) => (
                    <option key={t} value={t}>
                      {t || '— À pied / Non applicable —'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Observations</label>
                <input
                  type="text"
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Colis, matériel déclaré..."
                  className="w-full min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[54px] px-6 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-base transition-colors"
          >
            {submitting ? 'Enregistrement serveur...' : 'Valider l’ENTRÉE (horodatage serveur)'}
          </button>
        </form>
      )}

      {/* VUE 2 : SORTIE (ACTUELLEMENT SUR SITE) */}
      {view === 'sortie' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={sortieSearch}
              onChange={(e) => setSortieSearch(e.target.value)}
              placeholder="Rechercher par nom, plaque, société ou badge..."
              className="w-full min-h-[48px] pl-10 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-base"
            />
          </div>

          <div className="space-y-2.5">
            {filteredSurSite.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
                Aucune personne ou véhicule actuellement sur site.
              </div>
            ) : (
              filteredSurSite.map((p) => {
                const lateAfterClose = isAfterClosingTime(p, closingTime);
                const empPhoto =
                  p.categorie === 'Salarié' && p.salarieId
                    ? annuaireById.get(p.salarieId)?.photoDataUrl
                    : undefined;
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      lateAfterClose
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {p.categorie === 'Salarié' && (
                        <EmployeeAvatar
                          photoDataUrl={empPhoto}
                          nomComplet={p.nom}
                          size="md"
                          className="mt-0.5"
                        />
                      )}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-base text-slate-900 dark:text-white">
                            {p.nom}
                          </span>
                          <span className={`text-xs font-semibold ${GUERITE_CATEGORIE_STYLE[p.categorie].labelText}`}>
                            · {p.categorie}
                          </span>
                          {p.numeroBadge && (
                            <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                              · Badge {p.numeroBadge}
                            </span>
                          )}
                        </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {[
                          p.societe,
                          p.personneVisitee ? `Visite : ${p.personneVisitee}` : '',
                          p.plaqueVehicule ? `Plaque : ${p.plaqueVehicule}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Entrée : {formatDateFR(p.dateJour)} à {formatTimeFR(p.heureEntree)}
                        {lateAfterClose ? ' · Toujours présent après fermeture' : ''}
                      </p>
                    </div>
                    </div>

                    {canEntryExit && (
                      <button
                        type="button"
                        disabled={processingId === p.id}
                        onClick={() => void handleSortie(p)}
                        className="min-h-[48px] px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                        <span>{processingId === p.id ? 'Validation...' : 'Enregistrer la sortie'}</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* VUE 3 : JOURNAL FILTRABLE & EXPORTS */}
      {view === 'journal' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={journalSearch}
                onChange={(e) => setJournalSearch(e.target.value)}
                placeholder="Nom, plaque, société..."
                className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <input
              type="date"
              value={journalDate}
              onChange={(e) => setJournalDate(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
            />
            <select
              value={journalCategorie}
              onChange={(e) => setJournalCategorie(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="ALL">Toutes catégories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredJournal.length === 0}
                className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  generateGueritePdf(
                    session.entreprise,
                    filteredJournal,
                    journalDate ? formatDateFR(journalDate) : 'Toutes dates'
                  )
                }
                disabled={filteredJournal.length === 0}
                className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{filteredJournal.length} passage(s) affiché(s)</span>
            {journalDate && (
              <button
                type="button"
                onClick={() => setJournalDate('')}
                className="underline hover:text-slate-800 dark:hover:text-slate-200"
              >
                Afficher toutes les dates
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {/* Vue mobile journal */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredJournal.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Aucun passage enregistré pour ce filtre.
                </div>
              ) : (
                filteredJournal.map((p) => (
                  <div key={p.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                          {p.nom}{' '}
                          {p.corrige && (
                            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                              · (Corrigé)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${GUERITE_CATEGORIE_STYLE[p.categorie].labelText}`}>
                            {p.categorie}
                          </span>
                          {p.societe ? ` · ${p.societe}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          p.statut === 'sur_site'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {p.statut === 'sur_site' ? 'Sur site' : 'Sorti'}
                      </span>
                    </div>
                    {(p.motif || p.personneVisitee || p.plaqueVehicule) && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {[p.motif || p.personneVisitee, p.plaqueVehicule].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <span>Entrée : {formatDateTimeFR(p.heureEntree)}</span>
                      <span>Sortie : {p.heureSortie ? formatDateTimeFR(p.heureSortie) : '—'}</span>
                    </div>
                    {(canCorrect || canDelete) && (
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        {canCorrect && (
                          <button
                            type="button"
                            onClick={() => openCorrection(p)}
                            className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Corriger</span>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(p)}
                            aria-label="Supprimer"
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Vue bureau journal */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Catégorie &amp; Identité</th>
                    <th className="py-3 px-4">Détails / Plaque</th>
                    <th className="py-3 px-4">Entrée</th>
                    <th className="py-3 px-4">Sortie</th>
                    <th className="py-3 px-4">Statut</th>
                    {(canCorrect || canDelete) && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredJournal.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Aucun passage enregistré pour ce filtre.
                      </td>
                    </tr>
                  ) : (
                    filteredJournal.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.nom}{' '}
                            {p.corrige && (
                              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                                · (Corrigé)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            <span className={`font-semibold ${GUERITE_CATEGORIE_STYLE[p.categorie].labelText}`}>
                              {p.categorie}
                            </span>{' '}
                            {p.societe ? `· ${p.societe}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          <div>{p.motif || p.personneVisitee || '—'}</div>
                          {p.plaqueVehicule && (
                            <div className="font-mono text-slate-500">{p.plaqueVehicule}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatDateTimeFR(p.heureEntree)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          {p.heureSortie ? formatDateTimeFR(p.heureSortie) : '—'}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          {p.statut === 'sur_site' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">Sur site</span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">Sorti</span>
                          )}
                        </td>
                        {(canCorrect || canDelete) && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canCorrect && (
                                <button
                                  type="button"
                                  onClick={() => openCorrection(p)}
                                  aria-label="Corriger"
                                  className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(p)}
                                  aria-label="Supprimer"
                                  className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modale Correction (RH & Admin) */}
      {editing && canCorrect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Corriger un passage guérite</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCorrection} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Nom *</label>
                <input
                  type="text"
                  required
                  value={editNom}
                  onChange={(e) => setEditNom(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Société / Service</label>
                  <input
                    type="text"
                    value={editSociete}
                    onChange={(e) => setEditSociete(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Plaque véhicule</label>
                  <input
                    type="text"
                    value={editPlaque}
                    onChange={(e) => setEditPlaque(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Personne visitée</label>
                  <input
                    type="text"
                    value={editPersonne}
                    onChange={(e) => setEditPersonne(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut</label>
                  <select
                    value={editStatut}
                    onChange={(e) => setEditStatut(e.target.value as 'sur_site' | 'sorti')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="sur_site">Sur site</option>
                    <option value="sorti">Sorti</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif du passage</label>
                <input
                  type="text"
                  value={editMotif}
                  onChange={(e) => setEditMotif(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Observations</label>
                <input
                  type="text"
                  value={editObs}
                  onChange={(e) => setEditObs(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-amber-700 dark:text-amber-300">
                  Motif de la correction (obligatoire pour audit) *
                </label>
                <input
                  type="text"
                  required
                  value={motifCorrection}
                  onChange={(e) => setMotifCorrection(e.target.value)}
                  placeholder="Ex. Erreur de saisie du nom ou oubli de sortie"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {submitting ? 'Enregistrement...' : 'Valider la correction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation suppression (Admin uniquement) */}
      {confirmDelete && canDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer cet enregistrement ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Passage de <strong>{confirmDelete.nom}</strong> ({formatDateFR(confirmDelete.dateJour)}). Cette suppression est tracée dans l’audit.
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
