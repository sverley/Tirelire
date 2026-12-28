/** #948 : la règle du cœur est celle que la page laisse joindre, et le canal direct lit le base64url du cœur. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressProblem, MACHINE_MEME, toBase64Url } from '@tirelire/core';
import { WebRtcPeer } from '../src/lib/webrtc';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sources = /connect-src ([^;"]*)/.exec(page)![1]!.trim().split(/\s+/).filter((s) => s !== "'self'");

/** Les sources que la page sait écrire ici : `https:`, ou un hôte en `http://`, à tout port. Une autre forme fait rougir. */
const hotesHttp = sources.filter((s) => s !== 'https:').map((s) => /^http:\/\/([\w.-]+):\*$/.exec(s)?.[1]);

describe('[niveau 4] #948 · 6. la page et le cœur ne se séparent pas', () => {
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

describe('[niveau 4] #948 · 7. le code du canal direct', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('une écriture inexacte est refusée avant que rien ne se connecte', async () => {
    const poses = vi.fn();
    vi.stubGlobal('RTCPeerConnection', class {
      addEventListener = () => undefined;
      createDataChannel = () => ({ addEventListener: () => undefined });
      setRemoteDescription = poses;
    });
    const flux = new Blob(['v=0']).stream().pipeThrough(new CompressionStream('deflate-raw'));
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
