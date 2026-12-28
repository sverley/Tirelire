// @vitest-environment jsdom
/**
 * Harnais d'audit de #614, au registre (I7, et C3 pour l'adresse) : ce qui part vers le copilote et quand, ce
 * que l'essai porte, et où vont le réglage et la clé. L'application montée sans navigateur face à un service
 * inventé ; la redirection, que seul un navigateur suit ou non, est dans `navigateur/copilote-614-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { exportBundle, inviteToGroup, sendToCopilot, tryCopilot } from '@tirelire/core';
import { app, ecran, rouvrirLApplication, saisir } from './ecran';
import { accepter, ADRESSE, APPELEE, bouton, champ, CLE, envois, garde, geste, ici, leServiceRepond, ouvrir, renseigner, reponse } from './copilote-614';

const AUTRE = 'https://autre.exemple.fr/v1';

function verifierRienNEstParti(partis: string[]): void {
  expect(partis, 'une requête est partie sans accord ou sans geste').toEqual([]);
}
function verifierSansCopilote(quoi: string, contenu: string): void {
  expect(contenu, `${quoi} porte le réglage du copilote`).not.toMatch(/cle-inventee|service\.exemple/);
}
function verifierRefusee(copilote: unknown): void {
  expect(copilote, 'une adresse en http:// hors de la machine même est enregistrée').toBeUndefined();
}
const partis = () => envois.map((e) => e.url);
const texte = (octets: Uint8Array) => Buffer.from(octets).toString('latin1');

describe('[niveau 0] I7 · #614 · le réglage du copilote', () => {
  beforeEach(ouvrir);

  it.fails('témoin rouge · un essai qui part avant l’accord', () => verifierRienNEstParti([APPELEE]));

  it('7, 15. rien ne part sans accord pour l’adresse appelée, ni sans geste', async () => {
    await renseigner();
    expect(bouton('Essayer')).toBeUndefined();
    for (const r of [app.copilote!, { ...app.copilote!, accepted: `${AUTRE}/chat/completions` }]) {
      await expect(sendToCopilot(r, {})).rejects.toThrow('accord');
      await expect(tryCopilot(r)).rejects.toThrow('accord');
    }
    await rouvrirLApplication();
    await ecran('Copilote');
    await accepter();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(bouton('Essayer')).toBeDefined();
    await geste('Retirer', 'Copilote retiré');
    verifierRienNEstParti(partis());
  });

  it('6. l’accord se demande après avoir dit où cela part, quoi, qui le lit et ce qui ne part jamais', async () => {
    await renseigner();
    for (const dit of [APPELEE, 'vos messages', 'soldes, montants, noms des comptes et leurs numéros, libellés d’opérations', 'Votre clé part', 'en clair', 'peut le garder', 'aucune de vos données', 'votre fichier, une sauvegarde, les clés de la synchronisation'])
      expect(ici()).toContain(dit);
    expect(bouton('Accepter')!.textContent).toContain('service.exemple.fr');
    await renseigner('http://localhost:11434/v1', '');
    expect(ici()).toContain('n’envoie rien hors de l’appareil');
    expect(ici()).not.toMatch(/en clair|Votre clé part/);
  });

  it('8. l’essai : une seule requête, à l’adresse acceptée, le même corps que l’application ait des données ou non', async () => {
    await renseigner();
    await accepter();
    await geste('Essayer', 'Le copilote est prêt.');
    await app.loadExample();
    await ecran('Copilote');
    await saisir(champ(1), 'modele-1');
    await geste('Enregistrer', 'Réglage enregistré.');
    await geste('Essayer', 'Le copilote est prêt.');
    expect(partis()).toEqual([APPELEE, APPELEE]);
    const [vide, plein] = envois.map((e) => JSON.parse(e.init.body as string) as Record<string, unknown>);
    expect(Object.keys(vide!).sort()).toEqual(['messages', 'tools']);
    expect(plein).toEqual({ ...vide, model: 'modele-1' });
    for (const { init } of envois) {
      expect(init.headers).toEqual({ 'content-type': 'application/json', authorization: `Bearer ${CLE}` });
      expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer' });
    }
  });

  it('5. une nouvelle adresse redemande l’accord et n’a pas l’ancienne clé', async () => {
    await renseigner();
    await accepter();
    await saisir(champ(0), AUTRE);
    expect(ici()).toContain('elle sera effacée');
    await geste('Enregistrer', 'votre accord et l’ancienne clé sont effacés');
    expect(app.copilote).toEqual({ address: AUTRE });
    expect(bouton('Essayer')).toBeUndefined();
    expect(await garde()).not.toContain(CLE);
    await accepter();
    await geste('Essayer', 'Le copilote est prêt.');
    expect(envois.map((e) => e.init.headers)).toEqual([{ 'content-type': 'application/json' }]);
  });

  it.fails('témoin rouge · une clé enregistrée dans le fichier', () => verifierSansCopilote('le fichier', `SQLite format 3 ${CLE}`));

  it('12. le réglage n’est ni dans le fichier, ni dans un paquet, ni dans une invitation', async () => {
    await app.loadExample();
    await renseigner();
    await accepter();
    verifierSansCopilote('le fichier', texte(await app.exportBytes()));
    const invitation = inviteToGroup(app.store, { kind: 'appareil' });
    verifierSansCopilote('un paquet', JSON.stringify(exportBundle(app.store)));
    verifierSansCopilote('une invitation', `${invitation}\n${decodeURIComponent(invitation)}\n${Buffer.from(invitation.split(/[#=.]/).at(-1)!, 'base64url').toString('latin1')}`);
  });

  it('4. la clé enregistrée ne paraît nulle part à l’écran, même si le service la cite', async () => {
    await renseigner();
    await accepter();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(ici()).toContain('Une clé est enregistrée');
    leServiceRepond(reponse({ error: { message: `clé ${CLE} refusée` } }, 401));
    await geste('Essayer', 'clé ••• refusée');
    expect(champ(2).value).toBe('');
    expect(document.documentElement.outerHTML).not.toContain(CLE);
  });

  it('13. retirer, comme tout effacer, n’en laisse rien dans le navigateur, page rechargée ou non', async () => {
    const dits: string[] = [];
    let reponseDonnee = false;
    window.confirm = (m) => (dits.push(m!), reponseDonnee);
    await renseigner();
    await accepter();
    expect(await garde(), 'la lecture voit ce qui est gardé').toContain(CLE);
    await geste('Retirer', 'Votre accord');
    expect(app.copilote).toBeDefined();
    reponseDonnee = true;
    await geste('Retirer', 'Copilote retiré');
    expect(ici()).toContain('Tirelire fait tout sans lui');
    verifierSansCopilote('le navigateur', await garde());
    await rouvrirLApplication();
    verifierSansCopilote('le navigateur, page rechargée', await garde());

    dits.length = 0;
    await ecran('Réglages');
    await geste('Tout effacer', 'Données effacées.');
    await renseigner();
    await ecran('Réglages');
    await geste('Tout effacer', 'Données effacées.');
    expect(dits.map((d) => /copilote/.test(d))).toEqual([false, true]);
    expect(app.copilote).toBeUndefined();
    verifierSansCopilote('le navigateur', await garde());
    await rouvrirLApplication();
    expect(app.copilote).toBeUndefined();
    verifierSansCopilote('le navigateur, page rechargée', await garde());
  });
});

describe('[niveau 1] C3 · #614 · l’adresse du copilote', () => {
  beforeEach(ouvrir);

  it.fails('témoin rouge · une adresse de copilote en http:// enregistrée', () => verifierRefusee({ address: 'http://service.exemple.fr/v1' }));

  it('3. en http:// hors de la machine même, elle est refusée et rien ne s’écrit', async () => {
    for (const adresse of ['http://service.exemple.fr/v1', 'http://192.168.1.4:11434/v1', 'http://localhost.exemple.fr/v1']) {
      await ecran('Copilote');
      await saisir(champ(0), adresse);
      await geste('Enregistrer', 'http:// ne sert que pour un LLM qui tourne sur cet appareil même');
      verifierRefusee(app.copilote);
    }
    await app.ecrireMaintenant();
    expect(await garde()).not.toContain('11434');
  });
});
