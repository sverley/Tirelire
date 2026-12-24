// @vitest-environment jsdom
/**
 * Harnais d'audit de #785, hors registre, niveau 2, sans navigateur : l'adresse d'une page qui ne la lit pas
 * encore — en attente, base qui s'ouvre, données refusées — reste, puis se lit. Composé parmi les tests du codeur,
 * complété. Le reste, dans le navigateur : `navigateur/adresse-en-attente-785-harnais.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, tous } from './ecran';
import { deuxJeux, magasin, page, presser } from './jeuxDEssai';

const ADRESSE = '#budget=' + encodeURIComponent('pas un budget');
const REFUS = "Le budget de l'adresse n'a pas été importé";
const MESSAGE = 'Tirelire est déjà ouvert ailleurs dans ce navigateur';
const DOC = readFileSync(resolve(process.cwd(), '../../docs/format-budget-json.md'), 'utf8');
const EXEMPLE = [...DOC.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]!).find((b) => b.includes('"planned_flows"'))!;

async function donnerLAdresse(h: string) {
  window.location.hash = h;
  await pause(100);
  await rendu();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => void Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));

describe('[niveau 2] #785 · des données refusées', () => {
  beforeEach(async () => {
    await ouvrirLApplication();
    await app.ecrireMaintenant();
    (await magasin('readwrite')).put(new Uint8Array(200), 'ledger.sqlite');
    await pause();
  });
  for (const bouton of ["Repartir d'un fichier neuf", "Repartir de l'exemple"]) {
    for (const quand of ['à l’ouverture', 'devant le refus']) {
      it(`3 · adresse déjà là ${quand} : elle reste, puis se lit après « ${bouton} »`, async () => {
        await rouvrirLApplication(quand === 'à l’ouverture' ? '/' + ADRESSE : '/');
        if (quand === 'devant le refus') {
          window.location.hash = ADRESSE;
          await pause();
          await rendu();
        }
        expect(page()).toContain("Ces données ne s'ouvrent pas ici");
        expect(window.location.hash).toBe(ADRESSE);
        expect(page()).not.toContain(REFUS);
        await presser(bouton);
        await attendre(() => page().includes(REFUS), 'la lecture');
        expect(window.location.hash).toBe('');
      });
    }
  }
});

type Tenir = (verrou: unknown) => unknown;
type Options = { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal };
const verrous = (request: (nom: string, o: Options, tenir: Tenir) => Promise<unknown>) =>
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });

/** La main est tenue ailleurs jusqu'à `liberer`. */
function tenueAilleurs(): () => void {
  let libre = false;
  verrous(
    (_nom, o, tenir) =>
      new Promise((_r, refuser) => {
        if (libre) tenir({});
        else if (o.ifAvailable) tenir(null);
        else o.signal?.addEventListener('abort', () => refuser(new DOMException('délai', 'AbortError')));
      }),
  );
  return () => void (libre = true);
}

/** Cette page tient chaque main qu'elle demande ; `retirer` lui prend la dernière, comme le fait une autre page. */
function mainRetirable(): () => void {
  let retirer = () => {};
  verrous(
    (_nom, _o, tenir) =>
      new Promise((_r, refuser) => {
        retirer = () => refuser(new DOMException('retiré', 'AbortError'));
        tenir({});
      }),
  );
  return () => retirer();
}

describe('[niveau 2] #785 · la page pas encore prête', () => {
  it('1 · la main perdue depuis un écran profond : l’adresse donnée ensuite reste, entière, sans être lue', async () => {
    const retirer = mainRetirable();
    await ouvrirLApplication();
    await ecran('Synchronisation');
    expect(app.profondeur).toBeGreaterThan(1);
    await pause();
    retirer();
    await attendre(() => app.page === 'attente', 'le message');
    await pause(100);
    await donnerLAdresse(ADRESSE);
    await pause(300);
    expect(window.location.hash).toBe(ADRESSE);
    expect(page()).toContain(MESSAGE);
    expect(page()).not.toContain(REFUS);
  });

  it('2 · après « Utiliser Tirelire ici », un budget accepté ouvre l’assistant, préparé avec lui', async () => {
    const liberer = tenueAilleurs();
    const adresse = '#budget=' + encodeURIComponent(EXEMPLE);
    await ouvrirLApplication('/' + adresse);
    expect(window.location.hash).toBe(adresse);
    liberer();
    await presser('Utiliser Tirelire ici');
    await attendre(() => app.view === 'wizard', 'l’assistant');
    expect(app.assistantPrepare).toBeTruthy();
    expect(window.location.hash).toBe('');
  });

  it('2 · une invitation ouvre Synchronisation, remplie, et n’attend que « Rejoindre »', async () => {
    const liberer = tenueAilleurs();
    await ouvrirLApplication();
    await donnerLAdresse('#rejoindre=inventee');
    expect(window.location.hash).toBe('#rejoindre=inventee');
    liberer();
    await presser('Utiliser Tirelire ici');
    await attendre(() => app.view === 'sync', 'Synchronisation');
    await rendu();
    expect(tous<HTMLTextAreaElement>('textarea').map((z) => z.value)).toContain('#rejoindre=inventee');
    expect(page()).toContain('Rejoindre');
    expect(window.location.hash).toBe('');
  });

  it('2 · « Ouvrir « … » » depuis la page en attente lit l’adresse dans le jeu ouvert', async () => {
    const retirer = mainRetirable();
    await ouvrirLApplication();
    await deuxJeux();
    const autre = app.jeux.find((j) => j.id === 'premier')!.nom;
    retirer();
    await attendre(() => app.page === 'attente', 'le message');
    await pause(100);
    await donnerLAdresse(ADRESSE);
    expect(window.location.hash).toBe(ADRESSE);
    await presser(`Ouvrir « ${autre} »`);
    await attendre(() => page().includes(REFUS), 'la lecture');
    expect(app.jeu).toBe('premier');
    expect(window.location.hash).toBe('');
  });

  it('3 · une adresse donnée pendant « Ouverture de la base… » se lit une fois la base ouverte', async () => {
    let accorder: (() => void) | undefined;
    verrous(
      (_nom, _o, tenir) =>
        new Promise(() => {
          accorder = () => void tenir({});
        }),
    );
    const ouverture = ouvrirLApplication();
    for (let i = 0; i < 500 && !accorder; i++) await pause(10);
    await pause(100);
    expect(app.ready).toBe(false);
    window.location.hash = ADRESSE;
    await pause(300);
    expect(window.location.hash).toBe(ADRESSE);
    accorder!();
    await ouverture;
    await attendre(() => page().includes(REFUS), 'la lecture');
    expect(window.location.hash).toBe('');
  });
});
