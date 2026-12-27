/** Ce qui se lit d'un assistant (#924, points 1 à 8). Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { addMember, changeDatasetKey, enterGroup, instanceIdentity, inviteToGroup, LedgerStore, memberList, mergeMemberLists, planRollback, readEntryReply, removeMembers, requestUnanswered, type StateBundle } from '../src/index.js';
import { sealMessage } from '../src/enveloppe.js';
import { clockOwners, KIND_ASSISTANT, readMemberList } from '../src/membres.js';
import { exportRequest as exportDemande, readRequest } from '../src/sync.js';
import { demander, parTexte, reponse, approuver, vierge, inviter, restaurer as restaurerIci } from './entree-933-essai.js';
import { direct, ecrire, entrer, instance, lignes, noms, restaurer, SalonFerme, tout } from './membres-932-essai.js';
import { donner, groupe, idDe, nomDe, now, operation, part } from './retour-924-essai.js';

const rang = (s: LedgerStore, id: string) => s.rowState('categories', id)!;

describe('[niveau 4] #924 · ce qui se lit d’un assistant', () => {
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
      m.avant = [{ t: 'categories', id: 'un', hlc: '1000000000000:0000:a', v: { name: 'faux', nature: 'expense' } }];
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
      await expect(readEntryReply(n, await reponse(x))).rejects.toThrow(/assistant/);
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
});
