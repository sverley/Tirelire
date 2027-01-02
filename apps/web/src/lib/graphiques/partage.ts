/** Le partage des revenus d'une période (#629, #475) : les parts des totaux que le cœur rend, et leur motif. */
export interface TotauxDuPlan {
  incomes: number;
  fixedCharges: number;
  funded: number;
  margin: number;
}

export const partsDesRevenus = (t: TotauxDuPlan) => [
  { cle: 'charges', nom: 'Charges fixes', montant: t.fixedCharges, motif: 'hachure' },
  { cle: 'dotations', nom: 'Mises de côté couvertes', montant: t.funded, motif: 'plein' },
  { cle: 'marge', nom: 'Reste disponible', montant: t.margin, motif: 'creux' },
];

/** Une part négative, ou des revenus nuls, ne se partagent pas : les montants restent, sans barre. */
export const partageDessinable = (t: TotauxDuPlan) => t.incomes > 0 && partsDesRevenus(t).every((p) => p.montant >= 0);
