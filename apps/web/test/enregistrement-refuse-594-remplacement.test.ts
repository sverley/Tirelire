// @vitest-environment jsdom
/**
 * #594, point 6 : une modification faite pendant un remplacement (tout effacer, l'exemple, un fichier, repartir
 * à neuf) ne le défait pas. Le stockage d'`ecran.ts` est ralenti : chaque écriture met `LENT` ms à aboutir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, ouvrirLApplication, pause, rouvrirLApplication, t } from './ecran';

const LENT = 700;
let lent = 0;
/** Le sort des prochaines écritures : vrai, refusée. La liste épuisée, elles aboutissent. */
let refus: boolean[] = [];
/** Les écritures commencées. */
let ecritures = 0;
/** Les prochaines lectures échouent, une fois les écritures faites. */
let illisible = false;

type Fin = (() => void) | null;
interface Tx { error: unknown; oncomplete: Fin; onabort: Fin; objectStore(): Record<'get' | 'put' | 'delete', (...a: unknown[]) => unknown> }
interface Base { transaction(nom: string, mode?: string): Tx }
const vraie = (globalThis as unknown as { indexedDB: { open(n: string): { result?: Base } } }).indexedDB;
const ouvrir = vraie.open.bind(vraie);
vraie.open = (nom) => {
  const r = ouvrir(nom);
  let base: Base | undefined;
  const transaction = (b: Base) => (n: string, mode?: string): Tx => {
    if (mode !== 'readwrite') {
      if (illisible) throw new DOMException('illisible', 'UnknownError');
      return b.transaction(n, mode);
    }
    ecritures++;
    const reelle = b.transaction(n, mode);
    const refusee = refus.shift() ?? false;
    const tx: Tx = {
      error: null,
      oncomplete: null,
      onabort: null,
      objectStore: () => (refusee ? { ...reelle.objectStore(), put: () => undefined, delete: () => undefined } : reelle.objectStore()),
    };
    reelle.oncomplete = () => void setTimeout(() => (refusee ? tx.onabort : tx.oncomplete)?.(), lent);
    return tx;
  };
  Object.defineProperty(r, 'result', { configurable: true, get: () => base, set: (b: Base) => void (base = { ...b, transaction: transaction(b) }) });
  return r;
};

const reglages = () => app.store.load().settings;
const message = () => t(document.querySelector('.refus-enregistrement'));
let fichier: Uint8Array;

/** Les données d'avant : jour 8. Celles du fichier : jour 20. */
beforeEach(async () => {
  lent = 0;
  refus = [];
  illisible = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
  app.setSetting('periodStartDay', 20);
  fichier = await app.exportBytes();
  app.setSetting('periodStartDay', 8);
  await app.ecrireMaintenant();
  lent = LENT;
});
afterEach(() => void vi.restoreAllMocks());

const gestes = {
  'tout effacer': { faire: () => app.eraseAll(), jour: 1, exemple: false },
  'charger l’exemple': { faire: () => app.loadExample(), jour: 28, exemple: true },
  'ouvrir un fichier': { faire: () => app.importFile(fichier), jour: 20, exemple: false },
  'repartir à neuf': { faire: () => app.startOver(false), jour: 1, exemple: false },
};
const cas = Object.entries(gestes);

/** L'écran montre le résultat du geste, sans message ; rouvert, le navigateur le garde. */
async function verifier({ jour, exemple }: { jour: number; exemple: boolean }): Promise<void> {
  const constater = (ou: string) => {
    expect(reglages(), ou).toMatchObject({ periodStartDay: jour });
    expect(reglages().orderRounding, ou).not.toBe(777);
    expect(app.ledger.tirelires.length > 0, ou).toBe(exemple);
  };
  constater('à l’écran');
  expect(message()).toBe('');
  await pause(600 + 2 * LENT);
  constater('à l’écran, plus tard');
  lent = 0;
  await rouvrirLApplication();
  constater('rouverte');
}

describe('[niveau 4] #594 · point 6 · une modification pendant un remplacement ne le défait pas', () => {
  it.each(cas)('%s : une modification pendant le dernier enregistrement', async (_nom, geste) => {
    const fait = geste.faire();
    await pause(100);
    app.setSetting('orderRounding', 777);
    await fait;
    await verifier(geste);
  });

  it.each(cas)('%s : une modification pendant le remplacement', async (_nom, geste) => {
    const debut = ecritures;
    const fait = geste.faire();
    await attendre(() => ecritures === debut + 2, 'le remplacement');
    app.setSetting('orderRounding', 777);
    await fait;
    await verifier(geste);
  });

  it.each(cas)('%s : l’ancien dépôt, refusé, ne réessaie pas au retour de la page visible', async (_nom, geste) => {
    lent = 20;
    refus = [true, true];
    app.setSetting('orderRounding', 777);
    await attendre(() => message() !== '', 'le message');
    const debut = ecritures;
    lent = LENT;
    const fait = geste.faire();
    await attendre(() => ecritures === debut + 2, 'le remplacement');
    document.dispatchEvent(new Event('visibilitychange'));
    await fait;
    expect(ecritures).toBeLessThanOrEqual(debut + 3); // l'ouverture qui suit l'effacement peut écrire
    await verifier(geste);
  });

  it('« Recharger » pendant un effacement enregistre ce qui l’a remplacé, pas les anciennes données', async () => {
    const debut = ecritures;
    const fait = app.eraseAll();
    await attendre(() => ecritures === debut + 2, 'l’effacement');
    app.setSetting('orderRounding', 777);
    expect(await app.ecrireMaintenant()).toBe(true);
    await fait;
    await verifier(gestes['tout effacer']);
  });

  it('deux remplacements demandés de suite se suivent : le dernier l’emporte', async () => {
    await Promise.all([app.loadExample(), app.importFile(fichier)]);
    await verifier(gestes['ouvrir un fichier']);
  });

  it.each([
    ['« Tout effacer » refusé', [false, true], () => app.eraseAll()],
    ['un fichier refusé', [], () => app.importFile(new Uint8Array(100))],
  ] as const)('%s : l’ancien dépôt reprend, et la modification faite entre-temps s’enregistre', async (_nom, sorts, geste) => {
    refus = [...sorts];
    const fait = geste().catch((e: unknown) => e);
    await pause(100);
    app.setSetting('orderRounding', 777);
    expect(await fait).toBeInstanceOf(Error);
    await pause(600 + 2 * LENT);
    expect(message()).toBe('');
    lent = 0;
    const avant = ecritures;
    await rouvrirLApplication();
    expect(ecritures, 'enregistrée avant la fermeture').toBe(avant);
    expect(reglages()).toMatchObject({ periodStartDay: 8, orderRounding: 777 });
  });

  it('effacé, mais plus rien ne s’ouvre : les données restées à l’écran s’enregistrent de nouveau', async () => {
    const debut = ecritures;
    const fait = app.eraseAll().then(() => 'effacé', () => 'échec');
    await attendre(() => ecritures === debut + 2, 'l’effacement');
    illisible = true;
    expect(await fait).toBe('échec');
    illisible = false;
    expect(reglages().periodStartDay).toBe(8);
    await pause(600 + LENT);
    lent = 0;
    await rouvrirLApplication();
    expect(reglages().periodStartDay).toBe(8);
  });
});
