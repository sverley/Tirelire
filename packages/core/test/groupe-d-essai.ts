/**
 * L'entrée commune des tests qui échangent (#942) : on n'échange que dans un groupe, et `relier` y met une instance, comme si elle avait été
 * approuvée. Toutes celles que l'on relie au même jeu, sous la clé d'essai, sont du même groupe, et chacune connaît aussitôt les autres. Les
 * vraies entrées, par les commandes ou par l'écran, sont dans `groupe-941-essai.ts` et `apps/web/test/groupeDEssai.ts`. Données et clé inventées (D84).
 */
import { expect } from 'vitest';
import { addMember, enterGroup, instanceIdentity, LedgerStore, memberList, startGroup, type MemberList, type StoreOptions } from '../src/index.js';

/** L'identité et la clé du jeu d'essai. */
export const JEU = '3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c';
export const CLE = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

/** Donne au jeu de l'instance la clé d'essai, sans groupe : un jeu d'avant. Vierge, elle entre dans `dataset`. */
export function donnerLaCle(store: LedgerStore, dataset = store.isBlank() ? JEU : store.datasetId, cle = CLE): LedgerStore {
  store.joinDataset(dataset, cle);
  return store;
}

/** `s` entre dans le groupe de `qui` : la liste que rendrait son accord lui arrive aussitôt (#925). */
export function membre(qui: LedgerStore, s: LedgerStore, name = s.siteId): LedgerStore {
  const { sign, seal } = instanceIdentity(s);
  enterGroup(s, voyage(addMember(qui, { sign, seal, site: s.siteId, name, kind: 'appareil' })));
  return s;
}
const voyage = (list: MemberList) => JSON.parse(JSON.stringify(list)) as MemberList;

/** Les instances reliées, par l'identité de leur jeu, la plus ancienne d'abord, chacune avec le test qui l'a reliée ; aucun, si elle sert à tous. */
type Reliee = { store: LedgerStore; test: string | undefined };
// Partagé entre les versions du cœur que charge `versions-simulees.ts` : un groupe en réunit plusieurs.
const reliees = ((globalThis as { instancesReliees?: Map<string, Reliee[]> }).instancesReliees ??= new Map());
const leTest = () => expect.getState().currentTestName;
/** Celles qui sont encore ouvertes, et de ce test ou de tous : un test ne partage pas le groupe d'un autre. */
const ouvertes = (jeu: string) =>
  (reliees.get(jeu) ?? []).filter(({ store, test }) => {
    try {
      store.isBlank();
      return test === undefined || test === leTest();
    } catch {
      return false;
    }
  });

function entrer(store: LedgerStore): LedgerStore {
  const jeu = store.datasetId;
  const deja = memberList(store) !== undefined;
  let tenues = ouvertes(jeu).filter((r) => r.store !== store && !(deja && instanceIdentity(r.store).id === instanceIdentity(store).id));
  // Un `site` n'est qu'à un membre : une autre instance du même nom commence un autre groupe.
  if (!deja && tenues.some((r) => r.store.siteId === store.siteId)) tenues = [];
  const autres = tenues.map((r) => r.store);
  if (!deja) {
    const [premier] = autres;
    if (premier) membre(premier, store);
    else startGroup(store, store.siteId);
    const list = memberList(store)!;
    for (const s of autres.slice(1)) if (list.members.some((m) => m.id === instanceIdentity(s).id)) enterGroup(s, voyage(list));
  }
  reliees.set(jeu, [...tenues, { store, test: leTest() }]);
  return store;
}

/** Met une instance dans le groupe d'essai de son jeu ; vierge, elle entre dans le jeu d'essai. Celle qui est déjà d'un groupe y reste. */
export function relier(store: LedgerStore): LedgerStore {
  return entrer(memberList(store) ? store : donnerLaCle(store));
}

/** Met une instance dans un groupe qui garde son propre jeu : deux jeux que seule leur identité distingue. */
export const dansSonJeu = (store: LedgerStore): LedgerStore => entrer(memberList(store) ? store : donnerLaCle(store, store.datasetId));

/** Fait entrer une instance vierge dans le jeu et le groupe de `hote`, qu'il commence s'il n'en a pas. */
export function rejoint(hote: LedgerStore, store: LedgerStore): LedgerStore {
  dansSonJeu(hote);
  return entrer(donnerLaCle(store, hote.datasetId, hote.getLocal('dataset_key')));
}

export const relie = async (opts?: StoreOptions): Promise<LedgerStore> => relier(await LedgerStore.create(opts));

/** Ce qu'une instance tient à côté du fichier, sans le dernier passage de chacun : il ne dit que quand on a entendu l'autre, même d'un échange refusé ou interrompu. */
export function aCote(s: LedgerStore): object {
  const { local, ...reste } = s.instanceState();
  const { last_seen: _, ...garde } = local ?? {};
  return { ...reste, local: garde };
}
