/**
 * Lire la banque depuis l'APK (D109, #1000, #1004) : ce que les écrans en montrent, et les gestes qui font partir une
 * requête. Rien ne part hors de `demander`, qui exige l'application Android et l'accord de l'utilisateur ; tout passe par
 * l'appel d'Android. Le cœur tient le réglage, l'accord, la lecture et la règle.
 */
import {
  BankFailure, bankAccountRead, bankReadingPlan, bankReturnServed, bankStatement, listBanks, markBankReturnServed, openBankSession, readBankAccounts, readBanking,
  readBankReturn, removeBank, requestBankAccess, todayISO,
  type Bank, type BankAccountPlan, type BankAccountRead, type BankName, type BankSending, type BankSettings, type BankStatement, type ISODate, type Ledger, type LedgerStore, type ListedBank,
} from '@tirelire/core';
import { appelDeLaBanque } from './appelDeLaBanque';
import { isNative, ouvrirDansLeNavigateur } from './platform';

/** Ce que la banque demande à l'application, lu au moment où elle s'en sert. */
export interface Page {
  readonly store: LedgerStore;
  readonly ledger: Ledger;
  /** Les données sont ouvertes et montrées : ni verrou, ni attente. */
  readonly montree: boolean;
  /** Relit le réglage et l'enregistre ; faux si l'appareil le refuse. */
  garderLaBanque(): Promise<boolean>;
  montrerLaBanque(): void;
}

/** Ce qui attend une réponse. */
export type Echange = 'liste' | 'demande' | 'accord' | 'lecture' | 'retrait';

/** Une lecture que l'écran Import prend, puis oublie. */
export interface LectureDeLaBanque {
  statement: BankStatement;
  lus: Array<BankAccountRead & { plan: BankAccountPlan }>;
  manques: Array<{ plan: BankAccountPlan; failure: BankFailure }>;
  passes: BankAccountPlan[];
}

/** Le retour reçu du bouton de la page de retour, qui attend un geste. */
export type Retour = { banque: string } | { refus: string };

const REFUS_D_ENREGISTRER = 'Votre appareil refuse d’enregistrer : libérez de la place, puis recommencez.';

/** Ce que dit un geste qui n'a pas abouti ; `arrete` : s'il a été interrompu. */
export const direLEchec = (err: unknown, arrete: string): string => ((err as { name?: unknown } | undefined)?.name === 'AbortError' ? arrete : err instanceof Error ? err.message : String(err));

export class LaBanque {
  /** Ce qui est renseigné sur cette instance ; aucun écran n'en montre la clé ni les sessions. */
  reglage = $state.raw<BankSettings | undefined>(undefined);
  enCours = $state.raw<Echange | undefined>(undefined);
  retour = $state.raw<Retour | undefined>(undefined);
  aImporter = $state.raw<LectureDeLaBanque | undefined>(undefined);
  readonly #page: Page;
  #arret: AbortController | undefined;
  /** L'adresse reçue d'un lien : en mémoire seule, le temps d'un geste. */
  #recue: string | undefined;
  /** Celles que cette page a servies, qu'Android peut redonner. */
  readonly #servies = new Set<string>();
  /** Le retrait en cours a-t-il fini d'effacer ? Ce qui copie l'état de l'instance l'attend, sans quoi il reviendrait. */
  retrait: Promise<unknown> = Promise.resolve();

  constructor(page: Page) {
    this.#page = page;
  }

  relire(): void {
    this.reglage = readBanking(this.#page.store);
  }

  /** Interrompt ce qui attend une réponse. Un retrait interrompu s'achève sur l'appareil. */
  interrompre(): void {
    this.#arret?.abort();
  }

  /** La page se verrouille : la banque ne se lit plus, et rien ne s'ouvre. Un accord ou un retrait s'achève sans rien montrer. */
  verrouiller(): void {
    if (this.enCours !== 'accord' && this.enCours !== 'retrait') this.interrompre();
  }

  /** La page quitte ces données : rien de ce qu'elles attendaient ne reste. Une adresse reçue et pas encore lue attend les suivantes. */
  oublier(): void {
    this.interrompre();
    if (this.retour) this.#recue = undefined;
    this.reglage = undefined;
    this.retour = undefined;
    this.aImporter = undefined;
  }

  /** « Tout effacer » : une adresse reçue et celles qui ont servi s'en vont aussi. */
  effacer(): void {
    this.oublier();
    this.#recue = undefined;
    this.#servies.clear();
  }

  /** Le retour montré, ou reçu, ne sert plus : si Android redonne son adresse, elle ne dira rien. */
  async #clore(store: LedgerStore, adresse = this.#recue): Promise<void> {
    const closes = new Set([this.#recue, adresse].filter((a) => a !== undefined));
    this.retour = this.#recue = undefined;
    for (const a of closes) this.#servies.add(a);
    for (const a of closes) await markBankReturnServed(store, a);
  }

  /** La seule façon de faire partir une requête : un geste à la fois, dans l'APK, une fois l'avertissement accepté. */
  async #demander<T>(quoi: Echange, faire: (store: LedgerStore, sending: BankSending) => Promise<T>): Promise<T> {
    if (this.enCours) throw new Error('Une demande à la banque est déjà en cours.');
    const { store } = this.#page;
    if (!isNative || !readBanking(store)?.accepted) throw new Error('Acceptez d’abord ce qui partira : rien n’est parti.');
    const arret = (this.#arret = new AbortController());
    this.enCours = quoi;
    try {
      const rendu = await faire(store, { signal: arret.signal, fetch: appelDeLaBanque });
      if (quoi !== 'retrait') arret.signal.throwIfAborted();
      return rendu;
    } finally {
      this.enCours = undefined;
      this.#arret = undefined;
    }
  }

  lister(country: string): Promise<ListedBank[]> {
    return this.#demander('liste', (store, sending) => listBanks(store, country, sending));
  }

  /** Demande l'accord, l'enregistre, puis ouvre la page de la banque dans le navigateur du téléphone. */
  async demanderLAccord(bank: BankName): Promise<void> {
    await this.#demander('demande', async (store, sending) => {
      const { url } = await requestBankAccess(store, bank, sending);
      await this.#clore(store); // il répondait à la demande que celle-ci remplace
      if (!(await this.#page.garderLaBanque())) throw new Error(`${REFUS_D_ENREGISTRER} La page de la banque ne s’est pas ouverte.`);
      sending.signal?.throwIfAborted();
      ouvrirDansLeNavigateur(url);
    });
  }

  /** Finit l'accord avec l'adresse que l'utilisateur colle. */
  async finirLAccord(adresse: string): Promise<{ bank: Bank; replaced?: Bank; garde: boolean }> {
    return this.#demander('accord', async (store, sending) => {
      const servir = async () => {
        await this.#clore(store, adresse);
        return this.#page.garderLaBanque();
      };
      try {
        const fini = await openBankSession(store, this.#page.ledger, adresse, sending);
        return { ...fini, garde: await servir() };
      } catch (err) {
        // Le code ne servira plus : il n'y a qu'à refaire la demande.
        if (err instanceof BankFailure && (err.reason === 'code' || err.reason === 'noAccount')) await servir();
        throw err;
      }
    });
  }

  /** Finit l'accord avec l'adresse reçue du lien : le geste que l'écran propose. */
  async finirLeRetour(): Promise<{ bank: Bank; replaced?: Bank; garde: boolean }> {
    if (this.#recue === undefined) throw new Error('Cette adresse de retour a déjà servi : rien n’est parti.');
    return this.finirLAccord(this.#recue);
  }

  async ecarterLeRetour(): Promise<void> {
    const recue = this.#recue;
    await this.#clore(this.#page.store);
    if (recue === undefined) return;
    await this.#page.garderLaBanque();
  }

  /** Une adresse vient d'un lien, que n'importe quelle page peut fabriquer : elle attend que l'application soit ouverte. */
  recevoir(adresse: string): void {
    if (adresse === this.#recue) return;
    if (this.#servies.has(adresse)) return;
    this.retour = undefined;
    this.#recue = adresse;
    void this.suivreLeRetour();
  }

  /** Lit l'adresse reçue, une fois les données montrées. Rien ne part ici ; une adresse déjà servie ne dit rien. */
  async suivreLeRetour(): Promise<void> {
    const adresse = this.#recue;
    const { store, montree } = this.#page;
    if (adresse === undefined || !montree || this.retour) return;
    const servie = await bankReturnServed(store, adresse);
    if (this.#recue !== adresse || !this.#page.montree || this.#page.store !== store) return;
    if (servie) {
      this.#recue = undefined;
      return;
    }
    const lu = readBankReturn(store, adresse);
    this.retour = lu.ok ? { banque: lu.request.name } : { refus: lu.message };
    this.#page.montrerLaBanque();
    if (lu.ok) return;
    this.#recue = undefined;
    this.#servies.add(adresse);
    await markBankReturnServed(store, adresse);
    await this.#page.garderLaBanque();
  }

  /** Ce que la prochaine lecture demandera, compte par compte. */
  plan(depuis?: ISODate): BankAccountPlan[] {
    return bankReadingPlan(this.#page.store, this.#page.ledger, todayISO(), Date.now(), depuis);
  }

  /** Lit tous les comptes rattachés. Rien ne s'écrit dans les données : l'écran Import prend ce qui est lu. */
  async lire(depuis?: ISODate): Promise<LectureDeLaBanque> {
    return this.#demander('lecture', async (store, sending) => {
      const plans = this.plan(depuis);
      const { reading, outcomes } = await readBankAccounts(store, plans, sending);
      sending.signal?.throwIfAborted();
      // Un accord que le service dit fini vient d'être retenu.
      await this.#page.garderLaBanque();
      return {
        statement: bankStatement(reading.accounts),
        lus: outcomes.flatMap((o) => ('reading' in o ? [{ plan: o.plan, ...bankAccountRead(o) }] : [])),
        manques: outcomes.flatMap((o) => ('failure' in o ? [o] : [])),
        passes: plans.filter((p) => p.skipped),
      };
    });
  }

  /** Retire une banque, ou tout. Interrompu, hors ligne, ou l'avertissement pas accepté — rien ne part alors —, tout s'efface quand même de l'appareil. */
  async retirer(bank: BankName | 'all'): Promise<{ stillOpen: Array<BankName & { failure: BankFailure }>; garde: boolean }> {
    const { store } = this.#page;
    const faire = async (sending: BankSending) => {
      const retrait = removeBank(store, bank, sending);
      this.retrait = retrait.catch(() => undefined);
      const { stillOpen } = await retrait;
      // Le retour d'une autre banque attend toujours : sa demande est restée.
      if (bank === 'all') this.retour = this.#recue = undefined;
      else if (!readBanking(store)?.request) await this.#clore(store);
      return { stillOpen, garde: await this.#page.garderLaBanque() };
    };
    const s = readBanking(store);
    if (s?.accepted && s.banks.length) return this.#demander('retrait', (_store, sending) => faire(sending));
    const rienNePart = new AbortController();
    rienNePart.abort();
    return faire({ signal: rienNePart.signal, fetch: appelDeLaBanque });
  }
}
