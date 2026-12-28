// Harnais d'audit de #948 : niveau 2, hors registre. Tests du codeur retenus et complétés.
// La règle au cœur et la ligne de commande : `packages/core/test/adresse-948-harnais.test.ts`. Données inventées (D84).
// @vitest-environment jsdom
/** #948 : la règle du cœur est celle que la page laisse joindre, et le canal direct lit le base64url du cœur. */
import { readFileSync } from 'node:fs';
import { Blob as BlobDeNode } from 'node:buffer';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressProblem, MACHINE_MEME, REFUS_IPV6, relayAddress, setRelayAddress, toBase64Url } from '@tirelire/core';
import { WebRtcPeer } from '../src/lib/webrtc';
import { app, attendre, rendu } from './ecran';
import { ouvrir, page, presser } from './groupeDEssai';
import { commencer, lignes, relais } from './salonDEssai';

const regle = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
const sources = /connect-src ([^;"]*)/.exec(regle)![1]!.trim().split(/\s+/).filter((s) => s !== "'self'");

/** Les sources que la page sait écrire ici : `https:`, ou un hôte en `http://`, à tout port. Une autre forme fait rougir. */
const hotesHttp = sources.filter((s) => s !== 'https:').map((s) => /^http:\/\/([\w.-]+):\*$/.exec(s)?.[1]);

describe('[niveau 2] #948 · 6. la page et le cœur ne se séparent pas', () => {
  it('en http://, les hôtes de la page sont ceux du cœur ; https:// passe des deux côtés', () => {
    expect(sources).toContain('https:');
    expect([...hotesHttp].sort()).toEqual([...MACHINE_MEME].sort());
  });

  it('la règle du cœur admet ce que ces sources admettent, et rien d’autre', () => {
    for (const hote of [...(hotesHttp as string[]), '[::1]', '0.0.0.0', '127.0.0.2', 'app.localhost', '192.168.1.4', 'exemple.fr'])
      for (const port of ['', ':8787']) {
        expect(addressProblem(`https://${hote}${port}`), `https ${hote}`).toBeUndefined();
        expect(addressProblem(`http://${hote}${port}`) === undefined, `http ${hote}${port}`).toBe(hotesHttp.includes(hote));
      }
  });
});

describe('[niveau 2] #948 · 7. le code du canal direct', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('une écriture inexacte est refusée avant que rien ne se connecte', async () => {
    // Le Blob de jsdom n'a pas de flux : celui de Node, que le navigateur égale ici.
    vi.stubGlobal('Blob', BlobDeNode);
    const poses = vi.fn();
    vi.stubGlobal('RTCPeerConnection', class {
      addEventListener = () => undefined;
      createDataChannel = () => ({ addEventListener: () => undefined });
      setRemoteDescription = poses;
    });
    const flux = (new BlobDeNode(['v=0']).stream() as unknown as ReadableStream<Uint8Array<ArrayBuffer>>).pipeThrough(new CompressionStream('deflate-raw'));
    const exact = toBase64Url(new Uint8Array(await new Response(flux).arrayBuffer()));
    const offre = new WebRtcPeer('offer');
    for (const faux of [`${exact}=`, exact.replace(/.$/, '+'), `${exact.slice(0, 2)} ${exact.slice(2)}`]) await expect(offre.acceptAnswer(faux), faux).rejects.toThrow('illisible');
    await expect(new WebRtcPeer('answer').acceptOffer(`${exact}=`)).rejects.toThrow('illisible');
    expect(poses).not.toHaveBeenCalled();
    vi.useFakeTimers();
    await offre.acceptAnswer(` ${exact}\n`);
    vi.useRealTimers();
    expect(poses).toHaveBeenCalledOnce();
  });
});

describe('[niveau 2] #948 · 5. un relais retenu en http://[::1], à l’écran', () => {
  it('synchroniser dit le refus et quoi écrire ; rien ne part, rien ne s’efface', async () => {
    await ouvrir();
    commencer(app.store);
    const retenue = 'http://[::1]:8787';
    setRelayAddress(app.store, retenue);
    app.reload();
    await rendu();
    const avant = lignes(app.store);
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes(REFUS_IPV6), 'le refus');
    expect([relais.requetes, relayAddress(app.store), app.aLaCle]).toEqual([[], retenue, true]);
    expect(lignes(app.store)).toEqual(avant);
  }, 30_000);
});
