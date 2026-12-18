import * as XLSX from 'xlsx';
import { ReleveLigne, TiersFinancialSummary } from '../lib/syscohadaUtils';
import {
  CompteComptable,
  DocumentCommercial,
  EcriturePartieDouble,
  Entreprise,
  formatDateFR,
  formatFCFA,
  Tiers,
} from '../types';
import { DeclarationTvaMensuelleSummary, LABEL_BY_DOC_TYPE } from './ventesAchatsService';

export interface TiersExportRow {
  tiers: Tiers;
  summary: TiersFinancialSummary;
}

export interface BalanceAgeeExportRow {
  tiers: Tiers;
  sens: 'Client (411)' | 'Fournisseur (401)';
  compte: string;
  nonEchu: number;
  j0_30: number;
  j31_60: number;
  jPlus60: number;
  totalDu: number;
}

export function exportTiersListExcel(
  entreprise: Entreprise,
  rows: TiersExportRow[],
  filterLabel: string
): void {
  const wb = XLSX.utils.book_new();

  const sheetData = rows.map(({ tiers, summary }) => ({
    'Raison sociale / Nom': tiers.nom,
    'Nom commercial': tiers.nomCommercial || '',
    Type: tiers.type,
    Statut: tiers.statut || 'Actif',
    'Compte Client (411)': tiers.compteClient || '',
    'Compte Fournisseur (401)': tiers.compteFournisseur || '',
    Interlocuteur: tiers.contactNom || '',
    Téléphone: tiers.telephone || '',
    'E-mail': tiers.email || '',
    Ville: tiers.ville || '',
    Adresse: tiers.adresse || '',
    RCCM: tiers.rccm || '',
    'IFU / NIU': tiers.ifu || '',
    'Conditions paiement': tiers.conditionsPaiement || 'comptant',
    'Total facturé Client (FCFA)': summary.factureClient,
    'Total encaissé Client (FCFA)': summary.encaisseClient,
    'Solde Client dû (FCFA)': summary.soldeClient,
    'Total facturé Fournisseur (FCFA)': summary.factureFournisseur,
    'Total payé Fournisseur (FCFA)': summary.payeFournisseur,
    'Solde Fournisseur dû (FCFA)': summary.soldeFournisseur,
    Retard: summary.enRetard ? `En retard (${summary.maxJoursRetard} j)` : 'À jour',
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 28 }, { wch: 20 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 18 },
    { wch: 20 }, { wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 26 }, { wch: 22 },
    { wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
    { wch: 18 }, { wch: 18 }, { wch: 18 },
  ];

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ['Entreprise', entreprise.nom],
    ['Filtre appliqué', filterLabel],
    ['Nombre de tiers', rows.length],
    ['Édité le', formatDateFR(new Date())],
    ['Devise', 'FCFA (SYSCOHADA)'],
  ]);
  metaSheet['!cols'] = [{ wch: 22 }, { wch: 45 }];

  XLSX.utils.book_append_sheet(wb, ws, 'Clients & Fournisseurs');
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Informations');

  const safeFilter = filterLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  XLSX.writeFile(wb, `tiers_syscohada_${safeFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportReleveTiersExcel(
  entreprise: Entreprise,
  tiers: Tiers,
  summary: TiersFinancialSummary,
  releveLines: ReleveLigne[]
): void {
  const wb = XLSX.utils.book_new();

  const headerRows: (string | number)[][] = [
    ['RELEVÉ DE COMPTE TIERS — SYSCOHADA'],
    ['Entreprise', entreprise.nom, 'IFU/RCCM Entreprise', [entreprise.ifu, entreprise.rccm].filter(Boolean).join(' / ') || '—'],
    ['Tiers', tiers.nom, 'Type', tiers.type],
    ['Nom commercial', tiers.nomCommercial || '—', 'Statut', tiers.statut || 'Actif'],
    ['Compte(s) SYSCOHADA', [tiers.compteClient, tiers.compteFournisseur].filter(Boolean).join(' / ') || '—', 'Conditions', tiers.conditionsPaiement || 'comptant'],
    ['IFU / NIU', tiers.ifu || 'Non renseigné', 'RCCM', tiers.rccm || 'Non renseigné'],
    ['Interlocuteur / Tél', [tiers.contactNom, tiers.telephone].filter(Boolean).join(' · ') || '—', 'Ville / Adresse', [tiers.ville, tiers.adresse].filter(Boolean).join(', ') || '—'],
    [],
    ['SYNTHÈSE DES SOLDES'],
    ['Client — Total facturé', formatFCFA(summary.factureClient), 'Total encaissé', formatFCFA(summary.encaisseClient), 'Solde (ce qu’il me doit)', formatFCFA(summary.soldeClient)],
    ['Fournisseur — Total facturé', formatFCFA(summary.factureFournisseur), 'Total payé', formatFCFA(summary.payeFournisseur), 'Solde (ce que je lui dois)', formatFCFA(summary.soldeFournisseur)],
    [],
    ['Date', 'Référence', 'Type opération', 'Libellé', 'Échéance', 'Débit (FCFA)', 'Crédit (FCFA)', 'Solde progressif (FCFA)'],
    ...releveLines.map((l) => [
      formatDateFR(l.date),
      l.reference,
      l.typeLigne,
      l.libelle,
      l.echeance ? formatDateFR(l.echeance) : '—',
      l.debit,
      l.credit,
      l.soldeProgressif,
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(headerRows);
  ws['!cols'] = [
    { wch: 16 }, { wch: 18 }, { wch: 22 }, { wch: 36 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 20 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Relevé de compte');
  const safeName = tiers.nom.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30);
  XLSX.writeFile(wb, `releve_compte_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportBalanceAgeeExcel(
  entreprise: Entreprise,
  rows: BalanceAgeeExportRow[],
  todayISO: string
): void {
  const wb = XLSX.utils.book_new();

  const sheetData = rows.map((r) => ({
    'Raison sociale / Nom': r.tiers.nom,
    Sens: r.sens,
    'Compte SYSCOHADA': r.compte,
    Téléphone: r.tiers.telephone || '',
    'Non échu (FCFA)': r.nonEchu,
    '0 - 30 jours (FCFA)': r.j0_30,
    '31 - 60 jours (FCFA)': r.j31_60,
    '+60 jours (FCFA)': r.jPlus60,
    'Total dû (FCFA)': r.totalDu,
  }));

  const totals = rows.reduce(
    (acc, r) => ({
      nonEchu: acc.nonEchu + r.nonEchu,
      j0_30: acc.j0_30 + r.j0_30,
      j31_60: acc.j31_60 + r.j31_60,
      jPlus60: acc.jPlus60 + r.jPlus60,
      totalDu: acc.totalDu + r.totalDu,
    }),
    { nonEchu: 0, j0_30: 0, j31_60: 0, jPlus60: 0, totalDu: 0 }
  );

  sheetData.push({
    'Raison sociale / Nom': 'TOTAL GÉNÉRAL',
    Sens: 'Client (411)' as const,
    'Compte SYSCOHADA': '',
    Téléphone: '',
    'Non échu (FCFA)': totals.nonEchu,
    '0 - 30 jours (FCFA)': totals.j0_30,
    '31 - 60 jours (FCFA)': totals.j31_60,
    '+60 jours (FCFA)': totals.jPlus60,
    'Total dû (FCFA)': totals.totalDu,
  });

  const ws = XLSX.utils.json_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 18 },
    { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
  ];

  const meta = XLSX.utils.aoa_to_sheet([
    ['Entreprise', entreprise.nom],
    ['Rapport', 'Balance âgée SYSCOHADA (0-30 j, 31-60 j, +60 j)'],
    ['Date de référence', formatDateFR(todayISO)],
    ['Nombre de lignes', rows.length],
  ]);
  meta['!cols'] = [{ wch: 22 }, { wch: 42 }];

  XLSX.utils.book_append_sheet(wb, ws, 'Balance âgée');
  XLSX.utils.book_append_sheet(wb, meta, 'Paramètres');
  XLSX.writeFile(wb, `balance_agee_${todayISO}.xlsx`);
}

export function exportPlanComptableExcel(
  entreprise: Entreprise,
  comptes: CompteComptable[]
): void {
  const wb = XLSX.utils.book_new();
  const rows = comptes.map((c) => ({
    'N° Compte': c.numero,
    Intitulé: c.intitule,
    Classe: c.classe,
    'Sens normal': c.sensNormal,
    Lettrable: c.lettrable ? 'Oui' : 'Non',
    Collectif: c.estCollectif ? 'Oui' : 'Non',
    Statut: c.statut,
    'Créé par': c.creeParNom,
    'Modifié par': c.modifieParNom,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 }, { wch: 46 }, { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 22 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Plan Comptable SYSCOHADA');
  XLSX.writeFile(wb, `plan_comptable_syscohada_${entreprise.id}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportJournalPartieDoubleExcel(
  entreprise: Entreprise,
  ecritures: EcriturePartieDouble[],
  exerciceCode: string
): void {
  const wb = XLSX.utils.book_new();
  const flatRows: Array<Record<string, string | number>> = [];

  for (const ecr of ecritures) {
    for (const l of ecr.lignes) {
      flatRows.push({
        Exercice: ecr.exerciceCode,
        Date: formatDateFR(ecr.dateEcriture),
        Journal: ecr.journalCode,
        'N° Pièce': ecr.numeroPiece,
        Référence: ecr.referenceExterne || '',
        'Compte SYSCOHADA': l.compteNumero,
        'Intitulé compte': l.compteIntitule,
        Tiers: l.tiersNom || '',
        'Libellé écriture': ecr.libelle,
        'Libellé ligne': l.libelle,
        'Débit (FCFA)': l.debit,
        'Crédit (FCFA)': l.credit,
        Statut: ecr.statut,
        Extourne: ecr.estExtourne
          ? `Contre-passation de ${ecr.ecritureOriginePiece || ecr.ecritureOrigineId}`
          : ecr.extourneeParPiece
            ? `Extournée par ${ecr.extourneeParPiece}`
            : '—',
        'Créé par': ecr.creeParNom,
        'Validé par': ecr.valideeParNom || '—',
      });
    }
  }

  const ws = XLSX.utils.json_to_sheet(flatRows);
  ws['!cols'] = [
    { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 16 }, { wch: 14 }, { wch: 16 },
    { wch: 32 }, { wch: 22 }, { wch: 32 }, { wch: 30 }, { wch: 15 }, { wch: 15 },
    { wch: 10 }, { wch: 26 }, { wch: 20 }, { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, `Journal ${exerciceCode}`);
  XLSX.writeFile(wb, `journal_partie_double_${exerciceCode}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportDocumentsCommerciauxExcel(
  entreprise: Entreprise,
  docs: DocumentCommercial[],
  label: string
): void {
  const wb = XLSX.utils.book_new();
  const rows = docs.map((d) => ({
    Numéro: d.numero,
    Type: LABEL_BY_DOC_TYPE[d.type],
    Flux: d.flux,
    'Date émission': formatDateFR(d.dateEmission),
    'Date échéance': formatDateFR(d.dateEcheance),
    Tiers: d.tiersNom,
    'IFU/NIU Tiers': d.tiersIfu || '',
    Objet: d.objet,
    'Total HT (FCFA)': d.totalHT,
    'TVA 18 % (FCFA)': d.totalTVA18,
    'Total TTC (FCFA)': d.totalTTC,
    'Retenue source (FCFA)': d.retenueSourceMontant,
    'Net à payer (FCFA)': d.netAPayer,
    Statut: d.statut,
    'Pièce Compta': d.ecritureComptaPiece || '',
    'Créé par': d.creeParNom,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 }, { wch: 24 }, { wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 26 },
    { wch: 18 }, { wch: 30 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 16 },
    { wch: 16 }, { wch: 16 }, { wch: 18 }, { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, label.slice(0, 30));
  const safe = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  XLSX.writeFile(wb, `${safe}_${entreprise.id}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportDeclarationTvaExcel(
  entreprise: Entreprise,
  summary: DeclarationTvaMensuelleSummary
): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    ['DÉCLARATION MENSUELLE DE TVA — SYSCOHADA (FCFA)'],
    ['Entreprise', entreprise.nom, 'IFU/NIU', entreprise.ifu || 'Non renseigné'],
    ['Période', summary.moisLabel, 'RCCM', entreprise.rccm || 'Non renseigné'],
    [],
    ['Rubrique', 'Base HT (FCFA)', 'Montant TVA / Taxe (FCFA)'],
    ['CA taxable 18 % (net d’avoirs)', summary.caTaxable18HT, summary.tvaCollectee],
    ['Dont TVA collectée biens (443100)', '', summary.tvaCollectee4431],
    ['Dont TVA collectée services (443200)', '', summary.tvaCollectee4432],
    ['CA exonéré', summary.caExonereHT, 0],
    ['CA taux zéro (0 %)', summary.caTauxZeroHT, 0],
    ['TOTAL TVA COLLECTÉE (4431 / 4432)', '', summary.tvaCollectee],
    ['Achats & services taxables 18 % (net d’avoirs)', summary.achatsTaxables18HT, summary.tvaDeductible],
    ['Achats exonérés ou taux zéro', summary.achatsExoneresOuZeroHT, 0],
    ['TOTAL TVA DÉDUCTIBLE', '', summary.tvaDeductible],
    ['TVA NETTE À PAYER', '', summary.tvaNetteAPayer],
    ['CRÉDIT DE TVA À REPORTER', '', summary.creditTvaAReporter],
    ['Retenues à la source subies (Ventes)', '', summary.retenuesSubiesVentes],
    ['Retenues à la source effectuées (Achats)', '', summary.retenuesEffectueesAchats],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 44 }, { wch: 20 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, ws, `TVA ${summary.mois}`);
  XLSX.writeFile(wb, `declaration_tva_${summary.mois}.xlsx`);
}


