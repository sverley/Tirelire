// @vitest-environment jsdom
/** Tests du codeur de #614 : l'écran « Copilote » et ce qu'il laisse dans le navigateur, sans navigateur. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

const CLE = 'cle-inventee-614';
const ADRESSE = 'https://service.exemple.fr/v1';
const APPELEE = `${ADRESSE}/chat/completions`;

// Le stockage refuse d'écrire tant que `refus` est vrai.
let refus = false;
interface Base { transaction(nom: string, mode?: string): unknown }
const vraie = (globalThis as unknown as { indexedDB: { open(n: string): { result?: Base; onsuccess: (() => void) | null } } }).indexedDB;
const ouvrir = vraie.open.bind(vraie);
vraie.open = (nom) => {
  const r = ouvrir(nom);
  let base: Base | undefined;
  Object.defineProperty(r, 'result', { get: () => base, set: (b: Base) => void (base = { ...b, transaction: (n, mode) => {
    if (refus && mode === 'readwrite') throw new Error('stockage plein');
    return b.transaction(n, mode);
  } }) });
  return r;
};

/** Tout ce que l'application garde dans le navigateur, en texte. */
async function garde(): Promise<string> {
  const lire = (cle: string) =>
    new Promise<unknown>((fin) => {
      const r = vraie.open('tirelire') as unknown as { result: { transaction(n: string): { objectStore(): { get(c: string): { result: unknown; onsuccess: () => void } } } }; onsuccess: () => void };
      r.onsuccess = () => {
        const g = r.result.transaction('files').objectStore().get(cle);
        g.onsuccess = () => fin(g.result);
      };
    });
  const fichier = (await lire('ledger.sqlite')) as Uint8Array | undefined;
  return [Buffer.from(fichier ?? []).toString('latin1'), String(await lire('instance.json')), JSON.stringify({ ...localStorage })].join('\n');
}

const envois: Array<{ url: string; init: RequestInit }> = [];
let repondre: (init: RequestInit) => Promise<Response>;
const reponse = (corps: unknown, status = 200) => async () => new Response(JSON.stringify(corps), { status });
const PRET = reponse({ choices: [{ message: { tool_calls: [{ function: { name: 'essai_du_copilote' } }] } }] });

const champ = (i: number) => tous<HTMLInputElement>('main input')[i]!;
const ici = () => t(document.querySelector('main'));
const bouton = (texte: string) => tous<HTMLButtonElement>('main button').find((b) => t(b).includes(texte));
async function geste(texte: string, dit: string) {
  expect(await cliquer(texte), texte).toBe(true);
  await attendre(() => ici().includes(dit), `« ${dit} » après « ${texte} »`);
}
async function renseigner(adresse = ADRESSE, cle = CLE) {
  await ecran('Copilote');
  await saisir(champ(0), adresse);
  if (cle) await saisir(champ(2), cle);
  await geste('Enregistrer', 'Réglage enregistré.');
}
async function accepter() {
  await geste('Accepter d', 'Votre accord est enregistré.');
}

beforeEach(async () => {
  refus = false;
  envois.length = 0;
  repondre = PRET;
  localStorage.clear();
  window.confirm = () => true;
  await ouvrirLApplication();
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    envois.push({ url, init });
    return repondre(init);
  });
});

describe('[niveau 4] #614 · l’écran Copilote', () => {
  it('1. en dernier dans Plus, avancé et facultatif ; sans réglage, l’écran dit ce que c’est ; aucun autre ne le nomme', async () => {
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan']) {
      await allerA(onglet);
      expect(ici()).not.toMatch(/copilote/i);
    }
    await ecran('Réglages');
    expect(ici()).not.toMatch(/copilote/i);
    await allerA('Plus');
    expect(t(tous('main .card button.row').at(-1))).toMatch(/^Copilote.*Avancé et facultatif/);
    await cliquer('Copilote');
    expect(ici()).toMatch(/Tirelire fait tout sans lui/);
    expect(ici()).toMatch(/Lui parler viendra ensuite/);
    expect(bouton('Essayer') ?? bouton('Retirer') ?? bouton('Accepter')).toBeUndefined();
  });

  it('3. une adresse refusée garde la saisie et n’écrit rien', async () => {
    await ecran('Copilote');
    await saisir(champ(0), 'http://service.exemple.fr/v1');
    await saisir(champ(2), CLE);
    await geste('Enregistrer', 'Rien n\'a été enregistré');
    expect(champ(0).value).toBe('http://service.exemple.fr/v1');
    expect(champ(2).value).toBe(CLE);
    expect(app.copilote).toBeUndefined();
    await app.ecrireMaintenant();
    expect(await garde()).not.toContain('service.exemple');
  });

  it('2, 4, 6, 7, 12, 15. enregistrer, recharger, accepter, recharger : la clé ne se remontre pas, rien ne part', async () => {
    await renseigner();
    expect(champ(2).value).toBe('');
    expect(ici()).toContain('Une clé est enregistrée');
    expect(ici()).toContain(APPELEE);
    expect(bouton('Essayer')).toBeUndefined();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(bouton('Essayer')).toBeUndefined();
    expect(t(bouton('Accepter'))).toContain('service.exemple.fr');
    await accepter();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(ici()).toContain('Vous avez accepté');
    expect(bouton('Essayer')).toBeDefined();
    expect(document.documentElement.outerHTML).not.toContain(CLE);
    await app.loadExample();
    expect(app.copilote).toMatchObject({ address: ADRESSE, key: CLE, accepted: APPELEE });
    expect(await app.importFile(await app.exportBytes())).toBe(true);
    expect(app.copilote).toMatchObject({ address: ADRESSE, key: CLE, accepted: APPELEE });
    expect(envois).toEqual([]);
  });

  it('5. changer d’adresse efface l’accord et la clé, et le dit ; changer le modèle, non', async () => {
    await renseigner();
    await accepter();
    await saisir(champ(1), 'modele-2');
    await geste('Enregistrer', 'Réglage enregistré.');
    expect(app.copilote).toMatchObject({ model: 'modele-2', key: CLE, accepted: APPELEE });
    await saisir(champ(0), 'https://autre.exemple.fr/v1');
    expect(ici()).toContain('elle sera effacée');
    await geste('Enregistrer', 'votre accord et l’ancienne clé sont effacés');
    expect(app.copilote).toEqual({ address: 'https://autre.exemple.fr/v1', model: 'modele-2' });
    expect(bouton('Essayer')).toBeUndefined();
    expect(await garde()).not.toContain(CLE);
  });

  it('8, 10, 11. l’essai : une requête ; son résultat s’efface quand le réglage change ; manqué, il ne défait rien', async () => {
    await renseigner();
    await accepter();
    await geste('Essayer', 'Le copilote est prêt.');
    expect(envois.map((e) => e.url)).toEqual([APPELEE]);
    await saisir(champ(1), 'm');
    expect(bouton('essai')).toBeUndefined();
    await geste('Enregistrer', 'Réglage enregistré.');
    expect(ici()).not.toContain('Le copilote est prêt.');
    repondre = reponse({ error: { message: `clé ${CLE} <img src=x> refusée` } }, 401);
    await geste('Essayer', 'La clé manque ou est refusée');
    expect(ici()).toContain('clé ••• <img src=x> refusée');
    expect(document.querySelector('main img')).toBeNull();
    expect(app.copilote).toMatchObject({ key: CLE, accepted: APPELEE });
    repondre = () => Promise.reject(new TypeError('Failed to fetch'));
    await geste('Refaire', 'Aucune réponse lisible.');
    expect(ici()).toContain(location.origin);
    expect(bouton('Copier')).toBeDefined();
  });

  it('9. arrêter, quitter, enregistrer, retirer ou perdre la main interrompt ; une réponse tardive ne change rien ; pas de second essai', async () => {
    let finir: Array<(r: Response) => void> = [];
    const lancer = async () => {
      finir = [];
      envois.length = 0;
      repondre = () => new Promise((f) => void finir.push(f));
      expect(await cliquer('Essayer')).toBe(true);
      expect(ici()).toContain('Essai en cours');
      expect(bouton('Essayer')).toBeUndefined();
      expect(envois).toHaveLength(1);
    };
    const tardive = async () => {
      expect(envois[0]!.init.signal!.aborted).toBe(true);
      finir[0]!(await PRET());
      await pause();
      await rendu();
      expect(ici()).not.toContain('Le copilote est prêt.');
    };
    await renseigner();
    await accepter();
    await lancer();
    await cliquer('Arrêter');
    await tardive();
    await lancer();
    await allerA('Plan');
    await tardive();
    await ecran('Copilote');
    await lancer();
    await saisir(champ(1), 'm');
    await geste('Enregistrer', 'Réglage enregistré.');
    await tardive();
    await lancer();
    await geste('Retirer', 'Copilote retiré');
    await tardive();
    await renseigner();
    await accepter();
    await lancer();
    await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
    await rendu();
    await tardive();
  });

  it('13. retirer, et tout effacer, n’en laissent rien ; tout effacer le dit', async () => {
    await renseigner();
    await accepter();
    expect(await garde()).toContain(CLE); // la lecture voit bien ce qui est gardé
    window.confirm = () => false;
    await cliquer('Retirer');
    expect(app.copilote).toBeDefined();
    window.confirm = () => true;
    await geste('Retirer', 'Copilote retiré');
    expect(ici()).toContain('Tirelire fait tout sans lui');
    expect(await garde()).not.toMatch(/cle-inventee|service\.exemple/);
    await rouvrirLApplication();
    expect(await garde()).not.toMatch(/cle-inventee|service\.exemple/);

    const dits: string[] = [];
    window.confirm = (m) => (dits.push(m!), true);
    await ecran('Réglages');
    await geste('Tout effacer', 'Données effacées.');
    await renseigner();
    await ecran('Réglages');
    await geste('Tout effacer', 'Données effacées.');
    expect(dits.map((d) => /copilote/.test(d))).toEqual([false, true]);
    expect(app.copilote).toBeUndefined();
    expect(await garde()).not.toMatch(/cle-inventee|service\.exemple/);
    await rouvrirLApplication();
    expect(app.copilote).toBeUndefined();
  });

  it('14. le navigateur refuse d’enregistrer, puis d’effacer : l’écran le dit, et dit que c’est fait quand ça l’est', async () => {
    refus = true;
    await ecran('Copilote');
    await saisir(champ(0), ADRESSE);
    await saisir(champ(2), CLE);
    await geste('Enregistrer', 'refuse d’enregistrer ce réglage');
    expect(ici()).not.toContain('Réglage enregistré.');
    refus = false;
    expect(await app.ecrireMaintenant()).toBe(true);
    await attendre(() => ici().includes('Réglage enregistré.'));
    refus = true;
    await geste('Retirer', 'refuse d’effacer');
    expect(ici()).not.toContain('Copilote retiré');
    refus = false;
    await app.ecrireMaintenant();
    await attendre(() => ici().includes('Copilote retiré'));
    expect(await garde()).not.toContain(CLE);
  });
});
