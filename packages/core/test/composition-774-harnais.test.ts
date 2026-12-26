/** Harnais d'audit de #774 (1/1) : `creer-patron-rapport --depuis` avec `--composition`. « Fait quand » 1 au
 *  niveau 3 (le refus en clair), « Fait quand » 2 au niveau 2 (le patron qui naît). Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LedgerStore, REPORT_OFFER, createFromProvided, createReportTemplate, reportComposition } from '../src/index.js';

let dossier: string;

async function jouer(...argv: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(argv, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, sortie, erreur };
}

const fichier = () => readFileSync(join(dossier, 'foyer.sqlite'));
const composition = (c: unknown) => writeFileSync(join(dossier, 'c.json'), JSON.stringify(c));
const creer = (...args: string[]) => jouer('creer-patron-rapport', 'foyer.sqlite', ...args);
const general = () => REPORT_OFFER.patterns.find((p) => p.id === 'general')!;
const laSienne = () => reportComposition({ ...general(), origin: { kind: 'provided' } })!;

beforeEach(async () => {
  dossier = mkdtempSync(join(tmpdir(), 'patrons-774-'));
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
  writeFileSync(join(dossier, 'foyer.sqlite'), store.export());
  store.close();
});

describe('[niveau 3] #774 · --depuis avec une composition mal formée', () => {
  const malFormees: unknown[] = [null, 3, [], {}, { description: 3, blocks: [] }, { description: null, blocks: [] }, { blocks: null }, { blocks: [null] }, { blocks: [{ block: 'inconnu' }] }, { blocks: [], autre: 1 }];
  it.each(malFormees.flatMap((c) => [[c, ['--nom', 'X']], [c, []]] as [unknown, string[]][]))('%j %j : même code et même message que --composition seule, rien ne s’écrit', async (c, nom) => {
    composition(c);
    const avant = fichier();
    const seule = await creer('--composition', 'c.json', ...nom);
    const depuis = await creer('--depuis', 'general', '--composition', 'c.json', ...nom);
    expect(seule.code).toBe(1);
    expect(depuis).toEqual(seule);
    expect(fichier().equals(avant)).toBe(true);
  });
});

describe('[niveau 2] #774 · --depuis avec une composition bien formée : le même patron qu’avant', () => {
  const patron = async (...args: string[]) => {
    const r = await creer('--depuis', 'general', '--composition', 'c.json', ...args);
    expect(r.code, r.erreur).toBe(0);
    return JSON.parse(r.sortie)['pattern'];
  };

  it('la sienne, sans nom : lié, au nom du patron fourni', async () => {
    composition(laSienne());
    expect(await patron()).toMatchObject({ kind: 'linked', follows: 'general', name: general().name });
  });

  it('une autre, avec un nom : personnel, aux blocs donnés', async () => {
    const blocks = [...laSienne().blocks].reverse();
    composition({ ...laSienne(), blocks });
    const p = await patron('--nom', 'Autre');
    expect(p).toMatchObject({ kind: 'personal', name: 'Autre' });
    expect(p.composition.blocks).toEqual(blocks);
  });

  it('une autre, sans nom : refusée comme avant, rien ne s’écrit', async () => {
    composition({ ...laSienne(), blocks: [...laSienne().blocks].reverse() });
    const avant = fichier();
    const r = await creer('--depuis', 'general', '--composition', 'c.json');
    expect(r).toMatchObject({ code: 1, sortie: '' });
    expect(r.erreur).toContain('Donnez un nom au modèle.');
    expect(fichier().equals(avant)).toBe(true);
  });

  it('la composition de chaque patron fourni donne ce que donne le lien à ce patron', async () => {
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
    const ledger = store.load();
    for (const p of REPORT_OFFER.patterns) {
      const c = reportComposition({ ...p, origin: { kind: 'provided' } })!;
      expect(createFromProvided(ledger, p.id, { composition: c }, () => 'n'), p.id).toEqual(createReportTemplate(ledger, { follows: p.id }, {}, () => 'n'));
    }
    store.close();
  });
});
