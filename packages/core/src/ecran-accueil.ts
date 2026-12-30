/**
 * Ce que l'accueil réunit (#987) : l'état au jour de lecture des tirelires et des comptes, et ce qui attend.
 * Rien ne s'y calcule une seconde fois (D101, D89, principe 13) : les soldes, les manques et les dates sont
 * ceux de « Où j'en suis » pour la période en cours, ce que chaque tirelire a réuni celui de ses « Prochaines échéances »
 * et de ses « Objectifs » (#1043), les nombres ceux des listes où l'accueil mène. Ces
 * fonctions choisissent et rangent. Rien ne s'écrit (I10).
 */
import { forecastFromReading } from './ecran-bilan.js';
import { listedOperations } from './ecran-operations.js';
import type { ForecastBalance, Shortfall } from './forecast.js';
import { enLecture } from './lecture-gardee.js';
import type { Cents, Id, ISODate, Ledger } from './model.js';
import { bilanPeriods } from './reserves.js';
import { readTirelireGauges, type TirelireGauge } from './rapport.js';
import { transfersAwaiting } from './virements-a-confirmer.js';

export interface HomeBalance {
  id: Id;
  name: string;
  /** Le solde réel à la date de lecture. */
  balance: Cents;
  /** Le manque que « Où j'en suis » dit pour la période en cours. */
  shortfall?: Shortfall;
}

export interface HomeTirelire extends HomeBalance {
  /**
   * Ce qu'elle a réuni face à ce qu'elle doit contenir, par un seul de ses besoins (#1043) ; absent quand aucun n'a de
   * montant à réunir. `alreadySaid` : `shortfall` dit déjà le même manque, à la même date.
   */
  gauge?: TirelireGauge & { alreadySaid: boolean };
}

export interface HomeAccount extends HomeBalance {
  /** La date jusqu'à laquelle le solde est connu par un relevé ; absente sans opération importée. */
  knownUntil?: ISODate;
}

export interface Home {
  /** Le nombre d'opérations de la liste « Non traitées ». */
  untreated: number;
  /** Les points à faire des virements entre comptes à confirmer. */
  transfersToConfirm: number;
  /** Les tirelires, celles en manque en tête, la date la plus proche d'abord. */
  tirelires: HomeTirelire[];
  /** La somme de leurs soldes. */
  tirelireTotal: Cents;
  /** Les comptes au solde connu, ceux en manque en tête. */
  accounts: HomeAccount[];
  /** Le nombre des comptes au solde inconnu. */
  unknownAccounts: number;
}

const line = (b: ForecastBalance): HomeBalance => ({ id: b.id, name: b.name, balance: b.start, ...(b.shortfall ? { shortfall: b.shortfall } : {}) });

/** Ceux en manque d'abord, la date la plus proche en tête ; les autres gardent leur ordre. */
const shortfallsFirst = <T extends HomeBalance>(list: T[]): T[] =>
  [...list].sort((a, b) => (a.shortfall?.date ?? '9999-99-99').localeCompare(b.shortfall?.date ?? '9999-99-99'));

export function readHome(ledger: Ledger, today: ISODate): Home {
  return enLecture(ledger, () => lireLAccueil(ledger, today));
}

function lireLAccueil(ledger: Ledger, today: ISODate): Home {
  // Le calcul de « Où j'en suis » pour la période en cours, sans les alertes que l'accueil ne montre pas.
  const forecast = forecastFromReading(ledger, bilanPeriods(ledger, today)[0]!, today);
  const gauges = readTirelireGauges(ledger, today);
  const tirelires = shortfallsFirst(
    forecast.tirelires.map((b): HomeTirelire => {
      const gauge = gauges.get(b.id);
      const alreadySaid = !!gauge && gauge.shortfall > 0 && b.shortfall?.date === gauge.dueDate && b.shortfall?.amount === -gauge.shortfall;
      return { ...line(b), ...(gauge ? { gauge: { ...gauge, alreadySaid } } : {}) };
    }),
  );
  const awaiting = transfersAwaiting(ledger, today);
  return {
    untreated: listedOperations(ledger, { filter: 'untreated', periodOnly: false, today }).length,
    transfersToConfirm: awaiting.pairs.length + awaiting.accounts.length,
    tirelires,
    tirelireTotal: tirelires.reduce((s, t) => s + t.balance, 0),
    accounts: shortfallsFirst(forecast.accounts.filter((a) => !a.unknownBalance).map((a): HomeAccount => ({ ...line(a), ...(a.knownUntil ? { knownUntil: a.knownUntil } : {}) }))),
    unknownAccounts: forecast.accounts.filter((a) => a.unknownBalance).length,
  };
}
