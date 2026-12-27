/**
 * Harnais d'audit de #614, au cœur, hors registre : les adresses refusées, chaque résultat de l'essai, la clé
 * masquée. Composé des tests du codeur ; ce qui garde I7 est dans `apps/web/test/copilote-614-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  acceptCopilot, copilotAccepted, copilotAddressProblem, copilotCalledAddress, copilotTrialText, LedgerStore, readCopilot, saveCopilot, tryCopilot,
  type CopilotSettings, type CopilotTrial,
} from '../src/index.js';

const CLE = 'cle-inventee/614+abc';
const ADRESSE = 'https://service.exemple.fr/v1';
const regle = (plus: Partial<CopilotSettings> = {}): CopilotSettings => ({ address: ADRESSE, accepted: `${ADRESSE}/chat/completions`, ...plus });

/** Un service inventé : retient ce qui lui est envoyé, et répond ce qu'on lui dit. */
function service(repondre: () => Response | Promise<Response>) {
  const recus: Array<{ url: string; init: RequestInit }> = [];
  const appeler = (async (url: string, init: RequestInit) => {
    recus.push({ url, init });
    return repondre();
  }) as unknown as typeof fetch;
  return { recus, fetch: appeler };
}
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status });
const appel = (name: string) => json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name, arguments: '{}' } }] } }] });

describe('[niveau 2] #614 · le réglage', () => {
  it('3. ce qui ne peut pas servir est refusé, avec sa raison ; blancs et « / » finaux se retirent', () => {
    for (const [a, dit] of [
      ['', 'manque'], ['service.exemple.fr/v1', 'https://'], ['ftp://service.exemple.fr', 'https://'], ['https:service.exemple.fr', 'https://'],
      ['https://', 'https://'], ['https:///v1', 'https://'], ['https://a b.fr', 'espace'], ['http://service.exemple.fr/v1', 'http://'], ['http://192.168.1.4:11434/v1', 'http://'],
      ['http://localhost.exemple.fr', 'http://'], ['https://moi:secret@service.exemple.fr', 'identifiant'], ['https://service.exemple.fr/v1?cle=1', '?'], ['https://service.exemple.fr/#', '#'],
    ] as const) expect(copilotAddressProblem(a), a).toContain(dit);
    for (const a of [ADRESSE, ` ${ADRESSE}// `, 'http://localhost:11434/v1', 'http://127.0.0.1:1234/v1', 'https://192.168.1.4/v1']) expect(copilotAddressProblem(a), a).toBeUndefined();
  });

  it('l’adresse appelée : le suffixe ne se double pas', () => {
    expect(copilotCalledAddress(` ${ADRESSE}/ `)).toBe(`${ADRESSE}/chat/completions`);
    expect(copilotCalledAddress(`${ADRESSE}/chat/completions/`)).toBe(`${ADRESSE}/chat/completions`);
    expect(copilotCalledAddress('https://SERVICE.exemple.fr:443')).toBe('https://service.exemple.fr/chat/completions');
  });

  it('2 à 5. enregistrer les trois champs, garder ou remplacer la clé', async () => {
    const store = await LedgerStore.create();
    expect(readCopilot(store)).toBeUndefined();
    expect(saveCopilot(store, { address: 'http://service.exemple.fr' })).toMatchObject({ ok: false, field: 'address' });
    expect(saveCopilot(store, { address: ADRESSE, key: 'clé…' })).toMatchObject({ ok: false, field: 'key' });
    expect(readCopilot(store)).toBeUndefined();
    expect(saveCopilot(store, { address: ` ${ADRESSE}/`, model: ' m1 ', key: ` ${CLE}\n` })).toEqual({ ok: true, moved: false });
    expect(readCopilot(store)).toEqual({ address: ADRESSE, model: 'm1', key: CLE });
    acceptCopilot(store);
    // Le modèle change, la clé reste ; la même adresse appelée, écrite autrement, n'est pas une autre adresse.
    expect(saveCopilot(store, { address: `${ADRESSE}/chat/completions`, model: 'm2', key: '' })).toEqual({ ok: true, moved: false });
    expect(readCopilot(store)).toMatchObject({ model: 'm2', key: CLE });
    expect(copilotAccepted(readCopilot(store)!)).toBe(true);
    saveCopilot(store, { address: ADRESSE, key: 'cle-2' });
    expect(readCopilot(store)).toMatchObject({ key: 'cle-2', accepted: `${ADRESSE}/chat/completions` });
    store.close();
  });
});

describe('[niveau 2] #614 · l’envoi et l’essai', () => {
  it('10. chaque réponse a son résultat', async () => {
    const essai = (repondre: () => Response, plus: Partial<CopilotSettings> = {}) => tryCopilot(regle(plus), { fetch: service(repondre).fetch });
    expect(await essai(() => json({ choices: [{ message: { content: 'Bonjour' } }] }))).toEqual({ outcome: 'noCommands' });
    expect(await essai(() => appel('autre'))).toEqual({ outcome: 'noCommands' });
    expect(await essai(() => json({ error: { message: 'non' } }, 401))).toEqual({ outcome: 'keyRefused', status: 401, message: 'non' });
    expect(await essai(() => json({}, 403))).toEqual({ outcome: 'keyRefused', status: 403 });
    expect(await essai(() => new Response('<html>absent</html>', { status: 404 }))).toEqual({ outcome: 'notFound', status: 404 });
    expect(await essai(() => json({ error: 'trop de demandes' }, 429))).toEqual({ outcome: 'refused', status: 429, message: 'trop de demandes' });
    expect(await essai(() => json({ error: { message: 'en panne', code: 502 } }))).toEqual({ outcome: 'refused', status: 502, message: 'en panne' });
    expect(await essai(() => new Response(null, { status: 307, headers: { location: 'https://ailleurs.exemple.fr' } }))).toEqual({ outcome: 'redirected' });
    for (const corps of ['<html></html>', '"bonjour"', '[]', 'null', '{"choices":[]}', '{}', '']) expect(await essai(() => new Response(corps)), corps).toEqual({ outcome: 'otherLanguage' });
  });

  it('10. aucune réponse : la permission de la machine, seulement pour elle', async () => {
    const coupe = service(() => Promise.reject(new TypeError('Failed to fetch'))).fetch;
    const ici = { address: 'http://localhost:11434/v1', accepted: 'http://localhost:11434/v1/chat/completions' };
    expect(await tryCopilot(ici, { fetch: coupe, machineRefusee: async () => true })).toEqual({ outcome: 'permission' });
    expect(await tryCopilot(ici, { fetch: coupe, machineRefusee: async () => false })).toEqual({ outcome: 'unreadable' });
    expect(await tryCopilot(regle(), { fetch: coupe, machineRefusee: async () => true })).toEqual({ outcome: 'unreadable' });
  });

  it('10. chaque résultat dit ce qu’il y a à faire', () => {
    const dit = (outcome: CopilotTrial['outcome'], status?: number) => Object.values(copilotTrialText({ outcome, ...(status ? { status } : {}) })).join(' ');
    for (const [outcome, attendu] of [
      ['ready', /est prêt/], ['noCommands', /ne sait pas se servir des commandes.*rien lire de vos comptes.*autre modèle/], ['keyRefused', /clé manque ou est refusée/],
      ['notFound', /adresse ou le modèle de langage n’existe pas/], ['redirected', /pas été suivie, et rien n’est parti ailleurs.*bonne adresse/],
      ['otherLanguage', /ne parle pas le langage/], ['permission', /réglages du site/],
    ] as const) expect(dit(outcome), outcome).toMatch(attendu);
    expect(dit('refused', 429)).toMatch(/refuse \(code 429\)/);
    expect(dit('unreadable')).toMatch(/pas de réseau.*service arrêté.*adresse fausse.*n’accepte pas/);
  });

  it('[niveau 0] 4, 10. le message du service : la clé masquée sous ses formes, même au point de coupe, puis coupé', async () => {
    const dit = async (texte: string) => (await tryCopilot(regle({ key: CLE }), { fetch: service(() => new Response(texte, { status: 400 })).fetch })).message!;
    expect(await dit(JSON.stringify({ error: { message: `clé ${CLE} et ${encodeURIComponent(CLE)}\u202e\n fin` } }))).toBe('clé ••• et ••• fin');
    expect(await dit(`{"cle": "${CLE.replaceAll('/', '\\/')}"`)).not.toContain('inventee');
    const long = await dit('x'.repeat(290) + CLE + 'y'.repeat(500));
    expect(long).not.toContain('cle-inv');
    expect(long).toHaveLength(301);
  });

  it('9. interrompu, il lève, même si la réponse est arrivée entre-temps', async () => {
    const arret = new AbortController();
    const s = service(() => (arret.abort(), appel('essai_du_copilote')));
    await expect(tryCopilot(regle(), { fetch: s.fetch, signal: arret.signal })).rejects.toThrow();
    await expect(tryCopilot(regle(), { fetch: s.fetch, signal: arret.signal })).rejects.toThrow();
    expect(s.recus).toHaveLength(1);
  });
});
