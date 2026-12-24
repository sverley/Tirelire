/** Tests du codeur, #562 : la ligne de commande se synchronise par le relais. Un relais sur la machine, des données inventées (D84). */
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMANDES, aide, cheminInstance, executer } from '../bin/commandes.js';
import {
  announceKeyChange, changeDatasetKey, createInvitation, joinThroughRelay, joinWithInvitation, LedgerStore, openMessage, readInvitation, relayRoom, relaySync, relayWarning, setDeviceName, setRelayAddress,
  UNANSWERED_REQUEST_TEXT, type RelayResult,
} from '../src/index.js';
import { datasetKey as datasetKeyDe } from '../src/enveloppe.js';
import { RelaisDEssai } from './relais-d-essai.js';

const sqlJs = await initSqlJs();
const JOUR = 24 * 60 * 60 * 1000;
const RETENTION = 90;

let relais: RelaisDEssai;
let relais2: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
  relais2 = await new RelaisDEssai().demarrer();
});
afterEach(async () => {
  vi.useRealTimers();
  await relais.arreter();
  await relais2.arreter();
});

const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const contenu = (dossier: string) => Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, readFileSync(join(dossier, f)).toString('base64')]));

/** Tout ce qui se rend, d'un test à l'autre : rien n'y porte un secret (point 14). */
const secrets = new Set<string>();
const retenir = (s: LedgerStore) => {
  secrets.add(datasetKeyDe(s)!);
  secrets.add(relayRoom(s));
};

/** Une ligne de commande dans un dossier à elle. */
function terminal() {
  const cwd = mkdtempSync(join(tmpdir(), 'synchroniser-562-'));
  const fichier = join(cwd, 'budget.sqlite');
  const jouer = async (...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    for (const s of [...secrets, 'rejoindre=']) expect(sortie + erreur, args[0]).not.toContain(s);
    return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  /** Propose, puis valide. */
  const valider = async (...args: string[]) => {
    const p = await jouer(...args);
    expect(p.code, p.erreur).toBe(0);
    return jouer(...args, '--valider', p.json()['proposal'] as string);
  };
  const ouvrir = async () => {
    const brut = existsSync(cheminInstance(fichier)) ? (JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')) as { instance: any }).instance : undefined;
    return LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)), ...(brut ? { instance: brut } : {}) });
  };
  const rejoindre = async (invitation: string, ...plus: string[]) => {
    writeFileSync(join(cwd, 'i.txt'), invitation);
    return valider('rejoindre', 'budget.sqlite', '--invitation', 'i.txt', ...plus);
  };
  /** Écrit une ligne par la ligne de commande : un réglage. */
  const regler = async (coussin: number) => expect((await valider('regler', 'budget.sqlite', '--coussin', String(coussin))).code).toBe(0);
  return { cwd, fichier, jouer, valider, ouvrir, rejoindre, regler, instance: () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { siteId: string; local: Record<string, string> } };
}

/** Une instance de l'application, qui a un relais et y a tout déposé. */
async function application(siteId = 'aaaaaaaaaaaa', adresse = relais.adresse) {
  const app = await LedgerStore.create({ sqlJs, siteId });
  setDeviceName(app, 'Téléphone');
  ecrire(app, 'un');
  createInvitation(app);
  setRelayAddress(app, adresse);
  retenir(app);
  await relaySync(app, { url: adresse }, 'Téléphone');
  return app;
}
const sync = (s: LedgerStore, r = relais): Promise<RelayResult> => relaySync(s, { url: r.adresse }, 'Téléphone');

/** Une application et une ligne de commande reliées par le relais, au calme. */
async function paire() {
  const app = await application();
  const t = terminal();
  expect((await t.rejoindre(createInvitation(app))).code).toBe(0);
  const r = await t.valider('synchroniser', 'budget.sqlite');
  expect(r.code, r.erreur).toBe(0);
  await sync(app);
  await t.valider('synchroniser', 'budget.sqlite');
  await sync(app);
  const s = await t.ouvrir();
  expect(lignes(s)).toEqual(lignes(app));
  s.close();
  relais.requetes = [];
  return { app, t };
}
const memes = async (t: ReturnType<typeof terminal>, app: LedgerStore) => {
  const s = await t.ouvrir();
  expect(lignes(s)).toEqual(lignes(app));
  s.close();
};

describe('[niveau 4] #562 · 2 à 4. proposer, puis échanger', () => {
  it('2 · la proposition ne fait partir aucune requête, n’écrit rien, et dit l’adresse, l’avertissement, ce qui est à déposer et ce qui ne se montre pas', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const avant = contenu(t.cwd);
    const p = await t.jouer('synchroniser', 'budget.sqlite');
    expect(p.json()).toMatchObject({
      written: false, relay: relais.adresse, relayKept: relais.adresse, relayChanges: false, warning: relayWarning(relais.adresse), toDeposit: { rows: 1, request: false, keyNotices: [], text: expect.stringMatching(/1 ligne\..*réponses aux demandes des autres appareils/) },
      toReceive: expect.stringMatching(/s’écrira dans le fichier\. Rien ne peut en être montré d’avance/), missing: false,
    });
    const autre = await t.jouer('synchroniser', 'budget.sqlite', '--relais', relais2.adresse);
    expect(autre.json()).toMatchObject({ relay: relais2.adresse, relayKept: relais.adresse, relayChanges: true, toDeposit: { rows: lignes(app).length + 1 } });
    expect(contenu(t.cwd)).toEqual(avant);
    expect([relais.requetes, relais2.requetes]).toEqual([[], []]);
  });

  it('2 · la proposition dit une demande, et une donnée qui manque depuis plus de 90 jours', async () => {
    const app = await application();
    relais.salons.clear();
    const t = terminal();
    await t.rejoindre(createInvitation(app));
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()).toMatchObject({ toDeposit: { rows: 0, request: true, text: expect.stringMatching(/une demande aux autres/) }, missing: false });
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.json()).toMatchObject({ completed: true, missing: true, missingText: expect.stringMatching(/Il manque encore des données/) });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + (RETENTION + 1) * JOUR });
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()).toMatchObject({ missing: true, missingText: UNANSWERED_REQUEST_TEXT });
  });

  it('3 · rien ne part ailleurs, et seulement `site` et l’enveloppe ; tout changement depuis la proposition la refuse sans requête', async () => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    await t.regler(500);
    relais.requetes = [];
    const p = (await t.jouer('synchroniser', 'budget.sqlite')).json()['proposal'] as string;
    const refus = async (...args: string[]) => {
      const avant = contenu(t.cwd);
      expect(await t.jouer('synchroniser', 'budget.sqlite', ...args, '--valider', p)).toMatchObject({ code: 1, erreur: expect.stringMatching(/ne correspond plus/) });
      expect([contenu(t.cwd), relais.requetes, relais2.requetes]).toEqual([avant, [], []]);
    };
    await refus('--relais', relais2.adresse);
    const instance = readFileSync(cheminInstance(t.fichier));
    await t.jouer('appareil', 'budget.sqlite', '--nom', 'Session');
    await refus();
    writeFileSync(cheminInstance(t.fichier), instance);
    const octets = readFileSync(t.fichier);
    await t.regler(600);
    await refus();
    writeFileSync(t.fichier, octets);
    writeFileSync(cheminInstance(t.fichier), instance);
    const r = await t.jouer('synchroniser', 'budget.sqlite', '--valider', p);
    expect(r.code, r.erreur).toBe(0);
    expect(relais2.requetes).toEqual([]);
    const { siteId } = t.instance();
    for (const q of relais.requetes) {
      expect(q.chemin).toContain(`/r/${relayRoom(app)}`);
      expect(JSON.stringify(q)).not.toContain(siteId);
      if (q.corps) expect([Object.keys(q.corps).sort(), Object.keys(q.corps.envelope).sort()]).toEqual([['envelope', 'site'], ['blob', 'format', 'iv', 'kid', 'v']]);
    }
    await sync(app);
    await memes(t, app);
  });

  it('3 · une redirection ne se suit pas ; une adresse qui porte un mot de passe ne fait pas dire le salon', async () => {
    const { t } = await paire();
    await t.regler(500);
    relais.avant = (r) => ({ code: 307, entetes: { location: relais2.adresse + r.chemin } });
    const avant = contenu(t.cwd);
    expect(await t.valider('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, sortie: '', erreur: expect.stringMatching(/Relais : 307/) });
    const r = await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse.replace('//', '//moi:motdepasse@'));
    expect(r).toMatchObject({ code: 1, erreur: expect.stringMatching(/injoignable/) });
    expect([contenu(t.cwd), relais2.requetes]).toEqual([avant, []]);
  });

  it('4 · validée deux jours plus tard, l’heure est celle de l’échange : personne n’est signalé, dans aucun sens', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const p = (await t.jouer('synchroniser', 'budget.sqlite')).json()['proposal'] as string;
    const apres = Date.now() + 2 * JOUR;
    vi.useFakeTimers({ toFake: ['Date'], now: apres });
    ecrire(app, 'plus-tard');
    await sync(app);
    relais.requetes = [];
    const r = await t.jouer('synchroniser', 'budget.sqlite', '--valider', p);
    expect(r.json()).toMatchObject({ completed: true, clocksAhead: [], applied: 1 });
    for (const q of relais.requetes.filter((x) => x.corps)) expect(((await openMessage(app, q.corps!.envelope)) as { sentAt: string }).sentAt.slice(0, 10)).toBe(new Date(apres).toISOString().slice(0, 10));
    expect((await sync(app)).heard.filter((h) => h.clockAhead)).toEqual([]);
    expect((await t.jouer('reglages', 'budget.sqlite')).json()['lastSync']).toEqual({ date: new Date(apres).toLocaleDateString('sv'), means: 'relais' });
  });
});

describe('[niveau 4] #562 · 5 et 6. ce qui se rend et ce qui se garde', () => {
  it('5 · les lignes, les conflits comme recevoir-paquet, l’heure en avance, les dépôts passés et trop récents, les appareils qui demandent', async () => {
    const { app, t } = await paire();
    app.setSetting('principalCushion', 111);
    await t.regler(222);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * JOUR + 60_000 });
    await sync(app);
    vi.useRealTimers();
    const tablette = await LedgerStore.create({ sqlJs, siteId: 'cccccccccccc' });
    joinThroughRelay(tablette, readInvitation(createInvitation(app, { name: 'x' })) as { relay: string } & ReturnType<typeof readInvitation>);
    await relaySync(tablette, { url: relais.adresse }, 'Tablette');
    const [salon] = [...relais.salons.values()];
    salon!.depots.push({ id: ++salon!.latest, site: 'z', envelope: { ...(salon!.depots[0]!.envelope as object), blob: 'abime' } });
    salon!.depots.push({ id: ++salon!.latest, site: 'z', envelope: { ...(salon!.depots[0]!.envelope as object), v: 99, blob: 'futur' } });
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.code, r.erreur).toBe(0);
    const j = r.json();
    expect(j).toMatchObject({
      written: true, completed: true, bundles: expect.any(Number), clocksAhead: [{ site: app.siteId, name: 'Téléphone', days: 3 }], asking: [{ site: 'cccccccccccc', name: 'Tablette' }], missing: true, keyNoticesLeft: [],
      toKnow: [expect.stringMatching(/illisible/), expect.stringMatching(/version plus récente/)],
    });
    expect(j['conflicts']).toEqual([expect.objectContaining({ table: 'settings', id: 'principalCushion', kept: expect.anything(), discarded: expect.anything(), differences: expect.objectContaining({ columns: expect.any(Array) }) })]);
  });

  it('6 · rien reçu : le fichier reste le même, octet pour octet ; l’adresse donnée ne se retient que si l’échange aboutit', async () => {
    const { t } = await paire();
    await t.regler(500);
    const octets = readFileSync(t.fichier);
    relais2.avant = () => ({ code: 503 });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).code).toBe(1);
    expect(t.instance().local['relay_address']).toBe(relais.adresse);
    delete relais2.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', `${relais2.adresse}/`)).code).toBe(0);
    expect(t.instance().local['relay_address']).toBe(`${relais2.adresse}/`);
    expect(readFileSync(t.fichier).equals(octets)).toBe(true);
  });

  it('6 · un fichier fabriqué, sans horloge : ses lignes s’écrivent avec l’horloge sous laquelle elles sont parties', async () => {
    const { app, t } = await paire();
    const s = await t.ouvrir();
    ecrire(s, 'fabriquee');
    s.query(`UPDATE categories SET hlc = '' WHERE id = 'fabriquee'`);
    writeFileSync(t.fichier, s.export());
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.code, r.erreur).toBe(0);
    await sync(app);
    await memes(t, app);
    expect(lignes(app).find((l) => l.id === 'fabriquee')?.hlc).toMatch(new RegExp(`:${t.instance().siteId}$`));
  });
});

describe('[niveau 4] #562 · 7 et 8. commencé sans aboutir', () => {
  it('7 · le relais lâche après une lecture : ce qui est reçu s’écrit et se rend, rien n’est daté ; relancer reprend, sans perte ni doublon', async () => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    await t.regler(500);
    const avant = (await t.jouer('reglages', 'budget.sqlite')).json()['lastSync'];
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + JOUR });
    relais.avant = (r) => (r.corps ? { code: 500 } : undefined);
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/commencé sans aboutir.*Relais : 500.*Relancez/) });
    expect(r.erreur).not.toMatch(/Rien n’a été écrit/);
    expect(r.json()).toMatchObject({ written: true, completed: false, applied: 1, pushed: 0, problem: expect.stringMatching(/500/) });
    expect((await t.jouer('reglages', 'budget.sqlite')).json()['lastSync']).toEqual(avant);
    const s = await t.ouvrir();
    expect(lignes(s).map((l) => l.id)).toContain('deux');
    delete relais.avant;
    const suite = await t.valider('synchroniser', 'budget.sqlite');
    expect(suite.json()).toMatchObject({ completed: true, applied: 0 });
    await sync(app);
    await memes(t, app);
  });

  it('7 · rien reçu ni déposé : code 1, rien n’est écrit, et la même proposition se valide encore', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const avant = contenu(t.cwd);
    const p = (await t.jouer('synchroniser', 'budget.sqlite')).json()['proposal'] as string;
    relais.avant = (r) => (r.corps ? { code: 500 } : undefined);
    expect(await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).toMatchObject({ code: 1, sortie: '' });
    relais.avant = () => ({ code: 200, texte: '<html>' });
    expect(await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).toMatchObject({ code: 1, erreur: expect.stringMatching(/ne répond pas comme un relais/) });
    expect(contenu(t.cwd)).toEqual(avant);
    delete relais.avant;
    expect((await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).code).toBe(0);
    await sync(app);
    await memes(t, app);
  });

  it('7 · la clé remplacée : ce qui précède l’annonce s’écrit, rien n’est déposé, le message de l’écran est rendu ; ensuite, refusée sans requête', async () => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    changeDatasetKey(app);
    retenir(app);
    expect(await announceKeyChange(app)).toBe(true);
    await t.regler(500);
    relais.requetes = [];
    const r = await t.valider('synchroniser', 'budget.sqlite', '--relais', `${relais.adresse}/`);
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/La clé de ce jeu a été remplacée\. Demandez une nouvelle invitation/) });
    expect(r.erreur).not.toMatch(/Relancez/);
    expect(r.json()).toMatchObject({ written: true, completed: false, applied: 1, pushed: 0 });
    expect(relais.requetes.filter((q) => q.corps)).toEqual([]);
    expect(t.instance().local['relay_address']).toBe(relais.adresse);
    relais.requetes = [];
    expect(await t.jouer('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, erreur: expect.stringMatching(/a été remplacée/) });
    expect(relais.requetes).toEqual([]);
    // Réinvitée, elle rapporte ce qu'elle n'avait pas envoyé.
    await t.rejoindre(createInvitation(app));
    expect((await t.valider('synchroniser', 'budget.sqlite')).code).toBe(0);
    await sync(app);
    await memes(t, app);
  });

  it.each(['fichier', 'instance'])('8 · %s changé pendant l’échange : rien n’est écrit par-dessus, et relancer reprend', async (quoi) => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    let pendant: Record<string, string> | undefined;
    relais.avant = async () => {
      if (pendant) return;
      if (quoi === 'fichier') {
        await t.regler(700);
      } else await t.jouer('appareil', 'budget.sqlite', '--nom', 'Autre');
      pendant = contenu(t.cwd);
    };
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/a changé pendant l’échange.*Relancez/) });
    expect(r.json()).toMatchObject({ written: false, completed: false });
    expect(contenu(t.cwd)).toEqual(pendant);
    expect((await t.valider('synchroniser', 'budget.sqlite')).code).toBe(0);
    await sync(app);
    await memes(t, app);
  });
});

describe('[niveau 4] #562 · 9 à 14. les refus, et les autres commandes', () => {
  it('9, 10 · chaque refus se dit dès la proposition, sans requête ni écriture', async () => {
    const t = terminal();
    const s = await LedgerStore.create({ sqlJs });
    ecrire(s, 'un');
    writeFileSync(t.fichier, s.export());
    const refus = async (code: number, dit: RegExp, ...args: string[]) => {
      const avant = contenu(t.cwd);
      expect(await t.jouer('synchroniser', 'budget.sqlite', ...args), String(dit)).toMatchObject({ code, sortie: '', erreur: expect.stringMatching(dit) });
      expect([contenu(t.cwd), relais.requetes]).toEqual([avant, []]);
    };
    await refus(1, /pas de clé.*inviter, ou rejoindre/, '--relais', relais.adresse);
    await t.jouer('inviter', 'budget.sqlite');
    await refus(1, /Aucun relais n’est retenu.*--relais/);
    await refus(2, /commence par http:\/\//, '--relais', 'http://relais.exemple.invalid');
    await refus(2, /n’est pas celle d’un site/, '--relais', 'relais');
    await refus(2, /pas celle d’un salon/, '--relais', `${relais.adresse}/r/${'A'.repeat(43)}`);
    expect((await t.jouer('synchroniser')).code).toBe(2);
    expect((await t.jouer('synchroniser', 'absent.sqlite')).code).toBe(2);
    s.query(`DELETE FROM meta WHERE key = 'dataset_id'`);
    writeFileSync(t.fichier, s.export());
    await refus(1, /ne porte pas l’identité/, '--relais', relais.adresse);
  });

  it('11 · arreter-relais oublie l’adresse et retient le choix, sans requête et sans toucher au fichier', async () => {
    const { t } = await paire();
    const octets = readFileSync(t.fichier);
    const r = await t.jouer('arreter-relais', 'budget.sqlite');
    expect(r.json()).toMatchObject({ relay: relais.adresse, text: expect.stringMatching(/s’effacera de lui-même, 90 jours après/) });
    expect([t.instance().local['relay_address'], t.instance().local['relay_declined'], readFileSync(t.fichier).equals(octets), relais.requetes]).toEqual([undefined, 'oui', true, []]);
    expect(await t.jouer('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, erreur: expect.stringMatching(/sans relais/) });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse)).code).toBe(0);
    expect(t.instance().local['relay_declined']).toBeUndefined();
  });

  it('12 · rejoindre n’envoie rien ; la première synchronisation dépose une demande, une fois, même déjà reliée ; rien ne manque', async () => {
    const { app, t } = await paire();
    const j = await t.rejoindre(createInvitation(app));
    expect(j.json()).toMatchObject({ held: true, next: expect.stringMatching(/synchroniser.*paquet/) });
    expect(relais.requetes).toEqual([]);
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, missing: false });
    expect((await sync(app)).asking).toHaveLength(1);
    await t.valider('synchroniser', 'budget.sqlite');
    expect((await sync(app)).asking).toEqual([]);
  });

  it('12 · --sans-relais ne retient aucun relais ; une adresse écartée se remplace, et l’appareil se voit arriver', async () => {
    const app = await application();
    const t = terminal();
    expect((await t.rejoindre(createInvitation(app), '--sans-relais')).json()).toMatchObject({ next: expect.stringMatching(/paquet/), text: expect.not.stringMatching(/relais/) });
    expect(t.instance().local).toMatchObject({ relay_declined: 'oui' });
    expect(t.instance().local).not.toHaveProperty('relay_address');
    app.setLocal('relay_address', 'http://relais.exemple.invalid');
    const u = terminal();
    const contenuEcarte = JSON.parse(Buffer.from(createInvitation(app).split('=')[1]!, 'base64url').toString()) as object;
    const invitation = `#rejoindre=${Buffer.from(JSON.stringify({ ...contenuEcarte, relay: 'http://relais.exemple.invalid' })).toString('base64url')}`;
    expect((await u.rejoindre(invitation)).json()).toMatchObject({ relayRefused: expect.any(String), next: expect.stringMatching(/--relais/) });
    expect((await u.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse)).json()).toMatchObject({ completed: true, missing: false });
    expect((await sync(app)).asking).toHaveLength(1);
  });

  it('13 · changer-cle n’envoie rien ; synchroniser prévient l’ancien salon, même à un relais précédent, puis dépose tout ; muet, l’annonce reste à faire', async () => {
    const { app, t } = await paire();
    const p = await t.jouer('changer-cle', 'budget.sqlite');
    expect(p.json()['notice']).toMatch(/synchroniser, à lancer ensuite, qui prévient/);
    await t.jouer('changer-cle', 'budget.sqlite', '--valider', p.json()['proposal']);
    expect(relais.requetes).toEqual([]);
    const propose = (await t.jouer('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).json();
    expect(propose['toDeposit']).toMatchObject({ rows: lignes(app).length, keyNotices: [relais.adresse], text: expect.stringContaining(relais.adresse) });
    // L'ancien relais refuse : l'échange aboutit, et l'annonce reste à faire.
    relais.avant = () => ({ code: 503 });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).json()).toMatchObject({ completed: true, pushed: lignes(app).length, keyNoticesLeft: [relais.adresse] });
    delete relais.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, keyNoticesLeft: [] });
    expect((await sync(app)).keyReplaced).toBe(true);
    await t.jouer('inviter', 'budget.sqlite');
    joinWithInvitation(app, readInvitation(readFileSync(`${t.fichier}.invitation.txt`, 'utf8')));
    retenir(app);
    await sync(app, relais2);
    await memes(t, app);
  });

  it('13 · l’annonce partie, le relais lâche : elle est retenue, et ne repart pas', async () => {
    const { t } = await paire();
    await t.valider('changer-cle', 'budget.sqlite');
    relais.avant = (r) => (r.corps ? undefined : { code: 500 });
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3 });
    expect(r.json()).toMatchObject({ keyNoticesLeft: [], pushed: 0, written: true });
  });

  it('15 · l’aide dit que synchroniser est la seule commande qui sort', () => {
    expect(COMMANDES.filter((c) => c.sort).map((c) => c.nom)).toEqual(['synchroniser']);
    expect(aide()).toMatch(/Une seule commande sort de la machine, synchroniser/);
    expect(aide()).toMatch(/sa proposition ne montre pas les lignes à recevoir/);
  });

  it('6 · un fichier remplacé est une instance neuve : elle relit et redépose tout', async () => {
    const { app, t } = await paire();
    const export_ = app.export();
    ecrire(app, 'deux');
    await sync(app);
    writeFileSync(`${t.fichier}.neuf`, export_);
    renameSync(`${t.fichier}.neuf`, t.fichier);
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.code, r.erreur).toBe(0);
    await sync(app);
    await memes(t, app);
  });
});
