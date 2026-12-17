import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BulletinPaie,
  Conge,
  EcritureComptable,
  Entreprise,
  formatDateFR,
  formatDateTimeFR,
  formatFCFA,
  getMonthLabelFR,
  PassageGuerite,
  Salarie,
  SalarieComplet,
} from '../types';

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
    entreprise.ifu ? `IFU/NINEA: ${entreprise.ifu}` : '',
    entreprise.rccm ? `RCCM: ${entreprise.rccm}` : '',
  ].filter(Boolean);
  return parts.join(' · ') || 'S.I.G.R.H · Solution Intégrée de Gestion des Ressources Humaines';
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
  doc.text(`Mode de paiement : ${b.modePaiement}`, 125, startY + 15);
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
    ['Impôt sur le Revenu (IRPP progressif)', formatFCFA(b.baseImposableIrpp), '—', formatFCFA(b.irpp)],
    ['Autres retenues / avances', '—', '—', formatFCFA(b.autresRetenues)],
  ];

  autoTable(doc, {
    startY: startY + 28,
    head: [['Rubrique', 'Base / Qté', 'Gains (FCFA)', 'Retenues (FCFA)']],
    body: bodyRows,
    theme: 'grid',
    headStyles: { fillColor: [39, 81, 149], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180) + 8;

  doc.setDrawColor(4, 120, 87);
  doc.setFillColor(236, 253, 245);
  doc.rect(14, finalY, 182, 24, 'FD');

  doc.setTextColor(6, 78, 59);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`NET À PAYER : ${formatFCFA(b.netAPayer)}`, 18, finalY + 9);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Charges patronales CNSS (${entreprise.parametres.cnssEmployeurPct} %) : ${formatFCFA(b.cnssEmployeur)}  ·  Coût total employeur : ${formatFCFA(b.coutEmployeur)}`,
    18,
    finalY + 17
  );

  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9);
  doc.text('Mention obligatoire : Calcul indicatif selon barème paramétré — À faire valider par votre comptable.', 14, finalY + 33);

  doc.setTextColor(100, 116, 139);
  doc.text('Signature Employeur', 20, finalY + 48);
  doc.text('Signature Salarié', 150, finalY + 48);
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
