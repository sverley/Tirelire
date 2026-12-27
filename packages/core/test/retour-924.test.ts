/** La copie d'avant, ce qu'un assistant a changé, et revenir en arrière (#924, points 9 à 28). Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { assistantChanges, distinctPairsBetween, instanceApresRemplacement, LedgerStore, memberList, planRollback, prepareImport, removeMembers, rollBack, runSync, memoryTransportPair, type Conflict } from '../src/index.js';
import { exportBundle, receiveBundleFile } from '../src/sync.js';
import { sealMessage } from '../src/enveloppe.js';
import { rouvrir } from './entree-933-essai.js';
import { direct, ecrire, entrer, instance, lignes, noms, restaurer, SalonFerme, SQL, tout } from './membres-932-essai.js';
import { bref, changees, copie, donner, effacer, groupe, heure, idDe, JOUR, jourLocal, nomDe, now, operation, part, partsDe, passer, revenir, versionsDe } from './retour-924-essai.js';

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

describe('[niveau 4] #924 · la copie d’avant', () => {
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

  it('12. une entrée illisible se perd seule', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    ecrire(a, 'deux');
    await quatre(a, x);
    ecrire(x, 'un', 'x1');
    ecrire(x, 'deux', 'x2');
    await donner(x, a);
    await donner(a, b, (m) => {
      const e = m.avant!.find((v) => v.id === 'un' && v.v)!;
      (e.v as Record<string, unknown>)['nature'] = 'inconnue';
      (m.avant as unknown[]).push(null, 3, { t: 'meta', id: 'x', hlc: '', v: null }, { t: 'categories', id: 'un', hlc: 'hier', v: null });
    });
    expect(bref(planRollback(b, { assistant: idDe(x) }))).toEqual({ remis: ['deux'], retires: [], restent: ['un lost'] });
  });

  it('13. 90 jours après avoir été remplacée, une version s’oublie ; reçue plus vieille, elle ne se garde pas', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    await quatre(a, x);
    ecrire(x, 'un', 'x1');
    await donner(x, a);
    passer(50);
    ecrire(x, 'un', 'x2');
    await donner(x, a);
    passer(45);
    // « un » s'est oublié ; « x1 » reste, et n'est pas d'avant lui.
    expect(bref(planRollback(a, { assistant: idDe(x) })).restent).toEqual(['un lost']);
    const jour2 = changees(a, x)[0]!.day;
    expect(bref(planRollback(a, { assistant: idDe(x), since: jour2 })).remis).toEqual(['un']);
    await donner(a, b);
    expect(JSON.stringify(copie(b))).not.toContain('"un","nature"');
    expect(bref(planRollback(b, { assistant: idDe(x) })).restent).toEqual(['un lost']);
    passer(60);
    expect(bref(planRollback(a, { assistant: idDe(x), since: jour2 })).restent).toEqual(['un lost']);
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
});

describe('[niveau 4] #924 · revenir en arrière', () => {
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

  it('29. sans liste, aucune copie, et rien de neuf dans un paquet', async () => {
    const [a, b] = [await instance('a', now), await instance('b', now)];
    ecrire(a, 'un');
    const m = exportBundle(a);
    expect(m).not.toHaveProperty('avant');
    await receiveBundleFile(b, JSON.stringify(await sealMessage(a, m)));
    expect(copie(b)).toEqual([]);
    expect(assistantChanges(b)).toEqual([]);
    expect(() => planRollback(b, { assistant: 'x' })).toThrow();
    expect([heure.t > 0, JOUR, versionsDe(a, 'un')]).toEqual([true, 86400000, []]);
  });
});
