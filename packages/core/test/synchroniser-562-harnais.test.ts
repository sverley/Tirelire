/**
 * Harnais d'audit de #562 : niveaux 0 et 1, cité en entier par le registre (I7 et I8, docs/gardes.md).
 * L'autre moitié d'I8, contre les deux vrais relais : `apps/hebergement/synchroniser-562-harnais.test.mjs`. Hors registre :
 * `synchroniser-562-gestes-harnais.test.ts`. Tests du codeur retenus et complétés. Un relais sur la machine, des données inventées (D84).
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { cheminInstance, COMMANDES, type Commande } from '../bin/commandes.js';
import { inviteToGroup, instanceIdentity, relayRoom, relayWarning, removeMembers } from '../src/index.js';
import { contenu, ecrire, JOUR, lignes, memes, paire, relais, relais2, relaisNeufs, retenir, sync } from './synchroniser-562-essai.js';

relaisNeufs();

/** Proposer, à l'adresse retenue ou à une autre, n'écrit rien et ne fait partir aucune requête, même vers la machine. */
async function sansRequete(t: Awaited<ReturnType<typeof paire>>['t']) {
  const avant = contenu(t.cwd);
  const p = await t.jouer('synchroniser', 'budget.sqlite');
  const autre = await t.jouer('synchroniser', 'budget.sqlite', '--relais', relais2.adresse);
  expect([contenu(t.cwd), relais.requetes, relais2.requetes]).toEqual([avant, [], []]);
  return [p.json(), autre.json()] as const;
}

describe('[niveau 0] I7 · #562 · 2, 3 et 14. rien ne part sans validation, ni ailleurs, ni en clair', () => {
  it('2 · la proposition ne fait partir aucune requête, n’écrit rien, et dit l’adresse, l’avertissement, ce qui est à déposer et ce qui ne se montre pas', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const [p, autre] = await sansRequete(t);
    expect(p).toMatchObject({
      written: false, relay: relais.adresse, relayKept: relais.adresse, relayChanges: false, warning: relayWarning(relais.adresse), toDeposit: { rows: 1, request: false, keyNotices: [], text: expect.stringMatching(/1 ligne\..*réponses aux demandes des autres appareils/) },
      toReceive: expect.stringMatching(/s’écrira dans le fichier\. Rien ne peut en être montré d’avance/), missing: false,
    });
    expect(autre).toMatchObject({ relay: relais2.adresse, relayKept: relais.adresse, relayChanges: true, toDeposit: { rows: lignes(app).length + 1 } });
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

  it('3 · une redirection ne se suit pas : rien ne part à une adresse que la proposition n’a pas dite', async () => {
    const { t } = await paire();
    await t.regler(500);
    relais.avant = (r) => ({ code: 307, entetes: { location: relais2.adresse + r.chemin } });
    const avant = contenu(t.cwd);
    expect(await t.valider('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, sortie: '', erreur: expect.stringMatching(/Relais : 307/) });
    expect([contenu(t.cwd), relais2.requetes]).toEqual([avant, []]);
  });

  it('14 · la clé, le salon ni une invitation ne passent par aucun argument, et aucune erreur ne les redit', async () => {
    const { app, t } = await paire();
    const avant = contenu(t.cwd);
    const invitation = inviteToGroup(app, { kind: 'appareil', appAddress: 'https://tirelire.exemple.invalid/' });
    for (const adresse of [invitation, `${relais.adresse}/${invitation}`, `${relais.adresse}/r/${relayRoom(app)}`, `${relais.adresse}/r/${relayRoom(app)}?site=x`])
      expect(await t.jouer('synchroniser', 'budget.sqlite', '--relais', adresse)).toMatchObject({ code: 2, sortie: '' });
    // Le réseau peut mettre l'adresse entière dans son erreur : une adresse qui porte un mot de passe la fait dire.
    expect(await t.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse.replace('//', '//moi:motdepasse@'))).toMatchObject({ code: 1, erreur: expect.stringMatching(/injoignable.*\/r\/…/) });
    expect([contenu(t.cwd), relais.requetes]).toEqual([avant, []]);
  });

  // Une commande qui interroge le relais dès la proposition, pour montrer ce qui arrivera : la requête est partie sans validation.
  it.fails('témoin rouge · une synchronisation qui interroge le relais avant d’être validée', async () => {
    const vraie = COMMANDES.find((c) => c.nom === 'synchroniser')!;
    const casse: Commande = {
      ...vraie,
      async lancer(args, io) {
        if (relais && !args.includes('--valider')) await fetch(`${relais.adresse}/r/essai?site=x&after=0`);
        return vraie.lancer(args, io);
      },
    };
    const { t } = await paire(COMMANDES.map((c) => (c === vraie ? casse : c)));
    await sansRequete(t);
  });
});

describe('[niveau 0] I8 · #562 · 6 à 8 et 13. rien ne se perd, rien ne s’écrase', () => {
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

  it('6 · une ligne datée à l’ouverture, partie sans réponse du relais, s’écrit avec l’horloge de son dépôt : la correction faite ailleurs l’emporte', async () => {
    const { app, t } = await paire();
    const s = await t.ouvrir();
    ecrire(s, 'fabriquee', 'ancien');
    s.query(`UPDATE categories SET hlc = '' WHERE id = 'fabriquee'`);
    writeFileSync(t.fichier, s.export());
    s.close();
    relais.avant = (r) => {
      if (!r.corps) return undefined;
      const salon = relais.salons.get(r.chemin)!;
      salon.depots.push({ id: ++salon.latest, ...r.corps });
      return { code: 502 };
    };
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/commencé sans aboutir.*502/) });
    expect(r.json()).toMatchObject({ written: true, completed: false, pushed: 0 });
    delete relais.avant;
    await sync(app);
    await memes(t, app);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + JOUR });
    ecrire(app, 'fabriquee', 'corrige');
    await sync(app);
    vi.setSystemTime(Date.now() + JOUR);
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, conflicts: [] });
    await sync(app);
    await memes(t, app);
    expect(lignes(app).find((l) => l.id === 'fabriquee')?.v['name']).toBe('corrige');
  });

  it('6 · un fichier remplacé est une instance neuve : elle relit et redépose tout', async () => {
    const { app, t } = await paire();
    const export_ = app.export();
    ecrire(app, 'deux');
    await sync(app);
    // Déjà lue avant le remplacement : l'instance d'avant ne la redemanderait pas.
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ applied: 1 });
    writeFileSync(`${t.fichier}.neuf`, export_);
    renameSync(`${t.fichier}.neuf`, t.fichier);
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.code, r.erreur).toBe(0);
    await sync(app);
    await memes(t, app);
  });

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

  it('7 · radiée : ce qui précède l’annonce s’écrit, rien n’est déposé, le message de l’écran est rendu ; ensuite, refusée sans requête', async () => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    removeMembers(app, [instanceIdentity(await t.ouvrir()).id]);
    retenir(app);
    // Un relais d'avant, qui n'efface pas à la demande : l'ancien salon garde ce qui précède l'annonce (#913).
    relais.avant = (r) => (r.methode === 'DELETE' ? { code: 405 } : undefined);
    await sync(app);
    await t.regler(500);
    relais.requetes = [];
    const r = await t.valider('synchroniser', 'budget.sqlite', '--relais', `${relais.adresse}/`);
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/a été radié du groupe/) });
    expect(r.erreur).not.toMatch(/Relancez/);
    expect(r.json()).toMatchObject({ written: true, completed: false, applied: 1, pushed: 0 });
    expect(relais.requetes.filter((q) => q.corps)).toEqual([]);
    expect(t.instance().local['relay_address']).toBe(relais.adresse);
    relais.requetes = [];
    expect(await t.jouer('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, erreur: expect.stringMatching(/a été radié du groupe/) });
    expect(relais.requetes).toEqual([]);
    // Réinvitée, elle rapporte ce qu'elle n'avait pas envoyé.
    await t.entrer(app);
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

  it('13 · changer-cle n’envoie rien ; synchroniser prévient l’ancien salon, même à un relais précédent, puis dépose tout ; muet, l’annonce reste à faire', async () => {
    const { app, t } = await paire();
    const p = await t.jouer('changer-cle', 'budget.sqlite');
    expect(p.json()['next']).toMatch(/la prochaine synchronisation prévient les autres/);
    await t.jouer('changer-cle', 'budget.sqlite', '--valider', p.json()['proposal']);
    expect(relais.requetes).toEqual([]);
    const propose = (await t.jouer('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).json();
    expect(propose['toDeposit']).toMatchObject({ rows: lignes(app).length, text: expect.stringContaining(`À ${relais.adresse} : L’annonce`) });
    expect(propose['cuts']).toMatchObject([{ relay: relais.adresse }]);
    // L'ancien relais refuse : l'échange aboutit, et l'annonce reste à faire.
    relais.avant = () => ({ code: 503 });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).json()).toMatchObject({ completed: true, pushed: lignes(app).length, cuts: [{ relay: relais.adresse }] });
    delete relais.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, cuts: [] });
    await sync(app); // elle suit l’annonce, sans invitation
    retenir(app);
    await sync(app, relais2);
    await memes(t, app);
  });

  it('13 · l’annonce part en dernier ; partie, le relais lâche : elle ne repart pas', async () => {
    const { app, t } = await paire();
    const ancien = `/r/${relayRoom(app)}`;
    await t.valider('changer-cle', 'budget.sqlite');
    // Tant que les données ne sont pas au nouveau salon, l'ancien reste comme il était.
    relais.avant = (r) => (r.chemin.startsWith(ancien) ? undefined : { code: 500 });
    expect((await t.valider('synchroniser', 'budget.sqlite')).code).toBe(1);
    expect(relais.requetes.filter((r) => r.methode !== 'GET' && r.chemin.startsWith(ancien))).toEqual([]);
    // L'annonce arrive, et sa réponse se perd.
    const annonces = () => relais.requetes.filter((r) => r.methode === 'DELETE' && r.corps);
    relais.avant = (r) => {
      if (r.methode !== 'DELETE') return undefined;
      const salon = relais.salons.get(ancien)!;
      Object.assign(salon, { ferme: true, depots: [{ id: ++salon.latest, ...r.corps }] });
      return { code: 502 };
    };
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, cuts: [{ relay: relais.adresse }] });
    expect(annonces()).toHaveLength(1);
    delete relais.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, cuts: [] });
    expect(annonces()).toHaveLength(1);
    await sync(app);
    await memes(t, app);
  });
});
