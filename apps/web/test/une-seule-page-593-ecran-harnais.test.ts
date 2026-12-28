// @vitest-environment jsdom
/**
 * Harnais d'audit de #593, troisième fichier, hors registre : niveau 2, sans navigateur. Le message d'une page en
 * attente et le budget de l'adresse (points 1, 2 et 7) ; la synchronisation, par le relais ou directe, qui
 * s'arrête quand la page perd la main (point 3).
 */
import { describe, expect, it, vi } from 'vitest';
import { setRelayAddress } from '@tirelire/core';
import { app, attendre, cliquer, ecran, ouvrirLApplication, pause, presser, t, tous } from './ecran';
import { commencer } from './salonDEssai';

/** Une autre page tient la main et ne la rend pas : le verrou n'est jamais libre, sauf retiré. */
function tenueAilleurs(): void {
  const request = (_n: string, o: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) =>
    new Promise((_r, refuser) => {
      if (o.steal) tenir({});
      else if (o.ifAvailable) tenir(null);
      else o.signal?.addEventListener('abort', () => refuser(new DOMException('délai', 'AbortError')));
    });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
}
const libre = () => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });

describe('[niveau 2] #593 · 1, 2, 7. la page en attente', () => {
  it('en attente : le message et son seul bouton, ni champ, ni onglet ; le geste ouvre l’application et lit le budget de l’adresse', async () => {
    tenueAilleurs();
    try {
      await ouvrirLApplication('/#budget=nimporte');
      expect(t(document.body)).toContain('Tirelire est déjà ouvert ailleurs dans ce navigateur');
      expect(t(document.body)).toContain('un formulaire ouvert, un assistant que vous n’avez pas validé'.replace('’', "'"));
      expect(tous('button, a, input, select, textarea').map(t)).toEqual(['Utiliser Tirelire ici']);
      expect(window.location.hash).toBe('#budget=nimporte');
      await presser(tous('button')[0]!);
      await pause(3100); // la page active ne répond pas : la main lui est retirée au délai
      await attendre(() => app.ready, 'l’application');
      expect(tous('.tabbar button').length).toBeGreaterThan(0);
      expect(t(document.body)).toContain("Le budget de l'adresse n'a pas été importé");
      expect(window.location.hash).toBe('');
    } finally {
      libre();
    }
  });
});

/** Cette page tient la main ; `retirer` la lui prend, comme le fait une autre page. */
function mainRetirable(): () => void {
  let retirer = () => {};
  const request = (_n: string, _o: unknown, tenir: (v: unknown) => unknown) =>
    new Promise((_r, refuser) => {
      retirer = () => refuser(new DOMException('retiré', 'AbortError'));
      tenir({});
    });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  return () => retirer();
}

describe('[niveau 2] #593 · 3. la page qui perd la main n’envoie et ne reçoit plus rien', () => {
  it('par le relais : l’échange en cours s’arrête, rien ne se dépose', async () => {
    const retirer = mainRetirable();
    const methodes: string[] = [];
    let repondre = () => {};
    vi.stubGlobal('fetch', (_u: string, o?: RequestInit) => {
      methodes.push(o?.method ?? 'GET');
      return new Promise((r) => (repondre = () => r(new Response(JSON.stringify({ latest: 0, records: [] })))));
    });
    try {
      await ouvrirLApplication();
      commencer(app.store);
      app.reload();
      setRelayAddress(app.store, 'https://relais.exemple.invalid');
      app.setSetting('periodStartDay', 5);
      app.reload();
      await ecran('Synchronisation');
      expect(await cliquer('Synchroniser maintenant')).toBe(true);
      await attendre(() => methodes.length === 1, 'la lecture du relais');
      retirer();
      await attendre(() => app.page === 'attente', 'le message');
      repondre();
      await pause(300);
      expect(methodes).toEqual(['GET']);
    } finally {
      vi.unstubAllGlobals();
      libre();
    }
  });

  it('en direct : la connexion se ferme, et ce qui arriverait encore n’est pas lu', async () => {
    const retirer = mainRetirable();
    // Comme un vrai canal, il annonce sa fermeture.
    const canal: EventTarget = Object.assign(new EventTarget(), { readyState: 'open', send: vi.fn(), close: () => void canal.dispatchEvent(new Event('close')) });
    const fermee = vi.fn();
    vi.stubGlobal(
      'RTCPeerConnection',
      class extends EventTarget {
        iceGatheringState = 'complete';
        localDescription = { sdp: 'v=0' };
        createDataChannel = () => canal;
        createOffer = async () => ({});
        setLocalDescription = async () => undefined;
        setRemoteDescription = async () => undefined;
        close = fermee;
      },
    );
    try {
      await ouvrirLApplication();
      commencer(app.store);
      app.reload();
      await ecran('Synchronisation');
      const { WebRtcPeer } = await import('../src/lib/webrtc');
      const fermer = vi.spyOn(WebRtcPeer.prototype, 'close');
      expect(await cliquer('Inviter un autre appareil')).toBe(true);
      await attendre(() => tous('button').some((b) => t(b) === 'Relier sans relais'), 'la question du relais');
      await cliquer('Relier sans relais');
      await pause(300);
      retirer();
      await attendre(() => app.page === 'attente', 'le message');
      expect(fermer).toHaveBeenCalled();
      expect(fermee).toHaveBeenCalled();
      // Fermée, une connexion ne transmet plus ce que le canal délivrerait encore.
      const pair = new WebRtcPeer('offer');
      const recu = vi.fn();
      pair.transport().onMessage(recu);
      const message = () => canal.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id: 'x', i: 0, n: 1, part: '{}' }) }));
      message();
      expect(recu).toHaveBeenCalledTimes(1);
      pair.close();
      message();
      expect(recu).toHaveBeenCalledTimes(1);
      // La page enregistre la clé qu'elle vient de prendre, puis ferme sa base : l'attendre.
      await pause(500);
    } finally {
      vi.unstubAllGlobals();
      libre();
    }
  });
});
