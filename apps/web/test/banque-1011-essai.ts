/**
 * Ce que partagent les harnais de #1011 : l'application montée comme dans l'APK devant la banque simulée, l'heure qu'on avance, et
 * l'arrière-plan tel que la page (sa visibilité) et Android (`appStateChange`) le disent. Tout y est inventé (D84).
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { app, attendre, presser, projet, rendu, t, tous } from './ecran';
import { allerALaBanque, banque, bouton, geste, ici, natifs, op, ouvrir, pret } from './banque-1004';

const H = 3_600_000;
const vraie = Date.now.bind(Date);
let decalage = 0;
let cachee = false;
let android: ((e: { isActive: boolean }) => void) | undefined;

const pont = (window as unknown as { Capacitor: { nativeCallback: (plugin: string, faire: string, o: { eventName: string }, rappel: (e: { isActive: boolean }) => void) => string } }).Capacitor;
const { nativeCallback } = pont;
pont.nativeCallback = (plugin, faire, o, rappel) => {
  if (faire === 'addListener' && o.eventName === 'appStateChange') android = rappel;
  return nativeCallback(plugin, faire, o, rappel);
};

/** Une page neuve dans l'APK, à chaque test ; le délai du verrou est ôté, l'heure avançant de plusieurs heures. */
export function applicationNeuve(): void {
  beforeEach(async () => {
    decalage = 0;
    cachee = false;
    vi.spyOn(Date, 'now').mockImplementation(() => vraie() + decalage);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => cachee });
    await ouvrir();
    await app.changerLeDelai(0);
  });
  afterEach(() => vi.restoreAllMocks());
}

export const JOUR = () => new Date(Date.now()).toISOString().slice(0, 10);
export const avancer = (heures: number) => void (decalage += heures * H);
/** Les requêtes qui demandent des opérations. */
export const lus = () => natifs.filter((n) => String(n['url']).includes('/transactions')).length;
export const finie = () => attendre(() => !app.banque.litALOuverture, 'la fin de la lecture');
export const libelles = () => projet().operations.map((o) => o.label);

/** La page se cache, ou se montre. */
export async function montrer(oui: boolean): Promise<void> {
  cachee = !oui;
  document.dispatchEvent(new Event('visibilitychange'));
  await rendu();
}
/** Ce qu'Android dit de l'application, la page se croyant toujours visible. */
export async function androidDit(isActive: boolean): Promise<void> {
  if (!android) throw new Error('l’application n’écoute pas Android');
  android({ isActive });
  await rendu();
}
/** L'application passe à l'arrière-plan, puis revient. */
export async function revenir(): Promise<void> {
  await montrer(false);
  await montrer(true);
}

export async function lireSurUnGeste(puis: string): Promise<void> {
  const lire = () => tous<HTMLButtonElement>('main button').find((b) => t(b) === 'Lire la banque' && !b.disabled);
  await attendre(() => !!lire(), 'le geste « Lire la banque »');
  await presser(lire()!);
  await attendre(() => ici().includes('Ce que la banque a donné'), 'l’aperçu');
  await geste(puis, 'Import terminé');
}
/** La banque en place, un compte lu une première fois sur un geste, et la lecture à l'ouverture acceptée, sauf `sansAccepter`. */
export async function accepte(sansAccepter = false): Promise<void> {
  banque.comptes[0]!.operations = [op(JOUR(), '-5.00', 'PREMIERE INVENTEE')];
  await pret();
  await lireSurUnGeste('Importer 1');
  await presser(bouton('Importer un autre fichier')!);
  await allerALaBanque();
  if (!sansAccepter) await geste('Lire la banque à l’ouverture', 'C’est accepté');
}
/** Une opération de plus chez la banque, et l'heure de la lire. */
export function arrive(libelle = 'ARRIVEE INVENTEE', montant = '-9.00'): void {
  avancer(8);
  banque.comptes[0]!.operations.push(op(JOUR(), montant, libelle));
}
