// Harnais d'audit de #1000 : niveau 0, cité en entier par le registre (I7 et I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `banque-1000-regles-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Banque simulée, clés et données inventées (D84).
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { JOUR_DE_L_EXEMPLE, LedgerStore, accountBalance, alive, computePlan, exampleLedger, exportBundleFor, openBankSession, readBankAccounts, readBanking, readBankKey, removeBank, requestBankAccess, sameOperationPairs, saveBankApp, type BankAccountPlan } from '../src/index.js';
import { P, NOM, J, CORPS_DE_LA_CLE, banque, banqueNeuve, terminal, pret, synchroniser, accorder, lireEtImporter, decor, plan, BANQUE, AUTRE, envoi, LIRE, DEMANDER, FINIR, finie, pendant, deuxBanques } from './banque-1000-essai.js';
import { APP, BanqueSimulee, CODE, op, PEM, RETOUR } from './banque-simulee-1000.js';
import { entrerParRelais, hote, nommer, paquet } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

banqueNeuve();

/** Le service cite la session et le jeton ; rien n’en paraît, et rien de ce qui se garde n’est dans ce que produit une commande. */
async function rienNeParait(fuite = false) {
  const t = await pret();
  const session = [...banque.sessions.keys()][0]!;
  banque.interception = (a) => BanqueSimulee.erreur(session, 400, `${a.jeton} ${session}`);
  expect((await t.valider('lire-banque', '--vers', 'a.json')).code).toBe(3);
  banque.interception = (a) => BanqueSimulee.json({ transactions: [op(J(1), '-1.00', [`cite ${session}`, a.jeton])], continuation_key: null });
  expect((await t.valider('lire-banque', '--vers', 'a.json')).code).toBe(0);
  mkdirSync(join(t.cwd, 'sorties'));
  expect((await t.jouer('importer', '--releve', 'a.json')).json()['rows'][0].label).toBe('cite ••• •••');
  await t.jouer('sauvegarder', '--sortie', 'sorties/copie.sqlite');
  expect((await t.jouer('inviter', '--sans-relais', '--sortie', 'sorties/invitation.txt')).code).toBe(0);
  // Le témoin rouge : une clé qui finirait dans une copie.
  if (fuite) writeFileSync(join(t.cwd, 'sorties', 'copie.sqlite'), PEM, { flag: 'a' });
  const produits = [t.fichier, join(t.cwd, 'a.json'), ...readdirSync(join(t.cwd, 'sorties')).map((f) => join(t.cwd, 'sorties', f))];
  expect(produits.length).toBeGreaterThan(2);
  for (const f of produits) for (const s of [session, CODE, APP, CORPS_DE_LA_CLE[3]!]) expect(readFileSync(f).includes(s), f).toBe(false);
  for (const c of ['budget', 'appareil', 'groupe', 'reglages', 'verifier-fichier', 'copilote', 'banque']) expect((await t.jouer(c)).dit.length, c).toBeGreaterThan(0);
  const refus = await t.jouer('banque', '-----BEGIN PRIVATE KEY-----SECRETINVENTE');
  expect([refus.code, refus.dit.includes('SECRETINVENTE')]).toEqual([2, false]);
}

describe('[niveau 0] #1000 · I7 · vers la banque, rien sans validation, ni ailleurs, ni une donnée ; aucun secret ne paraît ni ne reste', () => {
  it('1 · ce qui n’est pas une clé privée RSA sans mot de passe est refusé, sans rien en redire ; dans le dossier du programme, il n’est pas lu', async () => {
    const t = await terminal();
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const fermee = rsa.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' }) as string;
    for (const contenu of [ec, fermee, rsa.publicKey.export({ type: 'spki', format: 'pem' }) as string, 'SECRET-INVENTE', PEM.slice(0, 900)]) {
      writeFileSync(join(t.cwd, `${APP}.pem`), contenu);
      const r = await t.renseigner();
      expect([r.code, r.erreur]).toEqual([2, expect.stringContaining('clé privée RSA')]);
      for (const l of contenu.split('\n').filter((x) => x.length > 10 && !x.startsWith('---'))) expect(r.dit).not.toContain(l);
    }
    const dedans = resolve(import.meta.dirname, `../${APP}.pem`);
    writeFileSync(dedans, 'SECRET-INVENTE');
    try {
      const r = await t.jouer('renseigner-banque', '--fichier-cle', dedans, '--adresse-retour', RETOUR);
      expect([r.code, r.erreur]).toEqual([2, expect.stringContaining('n’a pas été lu')]);
    } finally {
      rmSync(dedans);
    }
    writeFileSync(join(t.cwd, `${APP}.pem`), PEM);
    expect((await t.jouer('renseigner-banque', '--fichier-cle', `${APP}.pem`, '--adresse-retour', 'http://retour.invalid')).code).toBe(2);
    expect(existsSync(cheminInstance(t.fichier))).toBe(false);
  });

  it('19 · une proposition ne sert qu’une fois, et ne vaut plus si le fichier, ce qui est à côté ou les arguments changent', async () => {
    const t = await pret();
    const p = (await t.jouer('lire-banque', '--vers', 'a.json')).json();
    expect(p).toMatchObject({ sent: false, to: 'https://api.enablebanking.com', willSend: expect.any(String), readBy: expect.stringContaining('la banque') });
    const n = banque.appels.length;
    expect((await t.jouer('lire-banque', '--vers', 'b.json', '--valider', p['proposal'])).code).toBe(1);
    const instance = readFileSync(cheminInstance(t.fichier));
    await t.jouer('rattacher-compte', '--banque', NOM, '--compte-banque', 'h-courant', '--compte', '');
    expect((await t.jouer('lire-banque', '--vers', 'a.json', '--valider', p['proposal'])).code).toBe(1);
    writeFileSync(cheminInstance(t.fichier), instance);
    expect(banque.appels.length).toBe(n);
    expect((await t.jouer('lire-banque', '--vers', 'a.json', '--valider', p['proposal'])).code).toBe(0);
    rmSync(join(t.cwd, 'a.json'));
    const m = banque.appels.length;
    expect((await t.jouer('lire-banque', '--vers', 'a.json', '--valider', p['proposal'])).code).toBe(1);
    expect(banque.appels.length).toBe(m);
  });

  it('20 · une seule adresse, et rien de Tirelire : la liste entière de ce qui part', async () => {
    const t = await pret();
    await t.valider('lire-banque', '--vers', 'a.json');
    await t.valider('retirer-banque', '--tout');
    expect(new Set(banque.appels.map((a) => new URL(a.url).origin))).toEqual(new Set(['https://api.enablebanking.com']));
    expect(banque.appels.map((a) => [a.method, a.chemin.replace(/(sessions|accounts)\/[^/]+/, '$1/…'), Object.keys(a.query).sort(), Object.keys(a.body ?? {}).sort()])).toEqual([
      ['GET', '/aspsps', ['country', 'psu_type'], []],
      ['POST', '/auth', [], ['access', 'aspsp', 'psu_type', 'redirect_url', 'state']],
      ['POST', '/sessions', [], ['code']],
      ['GET', '/accounts/…/transactions', ['date_from'], []],
      ['DELETE', '/sessions/…', [], []],
    ]);
  });

  it('20 · rien de Tirelire dans une requête ; une redirection ne se suit pas, et rien ne part ailleurs', async () => {
    const t = await pret();
    await t.valider('lire-banque', '--vers', 'a.json');
    const i = t.instance() as unknown as { siteId: string };
    const l = exampleLedger();
    const parti = JSON.stringify(banque.appels.map((a) => [a.method, a.url, a.body]));
    for (const x of [i.siteId, P, 'budget', t.cwd, ...l.accounts.map((a) => a.name), ...l.operations.map((o) => o.label), ...CORPS_DE_LA_CLE]) expect(parti, x).not.toContain(x);
    const n = banque.appels.length;
    banque.interception = () => new Response(null, { status: 307, headers: { location: 'https://ailleurs.invalid/' } });
    const r = await t.valider('lire-banque', '--vers', 'b.json');
    expect([r.code, r.json()['failed'][0].reason, banque.appels.length - n]).toEqual([3, 'redirected', 1]);
    expect(new Set(banque.appels.map((a) => new URL(a.url).origin))).toEqual(new Set(['https://api.enablebanking.com']));
  });

  it('21, 22 · un service qui cite les secrets ne les fait pas paraître ; rien n’en est dans le fichier, une copie, une invitation ni une autre commande', () => rienNeParait());
  it.fails('témoin rouge · la clé de la banque écrite dans une copie', () => rienNeParait(true));

  it('21, 22 · ni synchroniser ni un paquet n’emportent rien de la banque', async () => {
    vi.unstubAllGlobals();
    const relais = await new RelaisDEssai().demarrer();
    try {
      const h = await hote('Bureau', relais.adresse);
      const n = await nommer('Salon');
      await entrerParRelais(h, n);
      const cle = await readBankKey(PEM);
      if (!cle.ok) throw new Error(cle.message);
      const session = 'aaaaaaaa-0000-4000-8000-00000000cafe';
      await h.parLeCoeur((s) => {
        expect(saveBankApp(s, { appId: APP, key: cle.key, redirectUrl: RETOUR })).toEqual({ ok: true });
        const garde = JSON.parse(s.getLocal('banque')!);
        s.setLocal('banque', JSON.stringify({ ...garde, banks: [{ name: NOM, country: 'FR', sessionId: session, validUntil: '2099-01-01T00:00:00Z', accounts: [{ key: 'h-lien', name: 'C', currency: 'EUR' }], links: { 'h-lien': P } }] }));
        // Ce qui part, avant d'être chiffré.
        const clair = JSON.stringify(exportBundleFor(s, undefined, 'X'));
        for (const x of [cle.key, session, APP, 'h-lien', RETOUR]) expect(clair).not.toContain(x);
      });
      await h.ecrire('neuve');
      await h.synchro();
      await n.synchro();
      await paquet(h, n);
      expect(await n.lignes()).toContain('neuve');
      expect(n.instance().local).not.toHaveProperty('banque');
      const chezLAutre = JSON.stringify([relais.requetes, n.instance(), readFileSync(n.fichier, 'latin1'), readFileSync(h.fichier, 'latin1'), h.lire('paquet.json')]);
      for (const x of [cle.key, session, APP, 'h-lien', RETOUR]) expect(chezLAutre).not.toContain(x);
    } finally {
      await relais.arreter();
    }
  }, 60_000);

  it('17 · retirer une banque, puis tout : la fin des sessions se demande, rien ne reste ; le service muet, tout s’efface et se dit', async () => {
    const t = await pret();
    await t.accorder('Autre banque');
    const [premiere] = banque.sessions.values();
    const toutLeCorps = JSON.parse(t.instance().local['banque']!).key as string;
    expect((await t.valider('retirer-banque', '--banque', NOM)).code).toBe(0);
    expect(premiere!.vivante).toBe(false);
    expect((await t.etat())['banks'].map((b: any) => b.name)).toEqual(['Autre banque']);
    banque.interception = () => 'coupe';
    const r = await t.valider('retirer-banque', '--tout');
    expect([r.code, r.json()['stillOpen'][0].name, r.json()['text']]).toEqual([3, 'Autre banque', expect.stringContaining('reste à retirer')]);
    expect(t.instance().local).not.toHaveProperty('banque');
    const reste = readFileSync(cheminInstance(t.fichier), 'utf8');
    for (const x of [APP, RETOUR, 'h-courant', ...banque.sessions.keys(), toutLeCorps]) expect(reste).not.toContain(x);
  });

  it('17, 27 · une banque, ou tout, retirée pendant qu’une requête attend : la réponse ne fait rien revenir', async () => {
    for (const [requete, jouer, reponse] of [
      [LIRE, (s, b, p) => readBankAccounts(s, p, envoi(b)), finie],
      [DEMANDER, (s, b) => requestBankAccess(s, BANQUE, envoi(b))],
      [FINIR, (s, b) => openBankSession(s, s.load(), b.retour(), envoi(b))],
    ] as Array<[(c: string, m: string) => boolean, (s: LedgerStore, b: BanqueSimulee, p: BankAccountPlan[]) => Promise<unknown>, (() => Response)?]>)
      for (const cible of ['all', BANQUE] as const) {
        const { banque, a } = await deuxBanques();
        const plans = plan(a).filter((p) => p.bank.name === BANQUE.name);
        if (requete === FINIR) await requestBankAccess(a, BANQUE, envoi(banque));
        let retiree = false;
        pendant(banque, requete, async () => {
          await removeBank(a, cible, envoi(banque));
          retiree = true;
        }, reponse);
        const dit = await jouer(a, banque, plans).then(() => '', (e: Error) => e.message);
        expect([retiree, dit.includes('a changé ici pendant l’échange')]).toEqual([true, requete !== LIRE]);
        if (cible === 'all') expect(a.getLocal('banque')).toBeUndefined();
        else expect([readBanking(a)!.banks.map((b) => b.name), readBanking(a)!.request]).toEqual([[AUTRE.name], undefined]);
      }
  });

  it('18 · « Tout effacer » retire ce qui concerne la banque, sans requête, et le dit ; l’exemple et un fichier le gardent', async () => {
    const t = await pret();
    const n = banque.appels.length;
    const remplacer = async (...a: string[]) => {
      const p = await t.jouer('remplacer-donnees', ...a);
      expect((await t.jouer('remplacer-donnees', ...a, '--valider', p.json()['proposal'])).code).toBe(0);
      return p.json();
    };
    expect(await remplacer('--par-exemple')).not.toHaveProperty('bankingRemoved');
    expect(t.instance().local).toHaveProperty('banque');
    writeFileSync(join(t.cwd, 'autre.sqlite'), readFileSync(t.fichier));
    expect(await remplacer('--par-fichier', 'autre.sqlite')).not.toHaveProperty('bankingRemoved');
    expect(t.instance().local).toHaveProperty('banque');
    expect(await remplacer('--par-rien')).toHaveProperty('bankingRemoved');
    expect(t.instance().local).not.toHaveProperty('banque');
    expect(banque.appels.length).toBe(n);
  });
});

describe('[niveau 0] #1000 · I8 · lue par deux instances, la banque ne double rien', () => {
  const JOURS = [op(J(3), '-9.90', 'CAFE INVENTE'), op(J(3), '-9.90', 'CAFE INVENTE', { entry_reference: 'autre' }), op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE')];

  const relire = async (regleFausse = false) => {
    const { banque, a } = await decor(JOURS);
    await accorder(a, banque);
    expect((await lireEtImporter(a, banque)).importees).toBe(4);
    const avant = Buffer.from(a.export());
    for (const suivantes of [JOURS, [...JOURS].reverse().map((o, i) => ({ ...o, entry_reference: i % 2 ? undefined : `neuve-${i}` }))]) {
      banque.comptes[0]!.operations = regleFausse ? suivantes.map((o, i) => ({ ...o, remittance_information: [...o.remittance_information, o.entry_reference ?? `sans-${i}`] })) : suivantes;
      expect(await lireEtImporter(a, banque)).toMatchObject({ importees: 0, counts: { exact: 4, new: 0, probable: 0 } });
    }
    expect(Buffer.from(a.export()).equals(avant)).toBe(true);
    expect(alive(a.load().operations).filter((o) => o.label === 'CAFE INVENTE')).toHaveLength(2);
  };
  it('13 · relire ne propose rien et ne change pas une ligne ; deux paiements identiques restent deux ; ni la référence ni l’ordre ne comptent', () => relire());
  it.fails('témoin rouge · une référence du service qui entrerait dans le libellé', () => relire(true));

  it('14 · deux instances lisent, chacune par son accord, à des moments différents : après la synchronisation, tout est celui d’une seule lecture', async () => {
    const { banque, a, b } = await decor([JOURS[0], JOURS[2]]);
    const [seule] = [(await decor(JOURS)).a];
    await accorder(a, banque);
    await lireEtImporter(a, banque);
    banque.comptes[0]!.operations = [...JOURS].reverse();
    await accorder(b, banque);
    expect(new Set(banque.appels.filter((x) => x.chemin.startsWith('/accounts')).map((x) => x.chemin)).size).toBe(1);
    await lireEtImporter(b, banque);
    expect(new Set(banque.appels.filter((x) => x.chemin.startsWith('/accounts')).map((x) => x.chemin)).size).toBe(2);
    expect(synchroniser(a, b)).toEqual([]);
    await accorder(seule, banque);
    await lireEtImporter(seule, banque);
    const lu = (s: LedgerStore) => {
      const l = s.load();
      const ops = alive(l.operations).map((o) => JSON.stringify([o.id, o.date, o.label, o.amount, o.state, o.plannedFlowId, o.transferOperationId])).sort();
      return { ops, soldes: l.accounts.map((x) => accountBalance(x, l, JOUR_DE_L_EXEMPLE)), plan: computePlan(l, JOUR_DE_L_EXEMPLE), paires: sameOperationPairs(l).length };
    };
    const { paires } = lu(seule);
    for (const s of [a, b]) expect(lu(s)).toEqual({ ...lu(seule), paires });
    expect(sameOperationPairs(a.load()).filter((p) => [p.firstId, p.secondId].some((id) => a.load().operations.find((o) => o.id === id)!.label.includes('INVENTE')))).toEqual([]);
  });
});
