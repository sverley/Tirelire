/**
 * Autoriser un LLM, dire ce qu'il a changé et revenir en arrière, par les seules commandes (#926), avec un vrai relais local ou par des fichiers.
 * Aucune commande ne rend de secret ni ne fait partir de requête sans validation (`groupe-941-essai.ts`). Données et clés inventées (D84).
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LedgerStore } from '../src/index.js';
import { entrerParRelais, hote, paquet, Poste } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => void (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());

const nomDe = async (p: Poste, id: string) => {
  const s = await p.ouvrir();
  const c = s.load().categories.find((x) => x.id === id);
  s.close();
  return !c ? undefined : c.deletedAt ? 'supprimée' : c.name;
};
const categorie = (id: string, name: string) => (s: LedgerStore) => void s.upsert('categories', { id, name, nature: 'expense' });

/** Un LLM entre chez `h` par le relais, comme la consigne le dit : l'invitation relue, un chemin neuf, un nom. */
async function autoriser(h: Poste, nom: string): Promise<Poste> {
  const n = new Poste(nom);
  const propose = await h.bien('inviter', '--llm');
  expect(propose['llmWarnings']).toHaveLength(5);
  const { invitation } = await h.fait('inviter', '--llm');
  writeFileSync(n.chemin('i.txt'), readFileSync(invitation as string));
  const { number, name } = await n.fait('rejoindre', '--invitation', 'i.txt', '--nom', nom);
  expect(name).toBe(nom);
  await n.synchro();
  const [vu] = (await h.synchro())['askingToEnter'];
  expect(vu).toMatchObject({ name: nom, kind: 'assistant', number });
  expect(vu.text).toContain('comme LLM');
  await h.fait('approuver');
  await h.synchro();
  expect((await n.synchro())['entry']).toMatchObject({ status: 'approved', kind: 'assistant' });
  return n;
}
const llm = async (p: Poste, nom: string) => ((await p.bien('changements-llm'))['llms'] as any[]).find((x) => x.name === nom);

describe('[niveau 4] #926 · par les commandes', () => {
  it('7, 9, 14 à 17 · par un relais, deux appareils et un LLM : celui qui ne l’a reçu que par l’autre dit ce qu’il a changé, et y revient', async () => {
    const h = await hote('Salon', relais.adresse);
    const b = new Poste('Bureau');
    await entrerParRelais(h, b);
    const n = await autoriser(h, 'Comptable');
    await n.parLeCoeur(categorie('de Salon', 'Renommée'));
    await n.ecrire('neuve');
    await n.synchro();
    const recu = await h.synchro();
    expect(recu['llmChanges']).toMatchObject([{ name: 'Comptable', added: 1, modified: 1, deleted: 0 }]);
    // B ne reçoit que de A : le relais ne garde plus rien du LLM.
    const direct = await paquet(h, b);
    expect(direct['llmChanges']).toMatchObject([{ name: 'Comptable', added: 1, modified: 1, deleted: 0 }]);
    const vu = await llm(b, 'Comptable');
    expect(vu).toMatchObject({ removed: false, count: 2 });
    expect(vu.lines.map((l: any) => [l.id, l.change]).sort()).toEqual([['de Salon', 'modified'], ['neuve', 'added']]);
    expect(vu.lines.find((l: any) => l.id === 'de Salon').columns).toEqual([{ column: 'name', before: 'Salon', after: 'Renommée' }]);

    const plan = await b.bien('revenir-en-arriere', '--llm', vu.id as string);
    expect(plan['counts']).toEqual({ restored: 1, deletedLines: 1, kept: 0 });
    expect(await nomDe(b, 'de Salon')).toBe('Renommée');
    await b.fait('revenir-en-arriere', '--llm', vu.id as string);
    expect([await nomDe(b, 'de Salon'), await nomDe(b, 'neuve')]).toEqual(['Salon', 'supprimée']);
    await b.synchro();
    for (const p of [h, n]) {
      await p.synchro();
      expect([await nomDe(p, 'de Salon'), await nomDe(p, 'neuve')], p.nom).toEqual(['Salon', 'supprimée']);
    }
    // Rien n'est plus à défaire : cela se dit, et rien ne se valide.
    const vide = await b.jouer('revenir-en-arriere', '--llm', vu.id as string);
    expect([vide.code, vide.json['proposal']]).toEqual([0, null]);
    expect(vide.json['text']).toContain('Rien n’est à défaire');
  }, 60_000);

  it('6, 10, 15, 16 · radié puis défait ; deux LLM, un seul défait ; ce que l’utilisateur a mis dessus reste', async () => {
    const h = await hote('Salon', relais.adresse);
    const x = await autoriser(h, 'Comptable');
    const y = await autoriser(h, 'Conseiller');
    await x.parLeCoeur((s) => (categorie('a', 'De X')(s), categorie('b', 'De X')(s), categorie('d', 'De X')(s), categorie('de Salon', 'De X')(s)));
    await x.synchro();
    await y.synchro();
    await y.parLeCoeur((s) => (categorie('b', 'De Y')(s), categorie('c', 'De Y')(s)));
    await y.synchro();
    await h.synchro();
    // L'utilisateur corrige une ligne du LLM, et range une opération dans une catégorie de lui.
    await h.parLeCoeur((s) => {
      categorie('de Salon', 'De moi')(s);
      const accountId = s.load().accounts[0]!.id;
      s.upsert('operations', { id: 'op', accountId, origin: 'manual', date: '2026-01-05', label: 'Courses', normalizedLabel: 'COURSES', amount: -500, state: 'untreated' });
      s.upsert('subOperations', { id: 'p', operationId: 'op', categoryId: 'a', share: { kind: 'variable' } });
    });
    const { id } = await llm(h, 'Comptable');
    const radie = await h.bien('radier', '--membres', id as string);
    expect(radie['text']).toMatch(/son fournisseur et la conversation ont gardé ne se reprend pas.*Revenir en arrière/);
    await h.fait('radier', '--membres', id as string);
    expect(await llm(h, 'Comptable')).toMatchObject({ removed: true });
    // « d » n'est employée par rien : elle s'en va ; le reste, corrigé, employé ou récrit par l'autre LLM, demeure.
    const plan = await h.fait('revenir-en-arriere', '--llm', id as string);
    expect(plan['deletedLines']).toMatchObject([{ id: 'd' }]);
    expect((plan['kept'] as any[]).map((l) => l.id)).toEqual(expect.arrayContaining(['a', 'b', 'de Salon']));
    expect([await nomDe(h, 'a'), await nomDe(h, 'b'), await nomDe(h, 'c'), await nomDe(h, 'de Salon')]).toEqual(['De X', 'De Y', 'De Y', 'De moi']);
  }, 60_000);

  it('12, 16 · les données changées entre montrer et valider : code 1, rien d’écrit, et l’on relance', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await autoriser(h, 'Comptable');
    await n.ecrire('neuve');
    await n.synchro();
    await h.synchro();
    const { id } = await llm(h, 'Comptable');
    const { proposal } = await h.bien('revenir-en-arriere', '--llm', id as string);
    await h.parLeCoeur(categorie('neuve', 'À moi'));
    expect((await h.jouer('revenir-en-arriere', '--llm', id as string, '--valider', proposal as string)).code).toBe(1);
    expect(await nomDe(h, 'neuve')).toBe('À moi');
  }, 60_000);

  it('16 · un LLM, un radié et un fichier sans groupe ne voient ni ne défont rien', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await autoriser(h, 'Comptable');
    const seul = new Poste('Seul');
    await seul.ecrire('une');
    for (const p of [n, seul]) for (const c of [['changements-llm'], ['revenir-en-arriere', '--llm', 'inconnu']]) {
      const r = await p.jouer(...c);
      expect([r.code, r.json], `${p.nom} ${c[0]}`).toEqual([1, {}]);
    }
    expect((await n.jouer('inviter', '--llm', '--sans-relais')).code).toBe(1);
    expect((await h.jouer('revenir-en-arriere', '--llm', 'inconnu')).code).toBe(1);
  }, 60_000);

  it('7, 17, 18, 21 · sans relais, par des textes et des paquets ; sur un fichier qui a des données, le LLM est refusé', async () => {
    const h = await hote('Salon');
    const n = new Poste('Comptable');
    const { invitation } = await h.fait('inviter', '--llm', '--sans-relais');
    const plein = new Poste('Plein');
    copyFileSync(h.fichier, plein.fichier);
    expect((await plein.bien('rejoindre', '--invitation', invitation as string))['text']).toContain('il entre par un chemin neuf');
    const d = await n.fait('rejoindre', '--invitation', invitation as string, '--nom', 'Comptable');
    const a = await h.fait('approuver', '--demande', d['request'] as string);
    expect(a['asking']).toMatchObject({ kind: 'assistant', number: d['number'] });
    expect(await n.fait('rejoindre', '--reponse', a['reply'] as string)).toMatchObject({ accepted: true, kind: 'assistant' });
    await paquet(h, n);
    await n.parLeCoeur((s) => {
      const accountId = s.load().accounts[0]!.id;
      for (let i = 0; i < 400; i++) s.upsert('operations', { id: `op_${i}`, accountId, origin: 'imported', date: '2026-01-05', label: `CARTE ${i}`, normalizedLabel: `CARTE ${i}`, amount: -100 - i, state: 'untreated' });
    });
    expect((await paquet(n, h))['llmChanges']).toMatchObject([{ name: 'Comptable', added: 400, modified: 0, deleted: 0 }]);
    const { id, count, oldest } = await llm(h, 'Comptable');
    expect(count).toBe(400);
    const r = await h.fait('revenir-en-arriere', '--llm', id as string, '--depuis', oldest as string);
    expect(r['counts']).toEqual({ restored: 0, deletedLines: 400, kept: 0 });
    expect(relais.requetes).toHaveLength(0);
  }, 60_000);

  it('1, 18 · entré par l’invitation d’un appareil, la commande le dit au LLM ; le mot des textes est « LLM »', async () => {
    const h = await hote('Salon');
    const { invitation } = await h.bien('inviter', '--sans-relais');
    const n = new Poste('n');
    const d = await n.fait('rejoindre', '--invitation', invitation as string);
    const vu = await h.bien('approuver', '--demande', d['request'] as string);
    expect(vu['asking'].text).toContain('Si c’est un LLM, refusez');
    const a = await h.fait('approuver', '--demande', d['request'] as string);
    const e = await n.fait('rejoindre', '--reponse', a['reply'] as string);
    expect(e).toMatchObject({ kind: 'appareil' });
    expect(e['kindText']).toContain('l’invitation était la mauvaise');
  });
});
