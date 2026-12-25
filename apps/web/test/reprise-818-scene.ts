/**
 * La scène des harnais de #818 : ce que la `v0.4` gardait dans ce navigateur, et l'application rouverte dessus, sans
 * navigateur. Le projet est celui que la `v0.4` a écrit (`packages/core/test/version-precedente`), inventé (D84).
 */
import { beforeEach, expect } from 'vitest';
import type { InstanceState } from '@tirelire/core';
import { fichierV04, lignes, ouvrirSql } from '../../../packages/core/test/version-precedente/projet';
import { abriter } from '../src/lib/abri';
import { app, attendre, fixerLeJour, ouvrirLApplication, pause, rouvrirLApplication } from './ecran';
import { garde, magasin, presser, retenu } from './jeuxDEssai';

export const V04 = fichierV04();
export const INSTANCE = {
  siteId: 'aaaaaaaaaaaa',
  lastHlc: '1773993737000:0000:aaaaaaaaaaaa',
  knowledge: { aaaaaaaaaaaa: '1773993737000:0000:aaaaaaaaaaaa' },
  local: { derniere_sauvegarde: JSON.stringify({ date: '2026-03-18', marque: '1.a.b' }) },
};
export const ANNONCE = 'Vos données viennent d’une version plus ancienne de Tirelire, la v0.4';
export const base64 = (o: Uint8Array) => Buffer.from(o).toString('base64');

/** Les fichiers que l'application a remis, et les questions qu'elle a posées, depuis le début du test. */
export const remis: Array<{ nom: string; octets: Promise<ArrayBuffer> }> = [];
export const demandes: string[] = [];
beforeEach(() => {
  fixerLeJour('2026-03-20');
  localStorage.clear();
  sessionStorage.clear();
  remis.length = demandes.length = 0;
  let dernier: Blob;
  URL.createObjectURL = (b) => ((dernier = b as Blob), 'blob:essai');
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download) remis.push({ nom: this.download, octets: lireLeBlob(dernier) });
  };
  window.confirm = (m) => (demandes.push(String(m)), true);
});
const lireLeBlob = (b: Blob) =>
  new Promise<ArrayBuffer>((fin) => {
    const r = new FileReader();
    r.onload = () => fin(r.result as ArrayBuffer);
    r.readAsArrayBuffer(b);
  });

/** Le navigateur garde ce que la `v0.4` y avait mis ; `abrite` : ce que sa page n'avait pas fini d'enregistrer. */
export async function apresLaV04({ octets = V04, instance = INSTANCE as InstanceState, abrite }: { octets?: Uint8Array; instance?: InstanceState; abrite?: Uint8Array } = {}) {
  await ouvrirLApplication();
  await retenu();
  await app.ecrireMaintenant();
  await pause();
  const m = await magasin('readwrite');
  m.put(octets, 'ledger.sqlite');
  m.put(JSON.stringify(instance), 'instance.json');
  m.put('marque-v04', 'marque');
  await pause();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('tirelire.deviceName', 'Téléphone');
  if (abrite) expect(abriter('tirelire/abri/', { octets: abrite, instance: JSON.stringify(instance) }, [{ marque: 'marque-v04', octets }])).toBe(true);
  // Celui d'un état que rien ne garde plus : la `v0.4` l'aurait effacé, et rien ne s'efface ici non plus.
  localStorage.setItem('tirelire/abri/perime', JSON.stringify({ forme: 1, le: 1, marques: ['autre'], taille: 1, somme: 1, blocs: [], contenu: '', instance: '{}' }));
  const avant = await toutCeQuiEstGarde();
  await rouvrirLApplication();
  return avant;
}
export const toutCeQuiEstGarde = async () => ({ base: await garde(), local: { ...localStorage } });
export const demanderLOuverture = async () => {
  await presser('Ouvrir mes données');
  await attendre(() => app.ready, 'l’ouverture');
};
const FORMAT = `SELECT value FROM meta WHERE key = 'format_version'`;
export const formatGarde = async () => lignes(ouvrirSql(Buffer.from((await garde())['ledger.sqlite'] as string, 'base64')), FORMAT)[0]!['value'];
