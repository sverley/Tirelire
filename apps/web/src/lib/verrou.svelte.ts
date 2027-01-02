/**
 * Ce qui passe avant tout le reste (D107, #909) : protéger l'appareil au premier lancement, ou choisir de s'en passer (#983), et
 * l'ouvrir ensuite à chaque chargement de la page ; sans chiffrement, il s'ouvre de lui-même. Les écrans sont dans `views/Protection.svelte` ; ce qui se garde, dans `protection.ts`.
 *
 * L'écran verrouillé sert aussi à la page qui s'est verrouillée après avoir ouvert un profil (#906) : elle garde ce qui était
 * en cours, sans rien en montrer, et l'ouvrir de nouveau le rend.
 *
 * Les mêmes écrans protègent plus tard un appareil qui ne l'est pas, dans Réglages (`depuisReglages`).
 *
 * Tant que la page n'a ouvert aucun profil, et que l'utilisateur n'a pas choisi de s'en passer, elle n'est que cela : elle ne lit des données que la liste de ce qui peut se
 * copier, et ne les montre, ne les change ni ne les efface que par les gestes d'ici. Le secret de la passkey et le code
 * ne sont que dans la mémoire de la page, le temps de protéger ou d'ouvrir ; seul le code neuf s'affiche.
 * Un code donné (#1060) ne s'affiche pas.
 */
import { isRescueCode, nomDeLaCopie, profileOpeners, ProfileRefused, todayISO, type ProfileOpener, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { AutresPagesOuvertes, PATIENCE } from './base';
import { demanderLaPasskey, nomDeProtection, passkeyPossible, proposerAuGestionnaire } from './passkey';
import { AppareilProtege, lireLesProfils } from './profil';
import { DejaProtege, lireLesCopies, sansChiffrementChoisie } from './protection';
import { clesDesSecrets, enregistrerChiffre } from './fichierChiffre';
import { dire, SecretsNeufs } from './secretsNeufs.svelte';
import type { Raison } from './veille.svelte';

/** Les écrans : au premier lancement, la passkey — celle de qui a déjà Tirelire ailleurs (`ailleurs`, #927) —, le code — neuf, ou, là où il protège seul, celui que l'on a (`saisie`, #1060) —, puis la copie s'il y a des données ; ensuite, le verrou. `sans` : ce que veut dire se passer de protection (#983). `panne` : la base ne s'ouvre pas. */
export type Ecran = 'passkey' | 'ailleurs' | 'code' | 'saisie' | 'copie' | 'sans' | 'verrouille' | 'panne';

/** Ce que le verrou demande à l'application. */
interface Application {
  page: 'ouverture' | 'protection' | 'active' | 'attente';
  proteger(secrets: ProfileSecrets, nomDeLaPasskey?: string): Promise<void>;
  /** Ce qui retrouve les données par la passkey, une fois l'appareil protégé. */
  readonly arrivee: { partir(secret: Uint8Array, adresse: string): Promise<void> };
  ouvrirProfil(secret: ProfileSecret, o: { listeLisible: boolean }): Promise<void>;
  /** La page s'est-elle verrouillée après avoir ouvert un profil ? */
  readonly verrouillee: boolean;
  /** Ouvre de nouveau ce qu'elle tenait. */
  rouvrir(secret: ProfileSecret): Promise<void>;
  ouvertPar(moyen: ProfileOpener): void;
  /** Efface tout ce que l'appareil garde, et ce que la page tenait de lui. */
  effacerLAppareil(): Promise<void>;
  /** Ouvre l'appareil sans chiffrement ; `choisir` : en retient d'abord le choix. */
  ouvrirSansChiffrement(choisir?: boolean): Promise<void>;
  /** Écrit aussitôt ce qui attendait de l'être ; faux si le navigateur le refuse. */
  ecrireMaintenant(): Promise<boolean>;
  montrerLaProtection(quoi: 'faite'): void;
  repartirAuVerrou(): Promise<void>;
}

const RIEN = 'Rien n’a changé.';

export class Verrou extends SecretsNeufs<'protection' | 'ouverture' | 'effacement' | 'copie'> {
  ecran = $state<Ecran>('passkey');
  /** La base se fait attendre : d'autres pages de Tirelire sont à fermer. */
  baseAttendue = $state(false);
  /** Les jeux gardés en clair, à copier avant de protéger. */
  copies = $state.raw<Array<{ id: string; nom: string }>>([]);
  /** Verrouillée : une protection de l'appareil a-t-elle une passkey, et la page peut-elle la demander ? */
  parPasskey = $state(false);
  /** L'entrée de qui a perdu la passkey et le code est dépliée. */
  perdu = $state(false);
  /** Pourquoi la page s'est verrouillée ; rien au chargement. */
  raison = $state.raw<Raison | undefined>(undefined);

  /** L'adresse du relais où chercher une fois l'appareil protégé, montrée avec son avertissement ; vide : rien ne se demande (#927). */
  private aChercher = '';
  /** Le dernier geste demandait-il de chercher ensuite ? */
  demanderAuRelais = $state(false);

  /** Une copie est partie de cette page, que ce code et cette passkey ouvrent, même si elle ne protège rien (#905). */
  private copieFaite = false;
  /** L'application est ouverte, sans chiffrement, et l'on protège l'appareil depuis Réglages (#983). */
  depuisReglages = $state(false);
  /** Le code qui protégera a été donné, et non tiré (#1060) : les écrans ne disent pas qu'on vient de le garder. */
  codeRepris = $state(false);
  /** L'écran d'où l'on vient donner son code (#1060). */
  private avantSaisie: Ecran = 'passkey';
  /** L'écran où revenir si l'on renonce à se passer de protection. */
  private avantSans: Ecran = 'passkey';

  constructor(private readonly app: Application) {
    super();
  }

  protected passerAuCode(): void {
    // Renoncé, ou parti ailleurs, pendant que la fenêtre du système était ouverte : ce qu'elle rend ne sert à rien.
    if (this.app.page === 'active' && !this.depuisReglages) return this.oublier();
    this.ecran = 'code';
  }

  /** Au chargement de la page : quel écran ? Attend la base aussi longtemps qu'il faut, et le dit. */
  async demarrer(): Promise<void> {
    const attente = setTimeout(() => (this.baseAttendue = true), PATIENCE);
    let ouvert = false;
    try {
      ouvert = await this.situer();
    } catch (err) {
      this.ecran = 'panne';
      this.avis = dire(err);
    } finally {
      clearTimeout(attente);
      this.baseAttendue = false;
    }
    if (!ouvert) this.app.page = 'protection';
  }

  /** L'appareil est-il protégé ? Tout ce que la page tenait d'une protection à faire s'en va. Sans chiffrement par choix, l'application s'ouvre : rend vrai. */
  private async situer(avis = ''): Promise<boolean> {
    const profils = await lireLesProfils();
    if (!profils.length && (await sansChiffrementChoisie())) {
      this.oublier();
      await this.app.ouvrirSansChiffrement();
      return true;
    }
    const copies = profils.length ? [] : (await lireLesCopies()).map(({ id, nom }) => ({ id, nom }));
    this.oublier();
    this.raison = undefined;
    this.avis = avis;
    this.copies = copies;
    this.parPasskey = passkeyPossible() && profils.some(({ closed }) => aUnePasskey(closed));
    this.ecran = profils.length ? 'verrouille' : 'passkey';
    return false;
  }

  private oublier(): void {
    this.oublierLesSecrets();
    this.perdu = this.copieFaite = this.codeRepris = false;
    this.aChercher = '';
  }

  recommencer(): Promise<void> {
    return this.faire('ouverture', async () => void (await this.situer()));
  }

  // ── Sans chiffrement (#983) ──────────────────────────────────────────────────────────────────

  /** Montre ce que se passer de protection veut dire ; rien n'est encore choisi. */
  versSans(): void {
    if (this.occupe) return;
    this.avantSans = this.ecran;
    this.avis = '';
    this.ecran = 'sans';
  }

  /** L'écran d'avant, avec le même code s'il était montré. */
  quitterSans(): void {
    this.avis = '';
    this.ecran = this.avantSans;
  }

  /** Confirmé : le choix se retient, et l'application s'ouvre. Refusé, l'écran reste. */
  continuerSans(): Promise<void> {
    return this.faire('ouverture', () =>
      this.siEnClair(async () => {
        await this.app.ouvrirSansChiffrement(true);
        this.oublier();
      }),
    );
  }

  /** Les écrans du premier lancement, dans Réglages : l'appareil est sans chiffrement, et l'application reste ouverte derrière. */
  protegerDepuisReglages(): Promise<void> {
    return this.faire('ouverture', async () => {
      const copies = (await lireLesCopies()).map(({ id, nom }) => ({ id, nom }));
      this.oublier();
      this.copies = copies;
      this.ecran = 'passkey';
      this.depuisReglages = true;
    });
  }

  /** Renoncer, ou quitter Réglages : l'appareil reste sans chiffrement. Ce qui est déjà en train de se protéger s'achève. */
  renoncer(): void {
    if (!this.depuisReglages || this.occupe === 'protection') return;
    this.oublier();
    this.depuisReglages = false;
  }

  // ── « J'ai déjà Tirelire ailleurs » (#927) ──────────────────────────────────────────────────

  versAilleurs(): void {
    this.revenir();
    this.ecran = 'ailleurs';
  }

  /** Retour au premier écran, tel qu'il était. */
  revenir(): void {
    this.avis = this.aChercher = '';
    this.echoue = '';
    this.sansPasskey = passkeyPossible() ? undefined : { raison: 'page' };
    this.ecran = 'passkey';
  }

  /** Demande la passkey qui protégera aussi cet appareil. `adresse` : le relais où elle retrouvera les données ensuite ; vide, il ne sera rien demandé. */
  prendreLaPasskey(adresse: string): Promise<void> {
    this.aChercher = adresse.trim();
    this.demanderAuRelais = !!this.aChercher;
    return this.choisir();
  }

  /** Une passkey neuve ne retrouverait rien : il ne sera rien demandé au relais. */
  creerPlutot(): Promise<void> {
    this.aChercher = '';
    return this.creer();
  }

  // ── Un code que l'on a déjà (#1060) ─────────────────────────────────────────────────────────

  versSaisie(): void {
    if (this.occupe) return;
    this.avantSaisie = this.ecran;
    this.avis = '';
    this.ecran = 'saisie';
  }

  /** Le choix d'où l'on vient, tel qu'il était ; le code donné s'oublie. */
  quitterSaisie(): void {
    if (this.occupe) return;
    this.code = this.avis = '';
    this.codeRepris = false;
    this.ecran = this.avantSaisie;
  }

  /** Ce code protège seul, à la place d'un neuf. Rien ici ne dit s'il a déjà servi : sa forme seule se vérifie. */
  donner(tape: string): Promise<void> {
    if (this.occupe) return Promise.resolve();
    if (!isRescueCode(tape)) {
      this.avis = `Ce n’est pas un code de secours de Tirelire : vérifiez qu’il est recopié en entier. ${RIEN}`;
      return Promise.resolve();
    }
    // Rangé comme un code neuf, pour le gestionnaire de mots de passe : il n'a que des lettres et des chiffres, par quatre.
    this.code = tape.toUpperCase().replace(/[^0-9A-Z]/g, '').match(/.{4}/g)!.join('-');
    this.nom ||= nomDeProtection();
    this.passkey = this.nomDeLaPasskey = undefined;
    this.avecPasskey = false;
    this.codeRepris = true;
    return this.garder();
  }

  // ── Protéger ────────────────────────────────────────────────────────────────────────────────

  /** Le code est gardé : la copie s'il y a des données, sinon protéger. */
  async garder(): Promise<void> {
    if (this.occupe) return;
    if (!this.copies.length) return this.proteger();
    this.avis = '';
    this.ecran = 'copie';
  }

  /** Une copie du jeu, tel qu'il s'ouvrirait, chiffrée : le code et la passkey d'ici l'ouvrent, et la clé du jeu. Elle ne se date pas : rien de ce qui est gardé ne change (#818). */
  copier(id: string): Promise<void> {
    return this.faire('copie', async () => {
      if (this.depuisReglages && !(await this.app.ecrireMaintenant())) throw new Error('Votre navigateur refuse d’enregistrer vos dernières modifications : cette copie ne les aurait pas. Enregistrez plutôt une copie depuis « Données », ci-dessus.');
      const copie = await this.siEnClair(async () => (await lireLesCopies()).find((c) => c.id === id));
      if (!copie) return;
      await enregistrerChiffre(nomDeLaCopie(todayISO(), copie.nom), copie.octets, [...clesDesSecrets(this.secrets), ...copie.cles]);
      this.copieFaite = true;
    });
  }

  /** Refusé, l'écran reste, et recommencer reprend avec la même passkey et le même code. */
  proteger(): Promise<void> {
    return this.faire('protection', async () => {
      const { code, nom, passkey, aChercher } = this;
      await this.siEnClair(async () => {
        await this.app.proteger(this.secrets, this.nomDeLaPasskey);
        proposerAuGestionnaire(nom, code);
        this.oublier();
        if (this.depuisReglages) this.app.montrerLaProtection('faite');
        this.depuisReglages = false;
        // Le premier envoi : rien n'est parti avant que l'appareil soit protégé (I7).
        if (passkey && aChercher) void this.app.arrivee.partir(passkey, aChercher);
      });
    });
  }

  /** Fait, ou montre l'écran verrouillé si une autre page a protégé l'appareil entre-temps. */
  private async siEnClair<T>(faire: () => Promise<T>): Promise<T | undefined> {
    try {
      return await faire();
    } catch (err) {
      if (!(err instanceof DejaProtege) && !(err instanceof AppareilProtege)) throw err;
      const { depuisReglages } = this;
      // Un code donné ouvre toujours ce qu'il ouvrait (#1060) : il ne se dit ni inutile, ni à jeter.
      const duCode = !this.code
        ? '.'
        : this.codeRepris
          ? ` : le code que vous avez donné ici n’a pas servi à protéger cet appareil. Il ouvre toujours ce qu’il ouvrait déjà${this.copieFaite ? ', et la copie que vous venez d’enregistrer' : ''}.`
          : ` : le code que vous venez de voir ici ${this.copieFaite ? 'n’ouvre pas cet appareil, mais il ouvre la copie que vous venez d’enregistrer. Gardez-le pour cette copie.' : 'n’ouvre rien, ne le gardez pas.'}`;
      await this.situer(`Tirelire vient d’être protégé depuis une autre page de ce navigateur. Ouvrez-le avec la passkey ou le code que cette autre page vous a donnés${duCode}`);
      this.depuisReglages = false;
      if (depuisReglages) await this.app.repartirAuVerrou();
      return undefined;
    }
  }

  // ── Se verrouiller ──────────────────────────────────────────────────────────────────────────

  /** La page montre l'écran verrouillé. `fermee` : la protection, telle que la page la connaît ; l'appareil peut en avoir une autre. */
  verrouiller(raison: Raison, fermee: unknown): void {
    this.oublier();
    this.raison = raison;
    this.parPasskey = passkeyPossible() && aUnePasskey(fermee);
    this.ecran = 'verrouille';
    void lireLesProfils()
      .then((profils) => {
        if (this.app.verrouillee && profils.length) this.parPasskey = passkeyPossible() && profils.some(({ closed }) => aUnePasskey(closed));
      })
      .catch(() => undefined);
  }

  // ── Ouvrir ──────────────────────────────────────────────────────────────────────────────────

  ouvrirParPasskey(): Promise<void> {
    return this.faire('passkey', async () => {
      const r = await demanderLaPasskey();
      if ('secret' in r) return this.ouvrir({ passkey: r.secret });
      this.avis =
        r.refus === 'sans-secret'
          ? `Cette passkey ne donne pas à Tirelire de quoi s’ouvrir. Essayez-en une autre, ou le code de secours. ${RIEN}`
          : `Rien ne s’est ouvert : la fenêtre s’est fermée, ou aucune passkey de Tirelire n’a été trouvée. Recommencez, ou essayez le code de secours. ${RIEN}`;
    });
  }

  ouvrirParCode(code: string): Promise<void> {
    return this.faire('ouverture', () => this.ouvrir({ code }));
  }

  private async ouvrir(secret: ProfileSecret): Promise<void> {
    this.occupe = 'ouverture';
    try {
      await (this.app.verrouillee ? this.app.rouvrir(secret) : this.app.ouvrirProfil(secret, { listeLisible: true }));
      this.oublier();
      this.app.ouvertPar('code' in secret ? 'code' : 'passkey');
    } catch (err) {
      // Verrouillée encore, la page tient toujours ce qu'elle avait ouvert.
      if (err instanceof AutresPagesOuvertes || this.app.verrouillee) throw err;
      const profils = await lireLesProfils().catch(() => undefined);
      if (profils && !profils.length) return void (await this.situer('Ce que cet appareil gardait a été effacé depuis une autre page de Tirelire. Protégez-le de nouveau pour vous en servir.'));
      // Ouvert, puis arrêté par ce qui ne se lit pas : la liste, sans laquelle aucun jeu ne s'ouvre.
      const liste = err instanceof ProfileRefused && err.reason.startsWith('donnee-');
      this.perdu ||= liste;
      throw liste ? new Error(`Votre passkey ou votre code est le bon, mais la liste de vos jeux de données ne se lit pas. ${err.message}`) : err;
    }
  }

  // ── Passkey et code perdus ──────────────────────────────────────────────────────────────────

  /** Efface de l'appareil ce qu'il garde, une fois confirmé ; la page repart au premier lancement. */
  effacer(): Promise<void> {
    return this.faire('effacement', async () => {
      if (!confirm('Effacer de cet appareil tout ce que Tirelire y garde ?\nVos jeux de données, leurs réglages et leurs clés partent, avec la passkey et le code qui les ouvraient. C’est sans retour : sans autre appareil relié ni copie enregistrée, tout sera perdu.')) return;
      await this.app.effacerLAppareil();
      await this.situer('Ce que Tirelire gardait sur cet appareil est effacé.');
    });
  }
}

/** D'une clé abîmée ou plus récente, on ne sait pas : la passkey se propose quand même. */
function aUnePasskey(closed: unknown): boolean {
  try {
    return profileOpeners(closed).includes('passkey');
  } catch {
    return true;
  }
}
