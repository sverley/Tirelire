/**
 * Ce qu'une action sur plusieurs opérations peut faire à la place d'un classement : les rapprocher d'une opération prévue
 * (#445, point 6), confirmer ensemble leurs virements proposés (#637), en faire un flux prévu (#457, point 3). Les choix
 * de l'utilisateur, et ce que le cœur en montre avant d'écrire (I10) ; un seul geste à la fois. Le formulaire de la
 * recherche et le panneau des opérations sélectionnées (#1024) en ont chacun un.
 */
import { untrack } from 'svelte';
import { bulkOccurrencePlan, bulkTransferAccounts, bulkTransferPlan, flowForTargets, type BulkOccurrenceOutcome, type BulkTransferLine } from '@tirelire/core';
import { app } from './state.svelte';

interface Vise {
  /** Le formulaire est à l'écran : rien ne se calcule sinon. */
  ouvert: () => boolean;
  ids: () => string[];
  /** Les flux offerts à ces opérations. */
  flux: () => Array<{ id: string }>;
  /** L'utilisateur a désigné ces opérations : sans cela, aucun flux n'en est proposé (#457). */
  designees: () => boolean;
}

export class GestesGroupes {
  /** Le flux dont les opérations reprendraient une occurrence ; vide : aucun. */
  flux = $state('');
  /** Le compte avec lequel confirmer les virements proposés ; vide : aucun n'est choisi d'office. */
  compte = $state('');
  /** Les opérations que l'utilisateur a retirées des virements à confirmer (#637, point 4). */
  retirees = $state<Set<string>>(new Set());
  /** Répartir comme montré les virements confirmés ensemble, ou les laisser tous non affectés (#877, point 9) ; vide : rien n'est choisi d'avance. */
  reponse = $state<'' | 'repartir' | 'laisser'>('');

  readonly #vise: Vise;

  readonly ids = $derived.by(() => (this.#vise.ouvert() ? this.#vise.ids() : []));
  /** Le flux choisi, s'il est encore offert. */
  readonly fluxChoisi = $derived.by(() => (this.#vise.ouvert() && this.#vise.flux().some((f) => f.id === this.flux) ? this.flux : ''));
  /** Ce que chaque opération prendra du flux choisi. */
  readonly reprises = $derived.by((): BulkOccurrenceOutcome[] => (this.fluxChoisi ? bulkOccurrencePlan(app.ledger, this.ids, this.fluxChoisi) : []));
  readonly comptes = $derived.by(() => bulkTransferAccounts(app.ledger, this.ids));
  readonly compteChoisi = $derived.by(() => (!this.fluxChoisi && this.comptes.some((c) => c.accountId === this.compte) ? this.compte : ''));
  /** L'aperçu calculé au cœur, qu'« Appliquer » écrit tel quel (#637, point 6). */
  readonly virements = $derived.by(() => (this.compteChoisi ? bulkTransferPlan(app.ledger, this.ids, this.compteChoisi, this.retirees, app.asOf) : undefined));
  readonly aConfirmer = $derived.by(() => this.virements?.lines.filter((l) => !this.retirees.has(l.operationId)).length ?? 0);
  /** Un compte ou un flux choisi : seul ce geste s'applique. */
  readonly seul = $derived.by(() => !!(this.fluxChoisi || this.compteChoisi));
  /** Rien à confirmer, ou la question de la répartition attend sa réponse. */
  readonly enAttente = $derived.by(() => !!this.compteChoisi && (!this.aConfirmer || (!!this.virements?.distributed && !this.reponse)));
  /** Les opérations concernées, et le flux qu'elles donnent ensemble, ou pourquoi aucun. */
  readonly nouveauFlux = $derived.by((): Partial<ReturnType<typeof flowForTargets>> & { concerned: string[] } =>
    this.#vise.ouvert() && this.#vise.designees() ? flowForTargets(app.ledger, this.ids, app.asOf, 'apercu') : { concerned: [] },
  );

  constructor(vise: Vise) {
    this.#vise = vise;
    // Changer de compte ou d'opérations recoche tout, et repose la question de la répartition.
    const groupeVise = $derived(`${this.compte} ${vise.ids().join(' ')}`);
    $effect(() => {
      void groupeVise;
      untrack(() => {
        if (this.retirees.size) this.retirees = new Set();
        this.reponse = '';
      });
    });
  }

  retirer(id: string): void {
    const next = new Set(this.retirees);
    if (!next.delete(id)) next.add(id);
    this.retirees = next;
  }

  sens(l: BulkTransferLine): string {
    return `Virement ${l.direction} ${this.virements?.accountName ?? ''}`;
  }
}
