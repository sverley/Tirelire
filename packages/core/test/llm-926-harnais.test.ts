/**
 * Harnais d'audit de #926, par les commandes : I7, I8 et I10, niveau 0, au registre — composé des tests du codeur, complétés.
 * Autoriser un LLM, dire ce qu'il a changé, revenir en arrière et le radier, avec un vrai relais local ou par des textes et des paquets. Aucune commande ne rend
 * de secret ni ne fait partir de requête sans validation (`groupe-941-essai.ts`). L'écran : `apps/web/test/llm-926-harnais.test.ts`. Données inventées (D84).
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerStore } from '../src/index.js';
import { entrerParRelais, hote, paquet, Poste, secretsDe } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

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

/** Le parcours entier, par le relais. `ancienneCopie` : une version cassée, où revenir en arrière rendrait à l'appareil son fichier d'avant, au lieu d'écrire. */
async function parcours(ancienneCopie = false) {
  const h = await hote('Salon', relais.adresse);
  const b = new Poste('Bureau');
  await entrerParRelais(h, b);
  const n = await autoriser(h, 'Comptable');
  await b.synchro();
  const avant = b.contenu();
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
  if (ancienneCopie) for (const [f, octets] of Object.entries(avant)) writeFileSync(b.chemin(f), Buffer.from(octets, 'base64'));
  else await b.fait('revenir-en-arriere', '--llm', vu.id as string);
  expect(await nomDe(b, 'de Salon')).toBe('Salon');
  await b.synchro();
  for (const p of [b, h, n]) {
    if (p !== b) await p.synchro();
    expect([await nomDe(p, 'de Salon'), await nomDe(p, 'neuve')], p.nom).toEqual(['Salon', 'supprimée']);
  }
  // Il a tout, comme les deux autres : les mêmes lignes, quel que soit le chemin.
  expect([await b.lignes(), await n.lignes()]).toEqual([await h.lignes(), await h.lignes()]);
  // Rien n'est plus à défaire : cela se dit, et rien ne se valide.
  const vide = await b.jouer('revenir-en-arriere', '--llm', vu.id as string);
  expect([vide.code, vide.json['proposal']]).toEqual([0, null]);
  expect(vide.json['text']).toContain('Rien n’est à défaire');

  // 16, 18 · radié par celui qui ne l'avait pas approuvé, il l'apprend, ne voit ni ne défait rien, et ce qu'il écrit n'entre plus.
  await b.fait('radier', '--membres', vu.id as string);
  await b.synchro();
  await h.synchro();
  await n.ecrire('trop tard');
  const chez = await n.valider('synchroniser');
  expect(chez.json['standing'] ?? chez.erreur).toBeTruthy();
  for (const c of [['changements-llm'], ['revenir-en-arriere', '--llm', vu.id as string]]) expect((await n.jouer(...c)).code, c[0]).toBe(1);
  await h.ecrire('après');
  await h.synchro();
  await b.synchro();
  expect(await b.lignes()).toEqual(await h.lignes());
  expect(await b.lignes()).toEqual(['après', 'de Salon', 'neuve']);
}

/** Tout ce que se dit la conversation : le texte, et ce qui s'y lit une fois décodé, d'aussi près que l'on creuse. */
function decode(t: string): string {
  const dedans = [...t.matchAll(/[\w-]{24,}/g)].map(([m]) => Buffer.from(m, 'base64url').toString('utf8')).filter((d) => /^[\x20-\x7e\u00a0-\uffef]*$/.test(d) && d.includes('{'));
  return [t, ...dedans.map(decode)].join('\n');
}
/** L'invitation, la demande et la réponse : rien avant l'avertissement, et rien qui ouvre ni aucune donnée. `fuite` : une version cassée, dont l'invitation porterait la clé. */
async function parLaConversation(fuite = false) {
  const h = await hote('Salon', relais.adresse);
  await h.ecrire('Dentiste inventé');
  const avant = h.contenu();
  for (const voie of [[], ['--sans-relais']]) {
    const p = await h.bien('inviter', '--llm', ...voie);
    const dit = (p['llmWarnings'] as string[]).join(' ');
    for (const m of ['toutes les données', 'son fournisseur le reçoit', 'pourra modifier', 'ne fait entrer ni ne radie', '90 jours', 'radier à tout moment', 'en clair', 'ligne de commande']) expect(dit).toContain(m);
    expect(p['text']).toMatch(/n’ouvre rien sans votre approbation.*jamais à un LLM votre code, votre passkey ni une clé/);
    expect(p['commandLine']).toMatch(/^https:/);
  }
  // Montrée, elle n'a rien écrit : aucune invitation n'existe.
  expect([h.contenu(), relais.requetes.length]).toEqual([avant, 0]);
  const { invitation } = await h.fait('inviter', '--llm', '--sans-relais');
  if (fuite) writeFileSync(invitation as string, `${readFileSync(invitation as string, 'utf8')}&${Buffer.from(JSON.stringify({ cle: h.cle() })).toString('base64url')}`);
  const n = new Poste('Comptable');
  const textes = [readFileSync(invitation as string, 'utf8')];
  // Une invitation porte de quoi se présenter, et cela seul : c'est elle, et non une clé.
  const secrets = () => [h, n].flatMap(secretsDe).filter((s) => !decode(textes[0]!).includes(s) || s === h.cle());
  if (!fuite) {
    const { request } = await n.fait('rejoindre', '--invitation', invitation as string, '--nom', 'Comptable');
    textes.push(readFileSync(request as string, 'utf8'));
    const { reply } = await h.fait('approuver', '--demande', request as string);
    textes.push(readFileSync(reply as string, 'utf8'));
    expect((await n.fait('rejoindre', '--reponse', reply as string))['kind']).toBe('assistant');
    expect(n.cle()).toBe(h.cle());
  }
  for (const t of textes) {
    const vu = decode(t);
    expect(vu).not.toMatch(/Dentiste/);
    for (const s of [h.cle()!, h.instance().local['identity_secret']!, ...secrets()]) expect(vu.includes(s), 'un secret dans la conversation').toBe(false);
  }
}

describe('[niveau 0] #926 · I8 · un LLM entre, écrit, se défait et se radie, par les commandes', () => {
  it('3 à 7, 9, 10, 14 à 18 · par un relais, un appareil qui ne l’a pas approuvé dit ce qu’il a changé, y revient et le radie ; tous convergent', () => parcours(), 60_000);
  it.fails('témoin rouge · un retour qui rend à l’appareil son fichier d’avant, au lieu de l’écrire', () => parcours(true), 60_000);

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

  it('8, 17 · ce qu’il a écrit d’après des données qui manquent ici attend, et se dit avec ce qu’il y a à faire ; elles arrivent, et cela entre', async () => {
    const h = await hote('Salon', relais.adresse);
    const b = new Poste('Bureau');
    await entrerParRelais(h, b);
    const n = await autoriser(h, 'Comptable');
    await b.synchro();
    await b.ecrire('de B seul');
    await paquet(b, n);
    await n.ecrire('neuve');
    await n.synchro();
    const recu = await h.synchro();
    expect([recu['llmChanges'], await nomDe(h, 'neuve')]).toEqual([[], undefined]);
    expect(recu['llmWaiting']).toMatchObject([{ name: 'Comptable' }]);
    expect(recu['llmWaiting'][0].text).toMatch(/attend.*Synchronisez l’appareil qui les a, puis celui-ci/);
    await b.synchro();
    const ensuite = await h.synchro();
    expect([ensuite['llmWaiting'], await nomDe(h, 'neuve')]).toEqual([[], 'neuve']);
    expect(ensuite['llmChanges']).toMatchObject([{ name: 'Comptable', added: 1, modified: 0, deleted: 0 }]);
  }, 60_000);

  it('1, 4, 18 · entré par l’invitation d’un appareil, la commande le dit au LLM', async () => {
    const h = await hote('Salon');
    const { invitation } = await h.bien('inviter', '--sans-relais');
    const n = new Poste('n');
    const d = await n.fait('rejoindre', '--invitation', invitation as string);
    const vu = await h.bien('approuver', '--demande', d['request'] as string);
    expect(vu['asking'].text).toMatch(/Si c’est un LLM, refusez, et passez par « Autoriser un LLM » : approuvé comme appareil, ce qu’il change ne se défait pas/);
    const a = await h.fait('approuver', '--demande', d['request'] as string);
    const e = await n.fait('rejoindre', '--reponse', a['reply'] as string);
    expect(e).toMatchObject({ kind: 'appareil' });
    expect(e['kindText']).toContain('l’invitation était la mauvaise');
  });
});

describe('[niveau 0] #926 · I10 · par les commandes, n’écrire que ce qui a été montré', () => {
  it('12, 16 · les données changées entre montrer et valider : code 1, rien d’écrit, et l’on relance', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await autoriser(h, 'Comptable');
    await n.ecrire('neuve');
    await n.ecrire('autre');
    await n.synchro();
    await h.synchro();
    const { id } = await llm(h, 'Comptable');
    const { proposal } = await h.bien('revenir-en-arriere', '--llm', id as string);
    await h.parLeCoeur(categorie('neuve', 'À moi'));
    expect((await h.jouer('revenir-en-arriere', '--llm', id as string, '--valider', proposal as string)).code).toBe(1);
    expect([await nomDe(h, 'neuve'), await nomDe(h, 'autre')]).toEqual(['À moi', 'autre']);
    const refait = await h.fait('revenir-en-arriere', '--llm', id as string);
    expect(refait['counts']).toEqual({ restored: 0, deletedLines: 1, kept: 1 });
    expect([await nomDe(h, 'neuve'), await nomDe(h, 'autre')]).toEqual(['À moi', 'supprimée']);
  }, 60_000);
});

describe('[niveau 0] #926 · I7 · rien d’une clé, d’un secret ni d’une donnée dans la conversation, et rien avant l’avertissement', () => {
  it('2, 3, 20, 26 · l’invitation d’un LLM dit d’abord ce qu’il pourra ; elle, sa demande et sa réponse ne portent rien qui ouvre', () => parLaConversation(), 60_000);
  it.fails('témoin rouge · une invitation qui porte la clé des données', () => parLaConversation(true), 60_000);

  it('15, 16 · un LLM, un radié et un fichier sans groupe ne voient ni ne défont rien', async () => {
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
});
