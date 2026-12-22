<script lang="ts">
  /**
   * Les lignes modifiées des deux côtés depuis la dernière synchronisation (D58, I10) : pour
   * chacune, ce qu'elle est, la version retenue — la même sur toutes les instances — et celle qui
   * a été écartée, telles que la synchronisation qui les a détectées les a rendues. Rien n'est
   * écarté en silence ; le conflit n'est gardé nulle part (D58), la liste ne vit que la session.
   */
  import { conflictDifferences, conflictName, type Conflict, type SqlValue } from '@tirelire/core';
  import { app } from './state.svelte';
  import { money } from './format';
  import { commeSoldeInitial, soldeInitialLisible } from './soldeInitial';

  const TABLES: Record<string, string> = {
    accounts: 'Compte',
    tirelires: 'Tirelire',
    needs: 'Besoin',
    categories: 'Catégorie',
    planned_flows: 'Flux prévu',
    operations: 'Opération',
    sub_operations: 'Sous-opération',
    automations: 'Automatisme',
    devices: 'Appareil',
    import_profiles: 'Profil d’import',
    settings: 'Réglage',
  };
  const COLONNES: Record<string, string> = {
    name: 'Nom',
    label: 'Libellé',
    amount: 'Montant',
    opening_balance: 'Solde d’ouverture',
    opening_balances: 'Solde initial',
    opening_date: 'Date d’ouverture',
    date: 'Date',
    kind: 'Genre',
    periodicity: 'Rythme',
    priority: 'Priorité',
    placement: 'Placement',
    category_id: 'Catégorie',
    tirelire_id: 'Tirelire',
    account_id: 'Compte',
    active_from: 'Valable du',
    active_to: 'Valable jusqu’au',
    state: 'État',
    share: 'Part',
    parent_id: 'Contenue dans',
    value: 'Valeur',
    user: 'Utilisé par',
  };
  const MONTANTS = new Set(['amount', 'opening_balance', 'monthly_amount', 'settlement_threshold']);

  const nomDuCompte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name;

  function valeur(col: string, v: SqlValue | undefined): string {
    // Le solde initial d'un compte peut ne pas être saisi (#535) : il se dit tel, ni 0 ni vide.
    if ((v === null || v === undefined) && (col === 'opening_balance' || col === 'opening_date')) return 'non saisi';
    if (v === null || v === undefined || v === '') return '(vide)';
    // Le solde initial d'une tirelire, par compte (#483, point 7) : chaque montant en euros avec le nom de son compte.
    if (col === 'opening_balances') {
      const parts = commeSoldeInitial(v);
      if (parts) return soldeInitialLisible(parts, nomDuCompte);
    }
    if (MONTANTS.has(col) && typeof v === 'number') return money(v);
    return String(v);
  }

  interface Ecart {
    label: string;
    kept: string;
    discarded: string;
  }

  function ecarts(c: Conflict): Ecart[] {
    const d = conflictDifferences(c);
    return [
      ...(d.deleted ? [{ label: 'La ligne', kept: d.deleted.kept ? 'supprimée' : 'gardée', discarded: d.deleted.discarded ? 'supprimée' : 'gardée' }] : []),
      ...d.columns.map((e) => ({ label: COLONNES[e.column] ?? e.column, kept: valeur(e.column, e.kept), discarded: valeur(e.column, e.discarded) })),
    ];
  }
</script>

{#if app.conflicts.length}
  <h2>Modifiées des deux côtés</h2>
  <div class="card warn">
    <p class="small">Ces lignes ont été modifiées sur deux appareils entre deux synchronisations. Tous les appareils retiennent la même version, la plus récente ; l'autre est écartée. Si l'écartée était la bonne, reprenez-la à la main : cette liste n'est pas gardée, elle disparaît à la fermeture de l'application.</p>
    {#each app.conflicts as c (c.id)}
      <div class="conflit">
        <strong>{TABLES[c.table] ?? c.table} « {conflictName(c)} »</strong>
        {#each ecarts(c) as e (e.label)}
          <div class="row">
            <div class="label">{e.label}<span class="sub">retenu : <strong>{e.kept}</strong></span><span class="sub">écarté : <span class="ecarte">{e.discarded}</span></span></div>
          </div>
        {/each}
        <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => app.dismissConflict(c.id)}>J’ai vu</button></div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .conflit {
    padding: 8px 0;
    border-top: 1px solid var(--line, #ddd);
  }
  .ecarte {
    text-decoration: line-through;
  }
  .conflit:first-of-type {
    border-top: none;
  }
</style>
