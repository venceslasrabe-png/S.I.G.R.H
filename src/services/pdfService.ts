import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BulletinPaie,
  Conge,
  DocumentCommercial,
  EcritureComptable,
  EcriturePartieDouble,
  Entreprise,
  formatDateFR,
  formatDateTimeFR,
  formatFCFA,
  getMonthLabelFR,
  PassageGuerite,
  RelanceClient,
  Salarie,
  SalarieComplet,
  Tiers,
} from '../types';
import { getRegimeTvaLabel } from '../lib/syscohadaPlanComptable';
import { DeclarationTvaMensuelleSummary, LABEL_BY_DOC_TYPE } from './ventesAchatsService';

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const formattedRows = rows.map((r) =>
    r.map((val) => `"${String(val ?? '').replace(/"/g, '""')}"`).join(';')
  );
  const csv = '\uFEFF' + [headers.join(';'), ...formattedRows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'JPEG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'PNG';
}

function drawCompanyBanner(
  doc: jsPDF,
  entreprise: Entreprise,
  title: string,
  subtitle: string,
  landscape = false
): number {
  const boxWidth = landscape ? 269 : 182;
  doc.setFillColor(28, 53, 94);
  doc.rect(14, 12, boxWidth, 24, 'F');

  let textX = 18;
  if (entreprise.logoDataUrl && entreprise.logoDataUrl.startsWith('data:image/')) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(17, 14.5, 19, 19, 2, 2, 'F');
      doc.addImage(
        entreprise.logoDataUrl,
        detectImageFormat(entreprise.logoDataUrl),
        18,
        15.5,
        17,
        17
      );
      textX = 41;
    } catch {
      // Ignorer un logo corrompu sans bloquer la génération PDF
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13.5);
  doc.setFont('helvetica', 'bold');
  doc.text(title, textX, 22);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(subtitle, textX, 29.5);

  return 44;
}

function buildEntrepriseSubtitle(entreprise: Entreprise): string {
  const parts = [
    entreprise.adresse || '',
    entreprise.telephone ? `Tél: ${entreprise.telephone}` : '',
    entreprise.ifu ? `IFU/NIU: ${entreprise.ifu}` : '',
    entreprise.rccm ? `RCCM: ${entreprise.rccm}` : '',
  ].filter(Boolean);
  return parts.join(' · ') || 'S.I.G.R.H · Solution Intégrée de Gestion & Comptabilité SYSCOHADA';
}

function drawBulletinPage(doc: jsPDF, entreprise: Entreprise, b: BulletinPaie): void {
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    entreprise.nom,
    buildEntrepriseSubtitle(entreprise),
    false
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`BULLETIN DE PAIE — ${getMonthLabelFR(b.mois).toUpperCase()}`, 14, startY + 2);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Matricule : ${b.matricule}`, 14, startY + 10);
  doc.text(`Nom et prénoms : ${b.nomComplet}`, 14, startY + 15);
  doc.text(`Poste / Service : ${b.poste} (${b.departement})`, 14, startY + 20);

  doc.text(`N° CNSS : ${b.numeroCnss || 'Non renseigné'}`, 125, startY + 10);
  doc.text(`Parts fiscales : ${b.nombreParts || b.itsDetail?.nombreParts || 1} · Mode : ${b.modePaiement}`, 125, startY + 15);
  doc.text(`Édité le : ${formatDateFR(new Date())}`, 125, startY + 20);

  const bodyRows: (string | number)[][] = [
    ['Salaire de base', '—', formatFCFA(b.salaireBase), '—'],
    ['Indemnité de logement', '—', formatFCFA(b.indemniteLogement), '—'],
    ['Indemnité de transport', '—', formatFCFA(b.indemniteTransport), '—'],
    ['Prime de fonction', '—', formatFCFA(b.primeFonction), '—'],
    ['Prime d’ancienneté', '—', formatFCFA(b.primeAnciennete), '—'],
    ['Heures supplémentaires', `${b.heuresSupNombre} h`, formatFCFA(b.heuresSupMontant), '—'],
    ['Retenue pour absences', `${b.joursAbsence} j`, '—', formatFCFA(b.retenueAbsences)],
    ['SALAIRE BRUT IMPOSABLE / CNSS', '—', formatFCFA(b.salaireBrut), '—'],
    [`Cotisation CNSS salarié (${entreprise.parametres.cnssSalariePct} %)`, formatFCFA(b.baseCnss), '—', formatFCFA(b.cnssSalarie)],
    ['Impôt sur Traitements & Salaires (ITS mensuel)', formatFCFA(b.baseImposableIrpp), '—', formatFCFA(b.irpp)],
    ['Autres retenues / avances', '—', '—', formatFCFA(b.autresRetenues)],
  ];

  autoTable(doc, {
    startY: startY + 28,
    head: [['Rubrique', 'Base / Qté', 'Gains (FCFA)', 'Retenues (FCFA)']],
    body: bodyRows,
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
  });

  let finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 6;

  if (b.itsDetail) {
    const d = b.itsDetail;
    const trancheRows = d.impotParTranche.map((t) => [
      `${formatFCFA(t.min)} – ${t.max >= 999999999 ? '∞' : formatFCFA(t.max)}`,
      t.forfait > 0 ? `Forfait ${formatFCFA(t.forfait)}` : `${t.taux} %`,
      formatFCFA(t.baseImposee),
      formatFCFA(t.impot),
    ]);
    autoTable(doc, {
      startY: finalY,
      head: [[
        `Détail ITS (${d.nombreParts} part${d.nombreParts > 1 ? 's' : ''}) — Brut taxable ${formatFCFA(d.brutTaxable)} · Abattement ${d.abattementItsPct} % (${formatFCFA(d.abattementIts)})`,
        'Barème',
        'Base tranche',
        'Impôt',
      ]],
      body: [
        ...trancheRows,
        [
          `Base annuelle : ${formatFCFA(d.baseAnnuelle)} · Quotient familial : ${formatFCFA(d.quotientFamilial)}`,
          'Total annuel',
          formatFCFA(d.impotAnnuel),
          `Mensuel : ${formatFCFA(d.impotMensuel)}`,
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [71, 85, 105], textColor: 255, fontSize: 7.5 },
      styles: { fontSize: 7.3, cellPadding: 1.8 },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
    });
    finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? finalY + 25) + 6;
  }

  doc.setDrawColor(4, 120, 87);
  doc.setFillColor(236, 253, 245);
  doc.rect(14, finalY, 182, 22, 'FD');

  doc.setTextColor(6, 78, 59);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`NET À PAYER : ${formatFCFA(b.netAPayer)}`, 18, finalY + 8.5);

  doc.setFontSize(8.3);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Charges patronales CNSS (${entreprise.parametres.cnssEmployeurPct} %) : ${formatFCFA(b.cnssEmployeur)}  ·  Coût total employeur : ${formatFCFA(b.coutEmployeur)}`,
    18,
    finalY + 16
  );

  doc.setFontSize(7.8);
  doc.setTextColor(180, 83, 9);
  doc.text('Mention : Calcul ITS selon barème paramétré — À faire valider par votre expert-comptable.', 14, finalY + 29);

  doc.setTextColor(100, 116, 139);
  doc.text('Signature Employeur', 20, finalY + 42);
  doc.text('Signature Salarié', 150, finalY + 42);
}

export function generateBulletinPdf(entreprise: Entreprise, bulletin: BulletinPaie): void {
  const doc = new jsPDF();
  drawBulletinPage(doc, entreprise, bulletin);
  doc.save(`bulletin_${bulletin.matricule}_${bulletin.mois}.pdf`);
}

export function generateBulletinsGroupesPdf(
  entreprise: Entreprise,
  bulletins: BulletinPaie[],
  mois: string
): void {
  if (bulletins.length === 0) return;
  const doc = new jsPDF();
  bulletins.forEach((b, index) => {
    if (index > 0) doc.addPage();
    drawBulletinPage(doc, entreprise, b);
  });
  doc.save(`bulletins_paie_${mois}.pdf`);
}

export function generateLivrePaiePdf(
  entreprise: Entreprise,
  bulletins: BulletinPaie[],
  mois: string
): void {
  if (bulletins.length === 0) return;
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Livre de Paie Mensuel`,
    `Période : ${getMonthLabelFR(mois)} · Édité le ${formatDateFR(new Date())}`,
    true
  );

  const totalBrut = bulletins.reduce((s, b) => s + b.salaireBrut, 0);
  const totalCnssSal = bulletins.reduce((s, b) => s + b.cnssSalarie, 0);
  const totalIrpp = bulletins.reduce((s, b) => s + b.irpp, 0);
  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCnssEmp = bulletins.reduce((s, b) => s + b.cnssEmployeur, 0);
  const totalCout = bulletins.reduce((s, b) => s + b.coutEmployeur, 0);

  autoTable(doc, {
    startY,
    head: [[
      'Matricule',
      'Nom & Prénoms',
      'Département',
      'Salaire Brut',
      'CNSS Sal.',
      'IRPP',
      'Net à payer',
      'CNSS Emp.',
      'Coût total',
    ]],
    body: [
      ...bulletins.map((b) => [
        b.matricule,
        b.nomComplet,
        b.departement,
        formatFCFA(b.salaireBrut),
        formatFCFA(b.cnssSalarie),
        formatFCFA(b.irpp),
        formatFCFA(b.netAPayer),
        formatFCFA(b.cnssEmployeur),
        formatFCFA(b.coutEmployeur),
      ]),
      [
        'TOTAL',
        `${bulletins.length} salarié(s)`,
        '—',
        formatFCFA(totalBrut),
        formatFCFA(totalCnssSal),
        formatFCFA(totalIrpp),
        formatFCFA(totalNet),
        formatFCFA(totalCnssEmp),
        formatFCFA(totalCout),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 160) + 8;
  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9);
  doc.text('Calcul indicatif selon barèmes paramétrés — À faire valider par votre comptable.', 14, finalY);

  doc.save(`livre_paie_${mois}.pdf`);
}

export function generateAttestationTravailPdf(entreprise: Entreprise, salarie: Salarie): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    entreprise.nom,
    buildEntrepriseSubtitle(entreprise),
    false
  );

  doc.setTextColor(28, 53, 94);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ATTESTATION DE TRAVAIL', 105, startY + 12, { align: 'center' });
  doc.setDrawColor(39, 81, 149);
  doc.line(70, startY + 15, 140, startY + 15);

  const civilite = salarie.sexe === 'F' ? 'Madame' : 'Monsieur';
  const nomComplet = `${salarie.prenoms} ${salarie.nom}`.trim();

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');

  const lines = [
    `Je soussigné(e), Représentant(e) légal(e) de l’entreprise ${entreprise.nom},`,
    entreprise.adresse ? `sise à ${entreprise.adresse},` : '',
    '',
    `atteste par la présente que ${civilite} ${nomComplet},`,
    `immatriculé(e) sous le numéro matricule ${salarie.matricule}${salarie.numeroCnss ? ` (N° CNSS : ${salarie.numeroCnss})` : ''},`,
    `est employé(e) au sein de notre structure en qualité de :`,
    '',
    `    • Poste occupé : ${salarie.poste}`,
    `    • Département / Service : ${salarie.departement}`,
    `    • Type de contrat : ${salarie.typeContrat}`,
    `    • Date d’embauche : ${formatDateFR(salarie.dateEmbauche)}`,
    `    • Statut actuel : ${salarie.statut}`,
    '',
    `L’intéressé(e) s’acquitte de ses fonctions avec assiduité et professionnalisme.`,
    '',
    `La présente attestation est délivrée à sa demande pour servir et valoir ce que de droit.`,
  ].filter((l, idx, arr) => l !== '' || (idx > 0 && arr[idx - 1] !== ''));

  let y = startY + 30;
  for (const line of lines) {
    if (line === '') {
      y += 4;
      continue;
    }
    const wrapped = doc.splitTextToSize(line, 178) as string[];
    doc.text(wrapped, 16, y);
    y += wrapped.length * 6.5;
  }

  const signY = Math.max(y + 16, 200);
  doc.setFontSize(10);
  doc.text(`Fait le ${formatDateFR(new Date())}`, 130, signY);
  doc.setFont('helvetica', 'bold');
  doc.text('La Direction / Ressources Humaines', 130, signY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Cachet et signature de l’employeur', 130, signY + 26);

  doc.save(`attestation_travail_${salarie.matricule}.pdf`);
}

export function generateSalariesListPdf(
  entreprise: Entreprise,
  salaries: SalarieComplet[],
  includeSalary: boolean
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Liste du Personnel`,
    `Effectif affiché : ${salaries.length} salarié(s) · Édité le ${formatDateFR(new Date())}`,
    true
  );

  const head = includeSalary
    ? [['Matricule', 'Nom & Prénoms', 'Sexe', 'Poste', 'Département', 'Contrat', 'Embauche', 'Statut', 'Salaire base']]
    : [['Matricule', 'Nom & Prénoms', 'Sexe', 'Poste', 'Département', 'Contrat', 'Embauche', 'Statut', 'Téléphone']];

  const body = salaries.map((s) => {
    const base = [
      s.matricule,
      `${s.prenoms} ${s.nom}`,
      s.sexe,
      s.poste,
      s.departement,
      s.typeContrat,
      formatDateFR(s.dateEmbauche),
      s.statut,
    ];
    if (includeSalary) {
      return [...base, formatFCFA(s.remuneration?.salaireBase ?? 0)];
    }
    return [...base, s.telephone || '—'];
  });

  autoTable(doc, {
    startY,
    head,
    body,
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    columnStyles: includeSalary ? { 8: { halign: 'right' } } : undefined,
  });

  doc.save(`liste_personnel_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateTitreCongePdf(entreprise: Entreprise, conge: Conge): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    entreprise.nom,
    buildEntrepriseSubtitle(entreprise),
    false
  );

  doc.setTextColor(28, 53, 94);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('TITRE DE CONGÉ / AUTORISATION D’ABSENCE', 105, startY + 10, { align: 'center' });

  autoTable(doc, {
    startY: startY + 20,
    body: [
      ['Salarié bénéficiaire', `${conge.nomComplet} (${conge.matricule})`],
      ['Département', conge.departement],
      ['Nature du congé', conge.type],
      ['Date de départ', formatDateFR(conge.dateDebut)],
      ['Date de fin incluse', formatDateFR(conge.dateFin)],
      ['Nombre de jours ouvrés', `${conge.joursOuvres} jour(s)`],
      ['Motif / Observations', conge.motif || '—'],
      ['Décision', `${conge.statut}${conge.decideurNom ? ` par ${conge.decideurNom}` : ''}`],
      ['Commentaire décision', conge.commentaireDecision || '—'],
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 4 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62 } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 18;
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Édité le ${formatDateFR(new Date())}`, 14, finalY);
  doc.text('Signature Salarié', 20, finalY + 18);
  doc.text('Visa Direction / RH', 140, finalY + 18);

  doc.save(`titre_conge_${conge.matricule}_${conge.dateDebut}.pdf`);
}

export interface PresenceSynthesePdfRow {
  matricule: string;
  nomComplet: string;
  departement: string;
  presents: number;
  retards: number;
  retardMinutes: number;
  absents: number;
  heuresSup: number;
}

export function generatePresencesPdf(
  entreprise: Entreprise,
  syntheseRows: PresenceSynthesePdfRow[],
  mois: string
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Synthèse Mensuelle des Présences`,
    `Mois : ${getMonthLabelFR(mois)} · Édité le ${formatDateFR(new Date())}`,
    true
  );

  autoTable(doc, {
    startY,
    head: [['Matricule', 'Salarié', 'Département', 'Jours Présents', 'Retards', 'Cumul Retard (min)', 'Absences', 'Heures Sup. (h)']],
    body: syntheseRows.map((r) => [
      r.matricule,
      r.nomComplet,
      r.departement,
      String(r.presents),
      String(r.retards),
      `${r.retardMinutes} min`,
      String(r.absents),
      `${r.heuresSup} h`,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 2.5 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  doc.save(`synthese_presences_${mois}.pdf`);
}

export function generateRecuPdf(entreprise: Entreprise, ecriture: EcritureComptable): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    entreprise.nom,
    `PIÈCE DE CAISSE / REÇU N° ${ecriture.numeroPiece}`,
    false
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(
    ecriture.type === 'Entrée' ? 'REÇU D’ENCAISSEMENT' : 'BON DE DÉCAISSEMENT',
    14,
    startY + 4
  );

  autoTable(doc, {
    startY: startY + 10,
    body: [
      ['N° de pièce', ecriture.numeroPiece],
      ['Date de l’opération', formatDateFR(ecriture.dateOperation)],
      ['Type de mouvement', ecriture.type],
      ['Catégorie', ecriture.categorie],
      ['Mode de règlement', ecriture.modePaiement],
      ['Tiers concerné', ecriture.tiersNom || '—'],
      ['Libellé / Motif', ecriture.libelle],
      ['Montant en FCFA', formatFCFA(ecriture.montant)],
      ['Enregistré par', ecriture.creeParNom],
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 4 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 55 } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 18;
  doc.setFontSize(9);
  doc.text('Visa Caisse / Comptabilité', 20, finalY);
  doc.text('Signature Bénéficiaire / Client', 135, finalY);

  doc.save(`recu_${ecriture.numeroPiece.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

export function generateCaisseJournalPdf(
  entreprise: Entreprise,
  ecritures: EcritureComptable[],
  periodeLabel: string
): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Journal de Caisse`,
    `Période : ${periodeLabel} · Édité le ${formatDateFR(new Date())}`,
    false
  );

  const totalEntrees = ecritures.filter((e) => e.type === 'Entrée').reduce((s, e) => s + e.montant, 0);
  const totalSorties = ecritures.filter((e) => e.type === 'Sortie').reduce((s, e) => s + e.montant, 0);

  autoTable(doc, {
    startY,
    head: [['Date', 'N° Pièce', 'Type', 'Catégorie', 'Mode', 'Libellé', 'Montant (FCFA)']],
    body: ecritures.map((e) => [
      formatDateFR(e.dateOperation),
      e.numeroPiece,
      e.type,
      e.categorie,
      e.modePaiement,
      e.libelle,
      `${e.type === 'Sortie' ? '-' : '+'}${formatFCFA(e.montant)}`,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    columnStyles: { 6: { halign: 'right' } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 10;
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Total Entrées : ${formatFCFA(totalEntrees)}   |   Total Sorties : ${formatFCFA(totalSorties)}   |   Solde net : ${formatFCFA(totalEntrees - totalSorties)}`,
    14,
    finalY
  );

  doc.save(`journal_caisse_${periodeLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

export function generateGueritePdf(
  entreprise: Entreprise,
  passages: PassageGuerite[],
  filtreLabel: string
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Registre des Entrées & Sorties (Guérite)`,
    `Filtre : ${filtreLabel} · Édité le ${formatDateFR(new Date())}`,
    true
  );

  autoTable(doc, {
    startY,
    head: [['Catégorie', 'Nom / Raison', 'Société / Service', 'Motif', 'Plaque / Badge', 'Entrée', 'Sortie', 'Statut']],
    body: passages.map((p) => [
      p.categorie,
      p.nom,
      p.societe || p.personneVisitee || '—',
      p.motif || '—',
      [p.plaqueVehicule, p.numeroBadge].filter(Boolean).join(' · ') || '—',
      formatDateTimeFR(p.heureEntree),
      p.heureSortie ? formatDateTimeFR(p.heureSortie) : '—',
      p.statut === 'sur_site' ? 'Sur site' : 'Sorti',
    ]),
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
  });

  doc.save(`registre_guerite_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface TiersPdfRow {
  nom: string;
  type: string;
  comptes: string;
  ifuRccm: string;
  telephone: string;
  factureLabel: string;
  regleLabel: string;
  soldeLabel: string;
  statutRetard: string;
}

export function generateTiersListPdf(
  entreprise: Entreprise,
  rows: TiersPdfRow[],
  filterLabel: string
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Clients & Fournisseurs (SYSCOHADA)`,
    `Filtre : ${filterLabel} · ${rows.length} tiers · Édité le ${formatDateFR(new Date())}`,
    true
  );

  autoTable(doc, {
    startY,
    head: [[
      'Raison sociale',
      'Type',
      'Compte(s)',
      'IFU / RCCM',
      'Téléphone',
      'Total facturé',
      'Encaissé / Payé',
      'Solde',
      'Statut',
    ]],
    body: rows.map((r) => [
      r.nom,
      r.type,
      r.comptes || '—',
      r.ifuRccm || '—',
      r.telephone || '—',
      r.factureLabel,
      r.regleLabel,
      r.soldeLabel,
      r.statutRetard,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 7.5 },
    styles: { fontSize: 7, cellPadding: 2 },
    columnStyles: {
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const safeFilter = filterLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  doc.save(`tiers_syscohada_${safeFilter}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface ReleveComptePdfLine {
  date: string;
  reference: string;
  typeLigne: string;
  libelle: string;
  debit: number;
  credit: number;
  soldeProgressif: number;
}

export function generateReleveTiersPdf(
  entreprise: Entreprise,
  params: {
    nom: string;
    nomCommercial?: string;
    type: string;
    comptes: string;
    ifu?: string;
    rccm?: string;
    telephone?: string;
    email?: string;
    adresse?: string;
    ville?: string;
    conditionsPaiement?: string;
    factureClient: number;
    encaisseClient: number;
    soldeClient: number;
    factureFournisseur: number;
    payeFournisseur: number;
    soldeFournisseur: number;
  },
  lines: ReleveComptePdfLine[]
): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Relevé de Compte Tiers`,
    `${buildEntrepriseSubtitle(entreprise)}`,
    false
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(`${params.nom}${params.nomCommercial ? ` (${params.nomCommercial})` : ''}`, 14, startY + 2);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Type : ${params.type} · Compte(s) SYSCOHADA : ${params.comptes || '—'} · Conditions : ${params.conditionsPaiement || 'comptant'}`, 14, startY + 8);
  doc.text(`IFU/NIU : ${params.ifu || 'Non renseigné'} · RCCM : ${params.rccm || 'Non renseigné'}`, 14, startY + 13);
  doc.text(
    `Contact : ${[params.telephone, params.email, params.ville, params.adresse].filter(Boolean).join(' · ') || '—'}`,
    14,
    startY + 18
  );

  const summaryRows: (string | number)[][] = [];
  if (params.type === 'Client' || params.type === 'Les deux') {
    summaryRows.push([
      'Client (411)',
      formatFCFA(params.factureClient),
      formatFCFA(params.encaisseClient),
      `${formatFCFA(params.soldeClient)} (à recevoir)`,
    ]);
  }
  if (params.type === 'Fournisseur' || params.type === 'Les deux') {
    summaryRows.push([
      'Fournisseur (401)',
      formatFCFA(params.factureFournisseur),
      formatFCFA(params.payeFournisseur),
      `${formatFCFA(params.soldeFournisseur)} (à payer)`,
    ]);
  }

  autoTable(doc, {
    startY: startY + 24,
    head: [['Compte tiers', 'Total facturé', 'Encaissé / Payé', 'Solde']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [28, 53, 94], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.5 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } },
  });

  const tableStartY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? startY + 50) + 6;

  autoTable(doc, {
    startY: tableStartY,
    head: [['Date', 'Réf.', 'Nature', 'Libellé', 'Débit', 'Crédit', 'Solde prog.']],
    body: lines.map((l) => [
      formatDateFR(l.date),
      l.reference,
      l.typeLigne,
      l.libelle,
      l.debit > 0 ? formatFCFA(l.debit) : '—',
      l.credit > 0 ? formatFCFA(l.credit) : '—',
      formatFCFA(l.soldeProgressif),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [39, 81, 149], fontSize: 7.5 },
    styles: { fontSize: 7, cellPadding: 2 },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const safeName = params.nom.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30);
  doc.save(`releve_compte_${safeName}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface BalanceAgeePdfRow {
  nom: string;
  sens: string;
  compte: string;
  nonEchu: number;
  j0_30: number;
  j31_60: number;
  jPlus60: number;
  totalDu: number;
}

export function generateBalanceAgeePdf(
  entreprise: Entreprise,
  rows: BalanceAgeePdfRow[],
  todayISO: string
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Balance Âgée SYSCOHADA`,
    `Date d’arrêté : ${formatDateFR(todayISO)} · Tranches : Non échu / 0-30 j / 31-60 j / +60 j`,
    true
  );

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

  autoTable(doc, {
    startY,
    head: [['Tiers', 'Sens', 'Compte', 'Non échu', '0 - 30 jours', '31 - 60 jours', '+60 jours', 'Total dû']],
    body: [
      ...rows.map((r) => [
        r.nom,
        r.sens,
        r.compte,
        formatFCFA(r.nonEchu),
        formatFCFA(r.j0_30),
        formatFCFA(r.j31_60),
        formatFCFA(r.jPlus60),
        formatFCFA(r.totalDu),
      ]),
      [
        'TOTAL GÉNÉRAL',
        '—',
        '—',
        formatFCFA(totals.nonEchu),
        formatFCFA(totals.j0_30),
        formatFCFA(totals.j31_60),
        formatFCFA(totals.jPlus60),
        formatFCFA(totals.totalDu),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2.2 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  doc.save(`balance_agee_${todayISO}.pdf`);
}

export function generateJournalPartieDoublePdf(
  entreprise: Entreprise,
  ecritures: EcriturePartieDouble[],
  exerciceCode: string,
  filtreLabel: string
): void {
  const doc = new jsPDF('landscape');
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Journal Comptable SYSCOHADA (Partie Double)`,
    `Exercice : ${exerciceCode} · ${filtreLabel} · Édité le ${formatDateFR(new Date())}`,
    true
  );

  const body: (string | number)[][] = [];
  let sumDebit = 0;
  let sumCredit = 0;

  for (const ecr of ecritures) {
    sumDebit += ecr.totalDebit;
    sumCredit += ecr.totalCredit;
    ecr.lignes.forEach((l, idx) => {
      body.push([
        idx === 0 ? formatDateFR(ecr.dateEcriture) : '',
        idx === 0 ? ecr.journalCode : '',
        idx === 0 ? ecr.numeroPiece : '',
        l.compteNumero,
        l.compteIntitule,
        idx === 0 ? `${ecr.libelle} — ${l.libelle}` : l.libelle,
        l.debit > 0 ? formatFCFA(l.debit) : '—',
        l.credit > 0 ? formatFCFA(l.credit) : '—',
        idx === 0 ? (ecr.estExtourne ? 'Extourne' : ecr.statut) : '',
      ]);
    });
  }

  body.push([
    'TOTAL',
    '',
    `${ecritures.length} pièce(s)`,
    '',
    '',
    'Contrôle partie double (Total Débit = Total Crédit)',
    formatFCFA(sumDebit),
    formatFCFA(sumCredit),
    sumDebit === sumCredit ? 'Équilibré' : 'Écart',
  ]);

  autoTable(doc, {
    startY,
    head: [['Date', 'Jrn', 'N° Pièce', 'Compte', 'Intitulé du compte', 'Libellé', 'Débit (FCFA)', 'Crédit (FCFA)', 'Statut']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [28, 53, 94], fontSize: 7.5 },
    styles: { fontSize: 7, cellPadding: 1.8 },
    columnStyles: {
      3: { fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  doc.save(`journal_syscohada_${exerciceCode}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

function buildMentionsLegalesFooter(entreprise: Entreprise): string[] {
  const line1 = [
    entreprise.nom,
    entreprise.capitalSocial ? `Capital : ${entreprise.capitalSocial}` : '',
    entreprise.rccm ? `RCCM : ${entreprise.rccm}` : 'RCCM : À compléter',
    entreprise.ifu ? `IFU/NIU : ${entreprise.ifu}` : 'IFU/NIU : À compléter',
  ]
    .filter(Boolean)
    .join(' · ');
  const line2 = [
    entreprise.adresse || 'Adresse non renseignée',
    entreprise.telephone ? `Tél : ${entreprise.telephone}` : '',
    entreprise.email || '',
  ]
    .filter(Boolean)
    .join(' · ');
  const line3 = [
    entreprise.banqueNom ? `Banque : ${entreprise.banqueNom}` : 'Banque : À compléter',
    entreprise.ribIban ? `RIB/IBAN : ${entreprise.ribIban}` : 'RIB/IBAN : À compléter',
  ]
    .filter(Boolean)
    .join(' · ');
  return [line1, line2, line3].filter(Boolean);
}

export function generateDocumentCommercialPdf(
  entreprise: Entreprise,
  docData: DocumentCommercial,
  tiers?: Tiers | null
): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    entreprise.nom,
    buildEntrepriseSubtitle(entreprise),
    false
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`${LABEL_BY_DOC_TYPE[docData.type].toUpperCase()} N° ${docData.numero}`, 14, startY + 2);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Date d’émission : ${formatDateFR(docData.dateEmission)}`, 14, startY + 9);
  doc.text(`Date d’échéance : ${formatDateFR(docData.dateEcheance)}`, 14, startY + 14);
  doc.text(`Conditions de paiement : ${docData.conditionsPaiement}`, 14, startY + 19);
  if (docData.docOrigineNumero) {
    doc.text(`Document d’origine : ${docData.docOrigineNumero}`, 14, startY + 24);
  }
  if (docData.referenceFournisseur) {
    doc.text(`Réf. fournisseur : ${docData.referenceFournisseur}`, 14, startY + 29);
  }

  // Bloc Tiers (à droite)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(108, startY + 3, 88, 28, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(docData.flux === 'Vente' ? 'CLIENT' : 'FOURNISSEUR', 112, startY + 9);
  doc.setFontSize(9.5);
  doc.text(docData.tiersNom, 112, startY + 14.5, { maxWidth: 80 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const ifuVal = docData.tiersIfu || tiers?.ifu || 'Non renseigné';
  const rccmVal = docData.tiersRccm || tiers?.rccm || 'Non renseigné';
  doc.text(`IFU/NIU : ${ifuVal} · RCCM : ${rccmVal}`, 112, startY + 20.5, { maxWidth: 80 });
  doc.text(docData.tiersAdresse || tiers?.adresse || tiers?.telephone || '—', 112, startY + 25.5, { maxWidth: 80 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Objet : ${docData.objet}`, 14, startY + 38, { maxWidth: 182 });

  autoTable(doc, {
    startY: startY + 44,
    head: [['Désignation', 'Qté', 'P.U. HT', 'Remise', 'Régime TVA', 'Compte', 'Total HT', 'Total TTC']],
    body: docData.lignes.map((l) => [
      l.designation,
      `${l.quantite}${l.unite ? ` ${l.unite}` : ''}`,
      formatFCFA(l.prixUnitaireHT),
      l.remisePct > 0 ? `${l.remisePct} %` : '—',
      getRegimeTvaLabel(l.regimeTva),
      l.compteImputation,
      formatFCFA(l.montantHT),
      formatFCFA(l.montantTTC),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], fontSize: 7.5 },
    styles: { fontSize: 7.2, cellPadding: 2 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const tableEndY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 6;
  const tvaAccountsUsed = Array.from(
    new Set(
      docData.lignes
        .filter((l) => l.montantTVA > 0)
        .map((l) =>
          docData.flux === 'Vente'
            ? l.compteImputation.startsWith('706') || l.compteImputation.startsWith('758')
              ? '4432'
              : '4431'
            : '4452'
        )
    )
  ).join(' / ');
  const totalsRows: (string | number)[][] = [
    ['Total HT', formatFCFA(docData.totalHT)],
  ];
  if (docData.totalExonere > 0) {
    totalsRows.push(['Dont base exonérée', formatFCFA(docData.totalExonere)]);
  }
  if (docData.totalTauxZero > 0) {
    totalsRows.push(['Dont base taux zéro (0 %)', formatFCFA(docData.totalTauxZero)]);
  }
  totalsRows.push([
    `TVA 18 %${tvaAccountsUsed ? ` (${tvaAccountsUsed})` : ''}`,
    formatFCFA(docData.totalTVA18),
  ]);
  totalsRows.push(['Total TTC', formatFCFA(docData.totalTTC)]);
  if (docData.retenueSourceMontant > 0) {
    totalsRows.push([
      `Retenue à la source (${docData.retenueSourcePct} %)${docData.retenueSourceNature ? ` — ${docData.retenueSourceNature}` : ''}`,
      `- ${formatFCFA(docData.retenueSourceMontant)}`,
    ]);
  }
  totalsRows.push(['NET À PAYER (FCFA)', formatFCFA(docData.netAPayer)]);

  autoTable(doc, {
    startY: tableEndY,
    margin: { left: 108 },
    body: totalsRows,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 52 },
      1: { halign: 'right', fontStyle: 'bold', cellWidth: 36 },
    },
  });

  const afterTotalsY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableEndY + 35) + 8;
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  let cursorY = afterTotalsY;
  doc.text(`Conditions de paiement : ${docData.conditionsPaiement} (échéance le ${formatDateFR(docData.dateEcheance)})`, 14, cursorY);
  cursorY += 4.5;
  if (entreprise.banqueNom || entreprise.ribIban) {
    doc.text(
      `Règlement bancaire : ${[entreprise.banqueNom, entreprise.ribIban].filter(Boolean).join(' · ')}`,
      14,
      cursorY
    );
    cursorY += 4.5;
  }
  if (docData.ecritureComptaPiece) {
    doc.text(`Imputation comptable SYSCOHADA : pièce ${docData.ecritureComptaPiece} · Statut : ${docData.statut}`, 14, cursorY);
    cursorY += 4.5;
  }
  if (docData.notes) {
    doc.text(`Notes : ${docData.notes}`, 14, cursorY, { maxWidth: 182 });
  }

  // Pied de page mentions légales obligatoires
  const legalLines = buildMentionsLegalesFooter(entreprise);
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setDrawColor(226, 232, 240);
  doc.line(14, pageHeight - 24, 196, pageHeight - 24);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  legalLines.forEach((line, idx) => {
    doc.text(line, 14, pageHeight - 19 + idx * 4.2, { maxWidth: 182 });
  });

  doc.save(`${docData.numero.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

export function generateRelanceClientPdf(
  entreprise: Entreprise,
  docData: DocumentCommercial,
  relance: RelanceClient,
  tiers?: Tiers | null
): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Relance de Paiement Client`,
    buildEntrepriseSubtitle(entreprise),
    false
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(`AVIS DE RELANCE NIVEAU ${relance.niveau} — FACTURE ${docData.numero}`, 14, startY + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Date de relance : ${formatDateFR(relance.dateRelance)}`, 14, startY + 12);
  doc.text(`Client : ${docData.tiersNom}`, 14, startY + 18);
  if (tiers?.contactNom || tiers?.telephone) {
    doc.text(
      `À l’attention de : ${[tiers?.contactNom, tiers?.telephone].filter(Boolean).join(' · ')}`,
      14,
      startY + 23
    );
  }

  autoTable(doc, {
    startY: startY + 30,
    head: [['N° Facture', 'Date émission', 'Date échéance', 'Total TTC', 'Solde réclamé (FCFA)']],
    body: [[
      docData.numero,
      formatDateFR(docData.dateEmission),
      formatDateFR(docData.dateEcheance),
      formatFCFA(docData.netAPayer),
      formatFCFA(relance.montantDu),
    ]],
    theme: 'grid',
    headStyles: { fillColor: [194, 65, 12], fontSize: 8.5 },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
  });

  const afterY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120) + 10;
  doc.setFontSize(9.5);
  doc.text(relance.message, 14, afterY, { maxWidth: 182 });

  if (entreprise.banqueNom || entreprise.ribIban) {
    doc.setFont('helvetica', 'bold');
    doc.text('Coordonnées bancaires pour règlement :', 14, afterY + 22);
    doc.setFont('helvetica', 'normal');
    doc.text(`${[entreprise.banqueNom, entreprise.ribIban].filter(Boolean).join(' · ')}`, 14, afterY + 28);
  }

  const legalLines = buildMentionsLegalesFooter(entreprise);
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  legalLines.forEach((line, idx) => {
    doc.text(line, 14, pageHeight - 18 + idx * 4.2, { maxWidth: 182 });
  });

  doc.save(`relance_${docData.numero.replace(/[^a-zA-Z0-9_-]/g, '_')}_N${relance.niveau}.pdf`);
}

export function generateDeclarationTvaPdf(
  entreprise: Entreprise,
  summary: DeclarationTvaMensuelleSummary
): void {
  const doc = new jsPDF();
  const startY = drawCompanyBanner(
    doc,
    entreprise,
    `${entreprise.nom} — Déclaration Mensuelle de TVA`,
    `Période : ${summary.moisLabel} · IFU/NIU : ${entreprise.ifu || 'À compléter'} · Édité le ${formatDateFR(new Date())}`,
    false
  );

  autoTable(doc, {
    startY,
    head: [['Rubrique fiscale (Zone FCFA / SYSCOHADA)', 'Base HT (FCFA)', 'Montant TVA / Taxe (FCFA)']],
    body: [
      ['Chiffre d’affaires taxable à 18 % (net d’avoirs)', formatFCFA(summary.caTaxable18HT), formatFCFA(summary.tvaCollectee)],
      ['  Dont TVA collectée sur biens (443100)', '—', formatFCFA(summary.tvaCollectee4431)],
      ['  Dont TVA collectée sur services (443200)', '—', formatFCFA(summary.tvaCollectee4432)],
      ['Chiffre d’affaires exonéré', formatFCFA(summary.caExonereHT), formatFCFA(0)],
      ['Chiffre d’affaires taux zéro (0 %)', formatFCFA(summary.caTauxZeroHT), formatFCFA(0)],
      ['TOTAL TVA COLLECTÉE (4431 / 4432)', '—', formatFCFA(summary.tvaCollectee)],
      ['Achats & services taxables à 18 % (net d’avoirs)', formatFCFA(summary.achatsTaxables18HT), formatFCFA(summary.tvaDeductible)],
      ['Achats exonérés ou taux zéro', formatFCFA(summary.achatsExoneresOuZeroHT), formatFCFA(0)],
      ['TOTAL TVA DÉDUCTIBLE (4452 / 4454)', '—', formatFCFA(summary.tvaDeductible)],
      ['TVA NETTE À PAYER (4441)', '—', formatFCFA(summary.tvaNetteAPayer)],
      ['CRÉDIT DE TVA À REPORTER (4441)', '—', formatFCFA(summary.creditTvaAReporter)],
      ['Retenues à la source subies (Ventes — 4478)', '—', formatFCFA(summary.retenuesSubiesVentes)],
      ['Retenues à la source effectuées (Achats — 4478)', '—', formatFCFA(summary.retenuesEffectueesAchats)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 3 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right', fontStyle: 'bold' } },
  });

  const afterY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180) + 10;
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Contrôle Grand-Livre (${summary.moisLabel}) : TVA collectée comptable = ${formatFCFA(summary.tvaCollecteeCompta)} (4431 : ${formatFCFA(summary.tvaCollectee4431Compta)} · 4432 : ${formatFCFA(summary.tvaCollectee4432Compta)}) · TVA déductible comptable = ${formatFCFA(summary.tvaDeductibleCompta)}`,
    14,
    afterY
  );
  doc.text(
    'Mention : Hypothèses TVA (18 %, comptes 4431/4432/4452/4441) et retenues à la source (4478) à faire valider par votre expert-comptable avant dépôt fiscal.',
    14,
    afterY + 6,
    { maxWidth: 182 }
  );

  doc.save(`declaration_tva_${summary.mois}.pdf`);
}


