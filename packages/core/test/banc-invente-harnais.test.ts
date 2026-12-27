/**
 * Harnais d'audit de #515 — ce que le banc porte. Niveau 2 (D83, « un cas est faux ») : les données des
 * cas (point 8, préalables des tests de défaut, point 13) et les exports que l'écran Import lit
 * (point 9, préalable du but 2) ; niveau 4, contrôles du banc lui-même : points 1 à 3, 5 à 7.
 *
 * #515 — Le banc sur un historique inventé : ce qu'il porte (points 1 à 3, 6 à 9 du « Fait quand »).
 *
 * Tests ordinaires, tous verts : le foyer est celui de l'exemple, décalé d'un nombre entier de mois,
 * avec les seuls écarts déclarés ; l'historique est déterministe, a les proportions du réel, et
 * porte chaque difficulté et chaque donnée des tableaux C et D, à la date et au montant que
 * `attendus` annonce. Les tests des buts et des défauts sont dans `banc-invente-defauts-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_VERSION,
  addDays,
  addMonths,
  amountWithinTolerance,
  CLES_TABLES_BUDGET,
  ecrireBudgetJson,
  exampleBalancesAtPeriodStart,
  exampleLedger,
  labelMatcher,
  newProfileFromRows,
  parseCsv,
  parseDate,
  parseRows,
  type Ledger,
} from '../src/index.js';
import {
  bancInvente,
  CAF_APRES,
  CAF_CENTIMES,
  CHANGEMENT_CAF,
  CHANGEMENT_LIBELLE_ORDRE,
  DEBUT,
  DEBUT_SUIVI,
  DECALAGE_MOIS,
  ECARTS,
  exempleDecale,
  FIN,
  FIN_APPRENTISSAGE,
  GRAINE,
  ledgerDuBanc,
  MOIS_AGREGATEUR,
  moisDe,
  moisDeLHistorique,
  ORDRE_LIVRET_EXECUTE,
  type Attendu,
} from './banc-invente.js';

const banc = bancInvente(GRAINE);
const A = banc.attendus;
const flux = new Map(ledgerDuBanc().plannedFlows.map((f) => [f.id, f]));
const suivi = A.filter((o) => o.periode === 'suivi');
const apprentissage = A.filter((o) => o.periode === 'apprentissage');

type Lignes = Record<string, Array<Record<string, unknown> & { id: string }>>;
const tables = (j: Record<string, unknown>) => j as unknown as Lignes;
/** Le nom d'une table dans le budget JSON (« planned_flows »…), lu sur ce qu'écrit `ecrireBudgetJson`. */
function tablesJson(j: Record<string, unknown>): string[] {
  return Object.keys(j).filter((k) => Array.isArray(j[k]));
}
const sansOperations = (l: Ledger): Ledger => ({ ...l, operations: [], subOperations: [], shortfallAnswers: [] });

/** La classe d'une opération pour les proportions (point 7) : prévue, libellé stable, contrepartie récurrente, sans régularité. */
function classes(attendus: Attendu[]): Array<'prevue' | 'stable' | 'recurrente' | 'sans'> {
  const nLabel = new Map<string, number>();
  const nCp = new Map<string, number>();
  for (const o of attendus) {
    nLabel.set(o.label, (nLabel.get(o.label) ?? 0) + 1);
    if (o.contrepartie) nCp.set(o.contrepartie, (nCp.get(o.contrepartie) ?? 0) + 1);
  }
  return attendus.map((o) =>
    o.fluxAttendu ? 'prevue' : nLabel.get(o.label)! >= 3 ? 'stable' : o.contrepartie && nCp.get(o.contrepartie)! >= 3 ? 'recurrente' : 'sans',
  );
}

/** Lit un export comme l'écran Import : les colonnes devinées, le compte principal pour cible. */
function lireExport(csv: string) {
  const rows = parseCsv(csv);
  const lu = parseRows(rows, { ...newProfileFromRows('p', 'p', rows), accountId: 'acc-principal' });
  return { lu, rows };
}

describe('[niveau 4] #515 · A. le foyer du banc est celui de l’exemple', () => {
  it('[niveau 4] point 2 : décalé, l’exemple ne change que ses soldes et ses dates d’ouverture, ceux de sa période en cours, et ses dates d’ancrage et de validité, toutes d’un même nombre de mois entiers', () => {
    // Ses automatismes, qui classent les libellés de l'exemple, lui restent (#899).
    const avant = tables(ecrireBudgetJson({ ...sansOperations(exampleLedger()), automations: [] }));
    const apres = tables(ecrireBudgetJson(exempleDecale()));
    // Le foyer du banc commence où commence la période en cours de l'exemple, avec ses soldes de ce jour-là (#898).
    const depart = exampleBalancesAtPeriodStart();
    const soldeDe: Record<string, unknown> = {
      ...Object.fromEntries([...depart.accounts].map(([id, v]) => [`${id}/opening_balance`, v])),
      ...Object.fromEntries([...depart.tirelires].map(([id, v]) => [`${id}/opening_balances`, v])),
    };
    expect(DECALAGE_MOIS % 1).toBe(0);
    for (const t of tablesJson(avant)) {
      expect(apres[t]!.map((r) => r.id), t).toEqual(avant[t]!.map((r) => r.id));
      avant[t]!.forEach((r, i) => {
        const d = apres[t]![i]!;
        for (const [k, v] of Object.entries(r)) {
          if (k === 'periodicity') {
            const p = v as { anchorDate: string };
            expect(d[k], `${t}/${r.id}/${k}`).toEqual({ ...p, anchorDate: addMonths(p.anchorDate, DECALAGE_MOIS) });
          } else if (`${r.id}/${k}` in soldeDe) {
            expect(typeof d[k] === 'string' ? JSON.parse(d[k] as string) : d[k], `${t}/${r.id}/${k}`).toEqual(soldeDe[`${r.id}/${k}`]);
          } else if (k === 'opening_date') {
            expect(d[k], `${t}/${r.id}/${k}`).toBe(addMonths(depart.date, DECALAGE_MOIS));
          } else if (/^(active_from|active_to)$/.test(k) && typeof v === 'string' && v) {
            expect(d[k], `${t}/${r.id}/${k}`).toBe(addMonths(v, DECALAGE_MOIS));
          } else expect(d[k], `${t}/${r.id}/${k}`).toEqual(v);
        }
      });
    }
  });

  it('[niveau 4] points 1 et 3 : chaque objet de l’exemple est dans le budget, et le budget ne diffère de l’exemple décalé que par les écarts déclarés', () => {
    const exemple = tables(ecrireBudgetJson(exempleDecale()));
    const budget = tables(banc.budget);
    const declarees = new Set(ECARTS.flatMap((e) => e.lignes.map((l) => `${l.table}/${l.id}`)));
    const nomTable = (t: string) => CLES_TABLES_BUDGET.find((k) => tablesJson(ecrireBudgetJson(exempleDecale(), [k])).includes(t))!;
    const differentes: string[] = [];
    for (const t of tablesJson(budget)) {
      const cle = nomTable(t);
      const ex = new Map((exemple[t] ?? []).map((r) => [r.id, r]));
      for (const r of budget[t]!) if (JSON.stringify(ex.get(r.id)) !== JSON.stringify(r)) differentes.push(`${cle}/${r.id}`);
      // Rien de l'exemple ne manque au budget.
      for (const id of ex.keys()) expect(budget[t]!.some((r) => r.id === id), `${t}/${id}`).toBe(true);
    }
    expect(differentes.filter((d) => !declarees.has(d))).toEqual([]);
    expect([...declarees].filter((d) => !differentes.includes(d))).toEqual([]);
    // Les réglages de l'exemple (jour de paie, coussin) sont ceux du budget.
    expect(banc.budget.settings).toEqual(exemple.settings as unknown);
  });

  it('[niveau 4] point 3 : chaque écart est nommé avec la difficulté qu’il sert, et les écarts attendus y sont', () => {
    for (const e of banc.ecarts) expect(e.difficulte.length, e.id).toBeGreaterThan(10);
    expect(banc.ecarts.map((e) => e.id)).toEqual(expect.arrayContaining(['livret-sans-solde', 'ordre-livret-execute-autrement', 'cantine', 'second-pret', 'second-ordre-livret']));
  });

  it('[niveau 4] point 5 : le budget, en comptes réels comme en tirelires, est un budget JSON de la version en cours (v5 à #515, v7 depuis #535)', () => {
    for (const j of [banc.budget, banc.budgetTirelires]) {
      expect(j.format).toBe('tirelire-budget');
      expect(j.version).toBe(BUDGET_JSON_VERSION);
    }
  });
});

describe('[niveau 4] #515 · B. le banc', () => {
  it('[niveau 4] point 6 : la même graine rend le même banc, octet pour octet ; une autre, un autre historique du même foyer', () => {
    const json = (g: number) => JSON.stringify(bancInvente(g), (_k, v: unknown) => (v instanceof Uint8Array ? [...v] : v));
    expect(json(GRAINE)).toBe(json(GRAINE));
    const autre = bancInvente(GRAINE + 1);
    expect(JSON.stringify(autre.budget)).toBe(JSON.stringify(banc.budget));
    expect(JSON.stringify(autre.attendus)).not.toBe(JSON.stringify(banc.attendus));
  });

  it('[niveau 4] point 7 : vingt-six mois, treize d’apprentissage puis treize de suivi, environ 100 opérations par mois', () => {
    expect(A[0]!.date >= DEBUT && A[A.length - 1]!.date <= FIN).toBe(true);
    expect(addMonths(DEBUT, 13)).toBe(DEBUT_SUIVI);
    expect(addMonths(DEBUT, 26)).toBe('2029-10-28');
    expect(FIN).toBe('2029-10-27');
    expect(apprentissage.every((o) => o.date <= FIN_APPRENTISSAGE)).toBe(true);
    expect(suivi.every((o) => o.date >= DEBUT_SUIVI)).toBe(true);
    const parMois = A.length / 26;
    expect(parMois).toBeGreaterThan(85);
    expect(parMois).toBeLessThan(115);
  });

  it.each([GRAINE, 1, 2, 3])('[niveau 4] point 7 : à cinq points près, les proportions du réel (graine %i)', (g) => {
    const att = g === GRAINE ? A : bancInvente(g).attendus;
    const c = classes(att);
    const part = (k: string) => (100 * c.filter((x) => x === k).length) / att.length;
    const total = att.reduce((s, o) => s + Math.abs(o.amount), 0);
    const somme = att.filter((_o, i) => c[i] === 'prevue').reduce((s, o) => s + Math.abs(o.amount), 0);
    expect(Math.abs(part('prevue') - 29)).toBeLessThanOrEqual(5);
    expect(Math.abs((100 * somme) / total - 60)).toBeLessThanOrEqual(5);
    expect(Math.abs(part('stable') - 21)).toBeLessThanOrEqual(5);
    expect(Math.abs(part('recurrente') - 34)).toBeLessThanOrEqual(5);
    expect(Math.abs(part('sans') - 17)).toBeLessThanOrEqual(5);
  });

  it('[niveau 2] points 7 et 9 : un export par mois civil, du seul compte principal, que l’écran Import lit, et qui rend exactement les attendus du mois', () => {
    expect(banc.fichiers.map((f) => f.mois)).toEqual(moisDeLHistorique());
    for (const f of banc.fichiers) {
      const { lu, rows } = lireExport(f.csv);
      expect(lu.errors, f.mois).toEqual([]);
      expect(rows[0]).toEqual(['Date', 'Libellé', 'Montant']);
      const attendus = A.filter((o) => moisDe(o.date) === f.mois).map((o) => [o.date, o.label, o.amount]);
      expect(lu.rows.map((r) => [r.date, r.label, r.amount]), f.mois).toEqual(attendus);
    }
  });
});

describe('[niveau 2] #515 · point 8. les difficultés du réel sont dans l’historique', () => {
  const de = (id: string, att: Attendu[] = A) => att.filter((o) => o.fluxAttendu === id);
  const moisCivils = moisDeLHistorique();

  it('[niveau 2] des libellés à partie variable : le mois du salaire, le capital restant des deux prêts, la référence des allocations', () => {
    for (const o of [...de('flow-salaire'), ...de('flow-salaire-apres')]) {
      // Le salaire du mois, versé le 28 ou un à deux jours après.
      const { m } = parseDate(addDays(o.date, -2));
      const mois = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'][m - 1]!;
      expect(o.label, o.date).toContain(`SALAIRE ${mois}`);
    }
    for (const id of ['flow-credit', 'flow-pret-auto', 'flow-caf']) {
      const ops = de(id);
      expect(ops.length, id).toBeGreaterThanOrEqual(4);
      expect(new Set(ops.map((o) => o.label)).size, id).toBe(ops.length);
    }
    expect(de('flow-credit').every((o) => /^ECHEANCE PRET 0012345678 CAPITAL RESTANT [\d ]+,\d\d$/.test(o.label))).toBe(true);
    expect(de('flow-pret-auto').every((o) => /^ECHEANCE PRET 0098765432 CAPITAL RESTANT [\d ]+,\d\d$/.test(o.label))).toBe(true);
    expect(de('flow-pret-auto')).toHaveLength(26);
  });

  it('[niveau 2] la forme du libellé du virement permanent vers le « Livret A » change en cours de période, et le motif de l’ordre la reconnaît toujours', () => {
    const ops = de('flow-vir-livret');
    const avant = new Set(ops.filter((o) => o.date < CHANGEMENT_LIBELLE_ORDRE).map((o) => o.label));
    const apres = new Set(ops.filter((o) => o.date >= CHANGEMENT_LIBELLE_ORDRE).map((o) => o.label));
    expect([...avant]).toEqual(['VIR PERM POUR: M. DUPONT MOTIF: TIRELIRE LIVRET A']);
    expect([...apres]).toEqual(['VT VERS : 1 VIR PERM 1 MOTIF: TIRELIRE LIVRET A']);
    expect(CHANGEMENT_LIBELLE_ORDRE > DEBUT_SUIVI).toBe(true);
  });

  it('[niveau 2] des virements permanents de fin de mois, exécutés du 27 au 4 : zéro ou deux par mois civil', () => {
    const fin = A.filter((o) => o.cas?.includes('fin-de-mois'));
    for (const o of fin) {
      const j = parseDate(o.date).d;
      expect(j >= 27 || j <= 4, `${o.date} ${o.label}`).toBe(true);
    }
    const parMois = moisCivils.slice(1, -1).map((m) => de('flow-vir-livret').filter((o) => moisDe(o.date) === m).length);
    expect(parMois).toContain(0);
    expect(parMois).toContain(2);
    const enfants = moisCivils.slice(1, -1).map((m) => fin.filter((o) => o.compte === 'Carte enfants' && moisDe(o.date) === m).length);
    expect(enfants).toContain(0);
    expect(enfants).toContain(2);
  });

  it('[niveau 2] T6 : un montant de plan arrondi face au montant exécuté, puis une recette qui change durablement (« Allocations »)', () => {
    const caf = flux.get('flow-caf')!;
    expect(caf.amount).toBe(10000);
    const ops = de('flow-caf');
    expect(ops.filter((o) => o.date < CHANGEMENT_CAF).every((o) => o.amount === CAF_CENTIMES)).toBe(true);
    expect(ops.filter((o) => o.date >= CHANGEMENT_CAF).every((o) => o.amount === CAF_APRES)).toBe(true);
    expect(ops.filter((o) => o.date >= CHANGEMENT_CAF && o.periode === 'suivi').length).toBeGreaterThanOrEqual(9);
    for (const o of ops) {
      expect(labelMatcher(caf.labelPattern!)({ label: o.label, normalizedLabel: o.label } as never), o.label).toBe(true);
      expect(amountWithinTolerance(caf, o.amount).ok, o.label).toBe(false);
    }
    expect(banc.evolutions.filter((e) => e.flowId === 'flow-caf')).toEqual([
      { flowId: 'flow-caf', since: ops[0]!.date, observedAmount: CAF_CENTIMES },
      { flowId: 'flow-caf', since: ops.find((o) => o.amount === CAF_APRES)!.date, observedAmount: CAF_APRES },
    ]);
  });

  it('[niveau 2] T6 : deux primes par an sur le salaire, hors de la tolérance du flux, que son motif reconnaît', () => {
    const primes = [...de('flow-salaire'), ...de('flow-salaire-apres')].filter((o) => o.cas?.includes('prime'));
    expect(primes.map((o) => moisDe(o.date).slice(5))).toEqual(['12', '06', '12', '06']);
    for (const o of primes) {
      const f = flux.get(o.fluxAttendu!)!;
      expect(amountWithinTolerance(f, o.amount).ok, o.date).toBe(false);
      expect(labelMatcher(f.labelPattern!)({ label: o.label, normalizedLabel: o.label } as never)).toBe(true);
    }
    for (const o of [...de('flow-salaire'), ...de('flow-salaire-apres')].filter((x) => !x.cas?.includes('prime'))) expect(amountWithinTolerance(flux.get(o.fluxAttendu!)!, o.amount).ok, o.date).toBe(true);
  });

  it('[niveau 2] une majoration annuelle : l’électricité de janvier, plus chère que les autres mois, dans la tolérance du flux', () => {
    const f = flux.get('flow-electricite')!;
    const ops = de('flow-electricite');
    const janvier = ops.filter((o) => o.cas?.includes('majoration-annuelle'));
    expect(janvier.map((o) => moisDe(o.date).slice(5))).toEqual(['01', '01']);
    const maxAutres = Math.min(...ops.filter((o) => !janvier.includes(o)).map((o) => o.amount));
    for (const o of janvier) {
      expect(o.amount).toBeLessThan(maxAutres);
      expect(amountWithinTolerance(f, o.amount).ok).toBe(true);
    }
  });

  it('[niveau 2] T4 : l’ordre vers le « Livret A », reconnu par son motif, exécuté chaque mois à 450 € pour 600 € au budget, hors tolérance ; le plan en demande davantage', () => {
    const f = flux.get('flow-vir-livret')!;
    expect(f.amount).toBe(-60000);
    const ops = de('flow-vir-livret');
    expect(ops).toHaveLength(26);
    for (const o of ops) {
      expect(o.amount).toBe(ORDRE_LIVRET_EXECUTE);
      expect(amountWithinTolerance(f, o.amount).ok).toBe(false);
      expect(labelMatcher(f.labelPattern!)({ label: o.label, normalizedLabel: o.label } as never)).toBe(true);
      expect(o.mouvementInterne && o.compte === 'Livret A').toBe(true);
    }
    expect(de('flow-vir-livret', suivi)).toHaveLength(13);
    expect(banc.evolutions.find((e) => e.flowId === 'flow-vir-livret')).toEqual({ flowId: 'flow-vir-livret', since: ops[0]!.date, observedAmount: ORDRE_LIVRET_EXECUTE });
  });

  it('[niveau 2] T5 : « Assurance habitation », sans motif de libellé, prélevée chaque mois au montant exact, dans sa fenêtre', () => {
    const f = flux.get('flow-assur-hab')!;
    expect(f.labelPattern).toBeUndefined();
    const ops = de('flow-assur-hab', suivi);
    expect(ops).toHaveLength(13);
    for (const o of ops) {
      expect(o.amount).toBe(f.amount);
      expect(parseDate(o.date).d - 10).toBeLessThanOrEqual(f.dateWindowDays);
    }
  });

  it('[niveau 2] T7 : le « Livret A » n’a pas de solde dans le budget, porte des tirelires, et aucune de ses opérations n’est exportée ; les virements partis vers lui le sont', () => {
    const b = tables(banc.budget);
    const livret = b.accounts!.find((a) => a.id === 'acc-livret')!;
    expect(livret.opening_balance).toBeUndefined();
    expect(livret.opening_date).toBeUndefined();
    expect(exampleLedger().accounts.find((a) => a.id === 'acc-livret')!.openingBalance).toBeGreaterThan(0);
    expect(ledgerDuBanc().tirelires.filter((t) => t.placement.some((p) => p.accountId === 'acc-livret')).length).toBeGreaterThanOrEqual(4);
    for (const f of banc.fichiers) expect(parseCsv(f.csv)[0]).not.toContain('Compte');
    expect(A.filter((o) => o.mouvementInterne && o.compte === 'Livret A' && o.amount < 0).length).toBe(52);
  });

  it('[niveau 2] T8 : une charge prélevée dix mois sur douze, la cantine, de septembre à juin, que le budget écrit avec ses mois (#513)', () => {
    const f = flux.get('flow-cantine')!;
    expect(f.periodicity).toMatchObject({ interval: 1, unit: 'month', months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] });
    const ops = de('flow-cantine');
    const mois = ops.map((o) => parseDate(o.date).m);
    expect(mois.filter((m) => m === 7 || m === 8)).toEqual([]);
    expect(new Set(mois).size).toBe(10);
    for (const o of ops) expect(o.amount).toBe(f.amount);
    expect(de('flow-cantine', suivi)).toHaveLength(11);
  });

  it('[niveau 2] T9 : deux ordres de même libellé le même jour vers le « Livret A », et deux prêts', () => {
    const a = de('flow-vir-livret');
    const b = de('flow-vir-livret-2');
    expect(b).toHaveLength(a.length);
    a.forEach((o, i) => expect([b[i]!.date, b[i]!.label]).toEqual([o.date, o.label]));
    expect(de('flow-credit').length).toBeGreaterThanOrEqual(4);
  });

  it('[niveau 2] T10 et #514 : des dépenses provisionnées, payées du compte principal, puis remboursées par le « Livret A » au nom du titulaire, à motif libre', () => {
    const retours = A.filter((o) => o.cas?.includes('T10'));
    expect(retours.length).toBe(7);
    expect(retours.filter((o) => o.periode === 'suivi').length).toBe(4);
    for (const o of retours) {
      expect(o.amount).toBeGreaterThan(0);
      expect(o.mouvementInterne && o.compte === 'Livret A').toBe(true);
      expect(o.label.startsWith('VIR M OU MME DUPONT MOTIF ')).toBe(true);
      expect(o.rembourse!.reduce((s, d) => s + d.amount, 0)).toBe(-o.amount);
      for (const d of o.rembourse!) {
        expect(A.some((x) => x.date === d.date && x.label === d.label && x.amount === d.amount && x.date < o.date), d.label).toBe(true);
      }
    }
    expect(new Set(retours.map((o) => o.label)).size).toBeGreaterThan(2);
    expect(retours.some((o) => o.rembourse!.some((d) => d.label.includes('TAXE FONCIERE')))).toBe(true);
  });

  it('[niveau 2] des opérations identiques le même jour : deux titres de transport, chaque mois', () => {
    const paires = A.filter((o) => o.cas?.includes('identiques-meme-jour'));
    expect(paires.length).toBe(52);
    for (let i = 0; i < paires.length; i += 2) expect([paires[i]!.date, paires[i]!.label, paires[i]!.amount]).toEqual([paires[i + 1]!.date, paires[i + 1]!.label, paires[i + 1]!.amount]);
  });

  it('[niveau 2] T3 : une salle de sport prélevée onze mois au même montant, arrêtée plus de douze mois avant la dernière opération', () => {
    const sport = A.filter((o) => o.cas?.includes('T3'));
    expect(sport).toHaveLength(11);
    expect(new Set(sport.map((o) => o.amount)).size).toBe(1);
    expect(addMonths(sport[sport.length - 1]!.date, 12) < A[A.length - 1]!.date).toBe(true);
  });

  it('[niveau 2] #537, #230 : un classement à la main sur l’apprentissage seulement, une catégorie sur trois absente, des conventions qui changent', () => {
    expect(suivi.filter((o) => o.categorie)).toEqual([]);
    const absentes = apprentissage.filter((o) => !o.categorie).length / apprentissage.length;
    expect(absentes).toBeGreaterThan(0.28);
    expect(absentes).toBeLessThan(0.39);
    const cat = (motif: RegExp) => new Set(apprentissage.filter((o) => motif.test(o.label) && o.categorie).map((o) => o.categorie));
    expect([...cat(/BOULANGERIE/)].sort()).toEqual(['Alimentation', 'Sorties']);
    expect([...cat(/STATION|CARBURANT/)].sort()).toEqual(['Carburant', 'Transport']);
  });

  it('[niveau 2] #459 : chaque achat par carte nomme la tirelire attendue, une tirelire du budget', () => {
    const noms = new Set(ledgerDuBanc().tirelires.map((t) => t.name));
    const cartes = A.filter((o) => /^(CB|PAIEMENT CB) /.test(o.label) && !o.fluxAttendu);
    expect(cartes.length).toBeGreaterThan(26 * 40);
    for (const o of cartes) expect(noms.has(o.tirelire!), o.label).toBe(true);
    expect(cartes.filter((o) => o.periode === 'suivi' && o.tirelire === 'Alimentation').length).toBeGreaterThan(13 * 15);
    expect(cartes.filter((o) => o.periode === 'suivi' && o.tirelire === 'Essence').length).toBeGreaterThan(13 * 3);
  });

  it('[niveau 2] #536 : par mois et pour tout l’historique, l’entré, le sorti, le mis de côté et le non classé, sur vingt-six mois', () => {
    const { periodes, total } = banc.syntheses;
    expect(periodes).toHaveLength(26);
    for (const k of ['entre', 'sorti', 'solde', 'misDeCote', 'repris'] as const) expect(periodes.reduce((s, p) => s + p[k], 0), k).toBe(total[k]);
    for (const k of ['nonClasseEntrees', 'nonClasseSorties'] as const) {
      expect(periodes.reduce((s, p) => s + p[k].somme, 0), k).toBe(total[k].somme);
      expect(periodes.reduce((s, p) => s + p[k].nombre, 0), k).toBe(total[k].nombre);
    }
    expect(total.entre).toBe(A.filter((o) => !o.mouvementInterne && o.amount > 0).reduce((s, o) => s + o.amount, 0));
    expect(total.misDeCote).toBe(-A.filter((o) => o.mouvementInterne && o.compte === 'Livret A' && o.amount < 0).reduce((s, o) => s + o.amount, 0));
    expect(total.repris).toBe(A.filter((o) => o.mouvementInterne && o.compte === 'Livret A' && o.amount > 0).reduce((s, o) => s + o.amount, 0));
    expect(total.nonClasseSorties.somme).toBeGreaterThan(0);
  });

  it('[niveau 2] T1, T2 : le même mois, exporté par un agrégateur — UTF-16 avec marque d’ordre, tabulations, une colonne « Notes » qui porte le libellé complet et une colonne de catégorie', () => {
    const o = banc.agregateur.octets;
    expect([o[0], o[1]]).toEqual([0xff, 0xfe]);
    expect(banc.agregateur.mois).toBe(MOIS_AGREGATEUR);
    const rows = parseCsv(new TextDecoder('utf-16le').decode(o));
    expect(rows[0]).toEqual(['Date', 'Libellé', 'Catégorie', 'Montant', 'Notes']);
    const banque = A.filter((x) => moisDe(x.date) === MOIS_AGREGATEUR);
    expect(rows.slice(1).map((r) => r[4])).toEqual(banque.map((x) => x.label));
    expect(rows.slice(1).every((r) => r[2])).toBe(true);
    const lu = parseRows(rows, { ...newProfileFromRows('a', 'a', rows), accountId: 'acc-principal' });
    expect(lu.rows.map((r) => [r.date, r.amount])).toEqual(banque.map((x) => [x.date, x.amount]));
    expect(new TextDecoder('utf-16le').decode(o).includes('\t')).toBe(true);
  });
});
