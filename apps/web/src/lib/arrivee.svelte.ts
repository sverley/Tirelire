/**
 * « J'ai déjà Tirelire ailleurs » (#927, D100) : une fois la passkey donnée et l'appareil protégé, retrouver au relais les jeux où elle fait entrer, et y entrer. Le
 * cœur cherche et entre (`findByPasskey`, `enterByPasskey`) ; ici, où chaque jeu se range, ce qui se montre, et ce qui se reprend.
 *
 * Un jeu que l'appareil ne tient pas prend la place du jeu ouvert s'il est vierge, ou se range à côté (#299) ; rien n'oblige à les ouvrir un par un. Celui où
 * l'on n'entre pas ne laisse pas de jeu vide. Interrompu en chemin, un jeu commencé attend sous la même identité : redonner la passkey l'achève, sans entrer deux fois.
 *
 * Le secret de la passkey n'est que dans la mémoire de la page, tant que cet écran montre quelque chose à reprendre ; se verrouiller l'oublie.
 */
import {
  awaitingRest, CLE_ENTREE_PASSKEY, currentEntryRequest, enterByPasskey, findByPasskey, hasDatasetKey, memberList, noterSynchronisation, OtherDatasetRefused, relayAddressProblem, relaySync, todayISO,
  type DepositsResult, type EnterOptions, type FoundDataset, type HeldDataset, type LedgerStore, type PasskeyEntry, type PasskeyFinding,
} from '@tirelire/core';
import type { OpenedStore } from './db';
import type { Jeu } from './jeux';
import { nomDeLAppareil } from './nomDeLAppareil';
import { demanderLaPasskey } from './passkey';
import { dire } from './secretsNeufs.svelte';

/** Ce qu'il en est d'un jeu trouvé. `jeu` : son identifiant sur cet appareil, s'il y est. */
export interface LigneDArrivee {
  dataset: string;
  jeu?: string | undefined;
  issue: 'arrive' | 'incomplet' | 'deja' | 'refuse' | 'echec';
  /** Le jour du dernier envoi d'un autre appareil. */
  dernier?: string | undefined;
  dit: string;
}

interface Application {
  readonly arret: AbortSignal;
  readonly jeu: string;
  readonly jeux: Jeu[];
  readonly ready: boolean;
  readonly verrouillee: boolean;
  readonly store: LedgerStore;
  tient(store: LedgerStore): boolean;
  relireLesJeux(): Promise<unknown>;
  jeuTenu(dataset: string): Jeu | undefined;
  /** Ce que l'appareil tient, ouvert ou fermé. */
  etatsTenus(): Promise<Array<{ jeu: string; etat: HeldDataset }>>;
  /** Crée un jeu vierge à côté, sans l'ouvrir. */
  ajouterUnJeu(): Promise<string>;
  /** Fait quelque chose d'un jeu que la page ne montre pas, puis l'enregistre et le ferme. */
  enCoulisse<T>(id: string, faire: (ouvert: OpenedStore) => Promise<T>): Promise<T>;
  ouvrirJeu(id: string): Promise<boolean>;
  /** Retire un jeu que la page ne montre pas, s'il est encore vierge (`vierge`) à cet instant ; sinon il reste. */
  retirerJeuVierge(id: string): Promise<void>;
  /** Enregistre le jeu ouvert avant un envoi ; lève si le navigateur le refuse. */
  garderPourEntrer(store: LedgerStore): Promise<void>;
  montrerAvantDEcrire: NonNullable<EnterOptions['show']>;
  /** Le jeu ouvert vient de recevoir ces dépôts. */
  apresUneLecture(store: LedgerStore, lu: DepositsResult): void;
  /** Le jeu ouvert vient d'entrer. */
  apresLEntree(entree: PasskeyEntry): Promise<void>;
  suivreLaPasskey(): Promise<void>;
}

/** Le jeu commencé dans cet état : celui où une entrée par une passkey s'est interrompue. */
export function entreeInterrompue(etat: Pick<HeldDataset, 'getLocal'>): string | undefined {
  try {
    return (JSON.parse(etat.getLocal(CLE_ENTREE_PASSKEY) ?? '') as { dataset?: string } | null)?.dataset;
  } catch {
    return undefined;
  }
}

/** Ce jeu n'a-t-il encore servi à rien : ni donnée, ni groupe, ni demande ? */
export const vierge = (store: LedgerStore): boolean => store.isBlank() && !memberList(store) && !hasDatasetKey(store) && !currentEntryRequest(store);

/** Ce qui arrête l'entrée quand le profil n'est plus à cette page : il n'y a rien à en dire. */
const OUBLIEE = 'profil quitté';
const IL_MANQUE = 'Le relais n’a plus toutes ces données : ouvrez Tirelire sur un autre appareil, pour que le reste arrive.';

export class Arrivee {
  /** Rien ; il cherche ; il entre ; ce qui est arrivé ; rien trouvé ; arrêté en chemin. */
  etape = $state<'' | 'cherche' | 'entree' | 'fait' | 'rien' | 'interrompue'>('');
  adresse = $state('');
  /** Combien de jeux sont trouvés, et le rang de celui où l'on entre. */
  compte = $state.raw({ rang: 0, sur: 0 });
  lignes = $state.raw<LigneDArrivee[]>([]);
  statut = $state<PasskeyFinding['status']>('none');
  /** Ce que le cœur dit de la recherche, ou pourquoi elle n'a pas eu lieu. */
  dit = $state('');
  /** Pourquoi la passkey redemandée n'a rien donné. */
  avis = $state('');
  occupe = $state(false);
  #secret: Uint8Array | undefined;
  #fin: AbortController | undefined;
  /** Les jeux créés ici où l'on n'est pas encore entré. */
  #vides = new Set<string>();

  constructor(private readonly app: Application) {}

  /** Cherche à cette adresse ce que cette passkey fait retrouver, et y entre. L'adresse et son avertissement viennent d'être montrés (I7). */
  async partir(secret: Uint8Array, adresse: string): Promise<void> {
    if (this.occupe) return;
    const refus = relayAddressProblem(adresse);
    this.#oublierLeSecret();
    [this.adresse, this.avis] = [adresse.trim(), ''];
    // Verrouillée d'une autre page pendant que la fenêtre de la passkey était ouverte : rien ne part, et cela se reprend une fois la page ouverte.
    if (this.app.verrouillee) return void (this.etape = 'interrompue');
    this.#secret = secret.slice();
    if (refus) return void ([this.etape, this.statut, this.dit] = ['rien', 'unreachable', refus]);
    this.occupe = true;
    const fin = (this.#fin = new AbortController());
    try {
      await this.#passer(fin.signal);
    } catch (err) {
      if (fin.signal.aborted) this.etape = fin.signal.reason === OUBLIEE ? '' : 'interrompue';
      else [this.etape, this.statut, this.dit] = ['rien', 'unreachable', dire(err)];
    } finally {
      this.occupe = false;
      if (fin.signal.aborted) this.#oublierLeSecret();
      await this.app.relireLesJeux();
      void this.app.suivreLaPasskey();
    }
  }

  /** Recommence, avec la passkey que la page a encore, ou en la redemandant. */
  async reprendre(adresse = this.adresse): Promise<void> {
    if (this.occupe) return;
    this.avis = '';
    const garde = this.#secret;
    if (garde) return this.partir(garde, adresse);
    this.occupe = true;
    const fin = (this.#fin = new AbortController());
    const r = await demanderLaPasskey();
    this.occupe = false;
    if (fin.signal.reason === OUBLIEE) return void (this.etape = '');
    if ('secret' in r) return this.partir(r.secret, adresse);
    this.avis = r.refus === 'sans-secret' ? 'Cette passkey ne donne pas à Tirelire de quoi retrouver vos données. Essayez-en une autre.' : 'Aucune passkey n’a été donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti.';
  }

  /** La page se verrouille : ce qui est arrivé reste, et le secret s'oublie. */
  interrompre(): void {
    this.#fin?.abort();
    this.#oublierLeSecret();
  }

  /** L'utilisateur a vu, ou commence ici. Un jeu où l'on n'est pas entré ne reste pas. */
  async fermer(): Promise<void> {
    if (this.occupe) return;
    this.#oublierLeSecret();
    this.etape = '';
    this.lignes = [];
    this.occupe = true;
    for (const id of [...this.#vides]) await this.#retirerSiVierge(id);
    this.occupe = false;
  }

  /** Un jeu créé ici, où l'on n'est pas entré, ne reste pas ; ouvert, ou si l'on y a écrit entre-temps, il est à l'utilisateur. */
  async #retirerSiVierge(id: string): Promise<void> {
    if (this.#vides.delete(id)) await this.app.retirerJeuVierge(id).catch(() => undefined);
  }

  /** Le profil n'est plus à cette page. */
  oublier(): void {
    this.#fin?.abort(OUBLIEE);
    this.#oublierLeSecret();
    this.#vides.clear();
    if (!this.occupe) this.etape = '';
    this.lignes = [];
  }

  #oublierLeSecret(): void {
    this.#secret = undefined;
  }

  /** La page perd la main, ou montre un autre jeu : l'entrée en cours s'arrête. */
  #ecouter(): () => void {
    const { arret } = this.app;
    const fin = this.#fin!;
    const arreter = () => fin.abort();
    if (arret.aborted) arreter();
    arret.addEventListener('abort', arreter);
    return () => arret.removeEventListener('abort', arreter);
  }

  async #passer(signal: AbortSignal): Promise<void> {
    const secret = this.#secret!;
    let cesser = this.#ecouter();
    const ailleurs = async (faire: () => Promise<boolean>) => {
      cesser();
      try {
        return await faire();
      } finally {
        cesser = this.#ecouter();
      }
    };
    try {
      this.etape = 'cherche';
      this.lignes = [];
      const tenus = await this.app.etatsTenus();
      const trouve = await findByPasskey(secret, this.adresse, tenus.map((t) => t.etat), { signal });
      signal.throwIfAborted();
      [this.statut, this.dit] = [trouve.status, trouve.text];
      if (trouve.status !== 'found') return void (this.etape = 'rien');
      this.etape = 'entree';
      // Le plus récemment servi d'abord : c'est lui qui prend la place du jeu ouvert, s'il est vierge.
      const jeux = [...trouve.datasets].sort((a, b) => ((a.lastDeposit ?? '') < (b.lastDeposit ?? '') ? 1 : -1));
      const commences = tenus.map(({ jeu, etat }) => ({ jeu, dataset: entreeInterrompue(etat) }));
      for (const [i, t] of jeux.entries()) {
        this.compte = { rang: i + 1, sur: jeux.length };
        const ligne = await this.#unJeu(secret, t, commences, new Set(jeux.map((x) => x.dataset)), ailleurs, signal);
        this.lignes = [...this.lignes, ligne];
        signal.throwIfAborted();
      }
      this.etape = 'fait';
    } finally {
      cesser();
    }
  }

  /** Entre dans un jeu trouvé ; ce qui manque se dit pour lui seul. */
  async #unJeu(secret: Uint8Array, t: FoundDataset, commences: ReadonlyArray<{ jeu: string; dataset: string | undefined }>, trouves: Set<string>, ailleurs: (f: () => Promise<boolean>) => Promise<boolean>, signal: AbortSignal): Promise<LigneDArrivee> {
    const { app } = this;
    const { dataset } = t;
    const tenu = app.jeuTenu(dataset)?.id;
    const ligne = (issue: LigneDArrivee['issue'], dit: string, jeu = tenu, dernier: string | undefined = t.lastDeposit): LigneDArrivee => ({ dataset, issue, dit, jeu, dernier });
    if (t.effect === 'refused') return ligne('refuse', t.text);
    const entrerIci = async () => {
      const { store } = app;
      const r = await this.#entrer(store, secret, t, signal, () => app.garderPourEntrer(store), (lu) => app.apresUneLecture(store, lu));
      if (app.tient(store)) await app.apresLEntree(r);
      return r;
    };
    const entrerLa = (id: string) => app.enCoulisse(id, ({ store, flush }) => this.#entrer(store, secret, t, signal, async () => {
      if (!(await flush())) throw new Error('Le navigateur n’enregistre pas ce que Tirelire lui donne : rien n’est envoyé. Faites de la place, puis recommencez.');
    }));
    // Où entrer : le jeu qui le tient ; sinon là où l'entrée a commencé, puis le jeu ouvert s'il est vierge, puis un jeu neuf, à côté.
    const essais = tenu ? [tenu] : commences.filter((c) => c.dataset === dataset).map((c) => c.jeu);
    let jeu: string | undefined;
    let cree = false;
    try {
      if (!tenu && this.#ouvertVierge(trouves)) essais.push(app.jeu);
      if (tenu && tenu !== app.jeu && t.effect === 'return') {
        // Ce qui s'y est écrit des deux côtés se montre avant de s'écrire (#224) : il s'ouvre d'abord.
        if (!(await ailleurs(() => app.ouvrirJeu(tenu))) || !app.ready) return ligne('echec', 'Ce jeu de données ne s’est pas ouvert ici : ouvrez-le, puis réessayez.');
      }
      let r: PasskeyEntry | undefined;
      for (const id of essais) {
        jeu = id;
        try {
          r = await (id === app.jeu ? entrerIci() : entrerLa(id));
          break;
        } catch (err) {
          // On y a écrit entre-temps : il reste tel quel, et l'autre se range à côté.
          if (!(err instanceof OtherDatasetRefused) || tenu) throw err;
        }
      }
      if (!r) {
        jeu = await app.ajouterUnJeu();
        cree = true;
        this.#vides.add(jeu);
        r = await entrerLa(jeu);
      }
      await app.relireLesJeux();
      if (r.effect === 'refused') {
        await this.#retirerSiVierge(jeu!);
        return ligne('refuse', r.text, tenu);
      }
      this.#vides.delete(jeu!);
      const dernier = r.lastDeposit ?? t.lastDeposit;
      if (r.complete) return ligne(r.entered || r.sync ? 'arrive' : 'deja', '', jeu, dernier);
      return ligne('incomplet', r.failure ? `Vos données n’ont pas pu toutes arriver. ${dire(r.failure.err)}` : (r.sync?.standing?.text ?? IL_MANQUE), jeu, dernier);
    } catch (err) {
      // Rien n'en était parti : le jeu créé pour lui s'en va. Sinon il attend, sous la même identité, qu'on recommence.
      if (cree && !(await this.#commence(jeu!))) await this.#retirerSiVierge(jeu!);
      signal.throwIfAborted();
      return ligne('echec', dire(err), tenu);
    }
  }

  async #commence(id: string): Promise<boolean> {
    const la = (await this.app.etatsTenus()).find((t) => t.jeu === id);
    if (!la) return false;
    if (memberList(la.etat as LedgerStore)) this.#vides.delete(id);
    return !!entreeInterrompue(la.etat) || !!memberList(la.etat as LedgerStore);
  }

  /** Le jeu ouvert est-il vierge, sans entrée commencée dans l'un des jeux trouvés ? */
  #ouvertVierge(trouves: ReadonlySet<string>): boolean {
    if (!this.app.ready) return false;
    const { store } = this.app;
    const commence = entreeInterrompue(store);
    return vierge(store) && !(commence && trouves.has(commence));
  }

  async #entrer(store: LedgerStore, secret: Uint8Array, t: FoundDataset, signal: AbortSignal, beforeSending: () => Promise<void>, received?: (lu: DepositsResult) => void): Promise<PasskeyEntry> {
    const name = nomDeLAppareil().trim() || undefined;
    const show = this.app.montrerAvantDEcrire;
    let r = await enterByPasskey(store, secret, t, { name, signal, beforeSending, show, received });
    if (r.effect === 'member' && !r.sync && !r.failure && !r.complete) {
      // Entré la fois d'avant, et incomplet : ce que les autres ont envoyé depuis se lit maintenant.
      const sync = await relaySync(store, { url: t.relay, beforeSending }, name, signal, received, true, undefined, show);
      r = { ...r, sync, complete: !sync.standing && !awaitingRest(store) };
    }
    if (r.sync) noterSynchronisation(store, { date: todayISO(), moyen: 'relais' });
    return r;
  }
}
