/**
 * Le geste de chaque avertissement du budget (#548) : il mène à l'endroit qui le corrige, ouvert sur ce que
 * l'avertissement nomme. Aucun n'écrit ni ne bloque (I10). Au Plan, il ouvre l'écran ; au résumé de l'assistant, une
 * étape. La marge négative n'en a pas : les besoins non couverts qui la suivent portent chacun le leur.
 */
import { NEED_KIND_OF_GENRE, alive, placementsDemandes, recordedOrders, type Ledger, type Need, type Period, type Plan, type PlanWarningAlert } from '@tirelire/core';
import { montrerLaCible } from './actions';
import { app } from './state.svelte';

export interface GesteDAvertissement {
  texte: string;
  /** Son nom pour un lecteur d'écran : le texte, puis le besoin ou le compte. */
  nom: string;
  aller: () => void;
}

const nomDuBesoin = (a: { needName?: string; tirelireName: string }) =>
  a.needName && a.needName !== a.tirelireName ? `« ${a.needName} » dans « ${a.tirelireName} »` : `« ${a.tirelireName} »`;
const geste = (texte: string, aller: () => void, quoi?: string): GesteDAvertissement => ({ texte, nom: quoi ? `${texte} : ${quoi}` : texte, aller });
const nomDeLOrdre = (a: Extract<PlanWarningAlert, { code: 'bankOrderDrift' | 'bankOrderPartDrift' }>) =>
  `${a.code === 'bankOrderDrift' && a.flowName !== undefined ? `« ${a.flowName} » ` : ''}vers « ${a.accountName} »${a.code === 'bankOrderPartDrift' ? `, part de « ${a.tirelireName} »` : ''}`;
const ordresVers = (ledger: Ledger, plan: Plan, accountId: string) => {
  const t = plan.transfers.find((x) => x.accountId === accountId);
  return t ? recordedOrders(ledger, t) : [];
};

/** Au Plan, sur la période regardée : le retour y ramène (points 1, 4 et 5). */
export function gesteDuPlan(a: PlanWarningAlert, plan: Plan, periode: Period): GesteDAvertissement | undefined {
  switch (a.code) {
    case 'noIncome':
      return geste('Ajouter un revenu', () => app.corriger('flows', periode, { quoi: 'revenu' }));
    case 'unfunded':
    case 'reduced': {
      const id = a.needId;
      if (id) return geste('Modifier cet objectif', () => app.corriger('tirelires', periode, { quoi: 'besoin', id }), nomDuBesoin(a));
      return geste(
        'Voir dans « À ajuster »',
        () => {
          app.groupeDuBilan = { groupe: 'ajuster' };
          app.corriger('review', periode, { quoi: 'ajuster' });
        },
        nomDuBesoin(a),
      );
    }
    case 'belowCushion':
      return geste('Changer le minimum à garder', () => app.corriger('settings', periode, { quoi: 'marge' }));
    case 'bankOrderDrift':
    case 'bankOrderPartDrift': {
      const [premier, ...autres] = ordresVers(app.ledger, plan, a.accountId);
      // Des ordres rangés se lisent et se corrigent sur la carte de leur compte (#844, point 12).
      const ranges = plan.transfers.find((x) => x.accountId === a.accountId)?.ranged;
      if (premier && autres.length && !ranges) return geste('Voir ces ordres', () => app.corriger('flows', periode, { quoi: 'ordre', id: (a.code === 'bankOrderDrift' && a.flowId) || premier.id }), nomDeLOrdre(a));
      return geste('Voir cet ordre', () => montrerLaCible('data-compte-plan', a.accountId), nomDeLOrdre(a));
    }
    case 'tirelireInNoOrder':
      return geste('Voir ces ordres', () => montrerLaCible('data-compte-plan', a.accountId), `« ${a.tirelireName} » vers « ${a.accountName} »`);
    case 'closedAccountPlacement':
      return geste('Modifier son placement', () => app.corriger('tirelires', periode, { quoi: 'placement', id: a.tirelireId }), `« ${a.tirelireName} »`);
    case 'closedAccountFlow':
      return geste('Modifier ce flux', () => app.corriger('flows', periode, { quoi: 'flux', id: a.flowId }), `« ${a.flowName} »`);
    default:
      return undefined;
  }
}

type Etape = 'accounts' | 'income' | 'fixed' | 'everyday' | 'periodic' | 'savings' | 'summary';
const etapeDuBesoin = (n: Need) => (Object.keys(NEED_KIND_OF_GENRE) as Array<keyof typeof NEED_KIND_OF_GENRE>).find((g) => NEED_KIND_OF_GENRE[g] === n.kind);

/** Au résumé de l'assistant, avant la validation : une étape de l'assistant, sur ce qu'il montre (point 6). */
export function gesteDuResume(
  a: PlanWarningAlert,
  montre: Ledger,
  plan: Plan,
  aller: (etape: Etape, attribut: string, valeur: string, champ: string) => void,
): GesteDAvertissement | undefined {
  switch (a.code) {
    case 'noIncome':
      return geste('Ajouter un revenu', () => aller('income', 'data-ajout', 'income', 'input'));
    case 'unfunded':
    case 'reduced': {
      const besoin = alive(montre.needs).find((n) => n.id === a.needId);
      const etape = besoin && etapeDuBesoin(besoin);
      return besoin && etape ? geste('Modifier cet objectif', () => aller(etape, 'data-besoin', besoin.id, 'input.mt'), nomDuBesoin(a)) : undefined;
    }
    case 'belowCushion':
      return geste('Changer le minimum à garder', () => aller('accounts', 'data-reglage', 'marge', 'input'));
    case 'bankOrderDrift':
    case 'bankOrderPartDrift': {
      const ordres = ordresVers(montre, plan, a.accountId);
      const ordre = ordres.find((f) => a.code === 'bankOrderDrift' && f.id === a.flowId) ?? ordres[0];
      return ordre ? geste('Voir cet ordre', () => aller('summary', 'data-ordre', ordre.id, 'input.mt'), nomDeLOrdre(a)) : undefined;
    }
    case 'closedAccountPlacement': {
      const demandee = placementsDemandes(montre, app.asOf, app.assistant?.section).some((t) => t.id === a.tirelireId);
      return demandee ? geste('Modifier son placement', () => aller('summary', 'data-placement', a.tirelireId, 'select'), `« ${a.tirelireName} »`) : undefined;
    }
    case 'closedAccountFlow': {
      const flux = alive(montre.plannedFlows).find((f) => f.id === a.flowId);
      const etape = flux?.kind === 'income' ? 'income' : flux?.kind === 'fixedCharge' ? 'fixed' : undefined;
      return etape ? geste('Modifier ce flux', () => aller(etape, 'data-flux', a.flowId, 'select.cpt'), `« ${a.flowName} »`) : undefined;
    }
    default:
      return undefined;
  }
}
