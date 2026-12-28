// Harnais d'audit de #924 : niveau 0, cité en entier par le registre (I8, I10 et C8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `assistant-924-regles-harnais.test.ts` ; le document : `assistant-924-document-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Données et clés inventées (D84).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addMember, assistantChanges, changeDatasetKey, distinctPairsBetween, enterGroup, euros, exampleLedger, instanceApresRemplacement, instanceIdentity, inviteToGroup, LEDGER_KEYS, LedgerStore, memberList, memoryTransportPair, mergeMemberLists, planRollback, prepareImport, readEntryReply, removeMembers, requestUnanswered, rollBack, runSync, setRelayAddress, shortfallAnswerId, smoothingAnswer, type Conflict, type StateBundle } from '../src/index.js';
import { sealMessage } from '../src/enveloppe.js';
import { clockOwners, KIND_ASSISTANT, readMemberList } from '../src/membres.js';
import { exportBundle, exportRequest as exportDemande, readRequest, receiveBundleFile } from '../src/sync.js';
import { approuver, demander, inviter, parTexte, reponse, restaurer as restaurerIci, rouvrir, vierge } from './entree-933-essai.js';
import { direct, ecrire, entrer, instance, lignes, noms, restaurer, SalonFerme, SQL, tout } from './membres-932-essai.js';
import { accordes, Cercle, id as idRelie, radier } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { bref, changees, copie, donner, effacer, estAssistant, groupe, idDe, jourLocal, nomDe, now, operation, part, partsDe, passer, revenir } from './assistant-924-essai.js';

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

// Plusieurs de ces tests font des dizaines d'échanges : une machine chargée y passe plus de cinq secondes.
vi.setConfig({ testTimeout: 60_000 });

type S = LedgerStore;
/** Importe un relevé inventé ; deux achats du même montant s'y ressemblent, et se gardent tous deux. */
const importer = (s: S) => {
  const rows = [['2026-01-02', 'CARTE MARCHE'], ['2026-01-03', 'CARTE MARCHE'], ['2026-01-04', 'LOYER']].map(([date, label], i) => ({ line: i + 1, date: date!, label: label!, amount: -1000 }));
  const { candidates } = prepareImport(s.load(), rows, { columns: {}, accountId: 'acc-principal', accountMap: {} } as never);
  s.toutOuRien(() => {
    const neuves = candidates.filter((c) => !c.exact).map((c) => c.operation);
    for (const o of neuves) s.upsert('operations', o);
    if (neuves.length) for (const d of distinctPairsBetween([neuves[0]!], [neuves[1]!])) s.upsert('distinctPairs', d);
  });
};
const memeCopie = (...tous: S[]) => {
  // Une lecture range la copie d'après l'heure et le fichier.
  for (const s of tous) expect(copie(s)).toEqual(copie(tous[0]!));
};
const quatre = async (qui: S, ...a: S[]) => {
  for (const s of a) await donner(qui, s);
};

const rang = (s: LedgerStore, id: string) => s.rowState('categories', id)!;


/** Une réception coupée quand la copie se garde ; `casse` : les lignes ont été écrites avant, sans elle. */
async function interrompu(casse = false) {
  const [a, x] = (await groupe('a', 'x')) as [S, S];
  ecrire(a, 'un');
  await donner(a, x);
  ecrire(x, 'un', 'de x');
  const vrai = a.setLocal.bind(a);
  const avant = tout(a);
  if (casse) a.receive(x.rowsNewerThan(a.getKnowledge()), { senderKnowledge: x.getKnowledge(), learn: x.getKnowledge() });
  a.setLocal = (cle, v) => {
    if (cle === 'replaced_versions') throw new Error('coupé');
    vrai(cle, v);
  };
  await expect(donner(x, a)).rejects.toThrow('coupé');
  a.setLocal = vrai;
  expect(tout(a)).toBe(avant);
  await donner(x, a);
  expect(bref(planRollback(a, { assistant: idDe(x) })).remis).toEqual(['un']);
}

/** Ce que rend un retour montré, puis écrit après que les données ont changé ; `casse` : écrit sans le recalculer. */
async function montrePuisEcrit(casse = false) {
  const [a, x] = (await groupe('a', 'x')) as [S, S];
  await donner(a, x);
  ecrire(x, 'neuf');
  await donner(x, a);
  const plan = planRollback(a, { assistant: idDe(x) });
  operation(a, 'op');
  part(a, 'p', 'op', 'neuf', -3000);
  const avant = tout(a);
  if (casse) for (const l of plan.removed) a.remove('categories', l.id);
  expect(rollBack(a, plan).done).toBe(false);
  expect(tout(a)).toBe(avant);
}

/** Ce qu'une version plus récente a écrit et qu'un assistant a changé, remis sur un appareil qui n'en a que la copie ; `casse` : elle ne portait que ce qui se comprend. */
async function inconnuRemis(casse = false) {
  const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
  const poser = (s: S, t: string, id: string, v: Record<string, string | number | null>) => s.toutOuRien(() => s.writeExactly([{ t, id, v }]));
  poser(a, 'categories', 'un', { name: 'un', nature: 'expense', couleur: 'bleu', deleted_at: null });
  poser(a, 'settings', 'theme', { value: '"sombre"' });
  await donner(a, x);
  poser(x, 'categories', 'un', { name: 'x', nature: 'expense', couleur: 'rouge', deleted_at: null });
  poser(x, 'settings', 'theme', { value: '"clair"' });
  poser(x, 'settings', 'langue', { value: '"fr"' });
  await donner(x, a);
  await donner(a, b, (m) => {
    if (casse) for (const e of m.avant!) if (e.v && !Array.isArray(e.v)) delete e.v['couleur'];
  });
  expect(bref(revenir(b, x))).toEqual({ remis: ['un', 'theme'], retires: [], restent: ['langue newer'] });
  await donner(b, a);
  for (const s of [a, b]) {
    expect(s.rowState('categories', 'un')!.v).toMatchObject({ name: 'un', couleur: 'bleu' });
    expect(s.rowState('settings', 'theme')!.v).toEqual({ value: '"sombre"' });
    expect(s.rowState('settings', 'langue')!.v).toEqual({ value: '"fr"' });
  }
}

describe('[niveau 0] #924 · I8 · ce qui se lit d’un assistant', () => {
  it('1. seules ses lignes s’écrivent ; les autres s’écartent et se comptent, sauf celles déjà ici', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'un');
    await donner(a, x);
    await donner(a, b);
    ecrire(x, 'deux');
    const intrus = { ...rang(x, 'deux'), id: 'faux', hlc: rang(x, 'deux').hlc.replace(/x$/, 'a') };
    const menteur = { ...rang(a, 'un'), v: { ...rang(a, 'un').v, name: 'menti' } };
    for (const s of [a, b]) {
      const r = await donner(x, s, (m) => m.rows.push(intrus, menteur, rang(a, 'un')));
      expect(r.setAside).toBe(2);
      expect([noms(s), nomDe(s, 'un')]).toEqual([['deux', 'un'], 'un']);
      expect(r.assistants).toEqual([{ id: idDe(x), name: 'x', added: 1, modified: 0, deleted: 0 }]);
    }
  });

  it('1. ses `site` quittés sont encore à lui', async () => {
    const [a, x] = (await groupe('a', 'x')) as [LedgerStore, LedgerStore];
    ecrire(x, 'avant');
    const x2 = await restaurer(x, x.export(), 'x2');
    const { sign, seal } = instanceIdentity(x2);
    addMember(a, { sign, seal, site: 'x2', name: 'x', kind: 'assistant' });
    enterGroup(x2, memberList(a));
    ecrire(x2, 'après');
    await donner(x2, a);
    expect(noms(a)).toEqual(['après', 'avant']);
  });

  it('2. une ventilation qu’il change entre entière, et la sienne l’emporte partout de même sur celle qu’un appareil a refaite', async () => {
    for (const ordre of ['x', 'a'] as const) {
      const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
      ecrire(a, 'c');
      operation(a, 'op');
      part(a, 'p1', 'op', 'c', -1000);
      part(a, 'p2', 'op', 'c', -2000);
      for (const s of [b, x]) await donner(a, s);
      // L'appareil refait la ventilation, l'assistant aussi, après lui et sans l'avoir vu.
      a.toutOuRien(() => (a.remove('subOperations', 'p1'), part(a, 'p3', 'op', 'c', -1000)));
      part(x, 'p1', 'op', 'c', -1500);
      expect(x.division('op').every((p) => p.hlc.endsWith(':x'))).toBe(true);
      if (ordre === 'x') {
        await donner(x, b);
        await donner(a, b);
      } else {
        await donner(a, b);
        await donner(x, b);
      }
      await donner(a, x);
      for (const s of [a, b]) await donner(x, s);
      const vivantes = (s: LedgerStore) => s.division('op').filter((p) => p.v['deleted_at'] === null).map((p) => [p.id, p.hlc, p.v['share']]);
      expect(vivantes(a).map((p) => p[0])).toEqual(['p1', 'p2']);
      for (const s of [b, x]) expect(vivantes(s)).toEqual(vivantes(a));
      for (const s of [a, b]) expect(lignes(s)).toEqual(lignes(x));
    }
  });

  it('3. ce qu’il dit savoir des autres ne s’apprend pas, n’avance pas l’horloge et ne fait rien demander', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const loin = '9999999999999:0000:b';
    ecrire(x, 'un');
    await donner(x, a, (m) => void (m.knowledge['b'] = loin));
    expect(a.getKnowledge()['b']).toBeUndefined();
    expect(readRequest(a).missing).toBeUndefined();
    ecrire(a, 'deux');
    expect(rang(a, 'deux').hlc < '9').toBe(true);
    ecrire(b, 'trois');
    await donner(b, a);
    expect(noms(a)).toEqual(['deux', 'trois', 'un']);
    // Par une demande de même.
    const salon = new SalonFerme();
    await salon.calmer(a, b);
    const demande = { ...JSON.parse(JSON.stringify(exportDemande(x))), knowledge: { ...x.getKnowledge(), b: loin } };
    salon.poser('x', await sealMessage(x, demande));
    await salon.calmer(a, b);
    expect(readRequest(a).missing).toBeUndefined();
  });

  it('4. ce qu’il suppose et qui manque : rien ne s’écrit, le reste se demande, et un appareil qui l’a donne tout', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'de a');
    await donner(a, x);
    ecrire(x, 'de x');
    await donner(x, a);
    // Par fichier.
    const avant = tout(b);
    await expect(donner(x, b)).rejects.toMatchObject({ reason: 'incomplet', message: expect.stringContaining('Synchronisez d’abord avec un autre appareil') });
    expect(tout(b)).toBe(avant);
    // En direct : l'assistant reçoit ce qui lui manque, et les deux côtés disent que le sien attend.
    ecrire(b, 'de b');
    const [rx, rb] = (await direct(x, b)) as [PromiseFulfilledResult<{ waiting?: unknown }>, PromiseFulfilledResult<{ waiting?: unknown }>];
    expect(rx.status).toBe('fulfilled');
    expect(noms(x)).toEqual(['de a', 'de b', 'de x']);
    expect(noms(b)).toEqual(['de b']);
    for (const r of [rx, rb]) expect(r.value.waiting).toEqual([{ id: idDe(x), name: 'x' }]);
    // Au relais : `b` demande, et `a`, qui a tout, donne tout.
    const salon = new SalonFerme();
    await salon.synchroniser(x);
    salon.expirer(); // il ne reste rien de ce que x a déposé
    await salon.calmer(b, a);
    expect(noms(b)).toEqual(['de a', 'de b', 'de x']);
    expect((await salon.lire(b)).waiting).toBeUndefined();
  });

  it('5. sa réponse ne dispense aucun appareil ; un appareil seul converge avec ses assistants et ne se dit pas sans réponse', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    ecrire(b, 'de b');
    ecrire(x, 'de x');
    a.setLocal('relay_request', JSON.stringify({ wanted: true }));
    await salon.synchroniser(a);
    await salon.synchroniser(x);
    await salon.lire(a);
    expect(noms(a)).toEqual(['de x']);
    expect(readRequest(a).wanted).toBe(true);
    await salon.calmer(b, a, x);
    expect(noms(a)).toEqual(['de b', 'de x']);
    expect(readRequest(a).wanted).toBe(false);

    const [seul, y, z] = (await groupe('a', 'y', 'z')) as [LedgerStore, LedgerStore, LedgerStore];
    const autre = new SalonFerme();
    ecrire(seul, 'un');
    await autre.calmer(seul, y, z);
    ecrire(y, 'deux');
    await autre.calmer(seul, y, z);
    ecrire(z, 'trois');
    ecrire(y, 'quatre');
    seul.setLocal('relay_request', JSON.stringify({ wanted: true }));
    await autre.calmer(seul, y, z);
    for (const s of [seul, y, z]) expect(noms(s)).toEqual(['deux', 'quatre', 'trois', 'un']);
    expect(readRequest(seul)).toMatchObject({ wanted: false });
    expect(requestUnanswered(seul)).toBe(false);
  });

  it('5. un appareil seul, rouvert sur une vieille copie, reprend de deux assistants ce qu’ils avaient écrit l’un après l’autre', async () => {
    const [a, y, z] = (await groupe('a', 'y', 'z')) as [LedgerStore, LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    ecrire(a, 'socle');
    await salon.calmer(a, y, z);
    const vieille = a.export();
    for (const [s, n] of [[y, 'y1'], [z, 'z1'], [y, 'y2'], [z, 'z2']] as const) {
      ecrire(s, n);
      await salon.calmer(a, y, z);
    }
    const a2 = await restaurer(a, vieille, 'a2');
    salon.vider();
    await salon.calmer(a2, y, z);
    expect(noms(a2)).toEqual(['socle', 'y1', 'y2', 'z1', 'z2']);
  });

  it('6. ce qu’il savait n’est plus nulle part : ses écritures attendent, cela se dit et se calme ; un assistant neuf travaille', async () => {
    const [a, x] = (await groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    ecrire(a, 'socle');
    await salon.calmer(a, x);
    const vieille = a.export();
    ecrire(a, 'perdu');
    await salon.calmer(a, x);
    ecrire(x, 'de x');
    const a2 = await restaurer(a, vieille, 'a2');
    salon.vider();
    await salon.calmer(a2, x);
    expect(noms(a2)).toEqual(['socle']);
    ecrire(x, 'encore');
    let dit: unknown;
    await salon.synchroniser(x);
    dit = (await salon.lire(a2)).waiting;
    expect(dit).toEqual([{ id: idDe(x), name: 'x' }]);
    await salon.calmer(a2, x);
    const y = await instance('y', now);
    entrer(a2, y, 'assistant');
    await salon.calmer(a2, x, y);
    expect(noms(y)).toEqual(['socle']);
    ecrire(y, 'de y');
    await salon.calmer(a2, x, y);
    expect(noms(a2)).toEqual(['de y', 'socle']);
  });

  it('7. un assistant entre vierge : son accueil se refuse chez lui, sans rien changer, s’il tient des données', async () => {
    const a = await instance('a', now);
    ecrire(a, 'de a');
    const invitation = inviteToGroup(a, { kind: 'assistant' });
    const n = await vierge('n', now);
    await demander(a, n, invitation);
    approuver(a);
    const texte = await reponse(a);
    // Entre-temps, il a écrit.
    ecrire(n, 'de n');
    const avant = tout(n);
    await expect(readEntryReply(n, texte)).rejects.toThrow();
    expect(tout(n)).toBe(avant);

    // Un fichier du même jeu, avec ses données, sous une identité neuve.
    const c = await instance('c', now);
    ecrire(c, 'de c');
    await demander(a, c, inviter(a, 'assistant'));
    approuver(a);
    const autre = await reponse(a);
    const pareil = tout(c);
    await expect(readEntryReply(c, autre)).rejects.toThrow(/fichier neuf/);
    expect(tout(c)).toBe(pareil);
  });

  it('7. l’assistant qui garde une identité encore entrée revient avec ses données', async () => {
    const a = await instance('a', now);
    ecrire(a, 'de a');
    const x = await vierge('x', now);
    await parTexte(a, x, { kind: 'assistant' });
    await donner(a, x);
    ecrire(x, 'de x');
    const x2 = await restaurerIci(x, x.export());
    expect((await parTexte(a, x2, { kind: 'assistant' })).accepted).toBe(true);
    ecrire(x2, 'après');
    await donner(x2, a);
    expect(noms(a)).toEqual(['après', 'de a', 'de x']);
  });

  it('8. l’accueil d’un assistant, sa liste et sa copie ne changent rien ; chez lui, le cœur refuse les gestes d’un appareil', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'un');
    for (const s of [b, x]) await donner(a, s);
    ecrire(x, 'un', 'changé');
    const liste = JSON.stringify(memberList(b));
    const z = await instance('z', now);
    const { id, sign, seal } = instanceIdentity(z);
    const moi = memberList(x)!.members.find((m) => m.id === idDe(x))!;
    await donner(x, b, (m: StateBundle) => {
      m.appareils = { members: [...memberList(x)!.members, { ...moi, id, sign, seal, site: 'z', kind: 'appareil', by: moi.id }], removed: [{ id: idDe(a), at: 1, by: moi.id }] };
      // Plus récente que la vraie, et d'avant la sienne : elle prendrait sa place.
      m.avant = [{ t: 'categories', id: 'un', hlc: rang(a, 'un').hlc.replace(':0000:', ':0001:'), v: { name: 'faux', nature: 'expense' } }];
    });
    expect(JSON.stringify(memberList(b))).toBe(liste);
    expect(planRollback(b, { assistant: idDe(x) }).restored).toMatchObject([{ id: 'un', back: { name: 'un' } }]);

    const pareil = tout(x);
    expect(() => inviteToGroup(x, { kind: 'appareil' })).toThrow();
    expect(() => removeMembers(x, [idDe(a)])).toThrow();
    expect(() => changeDatasetKey(x)).toThrow();
    expect(() => planRollback(x, { assistant: idDe(x) })).toThrow();
    expect(tout(x)).toBe(pareil);
  });

  it('8. un accueil d’un assistant qui se dit appareil se refuse, chez un neuf comme chez un membre', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    // Un programme qui n'est pas le nôtre : il se fait appareil dans sa propre liste, et invite.
    const liste = memberList(x)!;
    x.setLocal('members', JSON.stringify({ ...liste, members: liste.members.map((m) => (m.id === idDe(x) ? { ...m, kind: 'appareil' } : m)) }));
    const invitation = inviteToGroup(x, { kind: 'appareil', withoutRelay: true });
    for (const n of [await vierge('n', now), b]) {
      await demander(x, n, n === b ? inviteToGroup(x, { kind: 'appareil', withoutRelay: true }) : invitation);
      approuver(x);
      const avant = tout(n);
      await expect(readEntryReply(n, await reponse(x))).rejects.toThrow(/est un LLM/);
      expect(tout(n)).toBe(avant);
    }
    expect(memberList(a)!.members).toHaveLength(3);
  });

  it('15. la liste garde d’un radié son nom, sa nature et ses `site`, quel que soit l’ordre où les listes se fondent', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const entre = memberList(a)!.members.find((m) => m.id === idDe(x))!;
    const radie = { members: [], removed: [{ id: entre.id, at: 5, by: idDe(a) }] };
    const quitte = { members: [{ ...entre, site: 'x9', updated: entre.updated + 1, left: ['x'] }], removed: [] };
    const ordres = [
      mergeMemberLists(mergeMemberLists(memberList(b)!, radie), quitte),
      mergeMemberLists(mergeMemberLists(quitte, radie), memberList(b)!),
      mergeMemberLists(radie, mergeMemberLists(memberList(b)!, quitte)),
    ];
    for (const l of ordres) {
      expect(l).toEqual(ordres[0]);
      expect(readMemberList(JSON.parse(JSON.stringify(l)))).toEqual(ordres[0]);
      for (const site of ['x', 'x9']) expect(clockOwners(l)(site)).toMatchObject({ id: entre.id, name: 'x', kind: KIND_ASSISTANT, status: 'removed' });
    }
  });

  it('7. un assistant radié ne ramène pas ce qu’il avait écrit', async () => {
    const [a, x] = [await instance('a', now), await vierge('x', now)];
    ecrire(a, 'de a');
    await parTexte(a, x, { kind: 'assistant' });
    await donner(a, x);
    ecrire(x, 'de x');
    await donner(x, a);
    removeMembers(a, [idDe(x)]);
    revenir(a, x);
    ecrire(x, 'encore');
    // Son fichier, ouvert sans rien de ce qu'il tenait à côté, qui demande sous une identité neuve.
    const neuf = await LedgerStore.create({ sqlJs: SQL, bytes: x.export(), siteId: 'x2', now });
    await demander(a, neuf, inviteToGroup(a, { kind: 'assistant', withoutRelay: true }));
    approuver(a);
    const avant = tout(neuf);
    await expect(readEntryReply(neuf, await reponse(a))).rejects.toThrow(/fichier neuf/);
    expect(tout(neuf)).toBe(avant);
    expect([nomDe(a, 'de x'), nomDe(a, 'encore')]).toEqual(['supprimée', undefined]);
  });
});

describe('[niveau 0] #924 · I8 · la même copie et le même retour partout', () => {
  it('9, 10, 17, 18. la version d’avant se garde avec la réception ; ne pas avoir existé et ne pas être arrivée se distinguent', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    ecrire(a, 'deux');
    await quatre(a, b, x);
    ecrire(x, 'un', 'un de x');
    ecrire(x, 'neuf');
    effacer(x, 'deux');
    const r = await donner(x, a);
    expect(r.assistants).toEqual([{ id: idDe(x), name: 'x', added: 1, modified: 1, deleted: 1 }]);
    expect(changees(a, x).map((l) => [l.id, l.before === null ? null : (l.before as Record<string, unknown>)?.['name'], l.day])).toEqual([['deux', 'deux', jourLocal()], ['neuf', null, jourLocal()], ['un', 'un', jourLocal()]]);
    // `b` ne reçoit que par `a`, sans la copie, puis avec.
    const rb = await donner(a, b, (m) => void delete m.avant);
    expect(rb.assistants).toEqual(r.assistants);
    expect(changees(b, x).find((l) => l.id === 'neuf')).not.toHaveProperty('before');
    expect(bref(planRollback(b, { assistant: idDe(x) })).restent).toContain('neuf lost');
    await donner(a, b);
    memeCopie(a, b);
    expect(changees(b, x)).toEqual(changees(a, x));
    // Une ligne aux valeurs inchangées ne se compte pas.
    expect((await donner(x, a)).assistants).toBeUndefined();
  });

  it('10. un conflit pas encore vu, ou une réception qui échoue, ne laisse ni l’une ni l’autre version', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'un');
    await donner(a, x);
    ecrire(a, 'un', 'un de a');
    ecrire(x, 'un', 'un de x');
    const avant = tout(a);
    const [ta, tx] = memoryTransportPair();
    const vus: Conflict[] = [];
    const fin = Promise.allSettled([runSync(a, ta, { timeoutMs: 1000, show: (v) => (vus.push(...v.conflicts), expect(copie(a)).toEqual([]), Promise.reject(new Error('fermé'))) }), runSync(x, tx, { timeoutMs: 1000 })]);
    await fin;
    expect(vus).toHaveLength(1);
    expect(nomDe(a, 'un')).toBe('un de a');
    expect(copie(a)).toEqual([]);
    const invalide = (m: { rows: unknown[] }) => void m.rows.push({ t: 'categories', id: 'faux', hlc: (m.rows[0] as { hlc: string }).hlc, v: { nature: 'expense' } });
    const pareil = tout(a);
    await expect(donner(x, a, invalide)).rejects.toThrow();
    expect(tout(a)).toBe(pareil);
    expect(JSON.parse(avant)[0]).toBe(JSON.parse(pareil)[0]);
    await donner(x, a);
    expect(bref(revenir(a, x))).toEqual({ remis: ['un'], retires: [], restent: [] });
    expect(nomDe(a, 'un')).toBe('un de a');
  });

  it('11, 12. une saisie d’un appareil, faite avant ou après, et reçue dans les deux ordres : la même copie, et le même retour', async () => {
    for (const quand of ['avant', 'après'] as const)
      for (const ordre of ['x puis b', 'b puis x'] as const) {
        const [a, b, c, x] = (await groupe('a', 'b', 'c', 'x')) as [S, S, S, S];
        ecrire(a, 'un');
        await quatre(a, b, c, x);
        if (quand === 'avant') ecrire(b, 'un', 'de b');
        ecrire(x, 'un', 'de x');
        if (quand === 'après') ecrire(b, 'un', 'de b');
        for (const s of ordre === 'x puis b' ? [x, b] : [b, x]) await donner(s, a);
        await donner(a, b);
        await donner(b, c);
        const cas = `${quand}, ${ordre}`;
        memeCopie(a, b, c);
        for (const s of [a, b, c]) {
          expect(nomDe(s, 'un'), cas).toBe(quand === 'avant' ? 'de x' : 'de b');
          expect(bref(planRollback(s, { assistant: idDe(x) })), cas).toEqual(quand === 'avant' ? { remis: ['un'], retires: [], restent: [] } : { remis: [], retires: [], restent: ['un rewritten'] });
          if (quand === 'après') expect(JSON.stringify(copie(s)), cas).not.toContain('de x');
        }
        if (quand === 'avant') {
          revenir(c, x);
          expect(nomDe(c, 'un'), cas).toBe('de b');
        }
      }
  });

  it('12. elle voyage par le relais, d’une ligne déjà connue aussi, puis plus rien ne se dépose ; un appareil entré plus tard la reçoit', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    const salon = new SalonFerme();
    ecrire(a, 'un');
    await salon.calmer(a, b, x);
    ecrire(x, 'un', 'deux');
    ecrire(x, 'neuf');
    await salon.calmer(x, b, a);
    memeCopie(a, b);
    expect(copie(x)).toEqual([]);
    const n = salon.latest;
    await salon.calmer(a, b, x);
    expect(salon.latest).toBe(n);
    // Une ligne que les deux connaissaient, dont l'un n'a pas la copie.
    b.setLocal('replaced_versions', undefined);
    b.setLocal('relay_copies', undefined);
    const [r] = await direct(a, b);
    expect(r!.status).toBe('fulfilled');
    memeCopie(a, b);
    const c = await instance('c', now);
    entrer(a, c);
    c.setLocal('relay_request', JSON.stringify({ wanted: true }));
    await salon.calmer(a, c, b, x);
    memeCopie(a, b, c);
    revenir(c, x);
    await salon.calmer(a, b, c, x);
    for (const s of [a, b, c, x]) expect(noms({ load: () => ({ categories: s.load().categories.filter((k) => !k.deletedAt) }) } as S)).toEqual(['un']);
    const m = salon.latest;
    passer(200);
    await salon.calmer(a, b, c, x);
    expect(salon.latest).toBe(m);
  });

  it('14. elle est à côté du fichier, survit à la fermeture et à la restauration, et s’oublie quand le jeu change', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'secret-davant');
    await donner(a, x);
    ecrire(x, 'secret-davant', 'changé');
    await donner(x, a);
    expect(Buffer.from(a.export()).includes('secret-davant\0') || JSON.stringify(a.load()).includes('"name":"secret-davant"')).toBe(false);
    const garde = copie(a);
    const b = await rouvrir(a, now);
    expect(copie(b)).toEqual(garde);
    const r = await restaurer(a, a.export(), 'a2');
    expect(copie(r)).toEqual(garde);
    const autre = await LedgerStore.create({ sqlJs: SQL, instance: instanceApresRemplacement(a.instanceState()) });
    expect(autre.getLocal('replaced_versions')).toBeUndefined();
  });

  it('10. un enregistrement interrompu ne laisse ni la version de l’assistant, ni celle d’avant', () => interrompu());

  // Le même geste, dont la copie se garderait à part, après les lignes.
  it.fails('témoin rouge · une copie gardée après les lignes, et non du même trait', () => interrompu(true));

  it('25. deux assistants sur la même ligne, défaits dans les deux ordres, sur un ou deux appareils', async () => {
    for (const [premier, second] of [['x', 'y'], ['y', 'x']] as const)
      for (const lieux of ['le même', 'deux'] as const)
        for (const voie of ['fichier', 'relais'] as const) {
          const [a, b, x, y] = (await groupe('a', 'b', 'x', 'y')) as [S, S, S, S];
          const cas = `${premier}, ${second}, ${lieux}, ${voie}`;
          const salon = new SalonFerme();
          const diffuser = async () => (voie === 'relais' ? void (await salon.calmer(a, b, x, y)) : void (await donner(a, b), await donner(b, a)));
          ecrire(a, 'un');
          await quatre(a, b, x, y);
          await diffuser();
          ecrire(x, 'un', 'de x');
          ecrire(x, 'neuf');
          await donner(x, a);
          await quatre(a, y);
          ecrire(y, 'un', 'de y');
          ecrire(y, 'neuf', 'neuf de y');
          await donner(y, a);
          await diffuser();
          const qui = { x, y };
          revenir(a, qui[premier]);
          expect(nomDe(a, 'un'), cas).toBe(premier === 'y' ? 'de x' : 'de y');
          await diffuser();
          memeCopie(a, b);
          const autre = lieux === 'deux' ? b : a;
          revenir(autre, qui[second]);
          expect([nomDe(autre, 'un'), nomDe(autre, 'neuf')], cas).toEqual(['un', 'supprimée']);
          await diffuser();
          expect(lignes(a), cas).toEqual(lignes(b));
          memeCopie(a, b);
          const fait = lignes(b);
          for (const s of [x, y]) revenir(b, s);
          expect(lignes(b), cas).toEqual(fait);
        }
  });

  it('26. un relevé importé par l’assistant, retiré, se réimporte comme s’il ne l’avait jamais été', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    importer(x);
    const n = x.load().operations.filter((o) => !o.deletedAt).length;
    expect(n).toBe(3);
    await donner(x, a);
    revenir(a, x);
    await donner(a, b);
    for (const s of [a, b]) {
      expect(s.load().operations.filter((o) => !o.deletedAt)).toHaveLength(0);
      importer(s);
      expect(s.load().operations.filter((o) => !o.deletedAt)).toHaveLength(n);
      importer(s);
      expect(s.load().operations.filter((o) => !o.deletedAt)).toHaveLength(n);
    }
  });

  it('28. le même retour des deux côtés à la fois converge sans conflit ; ce que l’assistant avait écrit avant de l’apprendre se défait aussi', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    ecrire(a, 'c');
    operation(a, 'op');
    part(a, 'p1', 'op', 'c', -3000);
    await quatre(a, b, x);
    ecrire(x, 'un', 'x');
    ecrire(x, 'neuf');
    x.toutOuRien(() => (x.remove('subOperations', 'p1'), part(x, 'p2', 'op', 'neuf', -3000)));
    await quatre(x, a, b);
    revenir(a, x);
    revenir(b, x);
    const [r1, r2] = [await donner(a, b), await donner(b, a)];
    expect([r1.conflicts, r2.conflicts]).toEqual([[], []]);
    expect(lignes(a)).toEqual(lignes(b));
    expect(partsDe(a, 'op')).toEqual(['p1']);
    memeCopie(a, b);
    // Écrit sans avoir vu le retour.
    ecrire(x, 'un', 'x tard');
    const r = await donner(x, a);
    expect(r.conflicts).toHaveLength(1);
    expect(nomDe(a, 'un')).toBe('x tard');
    revenir(a, x);
    expect(nomDe(a, 'un')).toBe('un');
  });

  it('15, 27. un assistant radié se reconnaît chez un appareil entré après, qui revient en arrière', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'un');
    await donner(a, x);
    ecrire(x, 'un', 'de x');
    await donner(x, a);
    removeMembers(a, [idDe(x)]);
    const c = await instance('c', now);
    c.joinDataset(a.datasetId, a.getLocal('dataset_key')!);
    entrer(a, c);
    await receiveBundleFile(c, JSON.stringify(await sealMessage(a, exportBundle(a))));
    expect(memberList(c)!.members).toHaveLength(2);
    expect(assistantChanges(c)).toMatchObject([{ id: idDe(x), name: 'x', gone: true, lines: [{ id: 'un', before: { name: 'un' } }] }]);
    revenir(c, x);
    await donner(c, a);
    expect(nomDe(a, 'un')).toBe('un');
  });

  it('27, 28. l’absent de plusieurs mois reçoit le retour, par le relais comme en direct, et l’assistant aussi', async () => {
    for (const voie of ['relais', 'direct'] as const) {
      const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
      const salon = new SalonFerme();
      ecrire(a, 'un');
      ecrire(a, 'deux');
      await salon.calmer(a, b, x);
      ecrire(x, 'un', 'de x');
      effacer(x, 'deux');
      ecrire(x, 'neuf');
      await salon.calmer(a, x);
      revenir(a, x);
      await salon.calmer(a);
      passer(150);
      salon.expirer();
      if (voie === 'relais') await salon.calmer(b, a, x);
      else for (const s of [b, x]) for (const r of await direct(a, s)) expect(r.status).toBe('fulfilled');
      for (const s of [a, b, x]) {
        expect([nomDe(s, 'un'), nomDe(s, 'deux'), nomDe(s, 'neuf')], voie).toEqual(['un', 'deux', 'supprimée']);
        expect(lignes(s), voie).toEqual(lignes(a));
      }
      expect(bref(planRollback(b, { assistant: idDe(x) })), voie).toEqual({ remis: [], retires: [], restent: [] });
    }
  });

  it('25, 27, 28. au hasard : la même copie, les mêmes lignes et le même retour partout ; sans retour en chemin, revenir sur tous rend ce que les appareils avaient écrit', async () => {
    for (let g = 1; g <= 4; g++) {
      let graine = g * 6007;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
      const avecRetours = g % 2 === 0;
      const tous = await groupe('a', 'b', 'c', 'x', 'y');
      const appareils = tous.filter((s) => !estAssistant(s.siteId));
      const assistants = tous.filter((s) => estAssistant(s.siteId));
      const salon = new SalonFerme();
      /** La dernière écriture de confiance de chaque catégorie. */
      const juste = new Map<string, { hlc: string; nom: string | null }>();
      ecrire(tous[0]!, 'c0');
      juste.set('c0', { hlc: tous[0]!.rowState('categories', 'c0')!.hlc, nom: 'c0' });
      operation(tous[0]!, 'op');
      part(tous[0]!, 'p0', 'op', 'c0', -3000);
      await salon.calmer(...tous);
      for (let i = 0; i < 45; i++) {
        const s = un(tous);
        const geste = alea(12);
        const id = `c${1 + alea(4)}`;
        if (geste < 5) {
          const la = s.load().categories.find((c) => c.id === id && !c.deletedAt);
          if (la && !alea(3)) s.remove('categories', id);
          else ecrire(s, id, `v${i}`);
          const row = s.rowState('categories', id)!;
          if (!estAssistant(s.siteId)) juste.set(id, { hlc: row.hlc, nom: row.v['deleted_at'] === null ? (row.v['name'] as string) : null });
        } else if (geste === 5) {
          const p = `p${alea(4)}`;
          if (partsDe(s, 'op').includes(p) && alea(2)) s.remove('subOperations', p);
          else part(s, p, 'op', 'c0', -100 * (i + 1));
        } else if (geste === 6) {
          // Une part ne change jamais de niveau.
          const p = un(partsDe(s, 'op').filter((q) => q.startsWith('p')).concat('p0'));
          part(s, `q${alea(2)}-${p}`, 'op', 'c0', -i, p);
        }
        else if (geste < 9) await salon.synchroniser(s);
        else if (geste === 9) await direct(s, un(tous.filter((t) => t !== s)));
        else if (geste === 10) await donner(s, un(tous.filter((t) => t !== s))).catch((e: { reason?: string }) => expect(e.reason).toBe('incomplet'));
        else if (avecRetours) {
          const d = un(appareils);
          expect(rollBack(d, planRollback(d, { assistant: idDe(un(assistants)) })).done).toBe(true);
        } else passer(alea(3));
      }
      const converger = async () => {
        await salon.calmer(...tous);
        for (const s of tous) expect(lignes(s), `graine ${g}`).toEqual(lignes(tous[0]!));
        for (const s of appareils) {
          expect(copie(s), `graine ${g}, copie de ${s.siteId}`).toEqual(copie(tous[0]!));
          for (const x of assistants) expect(planRollback(s, { assistant: idDe(x) }), `graine ${g}`).toEqual(planRollback(tous[0]!, { assistant: idDe(x) }));
        }
      };
      await converger();
      for (const x of alea(2) ? assistants : [...assistants].reverse()) {
        const d = un(appareils);
        const plan = planRollback(d, { assistant: idDe(x) });
        expect(bref(plan).restent.filter((r) => !r.endsWith('rewritten') && r !== 'op used'), `graine ${g}`).toEqual([]);
        rollBack(d, plan);
        await converger();
        await LedgerStore.create({ sqlJs: SQL, bytes: d.export(), verifier: true });
      }
      if (!avecRetours)
        for (const id of ['c0', 'c1', 'c2', 'c3', 'c4']) {
          const row = tous[0]!.rowState('categories', id);
          expect(row && row.v['deleted_at'] === null ? row.v['name'] : null, `graine ${g}, ${id}`).toBe(juste.get(id)?.nom ?? null);
        }
      for (const x of assistants) expect(bref(planRollback(tous[0]!, { assistant: idDe(x) })).remis.filter((l) => l !== 'op'), `graine ${g}`).toEqual([]);
    }
  }, 300_000);
});

let relais: RelaisDEssai;
beforeAll(async () => void (relais = await new RelaisDEssai().demarrer()));
afterAll(() => relais.arreter());

describe('[niveau 0] #924 · I8 · un assistant radié', () => {
  it('12, 15, 27. ce qu’il avait déposé sans que personne l’ait lu entre avec sa copie ; un appareil entré après la reçoit, et revient en arrière pour tous', async () => {
    const cercle = new Cercle(relais);
    const [a, b, x] = (await cercle.groupe('a', 'b', 'x*')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(x, 'de a', 'changé');
    await cercle.sync(x);
    const r = await cercle.sync(b);
    expect(r.assistants).toEqual([{ id: idRelie(x), name: 'x', added: 0, modified: 1, deleted: 0 }]);
    ecrire(x, 'neuf');
    await cercle.sync(x); // `a` n'a encore rien lu de tout cela
    radier(a, x);
    await cercle.calmer(a, b);
    await cercle.sync(x).catch(() => {});
    accordes(a, b);
    expect(copie(a).length).toBeGreaterThan(0);
    expect(copie(b)).toEqual(copie(a));
    const c = await instance('c');
    c.joinDataset(a.datasetId, a.getLocal('dataset_key')!);
    entrer(a, c);
    setRelayAddress(c, relais.adresse);
    await cercle.calmer(a, c, b);
    accordes(a, b, c);
    expect(copie(c)).toEqual(copie(a));
    expect(assistantChanges(c)).toMatchObject([{ id: idRelie(x), name: 'x', gone: true }]);
    expect(bref(planRollback(c, { assistant: idRelie(x) }))).toEqual({ remis: ['de a'], retires: ['de x', 'neuf'], restent: [] });
    revenir(c, x);
    await cercle.calmer(c, a, b);
    accordes(a, b, c);
    for (const s of [a, b, c]) expect([nomDe(s, 'de a'), nomDe(s, 'neuf')]).toEqual(['de a', 'supprimée']);
    const n = relais.requetes.filter((q) => q.methode === 'POST').length;
    await cercle.calmer(a, b, c);
    expect(relais.requetes.filter((q) => q.methode === 'POST')).toHaveLength(n);
  }, 30_000);
});

describe('[niveau 0] #924 · I10 · dire, montrer, et n’écrire que ce qui a été montré', () => {
  it('19 à 21, 24, 27. sur tout : ce qui est montré s’écrit, d’un trait, et gagne tous, l’assistant compris', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    ecrire(a, 'deux');
    ecrire(a, 'à moi');
    a.setSetting('periodStartDay', 5);
    await quatre(a, b, x);
    ecrire(x, 'un', 'x');
    effacer(x, 'deux');
    ecrire(x, 'neuf');
    x.setSetting('periodStartDay', 9);
    x.setSetting('orderRounding', 100);
    const principal = x.load().accounts.find((c) => c.id === 'acc-principal')!;
    x.upsert('accounts', { ...principal, name: 'Compte de x' });
    // `b` n'a jamais reçu un message de l'assistant.
    await donner(x, a);
    await donner(a, b);
    const arrondi = b.readSettings().orderRounding;
    expect(arrondi).toBe(100);
    const intact = tout(b);
    const plan = planRollback(b, { assistant: idDe(x) });
    expect(tout(b)).toBe(intact);
    expect(bref(plan)).toEqual({ remis: ['acc-principal', 'un', 'deux', 'orderRounding', 'periodStartDay'].sort((p, q) => plan.restored.findIndex((l) => l.id === p) - plan.restored.findIndex((l) => l.id === q)), retires: ['neuf'], restent: [] });
    expect(JSON.stringify(plan)).not.toMatch(/\d{13}:/);
    const avant = lignes(b).map((l) => l.hlc);
    // Un plan changé, ou devenu faux, n'écrit rien et rend le nouveau.
    const pareil = tout(b);
    expect(rollBack(b, { ...plan, removed: [] })).toEqual({ done: false, plan });
    expect(tout(b)).toBe(pareil);
    expect(rollBack(b, JSON.parse(JSON.stringify(plan)))).toEqual({ done: true, plan });
    expect([nomDe(b, 'un'), nomDe(b, 'deux'), nomDe(b, 'neuf'), nomDe(b, 'à moi')]).toEqual(['un', 'deux', 'supprimée', 'à moi']);
    expect(b.readSettings()).toMatchObject({ periodStartDay: 5, orderRounding: 1000 });
    expect(b.load().accounts.find((c) => c.id === 'acc-principal')).toMatchObject({ name: principal.name });
    expect(b.load().accounts.find((c) => c.id === 'acc-principal')!.deletedAt).toBeUndefined();
    const neuves = lignes(b).filter((l) => !avant.includes(l.hlc));
    expect(neuves).toHaveLength(6);
    expect(neuves.every((l) => l.hlc.endsWith(':b'))).toBe(true);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: b.export(), verifier: true })).resolves.toBeDefined();
    expect(bref(planRollback(b, { assistant: idDe(x) }))).toEqual({ remis: [], retires: [], restent: [] });
    const fait = tout(b);
    revenir(b, x);
    expect(tout(b)).toBe(fait);
    await donner(b, x);
    expect((await donner(b, a)).assistants).toBeUndefined();
    for (const s of [a, x]) expect(lignes(s)).toEqual(lignes(b));
    memeCopie(a, b);
    expect(changees(a, x)).toEqual([]);
  });

  it('20. rien ne s’écrit si les données ont changé au point d’en donner un autre ; interrompu, tout est comme avant', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'un');
    await donner(a, x);
    ecrire(x, 'un', 'x');
    ecrire(x, 'neuf');
    await donner(x, a);
    const plan = planRollback(a, { assistant: idDe(x) });
    operation(a, 'op');
    part(a, 'p', 'op', 'neuf', -3000);
    const r = rollBack(a, plan);
    expect(r.done).toBe(false);
    expect(bref(r.plan)).toEqual({ remis: ['un'], retires: [], restent: ['neuf used'] });
    expect(nomDe(a, 'un')).toBe('x');
    const pareil = tout(a);
    const vrai = a.setLocal.bind(a);
    a.setLocal = () => {
      throw new Error('coupé');
    };
    expect(() => rollBack(a, r.plan)).toThrow('coupé');
    a.setLocal = vrai;
    expect(tout(a)).toBe(pareil);
  });

  it('19, 21. depuis un jour, ce jour compris ; puis sur tout', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'un');
    await donner(a, x);
    ecrire(x, 'un', 'x1');
    ecrire(x, 'ancien');
    await donner(x, a);
    const premier = jourLocal();
    passer(3);
    const jour = jourLocal();
    ecrire(x, 'un', 'x2');
    ecrire(x, 'récent');
    await donner(x, a);
    expect(assistantChanges(a)[0]!.oldest).toBe(premier);
    expect(bref(revenir(a, x, jour))).toEqual({ remis: ['un'], retires: ['récent'], restent: [] });
    expect([nomDe(a, 'un'), nomDe(a, 'ancien')]).toEqual(['x1', 'ancien']);
    expect(bref(planRollback(a, { assistant: idDe(x), since: jour }))).toEqual({ remis: [], retires: [], restent: [] });
    expect(changees(a, x).map((l) => [l.id, l.day])).toEqual([['ancien', premier], ['un', premier]]);
    expect(bref(revenir(a, x))).toEqual({ remis: ['un'], retires: ['ancien'], restent: [] });
    expect(nomDe(a, 'un')).toBe('un');
  });

  it('22. ce que la fusion a retiré à la suite de l’assistant revient avec, et ne passe pas pour refait', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'c');
    operation(a, 'op');
    part(a, 'niveau', 'op', 'c', -3000);
    part(a, 'reste', 'op', 'c', 0);
    await quatre(a, b, x);
    // L'assistant retire le niveau pendant qu'un appareil y ajoutait une sous-opération.
    part(a, 'dessous', 'op', 'c', -3000, 'niveau');
    x.remove('subOperations', 'niveau');
    await donner(x, a);
    expect(partsDe(a, 'op')).toEqual(['reste']);
    expect(changees(a, x)).toHaveLength(2);
    await donner(a, b);
    memeCopie(a, b);
    expect(bref(revenir(b, x))).toEqual({ remis: ['op', 'op'], retires: [], restent: [] });
    expect(partsDe(b, 'op')).toEqual(['dessous', 'niveau', 'reste']);
    await donner(b, a);
    expect(lignes(a)).toEqual(lignes(b));
  });

  it('23. ce qui reste : récrit, employé, désignant ce qui a été supprimé ; le reste se défait', async () => {
    const [a, x, y] = (await groupe('a', 'x', 'y')) as [S, S, S];
    ecrire(a, 'parent');
    ecrire(a, 'libre');
    ecrire(a, 'à toi');
    a.upsert('categories', { id: 'fille', name: 'fille', nature: 'expense', parentId: 'parent' });
    await quatre(a, x, y);
    ecrire(x, 'à toi', 'x');
    a.now();
    x.upsert('categories', { id: 'fille', name: 'fille de x', nature: 'expense' });
    ecrire(x, 'libre', 'x');
    ecrire(x, 'grand');
    x.upsert('categories', { id: 'petit', name: 'petit', nature: 'expense', parentId: 'grand' });
    ecrire(x, 'seule');
    ecrire(x, 'à y');
    await donner(x, a);
    await donner(a, y);
    ecrire(y, 'à y', 'de y');
    await donner(y, a);
    ecrire(a, 'à toi', 'de a');
    effacer(a, 'parent');
    operation(a, 'op');
    part(a, 'p', 'op', 'petit', -3000);
    const plan = revenir(a, x);
    expect(bref(plan)).toEqual({ remis: ['libre'], retires: ['seule'], restent: ['fille gone', 'grand used', 'petit used', 'à toi rewritten', 'à y rewritten'] });
    expect(plan.kept.find((k) => k.id === 'à y')!.text).toContain('« y »');
    expect([nomDe(a, 'libre'), nomDe(a, 'petit'), nomDe(a, 'seule')]).toEqual(['libre', 'petit', 'supprimée']);
    // Une part sous une opération supprimée n'emploie plus rien.
    a.remove('operations', 'op');
    expect(bref(planRollback(a, { assistant: idDe(x) })).retires.sort()).toEqual(['grand', 'petit']);
  });

  it('23. ce qui ferait échouer la vérification reste, et se dit', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    ecrire(a, 'un');
    ecrire(a, 'deux');
    a.writeRows([{ t: 'accounts', id: 'autre', v: { name: 'Autre', kind: 'courant', deleted_at: null } }]);
    await donner(a, x);
    ecrire(x, 'un', 'x');
    x.upsert('accounts', { ...x.load().accounts.find((c) => c.id === 'autre')!, name: 'x' });
    await donner(x, a, () => {});
    // La copie d'une ligne dont la version d'avant désigne une ligne que ce fichier n'a pas.
    const c = copie(a).map((e) => (e['id'] === 'un' && e['v'] ? { ...e, v: { ...(e['v'] as object), parent_id: 'jamais vue' } } : e));
    a.setLocal('replaced_versions', JSON.stringify(c));
    const plan = revenir(a, x);
    expect(bref(plan)).toEqual({ remis: ['autre'], retires: [], restent: ['un check'] });
    expect(plan.kept[0]!.text).toContain('jamais vue');
  });

  it('20. ce qui a changé depuis qu’on l’a montré n’est pas écrasé', () => montrePuisEcrit());

  it.fails('témoin rouge · un retour montré, puis écrit sans le recalculer', () => montrePuisEcrit(true));

  it('22. le lissage qu’écarte la réponse d’un assistant revient avec elle', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    const l = exampleLedger();
    const dela = (o: { id: string; operationId?: string }) => o.id !== 'op-lissage-tf' && o.operationId !== 'op-lissage-tf';
    a.toutOuRien(() => {
      for (const k of LEDGER_KEYS) if (k !== 'shortfallAnswers') for (const row of (l[k] as Array<{ id: string }>).filter(dela)) a.upsert(k, row as never);
    });
    await quatre(a, b, x);
    const repondre = (s: S, montant: number) => {
      const w = smoothingAnswer(s.load(), 'need-tf', '2026-10-15', [{ date: '2026-09-28', amount: euros(montant) }]);
      s.toutOuRien(() => {
        for (const o of w.patch.operations) s.upsert('operations', o);
        for (const q of w.patch.subOperations) s.upsert('subOperations', q);
        s.upsert('shortfallAnswers', w.answer);
      });
      return w.patch.operations[0]!.id;
    };
    const deA = repondre(a, 100);
    const deX = repondre(x, 60);
    const vit = (s: S, id: string) => [s.rowState('operations', id)!.v['deleted_at'] === null, partsDe(s, id).length];
    await donner(x, a);
    expect([vit(a, deA), vit(a, deX)]).toEqual([[false, 0], [true, 1]]);
    await donner(a, b);
    const plan = revenir(b, x);
    expect(plan.kept).toEqual([]);
    for (const s of [b, a]) {
      expect([vit(s, deA), vit(s, deX)]).toEqual([[true, 1], [false, 0]]);
      expect(s.rowState('shortfall_answers', shortfallAnswerId('need-tf', '2026-10-15'))!.v['operation_id']).toBe(deA);
      await donner(b, a);
    }
    await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), verifier: true });
  });
});

describe('[niveau 0] #924 · C8 · ce qui vient d’une version plus récente', () => {
  it('16. l’inconnu d’une version plus récente se garde et se remet ; ce que celle-ci ne sait pas retirer reste', async () => {
    const [a, x] = (await groupe('a', 'x')) as [S, S];
    const poser = (s: S, t: string, id: string, v: Record<string, string | number | null>) => s.toutOuRien(() => s.writeExactly([{ t, id, v }]));
    poser(a, 'categories', 'un', { name: 'un', nature: 'expense', couleur: 'bleu', deleted_at: null });
    poser(a, 'inventions', 'i1', { nom: 'i1' });
    await donner(a, x);
    poser(x, 'categories', 'un', { name: 'x', nature: 'expense', couleur: 'rouge', deleted_at: null });
    poser(x, 'inventions', 'i1', { nom: 'x' });
    poser(x, 'inventions', 'i2', { nom: 'x' });
    await donner(x, a);
    expect(bref(revenir(a, x))).toEqual({ remis: ['un', 'i1'], retires: [], restent: ['i2 newer'] });
    expect(a.rowState('categories', 'un')!.v).toMatchObject({ name: 'un', couleur: 'bleu' });
    expect(a.rowState('inventions', 'i1')!.v).toEqual({ nom: 'i1' });
    expect(a.rowState('inventions', 'i2')!.v).toEqual({ nom: 'x' });
  });

  it('16. un champ et un réglage inconnus voyagent dans la copie, et se remettent tels quels ailleurs', () => inconnuRemis());

  it.fails('témoin rouge · une copie qui ne porte que ce que cette version comprend', () => inconnuRemis(true));
});
