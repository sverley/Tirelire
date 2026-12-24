// @vitest-environment jsdom
/**
 * Harnais d'audit de #616, au registre (I7 et I10) : ce qui part au copilote et quand, ce qu'une réponse ne peut pas
 * faire, ce qui n'est gardé nulle part ; et « Valider », seul geste qui écrit, et exactement ce qui est montré.
 * L'application montée sans navigateur face à un service inventé, composé en partie des tests du codeur.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createInvitation, exportBundle, removeCopilot, saveCopilot, setDeviceName, setRelayAddress, type RowState } from '@tirelire/core';
import { datasetKey } from '../../../packages/core/src/enveloppe';
import { allerA, app, attendre, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { garde } from './copilote-614';
import { ADRESSE, bouton, CLE, commande, converser, demander, dire, ecrire, type Envoi, envois, finie, ici, leServiceRepond, ouvrir, preparer, toucher } from './copilote-616';

const compte = (nom: string) => commande('ajouter-compte', '--nom', nom);
const cartes = () => tous('[data-proposition]');
const etats = () => cartes().map((c) => c.dataset['proposition']);

function verifierRienNEstParti(partis: readonly unknown[]): void {
  expect(partis, 'un échange est parti sans message envoyé').toEqual([]);
}
function verifierSansTrace(quoi: string, contenu: string): void {
  expect(contenu, `${quoi} porte la conversation`).not.toMatch(/temoin-616/);
}
/** Rien, dans ce qui s'affiche de la conversation, ne peut charger ni ouvrir quoi que ce soit. */
function verifierDuTexte(dans: ParentNode): void {
  expect(tous('img, a, link, script, style, iframe, object, embed, video, audio, svg, form, [src], [href], [srcset], [style*="url"]', dans).map((e) => e.outerHTML), 'une réponse est interprétée').toEqual([]);
}

/** Ce que l'application peut joindre à un message, et rien d'autre. */
const NOTES = [
  /^Date de lecture de l’écran : \d{4}-\d\d-\d\d\.$/,
  /^La proposition de la commande [a-z-]+ \(\d+ lignes?\) (n’a pas encore de réponse de l’utilisateur : rien n’est écrit\.|est validée par l’utilisateur, et écrite dans ses données\.|est refusée par l’utilisateur : rien n’est écrit\.|n’a pas pu s’écrire : .+)$/,
  /^Les données ont changé depuis les dernières lectures : relis avant de citer une valeur ou de proposer\.$/,
];
/** Ce qui décrit l'instance, sa clé, son relais et le réglage du copilote. */
function verifierSansInstance(corps: string): void {
  const instance = [CLE, ADRESSE, app.store.siteId, 'Appareil-essai-616', 'relais-616', datasetKey(app.store)];
  expect(instance.filter((x) => x && corps.includes(x)), 'ce qui décrit l’instance est parti').toEqual([]);
}
/** L'offre de la page ouverte : ses modules se rechargent avec elle. */
const offre = () => import('../src/lib/copilote');
/** Un échange ne porte que la consigne, la liste, les outils, les messages écrits et leurs notes, les réponses et `rendus`, ce que les commandes ont rendu. */
async function verifierEchange({ url, init, corps }: Envoi, ecrits: readonly string[], rendus: readonly unknown[]): Promise<void> {
  const { consigneEtListe, OUTILS } = await offre();
  expect(url).toBe(`${ADRESSE}/chat/completions`);
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer' });
  expect(init.headers).toEqual({ 'content-type': 'application/json', authorization: `Bearer ${CLE}` });
  expect(Object.keys(corps).sort()).toEqual(['messages', 'model', 'tools']);
  expect(corps.tools).toEqual(JSON.parse(JSON.stringify(OUTILS)));
  const [consigne, ...fil] = corps.messages;
  expect(consigne).toEqual({ role: 'system', content: consigneEtListe() });
  for (const m of fil) expect(Object.keys(m).filter((k) => !['role', 'content', 'tool_calls', 'tool_call_id'].includes(k))).toEqual([]);
  const siens = fil.filter((m) => m.role === 'user').map((m) => m.content!.split('\n\n[Note de l’application, que l’utilisateur n’a pas écrite]\n'));
  expect(siens.map(([message]) => message)).toEqual(ecrits);
  for (const note of siens.flatMap(([, notes]) => notes?.split('\n') ?? [])) expect(NOTES.some((n) => n.test(note)), `« ${note} » part avec le message`).toBe(true);
  expect(fil.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content!) as unknown)).toEqual(rendus);
  verifierSansInstance(String(init.body));
}

describe('[niveau 0] I7 · #616 · ce qui part au copilote', () => {
  beforeEach(() => ouvrir());

  it.fails('témoin rouge · un échange parti sans message', () => verifierRienNEstParti([`${ADRESSE}/chat/completions`]));

  it('5. seul un message envoyé fait partir un échange : ni ouvrir, ni revenir, ni un exemple, ni valider, refuser ou recommencer', async () => {
    await converser();
    await toucher('classer');
    await app.conversation.envoyer('   ');
    await toucher('Réglage');
    app.back();
    await rendu();
    for (const geste of ['Valider', 'Refuser']) {
      await demander('Ajoute', dire(null, [compte(`Compte ${geste}`)]), dire('Voici.'));
      envois.length = 0;
      await toucher(geste);
      await attendre(() => !app.conversation.enAttente);
      await allerA('Plan');
      await converser();
      verifierRienNEstParti(envois);
    }
    await toucher('Nouvelle conversation');
    await rouvrirLApplication();
    await converser();
    await pause();
    verifierRienNEstParti(envois);
  });

  it('2, 6. sans accord pour l’adresse, un message n’est pas parti', async () => {
    saveCopilot(app.store, { address: 'https://autre.exemple.fr/v1', key: CLE });
    await app.garderLeCopilote();
    await app.conversation.envoyer('Bonjour');
    verifierRienNEstParti(envois);
    expect(app.conversation.tours).toEqual([]);
  });

  it.fails('témoin rouge · un échange qui porte le nom de l’appareil', () => verifierSansInstance(JSON.stringify({ messages: [{ role: 'user', content: 'Bonjour, de Appareil-essai-616' }] })));

  it('6. un échange ne porte que la consigne, la liste, les messages, la date, ce qui a été lu et répondu, le modèle et la clé', async () => {
    setDeviceName(app.store, 'Appareil-essai-616');
    setRelayAddress(app.store, 'https://relais-616.exemple');
    createInvitation(app.store);
    expect(datasetKey(app.store), 'le jeu a une clé').toBeTruthy();
    await preparer(ADRESSE, 'modele-616');
    await converser();
    const comptes = await (await offre()).appeler({ commande: 'comptes' });
    await demander('Mes comptes ?', dire('Je lis.', [commande('comptes')]), dire(null, [compte('Livret essai')]), dire('Voici.'));
    const rendus = [JSON.parse(JSON.stringify((comptes as { rendu: unknown }).rendu)) as unknown, expect.objectContaining({ changes: [expect.objectContaining({ table: 'accounts' })] })];
    expect(envois).toHaveLength(3);
    await verifierEchange(envois[2]!, ['Mes comptes ?'], rendus);
    await toucher('Valider');
    await attendre(() => !app.conversation.enAttente);
    await rendu();
    await toucher('Continuer');
    await finie();
    await verifierEchange(envois[3]!, ['Mes comptes ?', 'J’ai répondu à votre proposition. Quelle est la suite ?'], rendus);
    expect(ici()).toContain('J’ai répondu à votre proposition. Quelle est la suite ?');
    expect(envois[3]!.corps.messages.at(-1)!.content).toMatch(/ajouter-compte \(1 ligne\) est validée.*\n.*données ont changé/);
  });

  it.fails('témoin rouge · une réponse dont une image se charge', () => {
    const main = document.createElement('main');
    main.innerHTML = '<p><img alt=""></p>';
    verifierDuTexte(main);
  });

  it('11. rien ne charge ni ne s’ouvre depuis une réponse, un appel ou un message du service, et la clé n’y paraît pas', async () => {
    const piege = `<img src="https://ailleurs.exemple/x"><a href="https://ailleurs.exemple">x</a> ![i](https://ailleurs.exemple/y) <style>@import "https://ailleurs.exemple/z"</style> ${CLE}`;
    await converser();
    await demander(piege.replace(CLE, ''), dire(piege, [[piege, { a: piege }], commande('ajouter-compte', '--nom', piege), commande('comptes', piege), ['aide', { sujet: piege }]]), dire(`Un\n${piege}`));
    for (const d of tous<HTMLDetailsElement>('main details')) {
      d.open = true;
      d.dispatchEvent(new Event('toggle'));
    }
    await rendu();
    expect(cartes()).toHaveLength(1);
    expect(tous('.reponse .texte').at(-1)!.textContent).toBe(`Un\n${piege.replace(CLE, '•••')}`);
    await demander('Encore', new Response(JSON.stringify({ error: { message: piege } }), { status: 400 }));
    expect(ici()).toContain('Le service dit : « <img');
    for (const tour of tous('.tour')) verifierDuTexte(tour);
    expect(document.documentElement.outerHTML).not.toContain(CLE);
    expect(envois.filter((e) => !e.url.startsWith(`${ADRESSE}/`))).toEqual([]);
    expect(envois).toHaveLength(3);
  });

  it.fails('témoin rouge · un message gardé dans le fichier', () => verifierSansTrace('le fichier', 'SQLite format 3 phrase-temoin-616'));

  it('20. rien de la conversation n’est gardé, ni dans le navigateur, ni dans le fichier, ni dans un paquet', async () => {
    await converser();
    await demander('phrase-temoin-616', dire('reponse-temoin-616', [compte('compte-temoin-616')]), dire('fin-temoin-616'));
    app.conversation.saisie = 'saisie-temoin-616';
    await rendu();
    await app.ecrireMaintenant();
    verifierSansTrace('le fichier', Buffer.from(await app.exportBytes()).toString('latin1'));
    verifierSansTrace('un paquet', JSON.stringify(exportBundle(app.store)));
    verifierSansTrace('le navigateur', (await garde()) + JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href, document.cookie, app.store.instanceState()]));
    await rouvrirLApplication();
    expect(app.copilotePret).toBe(true);
    expect([app.conversation.tours, app.conversation.saisie]).toEqual([[], '']);
  });

  it('8, 21. arrêter, recommencer, remplacer les données, changer d’adresse, retirer ou perdre la main : plus rien ne part, une réponse tardive ne change rien', async () => {
    const gestes: Array<[string, () => unknown, boolean]> = [
      ['arrêter', () => toucher('Arrêter'), true],
      ['recommencer', () => toucher('Nouvelle conversation'), false],
      ['remplacer', () => app.loadExample(), false],
      ['changer d’adresse', () => preparer('https://autre.exemple.fr/v1'), false],
      ['retirer', () => (removeCopilot(app.store), app.garderLeCopilote()), false],
      ['perdre la main', () => (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain(), true],
    ];
    for (const [nom, geste, gardee] of gestes) {
      if (!app.copilotePret || app.copilote!.address !== ADRESSE) await preparer();
      app.conversation.effacer();
      app.switchTab('plan');
      await rendu();
      await converser();
      envois.length = 0;
      let finir!: (r: Response) => void;
      leServiceRepond(() => new Promise((f) => (finir = f)));
      await ecrire(nom);
      await attendre(() => envois.length === 1);
      await geste();
      await rendu();
      expect(envois[0]!.init.signal!.aborted, nom).toBe(true);
      finir(dire('tard', [commande('comptes')]));
      await pause();
      await rendu();
      expect(envois, nom).toHaveLength(1);
      expect(app.conversation.tours.map((x) => [x.message, x.etat, x.textes.length]), nom).toEqual(gardee ? [[nom, 'arrete', 0]] : []);
    }
  });

  it('8, 21. ouvrir un autre jeu interrompt et efface, même si l’autre a le même copilote ; la conversation y repart, et s’y interrompt encore', async () => {
    const attente = () => new Promise<Response>(() => undefined);
    const premier = app.jeu;
    await converser();
    await demander('Bonjour', dire(null, [commande('comptes')]), dire('Lu.'));
    expect(app.conversation.tours).toHaveLength(1);
    leServiceRepond(attente);
    await ecrire('Et ensuite ?');
    await attendre(() => envois.length === 3, 'le troisième échange');
    const { signal } = envois.at(-1)!.init;
    await app.creerJeu({ nom: 'Second', nomDuSeul: 'Premier' });
    expect([signal!.aborted, app.conversation.enCours, app.conversation.tours.length, app.copilotePret]).toEqual([true, undefined, 0, false]);
    // Le même service, dans le second jeu.
    await preparer();
    await converser();
    leServiceRepond(attente);
    await ecrire('Bonjour encore');
    await attendre(() => envois.length === 4, 'l’échange du second jeu');
    expect(JSON.stringify(envois.at(-1)!.corps.messages)).not.toContain('Et ensuite');
    await app.ouvrirJeu(premier);
    await rendu();
    expect([envois.at(-1)!.init.signal!.aborted, app.jeu, app.conversation.tours.length, app.copilotePret, envois.length]).toEqual([true, premier, 0, true, 4]);
  });

  it('21. ce qui a été dit à un service ne part pas à un autre ; changer de modèle garde la conversation', async () => {
    await converser();
    await demander('phrase-temoin-616');
    await preparer(ADRESSE, 'autre-modele');
    expect(app.conversation.tours).toHaveLength(1);
    await preparer('https://autre.exemple.fr/v1');
    expect(app.conversation.tours).toEqual([]);
    await demander('Bonjour');
    expect(envois.at(-1)!.url).toBe('https://autre.exemple.fr/v1/chat/completions');
    verifierSansTrace('un échange avec l’autre service', String(envois.at(-1)!.init.body));
  });
});

/** Les lignes que le dépôt tient, sans leur horloge. */
const lignes = () => new Map(app.store.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
type Rendue = { changes: Array<{ table: string; id: string; columns: Array<{ column: string; after: unknown }> }> };
const sansNul = (v: RowState['v'] | undefined) => Object.fromEntries(Object.entries(v ?? {}).filter(([, x]) => x !== null).sort());

/** Ce qui est écrit est l'état d'avant, avec chaque colonne proposée, et rien d'autre. */
function verifierEcrit(avant: Map<string, RowState['v']>, apres: Map<string, RowState['v']>, { changes }: Rendue): void {
  const attendues = new Map(avant);
  for (const c of changes) attendues.set(`${c.table}/${c.id}`, { ...attendues.get(`${c.table}/${c.id}`), ...Object.fromEntries(c.columns.map((x) => [x.column, x.after])) } as RowState['v']);
  expect([...apres.keys()].sort(), 'une ligne de plus ou de moins').toEqual([...attendues.keys()].sort());
  for (const [k, v] of attendues) expect(sansNul(apres.get(k)), k).toEqual(sansNul(v));
}

describe('[niveau 0] I10 · #616 · seul le geste de valider écrit, et exactement ce qui est montré', () => {
  beforeEach(async () => {
    await ouvrir();
    await converser();
  });

  it.fails('témoin rouge · une écriture que la proposition ne montrait pas', () => verifierEcrit(new Map(), new Map([['settings/x', { value: '1' }]]), { changes: [] }));

  it('14, 16. valider écrit chaque ligne et chaque colonne montrées, et rien d’autre', async () => {
    const besoin = app.ledger.needs.find((n) => n.amount && !n.deletedAt)!;
    for (const c of [commande('ajouter-tirelire', '--nom', 'Vacances', '--genre', 'budget', '--montant', '12000'), commande('corriger-besoin', '--besoin', besoin.id, '--montant', '4321', '--vaut', 'aussi-le-passe')]) {
      const avant = lignes();
      await demander('?', dire(null, [c]), dire('Voici.'));
      const rendue = JSON.parse(envois.at(-1)!.corps.messages.at(-1)!.content!) as Rendue;
      const carte = cartes().at(-1)!;
      expect(carte.querySelectorAll('li')).toHaveLength(rendue.changes.length);
      expect(carte.querySelectorAll('.colonne')).toHaveLength(rendue.changes.flatMap((x) => x.columns).length);
      expect(lignes()).toEqual(avant);
      bouton('Valider', carte)!.click();
      await attendre(() => !app.conversation.enAttente);
      verifierEcrit(avant, lignes(), rendue);
    }
    expect(t(cartes().at(-1))).toMatch(/après : 43,21 €/);
  });

  it('15, 17. ni « Refuser », ni un texte, ni un appel n’écrit ; refusée, remplacée ou pendant une réponse, elle ne se valide pas', async () => {
    const avant = lignes();
    await demander('?', dire(null, [compte('A'), compte('B')]), dire('« Valider » : c’est validé.', [commande('ajouter-compte', '--nom', 'A', '--valider', 'x'), ['valider', {}], ['Valider', { proposition: 0 }], commande('valider')]), dire('Fait.'));
    expect(etats()).toEqual(['attente']);
    expect(t(cartes()[0])).toContain('Compte « A »');
    const premiere = app.conversation.enAttente!;
    let finir: undefined | ((r: Response) => void);
    leServiceRepond(() => new Promise((f) => (finir = f)), dire('La voici.'));
    void app.conversation.envoyer('Plutôt C');
    await attendre(() => !!finir);
    await rendu();
    expect(bouton('Valider')!.disabled).toBe(true);
    await app.conversation.valider(premiere);
    finir!(dire(null, [compte('C')]));
    await finie();
    await rendu();
    expect(etats()).toEqual(['remplacee', 'attente']);
    await app.conversation.valider(premiere);
    const seconde = app.conversation.enAttente!;
    await toucher('Refuser');
    await app.conversation.valider(seconde);
    await pause();
    await rendu();
    expect(etats()).toEqual(['remplacee', 'refusee']);
    expect(bouton('Valider')).toBeUndefined();
    expect(lignes()).toEqual(avant);
  });

  it('16. les données ont changé depuis : rien ne s’écrit, et l’écran demande une nouvelle proposition', async () => {
    await demander('?', dire(null, [compte('A')]), dire('Voilà.'));
    app.setSetting('periodStartDay', 7);
    const avant = lignes();
    await toucher('Valider');
    await attendre(() => !app.conversation.enAttente);
    await rendu();
    expect(ici()).toMatch(/Proposition non écrite\..*ont changé.*nouvelle proposition/);
    expect(lignes()).toEqual(avant);
  });
});
