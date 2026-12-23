/**
 * La section Revenus et charges fixes (#364, règle des sections, D94), telle que l'interface la
 * saisit : pour chacun des deux genres, la ligne d'un flux et sa correction sur place — nom, montant,
 * jour ou date de la première occurrence, « Tous les », unité, compte (D47) — ; son retrait ; les
 * raccourcis de l'exemple, chacun avec toutes ses versions (D46, D51, `suggestedFlow`) ; le formulaire
 * d'ajout avec ses aides (#214) ; le garnissage d'un projet vierge ; et le texte qui explique ce genre
 * de flux. Ce qu'elle écrit et ce qu'elle refuse est au cœur (`IncomeChargesSection`, #544), que les
 * commandes du cœur emploient aussi ; ici ne restent que les textes, la saisie en cours, en texte, et
 * les erreurs affichées.
 *
 * Une correction qui change le budget des périodes closes attend sa réponse (#676) : elle se garde ici, par
 * flux, et la ligne la montre ; rien ne s'écrit avant. La suppression d'un flux qui a un passé de même (#682).
 *
 * Ce qui change d'un endroit à l'autre se donne à la construction : la destination des écritures (le
 * brouillon de l'assistant, #210, ou le projet). Le garnissage d'office ne se fait que sur demande de
 * l'endroit (`garnir`), que l'assistant seul fait (D46). Les champs avancés du formulaire d'ajout
 * (`avancees`) ne servent qu'à l'endroit qui les montre (D59).
 */
import {
  ALL_MONTHS,
  INCOME_CHARGE_RULES,
  IncomeChargesSection,
  type FlowAdvancedEntry,
  type FlowAdvancedFields,
  type FlowChange,
  type FlowQuestion,
  type FlowRemovalQuestion,
  type FlowWrite,
  type FlowsTarget,
  type ISODate,
  type Id,
  type PastAnswer,
  type PeriodUnit,
  type PlannedFlow,
  type RemovalAnswer,
  type Tirelire,
} from '@tirelire/core';
import { montantAide, type AideFlux, type FluxPropose } from './aides';
import { centsToInput, inputToCents } from './format';

/** Où la section lit et écrit : le brouillon de l'assistant, ou le projet. */
export type DestinationDesFlux = FlowsTarget;

/** Les deux genres de la section. */
export type GenreDeFlux = 'income' | 'fixedCharge';

/** Ce que la section dit de chaque genre : le titre de ses lignes dans l'assistant, le texte qui l'explique, ses refus. */
export const GENRES_DE_FLUX: Record<GenreDeFlux, { titre: string; explication: string; sansNom: string; jourParDefaut: number }> = {
  income: {
    titre: "Rentrées d'argent",
    explication: 'Déclarez ce qui rentre, avec la date à laquelle ça tombe. Le montant se saisit en positif.',
    ...INCOME_CHARGE_RULES.income,
  },
  fixedCharge: {
    titre: 'Charges fixes',
    explication:
      'Loyer, abonnements, mensualités : le montant est connu et il part chaque mois. Pas besoin de réserve — il suffit que le plan sache que cet argent est déjà engagé.',
    ...INCOME_CHARGE_RULES.fixedCharge,
  },
};

/** Un revenu saisonnier (#626), sa case décochée au départ : son total de l'année, ses mois, et le compte où son argent attend, « Peu importe » d'abord. */
export type SaisieDeSaison = { saisonnier?: boolean | undefined; total?: string | undefined; mois?: number[] | undefined; attendSur?: string | undefined };

/**
 * Les champs du formulaire d'ajout. Le nom et le montant se saisissent, et leur aide est un texte
 * indicatif ; les autres champs, tant qu'on n'y a pas touché (`undefined`), prennent la valeur de la
 * ligne d'aide (#214). `repartir` : la case « Le répartir sur l'année » d'un revenu (#587), décochée au départ.
 */
export type SaisieDeFlux = { name: string; amount: string; interval?: string | undefined; unit?: PeriodUnit | undefined; day?: string | undefined; date?: string | undefined; accountId?: string | undefined; repartir?: boolean | undefined } & SaisieDeSaison;

/** Les champs avancés du formulaire d'ajout, saisis en texte ou cochés ; `undefined` : la valeur de la ligne d'aide (D43, #214). */
export type SaisieAvancee = {
  categoryId?: string | undefined;
  dateWindowDays?: string | undefined;
  toleranceAbs?: string | undefined;
  tolerancePct?: string | undefined;
  labelPattern?: string | undefined;
  activeFrom?: string | undefined;
  activeTo?: string | undefined;
  variable?: boolean | undefined;
  locks?: boolean | undefined;
  months?: number[] | undefined;
};
/** Ce que montrent les champs avancés : ce qu'on y a posé, sinon la valeur de la ligne d'aide. */
export type ValeursAvancees = {
  categoryId: string;
  dateWindowDays: string;
  toleranceAbs: string;
  tolerancePct: string;
  labelPattern: string;
  activeFrom: string;
  activeTo: string;
  variable: boolean;
  locks: boolean;
  /** Les mois cochés du champ « Mois » (#550). */
  months: number[];
};
/** Les champs avancés d'un flux (D59), tels que les formulaires de l'écran les montrent : des textes, des cases. */
export type ChampsAvancesDuFlux = ValeursAvancees;

/** Les champs avancés lus de leur saisie en texte, pour le cœur. */
export function champsAvancesLus(v: ValeursAvancees): FlowAdvancedFields {
  const tolAbs = inputToCents(v.toleranceAbs);
  return {
    categoryId: v.categoryId,
    dateWindowDays: Number(v.dateWindowDays),
    ...(tolAbs !== undefined ? { toleranceAbs: tolAbs } : {}),
    ...(v.tolerancePct.trim() ? { tolerancePct: Number(v.tolerancePct) } : {}),
    labelPattern: v.labelPattern,
    activeFrom: v.activeFrom,
    activeTo: v.activeTo,
    variable: v.variable,
    locks: v.locks,
    months: [...v.months],
  };
}

/** Les champs avancés d'un flux, mis en texte pour son panneau. */
export function champsAvancesMontres(v: FlowAdvancedFields): ValeursAvancees {
  return {
    categoryId: v.categoryId,
    dateWindowDays: String(v.dateWindowDays),
    toleranceAbs: centsToInput(v.toleranceAbs),
    tolerancePct: v.tolerancePct !== undefined ? String(v.tolerancePct) : '',
    labelPattern: v.labelPattern,
    activeFrom: v.activeFrom,
    activeTo: v.activeTo,
    variable: v.variable,
    locks: v.locks,
    months: [...(v.months ?? ALL_MONTHS)],
  };
}

const vide = (): Record<GenreDeFlux, SaisieDeFlux> => ({ income: { name: '', amount: '' }, fixedCharge: { name: '', amount: '' } });
const nombre = (v: string | undefined) => (v === undefined ? undefined : Number(v));

export class SectionRevenusCharges {
  readonly #d: DestinationDesFlux;
  readonly #c: IncomeChargesSection;
  constructor(destination: DestinationDesFlux) {
    this.#d = destination;
    this.#c = new IncomeChargesSection(destination);
  }

  // --- Lecture ---
  get flows(): PlannedFlow[] {
    return this.#c.flows;
  }
  get accounts() {
    return this.#c.accounts;
  }
  get tirelires() {
    return this.#c.tirelires;
  }
  get comptesOuverts() {
    return this.#c.comptesOuverts;
  }
  readonly comptesDeLaLigne = (f: PlannedFlow) => this.#c.comptesDeLaLigne(f);
  get asOf(): ISODate {
    return this.#d.asOf;
  }
  readonly deGenre = (genre: GenreDeFlux) => this.#c.deGenre(genre);

  // --- Raccourcis de l'exemple (D43, D46, D51) ---
  get propositions() {
    return this.#c.propositions;
  }
  readonly exemple = (genre: GenreDeFlux): FluxPropose[] => this.#c.exemple(genre);
  readonly dejaPris = (nom: string) => this.#c.dejaPris(nom);
  readonly restants = (genre: GenreDeFlux): FluxPropose[] => this.#c.restants(genre);
  readonly montantDuRaccourci = (g: FluxPropose) => this.#c.montantDuRaccourci(g);
  readonly compteNomme = (nom: string) => this.#c.compteNomme(nom);
  readonly compteNommeOuPrincipal = (nom?: string) => this.#c.compteNommeOuPrincipal(nom);
  readonly compteDuFlux = (p: Parameters<IncomeChargesSection['compteDuFlux']>[0]) => this.#c.compteDuFlux(p);
  readonly appliquer = (g: FluxPropose, genre: GenreDeFlux) => this.#c.appliquer(g, genre);
  garnir(genre: GenreDeFlux) {
    this.#c.garnir(genre);
  }

  // --- Formulaire d'ajout et ses aides (#214) ---
  saisies = $state<Record<GenreDeFlux, SaisieDeFlux>>(vide());
  avancees = $state<Record<GenreDeFlux, SaisieAvancee>>({ income: {}, fixedCharge: {} });
  erreurs = $state<Record<GenreDeFlux, string>>({ income: '', fixedCharge: '' });
  readonly aide = (genre: GenreDeFlux): AideFlux | undefined => this.#c.aide(genre);
  /** L'aide du montant, comme on le saisit. */
  readonly aideDuMontant = (genre: GenreDeFlux): string | undefined => {
    const a = this.aide(genre);
    return a ? montantAide(a.amount) : undefined;
  };
  /** Ce que montrent les champs sans texte indicatif : ce qu'on y a posé, sinon la valeur de la ligne d'aide. */
  readonly valeurs = (genre: GenreDeFlux) => {
    const s = this.saisies[genre];
    const v = this.#c.valeurs(genre, { unit: s.unit, date: s.date, accountId: s.accountId });
    return { interval: s.interval ?? String(v.interval), unit: v.unit, day: s.day ?? String(v.day), date: v.date, accountId: v.accountId };
  };
  /** Ce que la saisie en cours donne au cœur. */
  #saisieLue(genre: GenreDeFlux) {
    const s = this.saisies[genre];
    return { name: s.name, amount: inputToCents(s.amount), interval: nombre(s.interval), unit: s.unit, day: nombre(s.day), date: s.date, accountId: s.accountId, ...(genre === 'income' && s.saisonnier ? { seasonal: true, annualTotal: inputToCents(s.total ?? ''), months: s.mois ?? [], waitAccountId: s.attendSur ?? '' } : {}) };
  }
  /** Ce que dit le formulaire d'un revenu saisonnier (#626) : sa part par période et le total qui résulte de ses mois ; rien tant qu'il se refuse. */
  readonly saisonSaisie = (genre: GenreDeFlux) => this.#c.saisonSaisie(this.#saisieLue(genre));
  readonly totalSaisi = (genre: GenreDeFlux) => inputToCents(this.saisies[genre].total ?? '');
  /** La case « Le répartir sur l'année » du formulaire (#587) : ce qu'elle donnerait par période ; rien quand elle ne se propose pas. */
  readonly repartitionSaisie = (genre: GenreDeFlux, avances = false) =>
    this.#c.repartitionSaisie(genre, this.#saisieLue(genre), avances ? this.#c.valeursAvancees(genre, this.#avanceesLues(genre)) : undefined);
  /** Les aides des champs avancés qui montrent un texte indicatif : la tolérance en euros et le motif de la ligne d'aide. */
  readonly aidesAvancees = (genre: GenreDeFlux): { toleranceAbs: string | undefined; labelPattern: string | undefined } => {
    const v = this.aide(genre)?.version;
    return { toleranceAbs: v?.amountTolerance?.abs !== undefined ? montantAide(v.amountTolerance.abs) : undefined, labelPattern: v?.labelPattern };
  };
  /** La saisie des champs avancés, lue pour le cœur : un champ auquel on n'a pas touché reste à la ligne d'aide. */
  #avanceesLues(genre: GenreDeFlux): FlowAdvancedEntry {
    const s = this.avancees[genre];
    const tolAbs = s.toleranceAbs === undefined ? undefined : inputToCents(s.toleranceAbs);
    return {
      categoryId: s.categoryId,
      dateWindowDays: nombre(s.dateWindowDays),
      ...(tolAbs !== undefined ? { toleranceAbs: tolAbs } : {}),
      ...(s.tolerancePct !== undefined ? { tolerancePct: s.tolerancePct.trim() ? Number(s.tolerancePct) : undefined } : {}),
      labelPattern: s.labelPattern,
      activeFrom: s.activeFrom,
      activeTo: s.activeTo,
      variable: s.variable,
      locks: s.locks,
      months: s.months,
    };
  }
  /** Ce que montrent les champs avancés (D59) : ce qu'on y a posé, sinon la valeur de la ligne d'aide. */
  readonly valeursAvancees = (genre: GenreDeFlux): ValeursAvancees => {
    const s = this.avancees[genre];
    const v = this.#c.valeursAvancees(genre, this.#avanceesLues(genre));
    return { ...champsAvancesMontres(v), dateWindowDays: s.dateWindowDays ?? String(v.dateWindowDays), toleranceAbs: s.toleranceAbs ?? '', tolerancePct: s.tolerancePct ?? (v.tolerancePct !== undefined ? String(v.tolerancePct) : '') };
  };
  /** Rouvre le formulaire d'un genre vide, ses champs revenus à la ligne d'aide. */
  vider(genre: GenreDeFlux) {
    this.saisies[genre] = { name: '', amount: '' };
    this.avancees[genre] = {};
    this.erreurs[genre] = '';
  }

  /**
   * Ajoute le flux saisi, du genre du formulaire (le cœur dit ce qu'il crée et ce qu'il refuse), avec
   * les champs avancés quand l'endroit les montre (`avances`). Rend vrai s'il est ajouté.
   */
  ajouter(genre: GenreDeFlux, avances = false): boolean {
    const s = this.saisies[genre];
    const r = this.#c.ajouter(
      genre,
      // Une case cochée, puis retirée du formulaire par un autre rythme, ne répartit rien.
      { ...this.#saisieLue(genre), spread: !!s.repartir && !!this.repartitionSaisie(genre, avances) },
      avances ? this.#c.valeursAvancees(genre, this.#avanceesLues(genre)) : undefined,
    );
    if (!r.ok) return void (this.erreurs[genre] = r.message), false;
    // Le raccourci d'une ligne d'aide recopiée remet le formulaire à neuf ; un flux saisi garde ses autres champs.
    this.saisies[genre] = r.shortcut ? { name: '', amount: '' } : { ...s, name: '', amount: '', date: undefined, repartir: undefined, saisonnier: undefined, total: undefined, mois: undefined, attendSur: undefined };
    this.erreurs[genre] = '';
    return true;
  }

  // --- La ligne : correction sur place (D43, D47), retrait ---
  renommer(f: PlannedFlow, v: string) {
    this.#c.renommer(f, v);
  }
  /** Le signe est porté par le genre du flux, pas par la saisie. */
  changerMontant(f: PlannedFlow, v: string) {
    const c = inputToCents(v);
    if (c !== undefined) this.#changer(f, { amount: c });
  }
  changerDate(f: PlannedFlow, v: string) {
    if (v) this.#changer(f, { anchorDate: v });
  }
  changerRythme(f: PlannedFlow, champ: 'interval' | 'unit', v: string) {
    this.#changer(f, champ === 'interval' ? { interval: Number(v) } : { unit: v as PeriodUnit });
  }
  changerCompte(f: PlannedFlow, v: string) {
    if (v) this.#changer(f, { accountId: v });
  }
  changerJour(f: PlannedFlow, v: string) {
    this.#changer(f, { anchorDate: this.#c.dateDuJour(this.vu(f), Number(v)) });
  }

  // --- Depuis quand la correction vaut (#676) : une seconde correction de la même ligne s'ajoute à celle qui attend ---
  attente = $state<Record<string, FlowChange>>({});
  /** Le flux tel que sa ligne le montre : avec la correction qui attend sa réponse. */
  readonly vu = (f: PlannedFlow): PlannedFlow => {
    const c = this.attente[f.id];
    return c ? this.#c.ligneCorrigee(f, c) : f;
  };
  /** La question que la ligne d'un flux attend, ou rien. */
  readonly questionDe = (f: PlannedFlow): FlowQuestion | undefined => {
    const c = this.attente[f.id];
    return c ? this.#c.questionDe(f, c) : undefined;
  };
  repondre(f: PlannedFlow, r: PastAnswer) {
    const c = this.attente[f.id];
    if (c) this.#corriger(f, c, r);
  }
  /** « Annuler », ou quitter : la ligne revient à ce qui est enregistré, sans rien écrire. */
  abandonner(id: Id) {
    delete this.attente[id];
    delete this.retrait[id];
  }
  #corriger(f: PlannedFlow, c: FlowChange, r?: PastAnswer) {
    const fait = this.#c.corriger(f, c, r);
    if (fait.ok) this.abandonner(f.id);
    else if (fait.question) this.attente[f.id] = c;
  }
  #changer(f: PlannedFlow, c: FlowChange) {
    delete this.retrait[f.id];
    this.#corriger(f, { ...this.attente[f.id], ...c });
  }
  /** Le panneau des champs avancés (D59) : la ligne qu'il écrirait, ou son refus. */
  readonly ligneDuPanneau = (f: PlannedFlow, genre: GenreDeFlux, v: ValeursAvancees) => this.#c.ligneDuPanneau(f, genre, champsAvancesLus(v));
  /** Écrit la ligne d'un panneau, celui d'une échéance ou d'un virement compris ; sans réponse, rend la question quand elle se pose. */
  enregistrerLigne(f: PlannedFlow, row: PlannedFlow, r?: PastAnswer): FlowWrite {
    const fait = this.#c.enregistrerLigne(f, row, r);
    if (fait.ok) this.abandonner(f.id);
    else if (fait.question) delete this.retrait[f.id];
    return fait;
  }

  // --- Le revenu saisonnier (#626) ---
  readonly saison = (f: PlannedFlow) => this.#c.saison(f);
  /** Corrige le total de l'année, ou les mois, d'un revenu saisonnier ; rend le refus, ou rien. */
  changerTotal(f: PlannedFlow, v: string): string {
    delete this.retrait[f.id];
    return this.#c.corrigerSaison(f, { annualTotal: inputToCents(v) });
  }
  changerMois(f: PlannedFlow, mois: number[]): string {
    delete this.retrait[f.id];
    return this.#c.corrigerSaison(f, { months: mois });
  }

  // --- Répartir un revenu sur l'année (#587) ---
  readonly repartition = (f: PlannedFlow) => this.#c.repartition(f);
  /** Ce que montre la case : ce qui est enregistré, ou la réponse attendue sur elle (#676). */
  readonly caseRepartie = (f: PlannedFlow): boolean => this.attente[f.id]?.spread ?? this.repartition(f)?.status === 'spread';
  repartir(f: PlannedFlow, oui: boolean) {
    this.#changer(f, { spread: oui });
  }
  readonly comptesDAttente = (t: Tirelire) => this.#c.comptesDAttente(t);
  readonly attendEnUnLieu = (t: Tirelire) => this.#c.attendEnUnLieu(t);
  changerCompteDAttente(f: PlannedFlow, v: string) {
    this.#c.changerCompteDAttente(f, v);
  }

  // --- Supprimer ---
  /** Les flux dont la suppression attend sa réponse (#682) : une ligne, une seule question. */
  retrait = $state<Record<string, boolean>>({});
  /** La question de suppression que la ligne d'un flux attend, ou rien. */
  readonly questionDeRetrait = (f: PlannedFlow): FlowRemovalQuestion | undefined => (this.retrait[f.id] ? this.#c.questionDeRetrait(f) : undefined);
  /**
   * Supprime le flux, ou, s'il a un passé, pose sa question sur sa ligne sans rien écrire (#682) : la correction qui y
   * attendait sa réponse est abandonnée. `confirmer` est l'accord que l'endroit demande avant de supprimer sans
   * question : l'écran Flux prévus le demande, l'assistant non.
   */
  retirer(f: PlannedFlow, confirmer: () => boolean = () => true) {
    if (this.#c.questionDeRetrait(f)) {
      this.abandonner(f.id);
      this.retrait[f.id] = true;
      return;
    }
    if (!confirmer()) return;
    this.abandonner(f.id);
    this.#c.retirer(f);
  }
  repondreAuRetrait(f: PlannedFlow, r: RemovalAnswer) {
    this.abandonner(f.id);
    this.#c.retirer(f, r);
  }
}
