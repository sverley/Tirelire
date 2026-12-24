/**
 * L'affichage de chaque bloc du catalogue (#629, points 3 et 4). La table est typée sur le catalogue : un bloc
 * nouveau sans affichage ne compile pas, et un test le dit.
 */
import type { Component } from 'svelte';
import type { ReportBlock, ReportBlockId } from '@tirelire/core';
import type { Gestes } from './gestes';
import Ajustements from './Ajustements.svelte';
import AttendusDuRapport from './AttendusDuRapport.svelte';
import BudgetFaceAuReel from './BudgetFaceAuReel.svelte';
import Depenses from './Depenses.svelte';
import Echeances from './Echeances.svelte';
import EvolutionTirelires from './EvolutionTirelires.svelte';
import Objectifs from './Objectifs.svelte';
import Repartition from './Repartition.svelte';
import SyntheseDuree from './SyntheseDuree.svelte';
import VersementsReguliers from './VersementsReguliers.svelte';
import VirementsAConfirmer from './VirementsAConfirmer.svelte';
import VirementsPermanents from './VirementsPermanents.svelte';
import VirementsUneFois from './VirementsUneFois.svelte';

/** Un bloc qui a conclu : ses valeurs. */
export type BlocLu<I extends ReportBlockId> = Extract<ReportBlock, { block: I; status: 'read' }>;

/** Ce que reçoit l'affichage d'un bloc : le bloc tel que le cœur le rend, et ses gestes. */
export interface PropsDuBloc<I extends ReportBlockId> {
  bloc: BlocLu<I>;
  gestes: Gestes;
}

export const AFFICHAGES: { readonly [I in ReportBlockId]: Component<PropsDuBloc<I>> } = {
  incomeSplit: Repartition,
  standingTransfers: VirementsPermanents,
  oneOffTransfers: VirementsUneFois,
  upcomingDueDates: Echeances,
  goalProgress: Objectifs,
  durationTotals: SyntheseDuree,
  tirelireTransfers: EvolutionTirelires,
  regularTransfers: VersementsReguliers,
  categorySpending: Depenses,
  budgetComparison: BudgetFaceAuReel,
  transfersToConfirm: VirementsAConfirmer,
  missingFlows: AttendusDuRapport,
  adjustments: Ajustements,
};
