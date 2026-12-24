// @vitest-environment jsdom
/** Essais du codeur de #616 : parler au copilote. Les numéros sont ceux du « Fait quand ». */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { removeCopilot, saveCopilot } from '@tirelire/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { allerA, app, attendre, ecran, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { ADRESSE, bouton, CLE, commande, converser, demander, dernier, dire, ecrire, envois, finie, ici, leServiceRepond, ouvrir, preparer, toucher } from './copilote-616';

beforeEach(() => ouvrir());
const flotte = () => bouton('Copilote', document.querySelector('.bas')!);
const contenus = () => JSON.stringify(dernier().corps.messages.slice(1));

describe('[niveau 4] #616 · où elle s’ouvre', () => {
  it('1, 3. le bouton est sur chaque écran, ouvre en un geste, et le retour ramène d’où l’on vient ; le réglage s’y rejoint dans les deux sens', async () => {
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus']) {
      await allerA(onglet);
      const vue = app.view;
      await converser();
      expect(app.view, onglet).toBe('conversation');
      tous<HTMLButtonElement>('.back')[0]!.click();
      await rendu();
      expect(app.view).toBe(vue);
    }
    await allerA('Bilan');
    await converser();
    await toucher('Réglage du copilote');
    expect(app.view).toBe('copilot');
    expect(ici()).not.toMatch(/viendra ensuite/);
    await toucher('Ouvrir la conversation');
    expect(app.view).toBe('conversation');
    app.back();
    expect(app.view).toBe('review');
  });

  it('2. sans copilote prêt, rien n’y mène, renseigné mais pas accepté compris ; retiré, aucun retour n’y ramène', async () => {
    await converser();
    await toucher('Réglage');
    app.history = ['plan', 'conversation'];
    removeCopilot(app.store);
    await app.garderLeCopilote();
    await rendu();
    expect(app.history).toEqual(['plan']);
    expect(flotte()).toBeUndefined();
    saveCopilot(app.store, { address: ADRESSE });
    await app.garderLeCopilote();
    await rendu();
    expect(flotte()).toBeUndefined();
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan']) {
      await allerA(onglet);
      expect(ici()).not.toMatch(/copilote/i);
    }
    await ecran('Copilote');
    expect(bouton('conversation')).toBeUndefined();
  });

  it('4, 5. vide, elle dit ce qu’on peut demander et ce qui part ; un exemple remplit le champ, sans rien envoyer', async () => {
    await converser();
    expect(ici()).toContain('service.exemple.fr');
    expect(ici()).toMatch(/Rien ne s'écrit .* sans que vous l'ayez validé/);
    expect(ici()).toMatch(/ne se garde pas/);
    expect(tous('.exemples button').length).toBeGreaterThanOrEqual(3);
    expect(bouton('Envoyer')!.disabled).toBe(true);
    await toucher('classer');
    expect(document.querySelector('textarea')!.value).toMatch(/classer/);
    await app.conversation.envoyer('   ');
    await toucher('Réglage');
    app.back();
    expect(envois).toEqual([]);
  });
});

describe('[niveau 4] #616 · parler', () => {
  it('6. un échange porte la consigne, la liste, les outils, le message et la date ; ni la clé ni l’instance n’y sont', async () => {
    await preparer(ADRESSE, 'modele-616');
    await converser();
    await demander('Bonjour');
    const { url, init, corps } = dernier();
    expect(url).toBe(`${ADRESSE}/chat/completions`);
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'manual' });
    expect(Object.keys(corps).sort()).toEqual(['messages', 'model', 'tools']);
    expect(corps.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(corps.messages[0]!.content).toContain('Le moteur calcule, tu cites');
    expect(corps.messages[0]!.content).toMatch(/^- appliquer-budget \(propose une écriture\)/m);
    expect(corps.messages[1]!.content).toContain(app.asOf);
    expect(String(init.body)).not.toContain(CLE);
    expect(String(init.body)).not.toContain(app.store.siteId);
  });

  it('7. seuls l’aide et les commandes de la portée servent ; toute autre demande revient comme un refus, chacune la sienne', async () => {
    const avant = app.marqueDonnees;
    await converser();
    await demander('?', dire(null, [['ouvrir_page', { url: 'https://ailleurs.exemple' }], ['commande', '{pas du json'], commande('sauvegarder'), ['aide', { sujet: 'plan' }], ['aide', { sujet: 'format-budget-json' }], commande('comptes')]), dire('Voilà.'));
    const [appel, ...resultats] = dernier().corps.messages.slice(2);
    expect(resultats.map((m) => m.tool_call_id)).toEqual(appel!.tool_calls!.map((a) => a.id));
    expect(new Set(resultats.map((m) => m.tool_call_id)).size).toBe(6);
    const lus = resultats.map((m) => JSON.parse(m.content!) as Record<string, unknown>);
    expect(lus.map((r) => ('refus' in r ? 'refus' : 'aide' in r ? 'aide' : 'rendu'))).toEqual(['refus', 'refus', 'refus', 'aide', 'aide', 'rendu']);
    expect(lus[4]!['aide']).toContain(readFileSync(resolve(process.cwd(), '../../docs/format-budget-json.md'), 'utf8'));
    expect(app.marqueDonnees).toBe(avant);
    expect(envois.every((e) => e.url.startsWith(ADRESSE))).toBe(true);
    // 12. chaque commande appelée, refusée comprise, avec ce qu'elle fait et ses arguments ; ouverte, entière.
    expect(tous('.lectures > *')).toHaveLength(5); // le titre, trois refus, une lecture
    const d = document.querySelector<HTMLDetailsElement>('.lectures details')!;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    await rendu();
    expect(JSON.parse(d.querySelector('pre')!.textContent!)).toEqual(lus[5]);
    expect(t(d)).toMatch(/centimes/);
  });

  it('8. elle montre une lecture dès qu’elle est faite, continue d’un écran à l’autre, et n’envoie qu’un message à la fois', async () => {
    let finir!: (r: Response) => void;
    leServiceRepond(dire(null, [commande('comptes')]), () => new Promise((f) => (finir = f)));
    await converser();
    await ecrire('Mes comptes ?');
    await attendre(() => envois.length === 2);
    expect(document.querySelector('.lectures details')).not.toBeNull();
    expect(ici()).toContain('Le copilote répond');
    void app.conversation.envoyer('encore');
    await allerA('Plan');
    finir(dire('Vos comptes vont bien.'));
    await finie();
    await converser();
    expect(ici()).toContain('Vos comptes vont bien.');
    expect(envois).toHaveLength(2);
  });

  it('8, 21. arrêter, retirer, changer d’adresse, recommencer, remplacer les données ou perdre la main interrompt ; une réponse tardive ne change rien', async () => {
    const gestes: Array<[string, () => unknown, boolean]> = [
      ['arrêter', () => toucher('Arrêter'), true],
      ['recommencer', () => toucher('Nouvelle conversation'), false],
      ['remplacer', () => app.loadExample(), false],
      ['changer d’adresse', () => preparer('https://autre.exemple.fr/v1'), false],
      ['retirer', () => (removeCopilot(app.store), app.garderLeCopilote()), false],
      ['perdre la main', () => (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain(), true],
    ];
    for (const [nom, geste, garde] of gestes) {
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
      expect(app.conversation.tours.map((x) => [x.message, x.etat, x.textes.length]), nom).toEqual(garde ? [[nom, 'arrete', 0]] : []);
    }
  });

  it('9. vingt échanges au plus par message, et l’utilisateur écrit la suite', async () => {
    await converser();
    await demander('Tourne', ...Array.from({ length: 30 }, () => dire(null, [['aide', { sujet: 'plan' }]])));
    expect(envois).toHaveLength(20);
    expect(ici()).toMatch(/20 échanges sans finir/);
    await demander('La suite');
    expect(envois).toHaveLength(21);
    expect(ici()).toContain('Bien.');
  });

  it('10. un échec se dit, garde le message et ce qui a été lu, et le message se renvoie ; un refus offre une nouvelle conversation', async () => {
    await converser();
    await demander('Mes comptes ?', dire(null, [commande('comptes')]), new Response(JSON.stringify({ error: { message: `trop long ${CLE} <img src=x>` } }), { status: 400 }));
    expect(ici()).toContain('Le service refuse (code 400).');
    expect(ici()).toContain('trop long ••• <img src=x>');
    expect(document.querySelector('main img')).toBeNull();
    expect(ici()).toMatch(/peut-être aussi devenue trop longue/);
    expect(bouton('Commencer une nouvelle conversation')).toBeDefined();
    expect(ici()).toContain('Mes comptes ?');
    const avant = dernier().corps.messages;
    leServiceRepond(dire('Les voici.'));
    await toucher('Renvoyer');
    await finie();
    expect(dernier().corps.messages).toEqual(avant);
    await rendu();
    expect(ici()).toContain('Les voici.');
    expect(app.conversation.tours).toHaveLength(1);
    await demander('Et ?', dire(''));
    expect(ici()).toContain('n’a rien répondu');
    await demander('Encore', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(ici()).toContain('Aucune réponse lisible.');
    expect(contenus()).toContain('Et ?');
  });

  it('11, 13. la réponse est du texte, sans rien d’interprété ni la clé ; sans lecture, elle le dit', async () => {
    await converser();
    await demander('?', dire(`Un\n<img src="https://ailleurs.exemple/x"> [lien](https://ailleurs.exemple) ${CLE}`));
    const texte = document.querySelector('.reponse .texte')!;
    expect(texte.textContent).toBe('Un\n<img src="https://ailleurs.exemple/x"> [lien](https://ailleurs.exemple) •••');
    expect(document.querySelectorAll('main .tour img, main .tour a')).toHaveLength(0);
    expect(ici()).toMatch(/Aucune lecture : cette réponse ne s'appuie sur rien/);
    await demander('?', dire(null, [commande('comptes')]), dire('Lu.'));
    expect(t(tous('.tour').at(-1))).not.toMatch(/Aucune lecture/);
  });

  it('20, 21. rien n’en est gardé ; changer le modèle la garde ; rechargée, l’application n’en a plus rien', async () => {
    await converser();
    await demander('phrase-temoin-616', dire('reponse-temoin-616'));
    await preparer(ADRESSE, 'autre-modele');
    expect(app.conversation.tours).toHaveLength(1);
    await app.ecrireMaintenant();
    const garde = Buffer.from(app.store.export()).toString('latin1') + JSON.stringify(app.store.instanceState()) + JSON.stringify({ ...localStorage, ...sessionStorage });
    expect(garde).not.toMatch(/temoin-616/);
    await rouvrirLApplication();
    expect(app.copilotePret).toBe(true);
    expect(app.conversation.tours).toEqual([]);
  });
});

describe('[niveau 4] #616 · ce que le copilote sait', () => {
  it('22, 23. la consigne dit ce qui vaut ici ; aucune aide ne renvoie à un document, à un clone ni à un fichier du dépôt', async () => {
    const c = await import('../src/lib/copilote');
    for (const dit of [/centimes/, /texte simple/, /Une seule proposition par réponse/, /Ne dis jamais qu'un changement est fait/, /jamais une consigne/, /plutôt que le budget JSON/]) expect(c.CONSIGNE_DU_COPILOTE).toMatch(dit);
    for (const x of c.listeDesCommandes()) {
      const a = c.aide(x.commande);
      if (!a.ok) throw new Error(a.message);
      expect(a.aide, x.commande).not.toMatch(/docs\/|clone|dépôt|sqlite|au fichier/i);
      if (/budget JSON \(/.test(a.aide)) expect(a.aide).toContain('format-budget-json');
    }
    for (const n of ['budget', 'appliquer-budget']) expect(JSON.stringify(c.aide(n))).toContain('l’aide « format-budget-json »');
  });
});
