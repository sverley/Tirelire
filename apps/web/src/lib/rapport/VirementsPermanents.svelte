<!--
  `standingTransfers` (#629, points 5 et 9) : l'état de l'ordre de chaque compte, ceux à mettre à jour d'abord,
  avec ce qu'il faut poser à la banque. Le libellé et le montant d'un ordre à créer ou à corriger se copient ; un
  motif que l'import reconnaît ne se recopie pas, comme au Plan.
-->
<script lang="ts">
  import type { StandingTransferCard, StandingTransferState } from '@tirelire/core';
  import { centsToInput, money } from '../format';
  import { demandeEnMots } from '../etatOrdre';
  import { consigneEnMots } from '../consigneOrdre';
  import LibelleACopier from '../LibelleACopier.svelte';
  import MotifReconnu from '../MotifReconnu.svelte';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc, gestes }: PropsDuBloc<'standingTransfers'> = $props();
  const n = $derived(bloc.values.counts);
  const ETATS: Record<StandingTransferState, { mots: string; rang: number }> = {
    toCreate: { mots: 'À créer', rang: 0 },
    toChange: { mots: 'À corriger', rang: 0 },
    notRequested: { mots: 'À supprimer', rang: 0 },
    kept: { mots: 'Gardé tel quel', rang: 1 },
    inPlace: { mots: 'En place', rang: 1 },
  };
  const cartes = $derived([...bloc.values.accounts].sort((a, b) => (a.order ? ETATS[a.order.state].rang : 1) - (b.order ? ETATS[b.order.state].rang : 1)));
  const tirelire = (c: StandingTransferCard, id: string) => c.breakdown.find((b) => b.tirelireId === id)?.tirelireName;
  /** Le montant enregistré : celui d'un virement quand la carte n'a qu'un ordre, même s'il n'est pas mensuel (#844) ; la somme par mois sinon. */
  const enregistre = (o: NonNullable<StandingTransferCard['order']>) => (o.recorded.length === 1 ? o.recorded[0]!.amount : o.recordedAmount);
  /** Les consignes de l'ordre : celle de l'ordre à créer, sinon celles des ordres enregistrés, dont le libellé ne change pas. */
  const consignes = (o: NonNullable<StandingTransferCard['order']>) =>
    o.recorded.length
      ? o.recorded.map((r) => ({ cle: r.flowId, montant: r.amount, consigne: consigneEnMots(r.instruction) }))
      : o.proposed?.instruction
        ? [{ cle: 'propose', montant: o.proposed.amount, consigne: consigneEnMots(o.proposed.instruction) }]
        : [];
</script>

{#snippet chiffre()}
<p data-essentiel data-chiffre>
  <strong>{n.toUpdate ? `${n.toUpdate} à mettre à jour` : 'Aucun à mettre à jour'}</strong>, {n.inPlace} en place{n.kept ? `, ${n.kept} gardé${n.kept > 1 ? 's' : ''} tel${n.kept > 1 ? 's' : ''} quel${n.kept > 1 ? 's' : ''}` : ''}.
</p>
{/snippet}
<ListeDuBloc {bloc} noms={['virement permanent', 'virements permanents']} {chiffre}>
  {#each cartes as c (c.flowId ?? c.accountId)}
    {@const o = c.order}
    <div class="compte" data-ordre={c.accountId} data-flux={c.flowId}>
      <div class="row">
        <div class="label">
          <strong>{c.accountName}{c.flowName !== undefined ? ` · ${c.flowName}` : ''}</strong>
          {#if !o}<span class="sub">la part que retient le périmètre, sur le virement permanent de ce compte</span>{/if}
          {#if o}<span class="pill {ETATS[o.state].rang ? 'ok' : 'catchUp'}" data-etat={o.state}>{ETATS[o.state].mots}</span>{/if}
          {#if o?.state === 'toChange' && o.proposed && o.recordedAmount !== undefined}
            <span class="sub">{enregistre(o) === o.proposed.amount ? 'le montant ne change pas, sa répartition oui' : `de ${money(enregistre(o)!)} à ${money(o.proposed.amount)}${o.occurrence ? ' par virement' : ''}`}</span>
            {#if o.occurrence}<span class="sub">le budget demande {demandeEnMots(c.requested, o.occurrence)}</span>{/if}
          {:else if o?.state === 'notRequested'}
            <span class="sub">le budget ne demande plus ce virement : à supprimer à la banque, puis au Plan</span>
          {:else if o?.state === 'kept'}
            <span class="sub">le budget demande {demandeEnMots(c.requested, o.occurrence)}</span>
          {/if}
          {#if o?.occurrence && o.state !== 'toChange'}<span class="sub">montant d’un virement, soit {money(o.recordedAmount!)} par période</span>{/if}
        </div>
        <div class="num">{money(o?.proposed?.amount ?? (o && enregistre(o)) ?? c.requested)}</div>
      </div>
      {#if o?.state === 'toChange'}
        {#each o.signaledParts as p (p.tirelireId)}<p class="small">Le budget demande {money(p.requested)}{o.occurrence ? ' par virement' : ''} pour « {tirelire(c, p.tirelireId) ?? 'une tirelire retirée'} ».</p>{/each}
      {/if}
      {#if o}
        {@const aPoser = o.state === 'toCreate' || o.state === 'toChange'}
        {#if aPoser && o.proposed?.instruction}<LibelleACopier quoi="montant" libelle={centsToInput(o.proposed.amount)} />{/if}
        {#each consignes(o) as x (x.cle)}
          {#if o.recorded.length > 1}<p class="small ordre"><strong>Un ordre de {money(x.montant)}</strong></p>{/if}
          {#if x.consigne.libelle !== undefined}
            {#if aPoser}<LibelleACopier libelle={x.consigne.libelle} />{:else}<p class="small">Libellé : <span class="num libelle">{x.consigne.libelle}</span></p>{/if}
          {:else if x.consigne.motif !== undefined}
            <MotifReconnu motif={x.consigne.motif} />
          {:else}
            <p class="small muted">Aucun libellé n’est enregistré avec cet ordre.</p>
          {/if}
          <p class="small">Jour du virement : <strong>{x.consigne.quand}</strong></p>
        {/each}
      {/if}
      {#if c.breakdown.length || c.charges}
        <p class="small">Il finance{o?.occurrence ? ', par période' : ''} : {[...c.breakdown.map((b) => `${b.tirelireName} ${money(b.cruise)}`), ...(c.charges?.lines ?? []).map((l) => `${l.name} ${money(l.amount)}${l.amount < 0 ? ' (revenu de ce compte)' : ''}`)].join(' · ')}</p>
      {/if}
      <div class="actions"><button class="btn small" type="button" aria-label="Voir « {c.accountName} »{c.flowName !== undefined ? `, ordre « ${c.flowName} »,` : ''} au Plan" onclick={() => gestes.plan(c.accountId)}>Voir au Plan</button></div>
    </div>
  {/each}
</ListeDuBloc>
{#each bloc.values.inNoOrder ?? [] as x (`${x.accountId}:${x.tirelireId}`)}
  <p class="small" data-aucun-ordre={x.tirelireId}>{x.tirelireName} : {money(x.amount)} par période vers « {x.accountName} », dans aucun ordre.</p>
{/each}

<style>
  .compte + .compte { border-top: 1px solid var(--line-strong); margin-top: 12px; padding-top: 6px; }
  p { overflow-wrap: anywhere; }
  .libelle { white-space: pre-wrap; }
  .compte p.small { margin: 4px 0; }
</style>
