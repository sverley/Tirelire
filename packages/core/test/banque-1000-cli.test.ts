/**
 * Lire la banque par la ligne de commande (#1000), de bout en bout contre la banque simulée : renseigner, l'accord, les
 * liens, lire puis importer, l'état, retirer, et ce qui sort (points 1 à 5, 8, 10 à 12, 16 à 22). Aucune sortie n'y passe
 * sans qu'on y cherche les secrets (point 21).
 */
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import { addDays, ecrireLeProjet, exampleLedger, JOUR_DE_L_EXEMPLE, LedgerStore } from '../src/index.js';
import { APP, BanqueSimulee, CODE, lireJeton, op, PEM, PEM_PKCS1, RETOUR } from './banque-simulee-1000.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const NOM = 'Banque inventée';
const J = (n: number) => addDays(JOUR_DE_L_EXEMPLE, -n);
const CORPS_DE_LA_CLE = PEM.split('\n').slice(1, -2);

let banque: BanqueSimulee;
beforeEach(() => {
  banque = new BanqueSimulee();
  vi.stubGlobal('fetch', banque.fetch);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${JOUR_DE_L_EXEMPLE}T12:00:00Z`) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function terminal() {
  const cwd = mkdtempSync(join(tmpdir(), 'banque-1000-'));
  const fichier = join(cwd, 'budget.sqlite');
  const app = await LedgerStore.create({ sqlJs: SQL });
  ecrireLeProjet(app, exampleLedger());
  writeFileSync(fichier, app.export());
  app.close();
  writeFileSync(join(cwd, `${APP}.pem`), PEM);
  const jouer = async (nom: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    const dit = sortie + erreur;
    for (const secret of [...CORPS_DE_LA_CLE, CODE, ...banque.sessions.keys(), ...banque.appels.flatMap((a) => [a.jeton, a.jeton.split('.')[2]!])]) expect(dit, nom).not.toContain(secret);
    return { code, sortie, erreur, dit, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  /** Propose, sans que rien parte, puis valide. */
  const valider = async (nom: string, ...args: string[]) => {
    const n = banque.appels.length;
    const p = await jouer(nom, ...args);
    expect(p.code, p.erreur).toBe(0);
    expect(banque.appels.length).toBe(n);
    return jouer(nom, ...args, '--valider', p.json()['proposal'] as string);
  };
  const instance = () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { local: Record<string, string> };
  const t = {
    cwd, fichier, jouer, valider, instance,
    renseigner: () => jouer('renseigner-banque', '--fichier-cle', `${APP}.pem`, '--adresse-retour', RETOUR),
    accorder: async (nom = NOM) => {
      const d = await valider('demander-accord', '--banque', nom, '--pays', 'FR');
      expect(d.code, d.erreur).toBe(0);
      return valider('terminer-accord', '--adresse', banque.retour());
    },
    etat: async () => (await jouer('banque')).json(),
  };
  return t;
}
/** Renseigné, l'accord donné, et le compte de la banque rattaché au compte principal. */
async function pret() {
  banque.comptes = [{ hash: 'h-courant', iban: 'FR7600000000000000000000001', operations: [op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE'), op(J(1), '-3.00', 'A VENIR', { status: 'PDNG' }), op(J(1), '-1.00', 'ILLISIBLE', { transaction_date: '2026-02-31' })] }];
  const t = await terminal();
  expect((await t.renseigner()).code).toBe(0);
  expect((await t.accorder()).code).toBe(0);
  const r = await t.jouer('rattacher-compte', '--banque', NOM, '--compte-banque', 'h-courant', '--compte', P);
  expect(r.code, r.erreur).toBe(0);
  return t;
}

describe('[niveau 4] #1000 · 1, 2. renseigner', () => {
  it('1 · la clé, l’identifiant du nom du fichier et l’adresse se gardent à côté du fichier ; rien ne part, et la commande dit que le .pem peut être supprimé', async () => {
    const t = await terminal();
    const avant = readFileSync(t.fichier);
    const r = await t.renseigner();
    expect(r.json()).toMatchObject({ appId: APP, redirectUrl: RETOUR, text: expect.stringContaining('peut être supprimé') });
    expect([banque.appels.length, readFileSync(t.fichier).equals(avant), statSync(cheminInstance(t.fichier)).mode & 0o777]).toEqual([0, true, 0o600]);
    writeFileSync(join(t.cwd, 'cle.pem'), PEM_PKCS1);
    expect((await t.jouer('renseigner-banque', '--fichier-cle', 'cle.pem')).code).toBe(2);
    expect((await t.jouer('renseigner-banque', '--fichier-cle', 'cle.pem', '--identifiant', APP)).code).toBe(0);
    expect((await t.valider('banques', '--pays', 'FR')).json()['banks'].map((b: any) => [b.name, b.longestAccessDays])).toEqual([[NOM, 180], ['Autre banque', 90]]);
  });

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

  it('2 · le jeton : signé de la clé, l’identifiant, les valeurs demandées, dix minutes au plus', async () => {
    const t = await pret();
    expect(t).toBeTruthy();
    for (const a of banque.appels) {
      const j = lireJeton(a.jeton) as any;
      expect(j).toMatchObject({ signe: true, tete: { alg: 'RS256', kid: APP }, corps: { iss: 'enablebanking.com', aud: 'api.enablebanking.com' } });
      expect(j.corps.iat).toBe(Math.floor(Date.now() / 1000));
      expect(j.corps.exp - j.corps.iat).toBeLessThanOrEqual(600);
    }
  });
});

describe('[niveau 4] #1000 · 3 à 5, 8. l’accord, et les comptes', () => {
  it('3 · le tour complet : particulier, la plus longue durée, aucun solde', async () => {
    const t = await pret();
    const auth = banque.appels.find((a) => a.chemin === '/auth')!.body;
    expect(auth).toMatchObject({ psu_type: 'personal', aspsp: { name: NOM, country: 'FR' }, redirect_url: RETOUR, access: { balances: false, transactions: true, valid_until: new Date(Date.now() + 180 * 86_400_000).toISOString() } });
    expect(banque.appels.some((a) => a.chemin.includes('balances'))).toBe(false);
    const n = banque.appels.length;
    expect(await t.etat()).toMatchObject({ configured: true, appId: APP, request: null, banks: [{ name: NOM, ended: false, accounts: [{ key: 'h-courant', accountId: P }] }] });
    vi.setSystemTime(Date.now() + 181 * 86_400_000);
    expect((await t.etat())['banks'][0].ended).toBe(true);
    expect(banque.appels.length).toBe(n);
  });

  it('4, 8 · deux banques, chacune son accord ; un nouvel accord ne remplace que le sien, et le lien se retrouve', async () => {
    const t = await pret();
    await t.accorder('Autre banque');
    const avant = JSON.parse(t.instance().local['banque']!).banks;
    await t.accorder();
    const apres = JSON.parse(t.instance().local['banque']!).banks;
    expect(apres.map((b: any) => b.name)).toEqual([NOM, 'Autre banque']);
    expect(apres[1]).toEqual(avant[1]);
    expect(apres[0].sessionId).not.toBe(avant[0].sessionId);
    expect(apres[0].links).toEqual({ 'h-courant': P });
  });

  it('5 · ce qui empêche l’accord se dit, sans rien changer d’autre', async () => {
    const t = await pret();
    const sansDemande = await t.jouer('terminer-accord', '--adresse', `${RETOUR}?state=x&code=${CODE}`);
    expect([sansDemande.code, sansDemande.erreur]).toEqual([1, expect.stringContaining('Aucune demande')]);
    await t.valider('demander-accord', '--banque', NOM, '--pays', 'fr');
    const garde = t.instance().local['banque'];
    const n = banque.appels.length;
    const dits = [
      await t.jouer('terminer-accord', '--adresse', `${RETOUR}?state=autre&code=${CODE}`),
      await t.jouer('terminer-accord', '--adresse', banque.retour('error=access_denied')),
      await t.jouer('terminer-accord', '--adresse', banque.retour('')),
    ];
    expect(dits.map((d) => d.code)).toEqual([1, 1, 1]);
    expect(banque.appels.length).toBe(n);
    const refuse = await t.valider('terminer-accord', '--adresse', banque.retour('code=perime-invente'));
    banque.comptes = [];
    const vide = await t.valider('terminer-accord', '--adresse', banque.retour());
    expect([refuse.code, vide.code, vide.erreur]).toEqual([3, 3, expect.stringContaining('panneau d’Enable Banking')]);
    expect(refuse.dit).not.toContain('perime-invente');
    expect(new Set([sansDemande, ...dits, refuse, vide].map((d) => d.erreur)).size).toBe(6);
    expect(t.instance().local['banque']).toBe(garde);
  });

  it('8 · deux comptes ne vont pas au même, une autre devise à aucun ; le lien n’écrit rien dans le fichier ; un compte disparu se dit', async () => {
    banque.comptes = [{ hash: 'h-1', operations: [] }, { hash: 'h-2', operations: [] }, { hash: 'h-usd', currency: 'USD', operations: [] }];
    const t = await terminal();
    await t.renseigner();
    await t.accorder();
    const avant = readFileSync(t.fichier);
    const lier = (cle: string, id: string) => t.jouer('rattacher-compte', '--banque', NOM, '--compte-banque', cle, '--compte', id);
    expect((await lier('h-1', P)).code).toBe(0);
    expect((await lier('h-2', P)).code).toBe(1);
    expect((await lier('h-usd', P)).erreur).toContain('USD');
    expect((await lier('h-1', '')).code).toBe(0);
    expect((await t.jouer('lire-banque', '--vers', 'l.json')).code).toBe(1);
    expect((await lier('h-2', P)).code).toBe(0);
    expect(readFileSync(t.fichier).equals(avant)).toBe(true);
    expect((await t.jouer('lire-banque', '--vers', 'l.json')).json()).toMatchObject({ toRead: [{ key: 'h-2' }], notRead: [{ key: 'h-1', reason: 'notLinked' }, { key: 'h-usd', reason: 'currency' }] });
  });
});

describe('[niveau 4] #1000 · 10 à 13. lire, puis importer', () => {
  it('12, 13 · la lecture va dans un fichier, que l’import prend sans nouvelle requête ; relue, rien n’est à importer', async () => {
    const t = await pret();
    const l = await t.valider('lire-banque', '--vers', 'lecture.json');
    expect(l.code, l.erreur).toBe(0);
    expect(l.json()).toMatchObject({ read: [{ operations: 2, notBooked: 1, unreadable: [expect.stringContaining('2026-02-31')] }], failed: [], text: expect.stringMatching(/en clair.*supprimez-le/) });
    const ecrit = readFileSync(join(t.cwd, 'lecture.json'), 'utf8');
    for (const s of [APP, CODE, 'uid-', 'entry_reference', 'ref-', 'Bearer', ...banque.sessions.keys(), ...CORPS_DE_LA_CLE]) expect(ecrit).not.toContain(s);
    expect((await t.jouer('lire-banque', '--vers', 'lecture.json')).code).toBe(2);
    expect(readFileSync(join(t.cwd, 'lecture.json'), 'utf8')).toBe(ecrit);
    const n = banque.appels.length;
    const p = await t.jouer('importer', '--releve', 'lecture.json');
    expect(p.code, p.erreur).toBe(0);
    expect(p.json()).toMatchObject({ releve: { format: 'bank' }, readable: 2, notBooked: 1, unreadable: [{ line: 4 }], accounts: [{ value: 'h-courant', accountId: P, bankAccount: { currency: 'EUR' } }], toImport: 2 });
    expect(p.json()['changes'].map((c: any) => c.table)).not.toContain('accounts');
    expect(p.json()['changes'].map((c: any) => c.table)).not.toContain('import_profiles');
    expect((await t.jouer('importer', '--releve', 'lecture.json', '--valider', p.json()['proposal'])).code).toBe(0);
    expect(banque.appels.length).toBe(n);
    const apres = readFileSync(t.fichier);
    expect((await t.valider('lire-banque', '--vers', 'encore.json')).code).toBe(0);
    const encore = await t.jouer('importer', '--releve', 'encore.json');
    expect([encore.code, encore.erreur]).toEqual([1, expect.stringContaining('2 déjà connue(s)')]);
    expect(readFileSync(t.fichier).equals(apres)).toBe(true);
  });

  it('9, 10, 11 · ce qui manque se dit, chacun par son message ; rien n’est écrit d’un compte à moitié lu', async () => {
    const t = await pret();
    expect((await t.jouer('lire-banque', '--vers', 'x.json', '--depuis', JOUR_DE_L_EXEMPLE)).code).toBe(1);
    const messages = [];
    for (const panne of [
      BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429), BanqueSimulee.erreur('UNAUTHORIZED_ACCESS', 401), 'coupe' as const, new Response('<html>'),
      BanqueSimulee.erreur('ERREUR_JAMAIS_VUE', 422), new Response(null, { status: 302, headers: { location: 'https://ailleurs.invalid' } }), BanqueSimulee.erreur('EXPIRED_SESSION', 401),
    ]) {
      banque.interception = () => panne;
      const r = await t.valider('lire-banque', '--vers', 'x.json');
      expect([r.code, r.json()['written'], existsSync(join(t.cwd, 'x.json'))]).toEqual([3, null, false]);
      messages.push(r.json()['failed'][0].text);
    }
    expect(new Set(messages).size).toBe(7);
    expect(messages[4]).toContain('ERREUR_JAMAIS_VUE');
    expect(messages[6]).toContain('demander-accord');
    // L'accord que le service a dit fini l'est aussi dans l'état, et ne se relit plus.
    expect((await t.etat())['banks'][0].ended).toBe(true);
    expect((await t.jouer('lire-banque', '--vers', 'x.json')).code).toBe(1);
  });
});

describe('[niveau 4] #1000 · 16 à 18. voir, retirer', () => {
  it('16 · sans banque renseignée, l’état le dit et réussit', async () => {
    const t = await terminal();
    const r = await t.jouer('banque');
    expect([r.code, r.json()['configured'], banque.appels.length]).toEqual([0, false, 0]);
  });

  it('17 · retirer une banque, puis tout : la fin des sessions se demande, rien ne reste ; le service muet, tout s’efface et se dit', async () => {
    const t = await pret();
    await t.accorder('Autre banque');
    const [premiere] = banque.sessions.values();
    expect((await t.valider('retirer-banque', '--banque', NOM)).code).toBe(0);
    expect(premiere!.vivante).toBe(false);
    expect((await t.etat())['banks'].map((b: any) => b.name)).toEqual(['Autre banque']);
    banque.interception = () => 'coupe';
    const r = await t.valider('retirer-banque', '--tout');
    expect([r.code, r.json()['stillOpen'][0].name, r.json()['text']]).toEqual([3, 'Autre banque', expect.stringContaining('reste à retirer')]);
    expect(t.instance().local).not.toHaveProperty('banque');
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
    expect(await remplacer('--par-rien')).toHaveProperty('bankingRemoved');
    expect(t.instance().local).not.toHaveProperty('banque');
    expect(banque.appels.length).toBe(n);
  });
});

describe('[niveau 4] #1000 · 19 à 22. ce qui sort, et ce qui ne paraît pas', () => {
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

  it('21, 22 · un service qui cite les secrets ne les fait pas paraître ; rien n’en est dans le fichier, une copie, un paquet ni une invitation', async () => {
    const t = await pret();
    const session = [...banque.sessions.keys()][0]!;
    banque.interception = (a) => BanqueSimulee.erreur(session, 400, `${a.jeton} ${session}`);
    expect((await t.valider('lire-banque', '--vers', 'a.json')).code).toBe(3);
    banque.interception = (a) => BanqueSimulee.json({ transactions: [op(J(1), '-1.00', [`cite ${session}`, a.jeton])], continuation_key: null });
    expect((await t.valider('lire-banque', '--vers', 'a.json')).code).toBe(0);
    mkdirSync(join(t.cwd, 'sorties'));
    expect((await t.jouer('importer', '--releve', 'a.json')).json()['rows'][0].label).toBe('cite ••• •••');
    await t.jouer('sauvegarder', '--sortie', 'sorties/copie.sqlite');
    await t.jouer('inviter', '--sans-relais', '--sortie', 'sorties/invitation.txt');
    const { readdirSync } = await import('node:fs');
    const produits = [t.fichier, join(t.cwd, 'a.json'), ...readdirSync(join(t.cwd, 'sorties')).map((f) => join(t.cwd, 'sorties', f))];
    expect(produits.length).toBeGreaterThan(2);
    for (const f of produits) for (const s of [session, CODE, APP, CORPS_DE_LA_CLE[3]!]) expect(readFileSync(f).includes(s), f).toBe(false);
    const refus = await t.jouer('banque', '-----BEGIN PRIVATE KEY-----SECRETINVENTE');
    expect([refus.code, refus.dit.includes('SECRETINVENTE')]).toEqual([2, false]);
  });
});
