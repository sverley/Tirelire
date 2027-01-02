<!-- Les virements à confirmer avec un compte (#637) : chaque opération concernée, nommée et retirable avant le geste, et la question de leur répartition (#877). -->
<script lang="ts">
  import { money, shortDate } from './format';
  import type { GestesGroupes } from './gestesGroupes.svelte';
  import { lignesRepartition } from './repartitionLue';

  let { g }: { g: GestesGroupes } = $props();
</script>

{#if g.virements}
  <div class="card apercu-virements">
    {#each g.virements.lines as l (l.operationId)}
      <div class="row">
        <label class="cocher" aria-label="Confirmer l’opération {l.label}">
          <input type="checkbox" checked={!g.retirees.has(l.operationId)} onchange={() => g.retirer(l.operationId)} />
        </label>
        <div class="label">{l.label}
          <span class="sub">{shortDate(l.date)} · {l.accountName} · {g.sens(l)}</span>
          {#if l.pairedWith}<span class="sub appariement">S’appariera avec « {l.pairedWith.label} » du {shortDate(l.pairedWith.date)}</span>{/if}
          {#if l.split}
            {#each lignesRepartition(l.split) as ligne}<span class="sub repartition-apercue">{ligne}</span>{/each}
          {/if}
          {#if l.otherAccounts.length}<span class="sub autres-comptes">Aussi proposée : {l.otherAccounts.map((a) => a.accountName).join(', ')}</span>{/if}
        </div>
        <div class="num {l.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(l.amount)}</div>
      </div>
    {/each}
    {#if g.virements.notConcerned.length}
      <p class="sub non-concernees" style="margin-bottom:0">{g.virements.notConcerned.length} opération(s) non concernée(s) par ce compte : elles ne changent pas.</p>
    {/if}
  </div>
  {#if g.virements.distributed}
    <fieldset class="reponse-repartition" style="border:0;margin:0;padding:0;min-width:0">
      <legend class="sub" style="padding:0">Ces virements peuvent se répartir entre les tirelires du compte. Pour en corriger un, décochez-le et confirmez-le seul.</legend>
      <label class="f check"><input type="radio" name="reponse-repartition" value="repartir" bind:group={g.reponse} /><span>Les répartir comme montré</span></label>
      <label class="f check"><input type="radio" name="reponse-repartition" value="laisser" bind:group={g.reponse} /><span>Les laisser tous hors tirelires</span></label>
    </fieldset>
  {/if}
{/if}
