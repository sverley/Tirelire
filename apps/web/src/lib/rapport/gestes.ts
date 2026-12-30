/**
 * Les gestes du rapport (#629, point 7) : chacun mène à l'écran où un point se règle, ouvert sur ce qu'il nomme.
 * Aucun n'écrit (I10). `cle` désigne le bloc quitté : « Retour » y ramène.
 */
import { durationPeriods, type Duration, type ReportPeriods, type TransferGroup, type TransferGroupSide } from '@tirelire/core';
import { app } from '../state.svelte';

/** Un côté d'un groupe de virements : son compte, ou « un compte à choisir » (D110). */
export const coteDuGroupe = (c: TransferGroupSide): string => ('accountId' in c ? c.name : 'un compte à choisir');

export function gestesDuBloc(cle: string, periods?: ReportPeriods) {
  const duree: Duration | undefined = periods === undefined ? undefined : periods === 'all' ? { all: true } : { periods };
  const partir = (aller: () => void) => {
    app.rapport = { ...app.rapport, bloc: cle };
    aller();
    window.scrollTo(0, 0);
  };
  const bilan = (groupe: 'situation' | 'ajuster' | 'depense', d?: Duration) =>
    partir(() => {
      app.groupeDuBilan = { groupe, ...(d ? { duree: d } : {}) };
      app.go('review');
    });
  return {
    /** Le Plan, période en cours, à la carte du compte s'il en est nommé un. */
    plan: (accountId?: string) =>
      partir(() => {
        app.compteAuPlan = accountId;
        app.go('plan');
      }),
    situation: () => bilan('situation'),
    aAjuster: () => bilan('ajuster'),
    /** « Ce qui a été dépensé », sur la durée que le bloc a lue. */
    depense: () => bilan('depense', duree),
    solde: (accountId: string) => partir(() => app.saisirSoldeDuCompte(accountId)),
    /** Les opérations non classées de la durée du bloc, en entrées ou en sorties (#563). */
    nonClassees: (sign: 1 | -1) =>
      partir(() => {
        app.nonClassees = { sign, periods: durationPeriods(app.ledger, app.asOf, duree ?? { all: true }) };
        app.go('operations');
      }),
    /** Les seules opérations d'un groupe de virements à confirmer (D110) : rien n'y est coché. */
    virements: (g: TransferGroup) =>
      partir(() => {
        app.operationsDuGroupe = { ids: new Set(g.operationIds), de: coteDuGroupe(g.from), vers: coteDuGroupe(g.to) };
        app.go('operations');
      }),
    operation: (id: string) =>
      partir(() => {
        app.operationAMontrer = id;
        app.go('operations');
      }),
    importer: () => partir(() => app.go('import')),
    saisir: () => partir(() => app.go('entries')),
  };
}

export type Gestes = ReturnType<typeof gestesDuBloc>;
