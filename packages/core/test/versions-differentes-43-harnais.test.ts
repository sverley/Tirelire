/**
 * Harnais d'audit de #43 (C8, D100) : deux instances de versions différentes ne perdent rien de ce que l'une ne comprend
 * pas. Du registre : niveaux 0 et 1 ; la suite est dans `versions-differentes-43-cas-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { InstanceState, LedgerStore } from '../src/index.js';
import { JEU } from './jeu-d-essai.js';
import { signe } from './salon-d-essai.js';
import { ancienne, chezLAncienne, direct, DIVISEE, enLigneDeCommande, essayer, etat, fichier, intermediaire, ligne, modifie, now, operation, ouvrir, paquet, parts, poser, preparer, recente, recu, relais, remplir, SQL } from './versions-43-scene.js';
import { version } from './versions-simulees.js';

beforeAll(preparer, 60_000);

describe('[niveau 0] #43 · 1, 2 et 5. Ce qu’une version ne comprend pas voyage et revient', () => {
  for (const [nom, voie] of Object.entries({ direct, relais: relais(), fichier }))
    it(`1. par ${nom} : l’ancienne reçoit tout, modifie, renvoie ; la récente retrouve tout, sans conflit`, async () => {
      const r = await ouvrir(recente);
      const a = await ouvrir(ancienne);
      remplir(r);
      const avant = etat(r);
      expect((await voie([r, recente], [a, ancienne])).conflicts).toEqual([]);
      expect(etat(a)).toEqual(avant);
      // L'ancienne n'en connaît rien, et ne s'en trouve pas mal.
      expect(Object.keys(a.load())).not.toContain('persons');

      const l = a.load();
      a.upsert('accounts', { ...l.accounts.find((x) => x.id === 'livret')!, name: 'Livret A' });
      a.upsert('tirelires', { ...l.tirelires.find((x) => x.id === 'tir')!, name: 'Été' });
      const auto = l.automations[0]!;
      a.upsert('automations', { ...auto, name: 'Achats', action: { ...auto.action, allocation: auto.action.allocation!.map((x) => (x.share.kind === 'percent' ? { ...x, share: { kind: 'percent', pct: 50 } } : x)) } });
      const flux = l.plannedFlows[0]!;
      a.upsert('plannedFlows', { ...flux, name: 'Internet', action: { ...flux.action, allocation: flux.action!.allocation!.map((x) => (x.categoryId ? { ...x, share: { kind: 'fixed', amount: -1500 } } : x)) } } as typeof flux);
      expect((await voie([a, ancienne], [r, recente])).conflicts).toEqual([]);
      expect(etat(r)).toEqual(etat(a));

      const lu = r.load() as unknown as Record<string, Array<Record<string, unknown>>>;
      expect(lu['accounts']!.find((x) => x['id'] === 'livret')).toMatchObject({ name: 'Livret A', personId: 'p1', offBank: true, linkedDatasetId: '11111111-1111-4111-8111-111111111111', linkedPersonId: 'x' });
      expect(lu['tirelires']!.find((x) => x['id'] === 'tir')).toMatchObject({ name: 'Été', personId: 'p2' });
      expect(lu['automations']![0]).toMatchObject({ name: 'Achats', action: { personId: 'p1', allocation: [{ personId: 'p1', share: { pct: 50 } }, { personId: 'p2' }] } });
      expect(lu['plannedFlows']![0]).toMatchObject({ name: 'Internet', action: { personId: 'p2', allocation: [{ personId: 'p1', share: { amount: -1500 } }, {}] } });
      expect(lu['persons']).toHaveLength(2);
      expect(lu['splits']![0]).toMatchObject({ parts: [{ personId: 'p1', weight: 1 }, { personId: 'p2', weight: 2 }], tirelireId: 'tir' });
      expect((r.readSettings() as unknown as Record<string, unknown>)['datasetName']).toBe('Maison');
      // Chaque écriture de l'ancienne n'a touché que ce qu'elle a changé.
      expect(etat(r).filter((x) => !avant.some((y) => y.hlc === x.hlc)).map((x) => `${x.t} ${x.id}`)).toEqual(['accounts livret', 'automations auto', 'planned_flows flux', 'tirelires tir']);
    });

  it('2. de la récente à l’ancienne, à l’intermédiaire, puis à la récente : rien ne se perd', async () => {
    const r = await ouvrir(recente);
    const a = await ouvrir(ancienne);
    const i = await ouvrir(intermediaire);
    const r2 = await ouvrir(recente);
    remplir(r);
    await fichier([r, recente], [a, ancienne]);
    await fichier([a, ancienne], [i, intermediaire]);
    // L'intermédiaire range à leur place les noms qu'elle connaît, et garde les autres.
    expect(i.query('SELECT name FROM persons ORDER BY id')).toEqual([{ name: 'Alix' }, { name: 'Noé' }]);
    expect(i.query("SELECT person_id, extra FROM accounts WHERE id = 'livret'")).toEqual([{ person_id: 'p1', extra: expect.stringContaining('off_bank') }]);
    expect(i.query('SELECT "table" AS t FROM extra_rows ORDER BY 1')).toEqual([{ t: 'settings' }, { t: 'splits' }]);
    await fichier([i, intermediaire], [r2, recente]);
    expect(etat(r2)).toEqual(etat(r));
    expect(r2.query('SELECT COUNT(*) AS n FROM extra_rows')).toEqual([{ n: 0 }]);
  });

  it('2. mise à jour, l’ancienne retrouve sur son propre fichier ce qu’elle gardait, et rien ne repart', async () => {
    const r = await ouvrir(recente);
    const a = await ouvrir(ancienne);
    remplir(r);
    await fichier([r, recente], [a, ancienne]);
    const instance: InstanceState = a.instanceState();
    for (const v of [intermediaire, recente]) {
      const m = await v.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), instance });
      expect(etat(m)).toEqual(etat(a));
      expect(m.getKnowledge()).toEqual(a.getKnowledge());
      expect(m.rowsNewerThan(r.getKnowledge())).toEqual([]);
      expect(v.coeur.marqueDesDonnees(m)).toBe(ancienne.coeur.marqueDesDonnees(a));
      expect(m.gardees).toEqual([]);
      expect((m.load() as unknown as Record<string, unknown[]>)['persons']).toHaveLength(2);
    }
  });

  it('5. un paquet au format_min plus grand relève celui du fichier, qui ne baisse plus ; relayé, il fait refuser l’ancienne', async () => {
    const exigeante = await version('tout', { min: 21 });
    const e = await ouvrir(exigeante);
    const i = await ouvrir(intermediaire);
    const a = await ouvrir(ancienne);
    const r = await ouvrir(recente);
    remplir(e);
    expect(e.formatMin).toBe(21);
    expect(i.formatMin).toBe(20);
    await intermediaire.coeur.receiveBundleFile(i, await paquet(e, exigeante));
    expect(i.formatMin).toBe(21);
    await intermediaire.coeur.receiveBundleFile(i, await paquet(a, ancienne));
    expect(i.formatMin).toBe(21);
    expect(intermediaire.exportRequest(i)).toMatchObject({ version: 21, min: 21 });
    expect((await intermediaire.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export() })).formatMin).toBe(21);
    expect((await recente.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export(), verifier: true })).formatMin).toBe(21);

    const avant = etat(a);
    expect(await essayer(async () => ancienne.coeur.receiveBundleFile(a, await paquet(i, intermediaire)))).toMatchObject({ reason: 'recent', message: expect.stringContaining('mettez à jour Tirelire sur cet appareil') });
    expect(await essayer(() => ancienne.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export(), verifier: true }))).toMatchObject({ reason: 'recent' });
    expect(etat(a)).toEqual(avant);
    expect(a.formatMin).toBe(20);
    await recente.coeur.receiveBundleFile(r, await paquet(i, intermediaire));
    expect(r.formatMin).toBe(21);
  });
});

describe('[niveau 1] #43 · 3. Une plus récente lit une plus ancienne', () => {
  it('3. une récente lit les paquets, le fichier et l’instance d’une ancienne ; au-delà, le refus est celui d’aujourd’hui', async () => {
    const a = await ouvrir(ancienne);
    a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
    const m = await recente.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), verifier: true, instance: a.instanceState() });
    expect(m.siteId).toBe(a.siteId);
    expect(etat(m)).toEqual(etat(a));
    const bundle = ancienne.coeur.exportBundle(a);
    const r = await ouvrir(recente);
    expect(recente.coeur.importBundle(r, bundle).applied).toBe(1);
    expect(await essayer(() => recente.coeur.importBundle(r, { ...bundle, version: 16, min: 16 }))).toMatchObject({ reason: 'ancien', message: expect.stringContaining('mettez à jour Tirelire sur l’autre appareil') });
    expect(await essayer(() => ancienne.coeur.LedgerStore.create({ sqlJs: SQL, bytes: modifie(a, (db) => db.run("UPDATE meta SET value = '16' WHERE key = 'format_version'")) }))).toMatchObject({ reason: 'ancien' });
  });

  it('3. l’instance de la ligne de commande écrite par une version plus ancienne se lit encore', async () => {
    await enLigneDeCommande(async (dossier, ecrire) => {
      const f = join(dossier, 'essai.sqlite');
      const a = await ouvrir(ancienne);
      a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
      writeFileSync(f, a.export());
      const un = await ecrire(ancienne, ['regler', f, '--jour', '5']);
      const deux = await ecrire(recente, ['regler', f, '--jour', '6']);
      expect(deux['instance']).toBe(un['instance']);
    });
  });
});

describe('[niveau 0] #43 · 4. Ce qui se refuse avant toute écriture', () => {
  it('4. en direct, chacun dit quel appareil mettre à jour ; rien ne s’écrit', async () => {
    const exigeante = await version('tout', { min: 21 });
    const e = await ouvrir(exigeante);
    const a = await ouvrir(ancienne);
    remplir(e);
    a.upsert('categories', { id: 'autre', name: 'Loisirs', nature: 'expense' });
    const avant = [etat(e), etat(a)];
    const [te, ta] = exigeante.coeur.memoryTransportPair();
    const [re, ra] = await Promise.all([essayer(() => exigeante.coeur.runSync(e, te)), essayer(() => ancienne.coeur.runSync(a, ta))]);
    expect(re?.message).toMatch(/mettez à jour Tirelire sur l’autre appareil/);
    expect(ra?.message).toMatch(/mettez à jour Tirelire sur cet appareil/);
    expect([etat(e), etat(a)]).toEqual(avant);
  });

  it('4. au relais, la lecture s’arrête juste avant le dépôt illisible, et reprend là après la mise à jour', async () => {
    const exigeante = await version('tout', { min: 21 });
    const [r, e, a] = [await ouvrir(recente), await ouvrir(exigeante), await ouvrir(ancienne)];
    r.upsert('categories', { id: 'un', name: 'Un', nature: 'expense' });
    remplir(e);
    const depots = [
      { id: 1, signed: signe(r, recente.coeur.exportBundle(r)) },
      { id: 2, signed: signe(e, exigeante.coeur.exportBundle(e)) },
    ];
    const lu = ancienne.coeur.receiveDeposits(a, depots as never);
    expect(lu).toMatchObject({ applied: 1, tooRecent: true, skipped: 0 });
    expect(ancienne.coeur.lastDepositRead(a)).toBe(1);
    const m = await exigeante.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), instance: a.instanceState() });
    exigeante.coeur.receiveDeposits(m, depots.filter((d) => d.id > exigeante.coeur.lastDepositRead(m)) as never);
    expect((m.load() as unknown as Record<string, unknown[]>)['persons']).toHaveLength(2);
    expect(etat(m)).toEqual([...etat(e), ...etat(r)].sort((x, y) => (`${x.t} ${x.id}` < `${y.t} ${y.id}` ? -1 : 1)));
  });
});

describe('[niveau 0] #43 · 7 et 9. Le fichier qui s’ouvre', () => {
  it('7. la sauvegarde de l’ancienne se rouvre avec l’inconnu et les clés de meta ; elle ouvre aussi celle de la récente', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const octets = modifie(r, (db) => db.run("INSERT INTO meta (key, value) VALUES ('cle_a_venir', 'gardée')"));
    expect(await ancienne.coeur.verifierFichier(octets, { sqlJs: SQL })).toMatchObject({ ouvre: true, gardees: [] });
    const a = await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets, verifier: true });
    expect(etat(a)).toEqual(etat(r));
    expect(a.datasetId).toBe(JEU);
    const rouvert = await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), verifier: true });
    expect(etat(rouvert)).toEqual(etat(r));
    expect(rouvert.query("SELECT id, data, hlc FROM extra_rows WHERE \"table\" = 'meta'")).toEqual([{ id: 'cle_a_venir', data: '{"value":"gardée"}', hlc: '' }]);
    expect(rouvert.rowsNewerThan({}).some((x) => x.t === 'meta')).toBe(false);
    // Le fichier que l'application tient, écrit par la récente, s'ouvre de même.
    expect(etat(await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets }))).toEqual(etat(r));
  });

  it('7 et 10. par la ligne de commande : l’ancienne reprend cette sauvegarde, corrige un compte, et n’en perd rien', async () => {
    const avant = await chezLAncienne();
    const source = modifie(avant, (db) => db.run("INSERT INTO extra_rows VALUES ('meta', 'cle_a_venir', '{\"value\":\"gardée\"}', '')"));
    await enLigneDeCommande(async (dossier, ecrire, lancer) => {
      const [f, s] = [join(dossier, 'essai.sqlite'), join(dossier, 'sauvegarde.sqlite')];
      writeFileSync(s, source);
      expect(await lancer(ancienne, ['verifier-fichier', s])).toContain('s’ouvre');
      await ecrire(ancienne, ['remplacer-donnees', f, '--par-fichier', s]);
      await ecrire(ancienne, ['corriger-compte', f, '--compte', 'Livret', '--nom', 'Livret B']);
      const r = await recente.coeur.LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)), verifier: true });
      const livret = (s: LedgerStore) => ligne(s, 'accounts', 'livret').v;
      expect(livret(r)).toMatchObject({ ...livret(avant), name: 'Livret B' });
      const sansLeLivret = (s: LedgerStore) => etat(s).filter((x) => x.id !== 'livret');
      expect(sansLeLivret(r)).toEqual(sansLeLivret(avant));
      expect(r.query("SELECT id, data FROM extra_rows WHERE \"table\" = 'meta'")).toEqual([{ id: 'cle_a_venir', data: '{"value":"gardée"}' }]);
    });
  });

  it('9. une valeur gardée au nom devenu connu, mais invalide, reste gardée ; l’ouverture et le verdict la disent', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const a = await ouvrir(ancienne);
    const bundle = recente.coeur.exportBundle(r);
    const hlc = bundle.rows[0]!.hlc;
    const rows = bundle.rows.map((x) => (x.t === 'accounts' ? { ...x, v: { ...x.v, person_id: 'absente', off_bank: 'peut-être' } } : x));
    rows.push({ t: 'persons', id: 'p9', hlc, v: { name: null } }, { t: 'settings', id: 'datasetName', hlc, v: { value: '12' } });
    ancienne.coeur.importBundle(a, { ...bundle, rows: [...new Map(rows.map((x) => [`${x.t} ${x.id}`, x])).values()] });
    const octets = a.export();
    for (const verifier of [true, false]) {
      const m = await recente.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets, verifier, instance: a.instanceState() });
      expect(etat(m)).toEqual(etat(a));
      const dits = m.gardees.map((g) => [g.table, g.id, g.colonne]).sort();
      expect(dits).toEqual([['accounts', 'livret', 'off_bank'], ['accounts', 'livret', 'person_id'], ['persons', 'p9', 'name'], ['settings', 'datasetName', 'value']].sort());
      // Elle ne sert pas, et reste quand la ligne se réécrit.
      const livret = m.load().accounts.find((x) => x.id === 'livret')! as unknown as Record<string, unknown>;
      expect(livret['personId']).toBeUndefined();
      expect(livret['linkedPersonId']).toBe('x');
      poser(m, 'accounts', { ...livret, name: 'Autre' });
      expect(ligne(m, 'accounts', 'livret').v).toMatchObject({ name: 'Autre', person_id: 'absente', off_bank: 'peut-être' });
      expect((await recente.coeur.LedgerStore.create({ sqlJs: SQL, bytes: m.export() })).gardees).toHaveLength(4);
    }
    const verdict = await recente.coeur.verifierFichier(octets, { sqlJs: SQL });
    expect(verdict).toMatchObject({ ouvre: true });
    expect(verdict.ouvre && verdict.gardees).toHaveLength(4);
  });
});

describe('[niveau 0] #43 · 10 et 11. Les gestes gardent l’inconnu', () => {
  it('10. réécrire sans rien changer n’écrit rien ; modifier, supprimer et régler gardent l’inconnu', async () => {
    const a = await chezLAncienne();
    const avant = etat(a);
    const l = a.load() as unknown as Record<string, Array<Record<string, unknown>>>;
    for (const cle of ancienne.coeur.LEDGER_KEYS) for (const x of l[cle] ?? []) if (ligne(a, ancienne.coeur.TABLES[cle]!.name, x['id'] as string).hlc) poser(a, cle, x);
    expect(etat(a)).toEqual(avant);
    a.remove('accounts', 'livret');
    expect(ligne(a, 'accounts', 'livret').v).toMatchObject({ person_id: 'p1', off_bank: 1, deleted_at: expect.any(String) });
    // Une écriture qui ne porte que les colonnes connues, celle d'une copie, garde l'inconnu aussi.
    a.writeRows([{ t: 'tirelires', id: 'tir', v: { ...Object.fromEntries(Object.entries(ligne(a, 'tirelires', 'tir').v).filter(([k]) => k !== 'person_id')), name: 'Mer' } }]);
    expect(ligne(a, 'tirelires', 'tir').v).toMatchObject({ name: 'Mer', person_id: 'p2' });
  });

  it('10. une liste JSON garde l’inconnu de ses éléments conservés, et un retiré l’emporte avec lui', async () => {
    const a = await chezLAncienne();
    const auto = a.load().automations[0]!;
    const action = () => JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string) as { personId?: string; allocation?: Array<{ personId?: string; categoryId?: string }> };
    a.upsert('automations', { ...auto, action: { ...auto.action, state: 'lock' } });
    expect(action()).toMatchObject({ personId: 'p1', state: 'lock', allocation: [{ personId: 'p1' }, { personId: 'p2' }] });
    a.upsert('automations', { ...auto, action: { allocation: [{ tirelireId: 'tir', share: { kind: 'variable' } }] } });
    expect(action()).toEqual({ personId: 'p1', allocation: [{ tirelireId: 'tir', share: { kind: 'variable' } }] });
  });

  it('10. de deux éléments de même catégorie, retirer ou déplacer le premier laisse au second sa personne ; deux éléments changés se suivent dans l’ordre', async () => {
    const a = await chezLAncienne();
    const auto = a.load().automations.find((x) => x.id === 'auto')!;
    const [quarante, reste] = auto.action.allocation! as [never, never];
    const personnes = (allocation: unknown[]) => {
      a.upsert('automations', { ...auto, action: { allocation } } as never);
      return (JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string) as { allocation: Array<{ personId?: string }> }).allocation.map((x) => x.personId);
    };
    expect(personnes([reste, quarante])).toEqual(['p2', 'p1']);
    expect(personnes([quarante, reste])).toEqual(['p1', 'p2']);
    expect(personnes([{ categoryId: 'cat', share: { kind: 'percent', pct: 10 } }, { categoryId: 'cat', share: { kind: 'percent', pct: 20 } }])).toEqual(['p1', 'p2']);
    expect(personnes([quarante, reste])).toEqual(['p1', 'p2']);
    expect(personnes([{ categoryId: 'cat', share: { kind: 'percent', pct: 10 } }, reste])).toEqual(['p1', 'p2']);
    expect(personnes([reste])).toEqual(['p2']);
  });

  it('10. par le budget JSON', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const p = c.importerBudgetJson(JSON.stringify(c.ecrireBudgetJson(a.load())).replace('"Vacances"', '"Mer"'), a.load());
    if (!p.ok) throw new Error(p.message);
    c.appliquerBudget(a, p.application);
    expect(ligne(a, 'tirelires', 'tir').v).toMatchObject({ name: 'Mer', person_id: 'p2' });
    expect(ligne(a, 'accounts', 'livret').v).toMatchObject({ person_id: 'p1' });
    expect(JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string)).toMatchObject({ personId: 'p1' });
  });

  it('11. à la main, la ventilation ne se redécoupe pas ; catégorie, date et suppression entière restent possibles', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const l = a.load();
    const parts = l.subOperations.filter((s) => s.operationId === DIVISEE);
    const avant = etat(a);
    const attendu = /vient d’une version plus récente de Tirelire : mettez à jour Tirelire sur cet appareil/;
    const gestes: Array<[string, () => unknown]> = [
      ['retirer une part', () => a.remove('subOperations', 'part-1')],
      ['en ajouter une', () => a.upsert('subOperations', { id: 'neuve', operationId: DIVISEE, share: { kind: 'fixed', amount: -1 } })],
      ['changer la répartition', () => a.upsert('subOperations', { ...parts.find((s) => s.id === 'part-1')!, share: { kind: 'fixed', amount: -2 } })],
      ['diviser une part', () => a.upsert('subOperations', { id: 'neuve', operationId: DIVISEE, parentId: 'part-1', share: { kind: 'variable' } })],
      ['l’éditeur', () => c.editDivision(l, DIVISEE, [{ share: { kind: 'variable' } }])],
      ['repartir de zéro', () => c.writeEcriture(a, c.resetOperation(l, DIVISEE))],
    ];
    for (const [nom, geste] of gestes) {
      expect((await essayer(geste))?.message, nom).toMatch(attendu);
      expect(etat(a), nom).toEqual(avant);
    }
    c.writeEcriture(a, c.editDivision(l, DIVISEE, parts.map((s) => ({ id: s.id, share: s.share, categoryId: 'cat', tirelireId: 'tir', date: '2026-01-06' })), { label: 'Corrigé' }));
    expect(ligne(a, 'sub_operations', 'part-1').v).toMatchObject({ person_id: 'p1', tirelire_id: 'tir', date: '2026-01-06' });
    const r = c.removeOperations(a.load(), [DIVISEE], false);
    c.writeEcriture(a, r.ecriture!);
    expect(a.load().operations.find((o) => o.id === DIVISEE)!.deletedAt).toBeDefined();
  });

  it('11. une ventilation plus récente se reçoit ; une copie garde l’inconnu de chaque part', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const a = await ouvrir(ancienne);
    await fichier([r, recente], [a, ancienne]);
    r.remove('subOperations', 'part-1');
    await ancienne.coeur.receiveBundleFile(a, await paquet(r, recente));
    expect(a.load().subOperations.filter((s) => s.operationId === DIVISEE && !s.deletedAt)).toHaveLength(1);
    const copie = ancienne.copiedVentilation(a.load().subOperations.filter((s) => !s.deletedAt), DIVISEE, 'op-copie');
    a.upsert('operations', { ...a.load().operations.find((o) => o.id === DIVISEE)!, id: 'op-copie' });
    for (const s of copie) a.upsert('subOperations', s);
    expect(ligne(a, 'sub_operations', copie[0]!.id).v).toMatchObject({ operation_id: 'op-copie', person_id: 'p2' });
  });
});

describe('[niveau 0] #43 · 1, 10 et 11. Une part qui prend l’identifiant d’une autre porte ce qu’elle recopie', () => {
  /** `une`, ventilée par `source`, rapprochée par `x`, que la règle « x » classe en une part. */
  const rapprochee = (source: Array<Record<string, unknown>>, deX: Record<string, unknown> = {}) =>
    recu((r) => {
      poser(r, 'operations', operation('une'));
      source.forEach((p, i) => poser(r, 'subOperations', { id: `u-${i}`, operationId: 'une', ...p }));
      poser(r, 'operations', operation('x', { resumedOperationId: 'une' }));
      poser(r, 'subOperations', { id: 'x-0', operationId: 'x', categoryId: 'autre', share: { kind: 'variable' }, ...deX });
      poser(r, 'automations', { id: 'regle', selection: { labelPattern: '^X$' }, rank: 'm', action: { categoryId: 'autre' } });
    });
  const retirer = (a: LedgerStore) => {
    const g = ancienne.coeur.removeAutomation(a.load(), 'regle');
    if (!g.ok) throw new Error(g.message);
    ancienne.coeur.writeEcriture(a, g.ecriture);
  };

  it('retirer un automatisme rend à l’opération les deux parts de sa source, chacune avec sa personne', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'fixed', amount: -2500 }, personId: 'p1' }, { categoryId: 'cat', share: { kind: 'variable' }, personId: 'p2' }]);
    retirer(a);
    expect(parts(a, 'x')).toEqual([['cat', 'p1', 'fixed'], ['cat', 'p2', 'variable']]);
    expect(parts(a, 'x')).toEqual(parts(a, 'une'));
    expect(a.laissees.size).toBe(0);
  });

  it('la source ne diffère que par la personne : elle revient aussi', async () => {
    const a = await rapprochee([{ categoryId: 'autre', share: { kind: 'variable' }, personId: 'p1' }]);
    retirer(a);
    expect(parts(a, 'x')).toEqual([['autre', 'p1', 'variable']]);
  });

  it('la part remplacée porte une autre personne : l’opération reste telle quelle, et se compte', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' }], { personId: 'p2' });
    const avant = etat(a).filter((x) => x.v['operation_id'] === 'x');
    retirer(a);
    expect(etat(a).filter((x) => x.v['operation_id'] === 'x')).toEqual(avant);
    expect([...a.laissees]).toEqual(['x']);
  });

  it('au dépôt : une part vivante prend l’inconnu de celle qu’elle recopie, garde le sien si le geste n’en dit rien, et ne le perd pas dans une ventilation protégée', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' }]);
    const x = () => a.load().subOperations.find((s) => s.id === 'x-0')!;
    a.upsert('subOperations', { ...x(), fromNewer: { person_id: 'p1' } });
    expect(ligne(a, 'sub_operations', 'x-0').v['person_id']).toBe('p1');
    const { fromNewer: _, ...sans } = x();
    a.upsert('subOperations', { ...sans, categoryId: 'cat' });
    expect(ligne(a, 'sub_operations', 'x-0').v).toMatchObject({ person_id: 'p1', category_id: 'cat' });
    expect(() => a.upsert('subOperations', { ...x(), fromNewer: { person_id: 'p2' } })).toThrow(/version plus récente/);
    expect(ligne(a, 'sub_operations', 'x-0').v['person_id']).toBe('p1');
  });

  it('« même opération », puis un automatisme qui corrige la catégorie : la personne de la part recopiée reste', async () => {
    const a = await recu((r) => {
      poser(r, 'operations', operation('la', { date: '2026-01-06', label: 'MARCHE FICTIF 12', normalizedLabel: 'MARCHE FICTIF 12' }));
      poser(r, 'subOperations', { id: 'la-0', operationId: 'la', categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' });
      poser(r, 'operations', operation('neuve', { label: 'MARCHE FICTIF', normalizedLabel: 'MARCHE FICTIF', state: 'untreated' }));
      poser(r, 'automations', { id: 'regle', selection: { labelPattern: '^MARCHE FICTIF$' }, rank: 'm', action: { categoryId: 'autre' } });
    });
    const g = ancienne.coeur.acceptSamePair(a.load(), 'la', 'neuve');
    if (!g.ok) throw new Error(g.message);
    expect(g.headId).toBe('neuve');
    ancienne.coeur.writeEcriture(a, g.patch);
    expect(parts(a, 'neuve')).toEqual([['autre', 'p1', 'variable']]);
  });

  it('la saisie d’une charge à matelas, dont une part porte une personne, se recopie avec elle au lieu de se recalculer du flux', async () => {
    const a = await recu((r) => {
      poser(r, 'needs', { id: 'matelas', tirelireId: 'tir', name: 'Matelas', kind: 'buffer', amount: 12000, periodicity: { unit: 'month', interval: 12, anchorDate: '2026-01-01' }, priority: 9 });
      poser(r, 'plannedFlows', { id: 'charge', name: 'Eau', kind: 'fixedCharge', amount: -2000, accountId: 'acc-principal', bufferTirelireId: 'tir', periodicity: { unit: 'month', interval: 1, anchorDate: '2026-01-05' }, dateWindowDays: 3, action: { categoryId: 'cat' } });
    });
    const c = ancienne.coeur;
    c.writeEcriture(a, c.correctPlannedOperation(a.load(), 'charge', '2026-01-05', -2000, '2026-01-05'));
    const saisie = a.load().operations.find((o) => o.origin === 'manual')!;
    const part = a.load().subOperations.find((s) => s.operationId === saisie.id)!;
    a.upsert('subOperations', { ...part, fromNewer: { person_id: 'p1' } });
    poser(a, 'operations', operation('banque', { state: 'untreated' }));
    c.writeEcriture(a, c.resumeEntry(a.load(), 'banque', saisie.id));
    expect(parts(a, 'banque')).toEqual(parts(a, saisie.id));
    expect(parts(a, 'banque').map((p) => p[1])).toEqual(['p1']);
  });
});

/** La même valeur, l'ordre des champs JSON mis à part. */
const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, y]) => [k, canon(y)])) : x);
const lu = (s: LedgerStore) => etat(s).map((r) => ({ ...r, v: Object.fromEntries(Object.entries(r.v).map(([k, x]) => [k, typeof x === 'string' && /^[[{]/.test(x) ? canon(JSON.parse(x)) : x])) }));

describe('[niveau 0] #43 · 1, 2 et 10. Des gestes au hasard entre trois versions', () => {
  it('les mêmes gestes, faits par trois versions ou par la récente seule, donnent à chaque pas les mêmes données', async () => {
    for (let graine = 1; graine <= 3; graine++) {
      let n = graine * 7919;
      const alea = () => (((n = (Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0) >>> 0) / 4294967296);
      let pas = 0;
      const heure = () => Date.UTC(2026, 0, 10) + pas * 1000;
      const roles = [recente, intermediaire, ancienne];
      // Le premier monde mêle les versions ; le second, le témoin, n'a que des récentes.
      const mondes = await Promise.all([roles, roles.map(() => recente)].map((vs) => Promise.all(vs.map(async (v, k) => ({ v, s: await ouvrir(v, { now: heure, siteId: `site${k}` }) })))));
      for (const m of mondes) remplir(m[0]!.s);
      for (pas = 1; pas <= 45; pas++) {
        const k = Math.floor(alea() * 3);
        const j = (k + 1 + Math.floor(alea() * 2)) % 3;
        const [quoi, x, y] = [alea(), alea(), alea()];
        for (const m of mondes) {
          const { s, v } = m[k]!;
          const l = s.load() as unknown as Record<string, Array<Record<string, any>>>;
          const un = (cle: string) => l[cle]!.filter((o) => !o['deletedAt'] && o['id'] !== 'acc-principal').sort((a, b) => (a['id'] < b['id'] ? -1 : 1)).at(Math.floor(x * 97) % Math.max(1, l[cle]!.filter((o) => !o['deletedAt'] && o['id'] !== 'acc-principal').length));
          const modifier = (cle: string, f: (o: Record<string, any>) => Record<string, any>) => { const o = un(cle); if (o) poser(s, cle, { ...o, ...f(o) }); };
          if (quoi < 0.1) poser(s, 'categories', { id: `cat${pas}`, name: 'Neuve', nature: 'expense' });
          else if (quoi < 0.2) modifier('accounts', () => ({ name: `compte ${pas}` }));
          else if (quoi < 0.3) modifier('tirelires', () => ({ name: `tirelire ${pas}` }));
          else if (quoi < 0.5) modifier(y < 0.5 ? 'automations' : 'plannedFlows', (o) => ({ action: { ...o['action'], allocation: (o['action'].allocation ?? []).slice(0, y < 0.1 ? -1 : undefined).map((p: any) => (p.share.kind === 'variable' ? p : { ...p, share: { ...p.share, ...(p.share.kind === 'fixed' ? { amount: -pas } : { pct: pas }) } })) } }));
          else if (quoi < 0.55) modifier('subOperations', () => ({ date: '2026-01-07' }));
          else if (quoi < 0.6) { const o = un(y < 0.5 ? 'automations' : 'accounts'); if (o) s.remove(y < 0.5 ? 'automations' : 'accounts', o['id']); }
          else if (quoi < 0.7) {
            // Rouvert, vérifié ou non : le même contenu.
            const rouvert = await v.coeur.LedgerStore.create({ sqlJs: SQL, now: heure, bytes: s.export(), instance: s.instanceState(), ...(y < 0.5 ? { verifier: true } : {}) });
            expect(etat(rouvert)).toEqual(etat(s));
            m[k] = { v, s: rouvert };
          } else await [direct, fichier][y < 0.5 ? 0 : 1]!([s, v], [m[j]!.s, m[j]!.v]);
        }
        for (const i of [0, 1, 2]) expect(lu(mondes[0]![i]!.s), `graine ${graine}, pas ${pas}, instance ${i}`).toEqual(lu(mondes[1]![i]!.s));
      }
    }
  }, 60_000);
});

// Version volontairement cassée du besoin : l'ancienne n'envoie que ce que son format connaît.
describe('[niveau 0] #43 · témoin', () => {
  it.fails('témoin rouge · une version plus ancienne qui écarte ce qu’elle ne comprend pas', async () => {
    const r = await ouvrir(recente);
    const a = await ouvrir(ancienne);
    const r2 = await ouvrir(recente);
    remplir(r);
    await fichier([r, recente], [a, ancienne]);
    const connues = new Map(Object.values(ancienne.coeur.TABLES).map((x) => [x.name, new Set(x.columns.map((c) => c.col))]));
    const toutes = a.rowsNewerThan.bind(a);
    a.rowsNewerThan = (k) => toutes(k).filter((x) => connues.has(x.t)).map((x) => ({ ...x, v: Object.fromEntries(Object.entries(x.v).filter(([c]) => connues.get(x.t)!.has(c))) }));
    await fichier([a, ancienne], [r2, recente]);
    expect(etat(r2)).toEqual(etat(r));
  });
});
