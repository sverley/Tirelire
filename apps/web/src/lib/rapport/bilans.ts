/**
 * Les bilans que l'onglet Bilan affiche, un à la fois (#895, D101) : un rapport selon un patron, ou l'une des trois
 * lectures « En détail ». Ce que l'appareil retient d'une lecture est sous un nom qu'aucun patron ne porte.
 */
import { hasImportedOperations, readDetectedSeries, readTirelireProposals, readToAdjust, type ISODate, type Ledger } from '@tirelire/core';
import { propositionsProposees } from '../propositionsEcartees.svelte';
import { seriesProposees } from '../seriesEcartees.svelte';

export type Lecture = 'situation' | 'ajuster' | 'depense';

export const LECTURES: ReadonlyArray<{ id: Lecture; titre: string; phrase: string }> = [
  { id: 'situation', titre: 'Où j’en suis', phrase: 'Les soldes, ce qui est attendu et l’avancement des objectifs d’épargne.' },
  { id: 'ajuster', titre: 'À ajuster', phrase: 'Les points à régler et les changements proposés au budget.' },
  { id: 'depense', titre: 'Ce qui a été dépensé', phrase: 'Les dépenses par période et par catégorie, face au budget.' },
];

export const titreDeLecture = (l: Lecture): string => LECTURES.find((x) => x.id === l)!.titre;

export const repereDeLecture = (l: Lecture): string => `lecture:${l}`;

export const lectureRetenue = (repere: string | undefined): Lecture | undefined => LECTURES.find((l) => repereDeLecture(l.id) === repere)?.id;

/** « À ajuster », lu au cœur (#473, point 3), et son nombre de points, séries et tirelires proposées comprises. */
export function pointsAAjuster(ledger: Ledger, asOf: ISODate) {
  const aAjuster = readToAdjust(ledger, asOf);
  const hasImported = hasImportedOperations(ledger);
  const series = hasImported ? readDetectedSeries(ledger, asOf) : undefined;
  const proposes = series ? seriesProposees(series.series).length + propositionsProposees(readTirelireProposals(ledger, asOf, series).proposals).length : 0;
  return { aAjuster, hasImported, nombre: aAjuster.count + proposes };
}
