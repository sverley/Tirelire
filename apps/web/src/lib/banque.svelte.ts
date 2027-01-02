/**
 * Lire la banque depuis l'APK (D109, #1000, #1004) : ce que les écrans en montrent, et ce qui fait partir une requête :
 * un geste, par `demander`, ou l'ouverture de l'application, par `lireALOuverture` (#1011). Les deux exigent
 * l'application Android et l'accord de l'utilisateur ; tout passe par l'appel d'Android. Le cœur tient le réglage,
 * l'accord, la lecture et la règle, et décide de ce qui se lit à l'ouverture.
 */
import {
  acceptBankOpening, BankFailure, bankAccountRead, bankLogText, bankOpeningPlan, bankOpeningView, bankReadingDay, bankReadingPlan, bankReadingState, bankReturnServed, bankStatement, dismissBankArrivals, importBankOpening, listBanks, markBankReturnServed, messageEchecImport, noteBankImported, noteBankOpeningFailure, noteBankReading, noteBankReadingStart, openBankSession, readBankAccounts, readBanking,
  readBankReturn, removeBank, requestBankAccess, stopBankOpening, todayISO,
  type Bank, type BankAccountPlan, type BankAccountRead, type BankName, type BankOpeningView, type BankReadingState, type BankSending, type BankSettings, type BankStatement, type ISODate, type Ledger, type LedgerStore, type ListedBank, type Operation, type Patch,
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
  /** Écrit un import, que les écrans suivent ; s'il échoue, ils montrent de nouveau les données d'avant. */
  importerSansEcran<T>(ecrire: (suivre: { relire: () => Ledger; appliquer: (p: Patch) => Ledger }) => T): T;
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
  /** L'application lit la banque d'elle-même, à son ouverture (#1011) : aucun geste ne l'attend. */
  litALOuverture = $state(false);
  #ouverture: AbortController | undefined;
  /** L'écran Import montre un fichier, ou une lecture, qui n'est pas encore importé. */
  #apercu = false;
  /** Android dit que l'application a quitté l'écran, quoi que la page dise encore de sa visibilité. */
  #enArrierePlan = false;
  /** Ce qui se dit de la lecture à l'ouverture ; rien sans banque renseignée. */
  vue: BankOpeningView | undefined = $derived.by(() => (isNative && this.reglage ? bankOpeningView(this.#page.store, this.#page.ledger, todayISO(), Date.now()) : undefined));
  /** Où en est la lecture, et le geste à faire (#1086) ; rien tant qu'aucune banque n'a donné son accord. */
  etat: BankReadingState | undefined = $derived.by(() =>
    isNative && this.reglage ? bankReadingState(this.#page.store, this.#page.ledger, todayISO(), Date.now(), this.enCours === 'lecture' ? 'gesture' : this.litALOuverture ? 'opening' : undefined) : undefined,
  );
  /** Les derniers échanges avec le service, en texte (#1092). */
  journal: string = $derived.by(() => (isNative && this.reglage ? bankLogText(this.#page.store) : ''));
  /** La banque dont un autre écran demande de montrer les comptes ; l'écran de la banque la prend. */
  aMontrer: BankName | undefined;
  /** Ce qu'un aperçu demande de déplier à l'écran où il mène (#1099) : le choix de la date, ou le journal ; cet écran le prend. */
  aDeplier: 'date' | 'journal' | undefined;

  constructor(page: Page) {
    this.#page = page;
  }

  /** Ce que l'écran qui s'affiche doit déplier, une seule fois. */
  prendreADeplier(quoi: 'date' | 'journal'): boolean {
    if (this.aDeplier !== quoi) return false;
    this.aDeplier = undefined;
    return true;
  }

  relire(): void {
    this.reglage = readBanking(this.#page.store);
  }

  /** Interrompt ce qui attend une réponse. Un retrait interrompu s'achève sur l'appareil. */
  interrompre(): void {
    this.#arret?.abort();
    this.arreterLOuverture();
  }

  /** La lecture à l'ouverture s'arrête sans rien écrire dans les données : un geste passe avant elle. */
  arreterLOuverture(): void {
    this.#ouverture?.abort();
    this.#ouverture = undefined;
    this.litALOuverture = false;
  }

  /** Un aperçu d'import s'ouvre ou se ferme : rien ne se lit ni ne s'importe derrière lui. */
  suivreLApercu(ouvert: boolean): void {
    this.#apercu = ouvert;
    if (ouvert) this.arreterLOuverture();
  }

  /** Android dit si l'application est à l'écran : hors de lui, la lecture à l'ouverture s'arrête et aucune ne part. */
  suivreAndroid(aLEcran: boolean): void {
    this.#enArrierePlan = !aLEcran;
    if (!aLEcran) this.arreterLOuverture();
  }

  /** La page se verrouille : la banque ne se lit plus, et rien ne s'ouvre. Un accord ou un retrait s'achève sans rien montrer. */
  verrouiller(): void {
    this.arreterLOuverture();
    if (this.enCours !== 'accord' && this.enCours !== 'retrait') this.interrompre();
  }

  /** La page quitte ces données : rien de ce qu'elles attendaient ne reste. Une adresse reçue et pas encore lue attend les suivantes. */
  oublier(): void {
    this.interrompre();
    if (this.retour) this.#recue = undefined;
    this.reglage = undefined;
    this.retour = undefined;
    this.aImporter = undefined;
    this.aMontrer = this.aDeplier = undefined;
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

  /** La seule façon dont un geste fait partir une requête : un geste à la fois, dans l'APK, une fois l'avertissement accepté. */
  async #demander<T>(quoi: Echange, faire: (store: LedgerStore, sending: BankSending) => Promise<T>): Promise<T> {
    if (this.enCours) throw new Error('Une demande à la banque est déjà en cours.');
    const { store } = this.#page;
    if (!isNative || !readBanking(store)?.accepted) throw new Error('Acceptez d’abord ce qui partira : rien n’est parti.');
    this.arreterLOuverture();
    const arret = (this.#arret = new AbortController());
    this.enCours = quoi;
    try {
      const rendu = await faire(store, { signal: arret.signal, fetch: appelDeLaBanque });
      if (quoi !== 'retrait') arret.signal.throwIfAborted();
      return rendu;
    } finally {
      this.enCours = undefined;
      this.#arret = undefined;
      // Un échange, même refusé, est au journal : l'écran le montre. Il s'enregistre comme tout changement.
      if (this.#page.montree && this.#page.store === store) this.relire();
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
  plan(depuis?: ISODate, seul?: BankAccountPlan): BankAccountPlan[] {
    return bankReadingPlan(this.#page.store, this.#page.ledger, todayISO(), Date.now(), depuis, seul && { bank: seul.bank, key: seul.account.key });
  }

  /** Lit tous les comptes rattachés, ou `seul`. Rien ne s'écrit dans les données : l'écran Import prend ce qui est lu. */
  async lire(depuis?: ISODate, seul?: BankAccountPlan): Promise<LectureDeLaBanque> {
    return this.#demander('lecture', async (store, sending) => {
      const plans = this.plan(depuis, seul);
      if (plans.some((p) => !p.skipped)) noteBankReadingStart(store, Date.now());
      const { reading, outcomes } = await readBankAccounts(store, plans, sending);
      sending.signal?.throwIfAborted();
      noteBankReading(store, outcomes, Date.now());
      // Un accord que le service dit fini vient d'être retenu.
      await this.#page.garderLaBanque();
      return {
        statement: bankStatement(reading.accounts, bankReadingDay(reading)),
        lus: outcomes.flatMap((o) => ('reading' in o ? [{ plan: o.plan, ...bankAccountRead(o, bankReadingDay(reading)) }] : [])),
        manques: outcomes.flatMap((o) => ('failure' in o ? [o] : [])),
        passes: plans.filter((p) => p.skipped),
      };
    });
  }

  /** Une lecture faite sur un geste est importée, ou n'avait rien de nouveau : ses comptes peuvent se lire à l'ouverture. */
  async retenirLImport(lecture: LectureDeLaBanque, operations: readonly Operation[]): Promise<void> {
    noteBankImported(this.#page.store, lecture.lus, operations);
    await this.#page.garderLaBanque();
  }

  /** L'utilisateur accepte la lecture à l'ouverture. Faux si l'appareil refuse de l'enregistrer. */
  async accepterLOuverture(): Promise<boolean> {
    acceptBankOpening(this.#page.store, this.#page.ledger, todayISO(), Date.now());
    return this.#page.garderLaBanque();
  }

  /** Il la coupe ; celle qui est en cours s'arrête. */
  async couperLOuverture(): Promise<boolean> {
    this.arreterLOuverture();
    stopBankOpening(this.#page.store);
    return this.#page.garderLaBanque();
  }

  /** Il ferme le message de ce qui est arrivé. */
  async fermerLArrivee(): Promise<void> {
    dismissBankArrivals(this.#page.store);
    await this.#page.garderLaBanque();
  }

  /**
   * Les données viennent de se montrer : si le cœur dit qu'il faut lire, lit et importe, sans geste ni aperçu (#1011).
   * Interrompue — verrou, autre jeu, coupure, geste sur la banque, arrière-plan —, elle n'écrit rien dans les données.
   */
  async lireALOuverture(): Promise<void> {
    const { store, ledger, montree } = this.#page;
    if (!isNative || !montree || document.hidden || this.#enArrierePlan || this.enCours || this.#ouverture || this.#apercu || this.aImporter) return;
    const plans = bankOpeningPlan(store, ledger, todayISO(), Date.now());
    this.relire(); // ce qui se dit dépend aussi du temps passé
    if (!plans.length) return;
    const arret = (this.#ouverture = new AbortController());
    this.litALOuverture = true;
    try {
      noteBankReadingStart(store, Date.now());
      // Sans l'heure gardée, elle repartirait à chaque ouverture : refusée, rien ne part.
      if (!(await this.#page.garderLaBanque())) return;
      arret.signal.throwIfAborted();
      const { outcomes } = await readBankAccounts(store, plans, { signal: arret.signal, fetch: appelDeLaBanque });
      arret.signal.throwIfAborted();
      if (!this.#page.montree || this.#page.store !== store) return;
      const now = Date.now();
      try {
        this.#page.importerSansEcran((suivre) => importBankOpening(store, outcomes, now, suivre));
      } catch (err) {
        noteBankOpeningFailure(store, outcomes, now, messageEchecImport(err));
      }
      await this.#page.garderLaBanque();
    } catch (err) {
      if (!arret.signal.aborted) throw err;
    } finally {
      if (this.#ouverture === arret) this.arreterLOuverture();
    }
  }

  /** Retire une banque, ou tout. Interrompu, hors ligne, ou l'avertissement pas accepté — rien ne part alors —, tout s'efface quand même de l'appareil. */
  async retirer(bank: BankName | 'all'): Promise<{ stillOpen: Array<BankName & { failure: BankFailure }>; garde: boolean }> {
    const { store } = this.#page;
    this.arreterLOuverture();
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
