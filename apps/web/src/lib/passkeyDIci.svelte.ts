/**
 * La passkey qui ouvre ce profil, dans les groupes de ses jeux (#927, D100) : elle y fait entrer un appareil neuf sans approbation. Son secret n'est
 * que dans la mémoire de la page, dès qu'elle l'a reçue — à l'ouverture, en protégeant, en refaisant ou en confirmant —, et s'oublie quand la page se
 * verrouille. Tant qu'il y est, le jeu ouvert qui passe par un relais compte la passkey parmi ses membres, et le relais garde de quoi le retrouver.
 *
 * Ce qui se retient, chiffré, ne désigne aucune passkey hors d'ici : une marque par protection (`profil.ts`) et, dans chaque jeu, l'`id` public que la
 * passkey y a. C'est ainsi que l'écran sait, ouvert par le code, laquelle est celle d'ici, et laquelle était celle d'une protection d'avant.
 */
import {
  addPasskey, CLE_PASSKEYS_D_ICI, groupStanding, keyringStatus, memberList, passkeyArrivals, relayAddress, updateKeyring,
  type HeldDataset, type KeyringStatus, type LedgerStore, type PasskeyArrival,
} from '@tirelire/core';
import { nomDeLAppareil } from './nomDeLAppareil';
import { passkeyRetenue, profilOuvert } from './profil';

/** Ce que cela demande à l'application. */
interface Application {
  readonly page: string;
  readonly ready: boolean;
  readonly verrouillee: boolean;
  readonly arret: AbortSignal;
  readonly store: LedgerStore;
  /** L'appareil s'ouvre-t-il aussi par une passkey ? */
  readonly parPasskey: boolean;
  tient(store: LedgerStore): boolean;
  signalDuRelais(arret: AbortSignal): { signal: AbortSignal; fini: () => void };
  garderAvantDEnvoyer(store: LedgerStore): Promise<void>;
  lireDates(): void;
}

/** Où en sont, dans le jeu ouvert, les passkeys de cet appareil. */
export interface VueDesPasskeys {
  /** L'`id` de celle d'ici dans ce jeu ; absent si l'appareil n'en a pas, ou si la page ne l'a jamais reçue dans ce jeu. */
  ici?: string;
  /** Celles d'une protection d'avant, encore membres du groupe. */
  anciennes: string[];
  /** Celle d'ici a été radiée de ce groupe. */
  radiee: boolean;
  statut?: KeyringStatus;
  /** Les appareils entrés par une passkey, à annoncer. */
  arrivees: PasskeyArrival[];
}
export const AUCUNE_PASSKEY: VueDesPasskeys = { anciennes: [], radiee: false, arrivees: [] };

/** Les `id` qu'ont dans ce jeu les passkeys d'ici, par la marque de leur protection. */
function idsDIci(store: Pick<LedgerStore, 'getLocal'>): Record<string, string> {
  try {
    const v = JSON.parse(store.getLocal(CLE_PASSKEYS_D_ICI) ?? '') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}
const membres = (store: HeldDataset) => memberList(store as LedgerStore);

export class PasskeyDIci {
  #tenue: { secret: Uint8Array; profil: string; marque: string; fin: AbortController } | undefined;
  #enCours: Promise<void> | undefined;
  #encore = false;

  constructor(private readonly app: Application) {}

  /** La page l'a-t-elle en mémoire ? */
  get tenue(): boolean {
    return !!this.#tenue;
  }

  /** La passkey qui ouvre ce profil vient d'être donnée. */
  recevoir(secret: Uint8Array): void {
    const profil = profilOuvert();
    if (!profil) return;
    this.oublier();
    this.#tenue = { secret: secret.slice(), profil: profil.id, marque: passkeyRetenue(profil).marque, fin: new AbortController() };
  }

  oublier(): void {
    this.#tenue?.fin.abort();
    this.#tenue?.secret.fill(0);
    this.#tenue = undefined;
  }

  /** La protection a pu être refaite d'une autre page : ce que celle-ci tient ne l'ouvre alors plus. */
  verifier(): void {
    const profil = profilOuvert();
    if (this.#tenue && (profil?.id !== this.#tenue.profil || passkeyRetenue(profil).marque !== this.#tenue.marque)) this.oublier();
  }

  /** Met le jeu ouvert à jour avec la passkey, si la page l'a : rien ne se dit d'un échec, l'écran montre ce qui attend, et cela se refait. */
  suivre(): Promise<void> {
    if (!this.#tenue) return Promise.resolve();
    this.#encore = true;
    this.#enCours ??= this.#tours().finally(() => {
      this.#enCours = undefined;
      if (this.#encore) void this.suivre();
    });
    return this.#enCours;
  }

  async #tours(): Promise<void> {
    while (this.#encore) {
      this.#encore = false;
      await this.#unTour().catch(() => undefined);
    }
  }

  async #unTour(): Promise<void> {
    const { app } = this;
    const tenue = this.#tenue;
    if (!tenue || app.page !== 'active' || !app.ready || app.verrouillee) return;
    const { store } = app;
    if (!memberList(store) || !relayAddress(store) || groupStanding(store)) return;
    const { marque, fin } = tenue;
    const secret = tenue.secret.slice();
    let statut = keyringStatus(store, secret);
    const ids = idsDIci(store);
    if (ids[marque] !== statut.passkey) store.setLocal(CLE_PASSKEYS_D_ICI, JSON.stringify({ ...ids, [marque]: statut.passkey }));
    const radiee = memberList(store)!.removed.some((r) => r.id === statut.passkey);
    if (!statut.member && !radiee) {
      const appareil = nomDeLAppareil();
      addPasskey(store, secret, passkeyRetenue(profilOuvert()!).nom ?? (appareil ? `Passkey de ${appareil}` : 'Passkey d’un appareil sans nom'));
      statut = keyringStatus(store, secret);
    }
    if (!statut.upToDate && (statut.member || statut.waiting.length)) {
      const oubliee = new AbortController();
      const arreter = () => oubliee.abort();
      const signaux = [app.arret, fin.signal];
      for (const s of signaux) s.addEventListener('abort', arreter);
      const relais = app.signalDuRelais(oubliee.signal);
      try {
        for (const s of signaux) s.throwIfAborted();
        await updateKeyring(store, secret, { signal: relais.signal, beforeSending: () => app.garderAvantDEnvoyer(store) });
      } finally {
        for (const s of signaux) s.removeEventListener('abort', arreter);
        relais.fini();
        if (app.tient(store)) app.lireDates();
      }
    } else app.lireDates();
  }

  /** Où elles en sont dans le jeu ouvert. */
  voir(store: LedgerStore): VueDesPasskeys {
    const list = memberList(store);
    if (!list) return AUCUNE_PASSKEY;
    const profil = profilOuvert();
    const ids = idsDIci(store);
    const marque = profil && passkeyRetenue(profil).marque;
    const ici = this.#tenue ? keyringStatus(store, this.#tenue.secret).passkey : this.app.parPasskey && marque !== undefined ? ids[marque] : undefined;
    const estMembre = (id: string) => list.members.some((m) => m.id === id && m.kind === 'passkey');
    return {
      ...(ici ? { ici, statut: keyringStatus(store, ici) } : {}),
      anciennes: [...new Set(Object.values(ids))].filter((id) => id !== ici && estMembre(id)),
      radiee: !!ici && list.removed.some((r) => r.id === ici),
      arrivees: passkeyArrivals(store),
    };
  }

  /**
   * Ces passkeys, radiées du jeu ouvert, font-elles encore entrer dans cet autre jeu ? Rend les noms qu'elles y ont. Un `id` ne vaut que dans un jeu : la
   * même passkey se reconnaît à son secret, si la page l'a, à la protection d'ici dont elle est, ou à son nom.
   */
  encoreMembres(store: LedgerStore, radiees: ReadonlyArray<{ id: string; name: string }>, autre: HeldDataset): string[] {
    const list = membres(autre);
    if (!list) return [];
    const [ici, la] = [idsDIci(store), idsDIci(autre)];
    const leSecret = this.#tenue?.secret;
    const noms = radiees.flatMap(({ id, name }) => {
      const connus = Object.entries(ici).flatMap(([marque, x]) => (x === id && la[marque] ? [la[marque]] : []));
      if (leSecret && keyringStatus(store, leSecret).passkey === id) connus.push(keyringStatus(autre as LedgerStore, leSecret).passkey!);
      return list.members.filter((m) => m.kind === 'passkey' && (connus.includes(m.id) || (!!name && m.name === name))).map((m) => m.name ?? '');
    });
    return [...new Set(noms)];
  }
}
