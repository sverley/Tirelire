/** Tests du codeur de #614, au cœur : le réglage du copilote, son accord, son envoi et son essai. */
import { describe, expect, it } from 'vitest';
import {
  acceptCopilot, copilotAccepted, copilotAddressProblem, copilotCalledAddress, copilotTrialText, copilotWarning, exampleLedger, ecrireLeProjet,
  exportBundle, instanceApresRemplacement, instanceWithoutCopilot, LedgerStore, readCopilot, removeCopilot, saveCopilot, sendToCopilot, tryCopilot,
  type CopilotSettings,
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

describe('[niveau 4] #614 · le réglage', () => {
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

  it('2, 4, 5. enregistrer, garder ou remplacer la clé, changer d’adresse', async () => {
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
    expect(saveCopilot(store, { address: 'https://autre.exemple.fr/v1', model: 'm2', key: '' })).toEqual({ ok: true, moved: true });
    expect(readCopilot(store)).toEqual({ address: 'https://autre.exemple.fr/v1', model: 'm2' });
    removeCopilot(store);
    expect(JSON.stringify(store.instanceState())).not.toContain('exemple.fr');
    store.close();
  });

  it('12, 13. ni dans le fichier ni dans un paquet ; remplacer les données le garde, tout effacer le retire', async () => {
    const store = await LedgerStore.create();
    ecrireLeProjet(store, exampleLedger());
    saveCopilot(store, { address: ADRESSE, key: CLE });
    expect(Buffer.from(store.export()).includes(CLE)).toBe(false);
    expect(JSON.stringify(exportBundle(store))).not.toMatch(/cle-inventee|service\.exemple/);
    const etat = store.instanceState();
    expect(JSON.stringify(instanceApresRemplacement(etat))).toContain(CLE);
    expect(JSON.stringify(instanceWithoutCopilot(etat))).not.toMatch(/cle-inventee|service\.exemple/);
    expect(instanceWithoutCopilot(etat).siteId).toBe(etat.siteId);
    store.close();
  });

  it('6. l’avertissement : l’adresse entière, la clé s’il y en a une, le clair ; pour la machine même, rien ne sort', () => {
    const dit = copilotWarning(regle({ key: CLE })).join('\n');
    for (const x of [`${ADRESSE}/chat/completions`, 'soldes, montants, noms des comptes', 'libellés d’opérations', 'Votre clé part', 'en clair', 'peut le garder', 'aucune de vos données', 'une sauvegarde']) expect(dit).toContain(x);
    expect(dit).not.toContain(CLE);
    const ici = copilotWarning({ address: 'http://localhost:11434/v1' }).join('\n');
    expect(ici).toContain('n’envoie rien hors de l’appareil');
    expect(ici).not.toMatch(/en clair|Votre clé/);
  });
});

describe('[niveau 4] #614 · l’envoi et l’essai', () => {
  it('7. sans accord pour l’adresse appelée, rien ne part', async () => {
    const s = service(() => json({}));
    for (const r of [{ address: ADRESSE }, regle({ address: 'https://autre.exemple.fr/v1' })]) {
      await expect(sendToCopilot(r, {}, { fetch: s.fetch })).rejects.toThrow('accord');
      await expect(tryCopilot(r, { fetch: s.fetch })).rejects.toThrow('accord');
    }
    expect(s.recus).toEqual([]);
  });

  it('8. une seule requête, à l’adresse appelée : la clé et le modèle s’il y en a, le même corps toujours', async () => {
    const s = service(() => appel('essai_du_copilote'));
    expect(await tryCopilot(regle({ key: CLE, model: 'm1' }), { fetch: s.fetch })).toEqual({ outcome: 'ready' });
    expect(await tryCopilot(regle(), { fetch: s.fetch })).toEqual({ outcome: 'ready' });
    expect(s.recus.map((r) => r.url)).toEqual([`${ADRESSE}/chat/completions`, `${ADRESSE}/chat/completions`]);
    const [avec, sans] = s.recus.map((r) => ({ entetes: r.init.headers as Record<string, string>, corps: JSON.parse(r.init.body as string) as Record<string, unknown> }));
    expect(avec!.entetes).toEqual({ 'content-type': 'application/json', authorization: `Bearer ${CLE}` });
    expect(sans!.entetes).toEqual({ 'content-type': 'application/json' });
    expect(avec!.corps['model']).toBe('m1');
    expect(Object.keys(sans!.corps).sort()).toEqual(['messages', 'tools']);
    expect({ ...sans!.corps, model: 'm1' }).toEqual(avec!.corps);
    expect(s.recus[0]!.init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'manual' });
  });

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
    expect(copilotTrialText({ outcome: 'unreadable' }).todo).toMatch(/pas de réseau.*service arrêté.*adresse fausse.*n’accepte pas/);
  });

  it('4, 10. le message du service : la clé masquée sous ses formes, même au point de coupe, puis coupé', async () => {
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
