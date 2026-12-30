/**
 * Harnais d'audit de #615, au registre sous I10 et I7 (D103) : aucun appel du copilote n'écrit, valider écrit
 * exactement la proposition montrée, ou rien ; rien de ce qui décrit l'instance ne lui est rendu.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, exampleLedger, LedgerStore, marqueDesDonnees, noterSauvegarde, setDeviceName, todayISO, type RowState } from '../src/index.js';
import { COMMANDES, type Commande } from '../bin/commandes.js';
import { appeler } from '../bin/copilote.js';
import { cli, etat, instanceRendue, jouer, JOUR, lignes, normal, page, parContenu, PORTEE, reussi, SITE, SQL } from './copilote-615.js';

/** Une proposition simple : un compte ajouté. */
const ajout = (s: LedgerStore, nom: string) => jouer(s, 'ajouter-compte', ['--nom', nom]).then(reussi);

/** La table, où la commande `nom` se lance comme `lancer` le dit : une version cassée, pour un témoin. */
const cassee = (nom: string, lancer: (vraie: Commande) => Commande['lancer']) => COMMANDES.map((c) => (c.nom === nom ? { ...c, lancer: lancer(c) } : c));

describe('[niveau 0] #615 · proposer, puis valider', () => {
  it('3, 7 · le fichier, --exemple, --date et --valider sont refusés en le disant, sous toute forme', async () => {
    const s = await page();
    const avant = etat(s);
    const prop = `1234567890123.${SITE}.${'a'.repeat(64)}`;
    for (const c of PORTEE.filter((x) => x.nom !== 'catalogue-rapport'))
      for (const [args, dit] of [
        [['--valider', prop], '--valider'], [[`--valider=${prop}`], '--valider'], [[`--valider ${prop}`], '--valider'], [['--exemple'], '--exemple'], [['--date', JOUR], '--date'], [[`--date=${JOUR}`], '--date'], [['/tmp/x.sqlite'], 'Aucun fichier'],
      ] as const) {
        const r = await jouer(s, c.nom, args);
        expect(instanceRendue(r, s)).toEqual([]);
        expect(r.ok ? 'accepté' : r.message, `${c.nom} ${args.join(' ')}`).toContain(dit);
      }
    expect(etat(s)).toBe(avant);
  });

  it('6 à 9 · chaque commande qui écrit propose ce que propose la ligne de commande, n’écrit rien, et valider écrit exactement la proposition', { timeout: 120_000 }, async () => {
    const ecrivent = PORTEE.filter((c) => c.ecrit);
    expect(ecrivent.length).toBeGreaterThan(60);
    for (const c of ecrivent) {
      const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
      const vierge = await LedgerStore.create({ sqlJs: SQL });
      for (const a of exampleLedger().accounts) vierge.upsert('accounts', a);
      writeFileSync(join(dossier, 'b.sqlite'), vierge.export());
      const essai = await c.ecrit!.essai(dossier);
      const i = essai.indexOf('--date');
      const jour = i < 0 ? todayISO() : essai[i + 1]!;
      const args = i < 0 ? [...essai] : essai.filter((_, k) => k !== i && k !== i + 1);
      const s = await page(new Uint8Array(readFileSync(join(dossier, 'b.sqlite'))));
      const attendu = await cli([c.nom, 'b.sqlite', ...essai], dossier);
      expect(attendu.code, `${c.nom} : ${attendu.erreur}`).toBe(0);
      const { source: _s, instance: _i, proposal: _p, budget: _b, ...json } = attendu.json();
      for (const ch of json['changes']) delete ch.hlc;

      let notifie = 0;
      s.onChange(() => notifie++);
      const avant = etat(s);
      const parLigne = lignes(s);
      const r = reussi(await jouer(s, c.nom, parContenu(args, dossier), jour));
      expect(etat(s), c.nom).toBe(avant);
      expect(notifie).toBe(0);
      const neufs = new Set<string>([...r.rendu.changes, ...json['changes']].filter((x: any) => x.change === 'created').map((x: any) => x.id as string));
      expect(normal(r.rendu, neufs), c.nom).toBe(normal(json, neufs));
      expect(instanceRendue(r, s), c.nom).toEqual([]);

      // Valider : chaque colonne proposée, et rien d'autre, sous l'identité de la page, avec une horloge neuve.
      const derniere = s.instanceState().lastHlc ?? '';
      expect(r.proposition!.valider(s), c.nom).toEqual({ ok: true });
      expect(notifie).toBe(r.rendu.changes.length ? 1 : 0);
      const attendues = new Map<string, RowState['v']>([...parLigne].map(([k, x]) => [k, x.v]));
      for (const ch of r.rendu.changes) attendues.set(`${ch.table}/${ch.id}`, { ...(attendues.get(`${ch.table}/${ch.id}`) ?? {}), ...Object.fromEntries(ch.columns.map((x: any) => [x.column, x.after])) });
      const sansNul = (v: RowState['v']) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).sort());
      const ecrites = lignes(s);
      expect([...ecrites.keys()].sort(), c.nom).toEqual([...attendues.keys()].sort());
      for (const [k, v] of attendues) expect(sansNul(ecrites.get(k)!.v), `${c.nom} ${k}`).toEqual(sansNul(v));
      for (const ch of r.rendu.changes) {
        const { hlc } = ecrites.get(`${ch.table}/${ch.id}`)!;
        expect(hlc.endsWith(SITE) && hlc > derniere, c.nom).toBe(true);
      }
      expect(r.proposition!.valider(s).ok, `${c.nom}, une seconde fois`).toBe(false);
      expect(readdirSync(dossier).filter((f) => f.endsWith('.instance.json'))).toEqual([]);
    }
  });

  it('8 · les données ont changé — un geste, une autre proposition, une synchronisation — : rien ne s’écrit ; l’instance seule, si', async () => {
    const s = await page();
    const a = await ajout(s, 'A');
    const b = await ajout(s, 'B');
    noterSauvegarde(s, { date: JOUR, marque: 'x' });
    setDeviceName(s, 'Autre nom');
    expect(a.proposition!.valider(s)).toEqual({ ok: true });
    const apresA = marqueDesDonnees(s);
    expect(b.proposition!.valider(s)).toMatchObject({ ok: false, message: expect.stringContaining('nouvelle proposition') });
    expect(marqueDesDonnees(s)).toBe(apresA);

    const c = await ajout(s, 'C');
    s.setSetting('principalCushion', s.readSettings().principalCushion + 1);
    expect(c.proposition!.valider(s).ok).toBe(false);

    const autre = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    const d = await ajout(s, 'D');
    autre.setSetting('principalCushion', 77700);
    s.receive(autre.rowsNewerThan(s.getKnowledge()), { senderKnowledge: autre.getKnowledge(), learn: autre.getKnowledge(), dataset: autre.datasetId });
    expect(d.proposition!.valider(s).ok).toBe(false);
    expect(s.load().accounts.map((x) => x.name)).not.toEqual(expect.arrayContaining(['B', 'C', 'D']));
  });

  it('8 · ce qui est validé part à la prochaine synchronisation', async () => {
    const s = await page();
    const autre = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    const e = await ajout(s, 'E');
    e.proposition!.valider(s);
    const partent = s.rowsNewerThan(autre.getKnowledge());
    expect(partent.map((r) => r.v['name'])).toEqual(['E']);
    autre.receive(partent, { senderKnowledge: s.getKnowledge(), learn: s.getKnowledge(), dataset: s.datasetId });
    expect(autre.load().accounts.map((x) => x.name)).toContain('E');
  });

  it.fails('témoin rouge · une commande appelée par le copilote qui écrit dans les données de la page', async () => {
    const s = await page();
    const avant = etat(s);
    const table = cassee('regler', (vraie) => (args, io) => (io.page!.store.setSetting('principalCushion', 1), vraie.lancer(args, io)));
    await appeler({ commande: 'regler', arguments: ['--coussin', '900'] }, () => ({ store: s, asOf: JOUR, sqlJs: SQL }), table);
    expect(etat(s)).toBe(avant);
  });
});

describe('[niveau 1] #615 · ce qui est rendu au copilote', () => {
  it('2, 9 · chaque lecture rend ce que rend la ligne de commande sur le fichier des mêmes données, sans rien changer', async () => {
    const s = await page();
    const l = s.load();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    let notifie = 0;
    s.onChange(() => notifie++);
    const avant = etat(s);
    const besoins: Record<string, string[]> = { operation: ['--operation', l.operations[0]!.id], semblables: ['--operation', l.operations[0]!.id], 'propositions-groupe': ['--operations', l.operations[0]!.id], 'choix-operations': ['--operations', l.operations[0]!.id] };
    const jouees: string[] = [];
    for (const c of PORTEE.filter((x) => !x.ecrit)) {
      const args = besoins[c.nom] ?? [];
      const attendu = await cli([c.nom, ...(c.arguments.length ? ['b.sqlite', '--date', JOUR] : []), ...args], dossier);
      const r = await jouer(s, c.nom, args);
      if (attendu.code !== 0) {
        expect(r.ok, `${c.nom} : ${attendu.erreur}`).toBe(false);
        continue;
      }
      jouees.push(c.nom);
      const { source: _s, ...rendu } = attendu.json();
      expect(reussi(r).rendu, c.nom).toEqual(rendu);
      expect(reussi(r).proposition).toBeUndefined();
      expect(instanceRendue(reussi(r).rendu, s), c.nom).toEqual([]);
    }
    expect(PORTEE.filter((c) => !c.ecrit && !jouees.includes(c.nom)).map((c) => c.nom)).toEqual(['attendu-non-recu', 'simuler-propositions']);
    // Les deux qui ne se lisent pas sans argument : une occurrence répondue, et une proposition à simuler.
    const plusTard = addDays(JOUR, 90);
    const cle = reussi(await jouer(s, 'a-ajuster', [], plusTard)).rendu.proposals[0].key as string;
    for (const [nom, args, date] of [['simuler-propositions', ['--propositions', cle], plusTard], ['attendu-non-recu', ['--flux', 'flow-salaire', '--occurrence', '2026-08-28'], JOUR]] as const) {
      const { source: _s, ...rendu } = (await cli([nom, 'b.sqlite', '--date', date, ...args], dossier)).json();
      expect(reussi(await jouer(s, nom, args, date)).rendu, nom).toEqual(rendu);
      expect(instanceRendue(rendu, s), nom).toEqual([]);
    }
    expect(etat(s)).toBe(avant);
    expect(notifie).toBe(0);
  }, 30_000); // toutes les lectures, par les deux voies : près de cinq secondes sur une machine de la CI

  it('9 · une proposition mise en JSON ne montre rien d’elle-même', async () => {
    const s = await page();
    expect(JSON.stringify((await ajout(s, 'F')).proposition)).toBe('{}');
  });

  it.fails('témoin rouge · une lecture qui rend au copilote l’identité de l’instance', async () => {
    const s = await page();
    const table = cassee('soldes', () => (_args, io) => (io.sortie(JSON.stringify({ compte: io.page!.store.siteId })), Promise.resolve(0)));
    const r = await appeler({ commande: 'soldes' }, () => ({ store: s, asOf: JOUR, sqlJs: SQL }), table);
    expect(instanceRendue(r, s)).toEqual([]);
  });
});
