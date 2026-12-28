/**
 * Ce qui passe avant tout le reste (D107, #909) : protéger l'appareil au premier lancement, l'ouvrir ensuite à chaque
 * chargement de la page. Les écrans sont dans `views/Protection.svelte` ; ce qui se garde, dans `protection.ts`.
 *
 * Tant que la page n'a ouvert aucun profil, elle n'est que cela : elle ne lit des données que la liste de ce qui peut se
 * copier, et ne les montre, ne les change ni ne les efface que par les gestes d'ici. Le secret de la passkey et le code
 * ne sont que dans la mémoire de la page, le temps de protéger ou d'ouvrir ; seul le code neuf s'affiche.
 */
import { newRescueCode, nomDeLaCopie, profileOpeners, ProfileRefused, todayISO, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { AutresPagesOuvertes, PATIENCE } from './base';
import { creerLaPasskey, demanderLaPasskey, nomDeProtection, passkeyPossible, proposerAuGestionnaire, type Reponse } from './passkey';
import { AppareilProtege, lireLesProfils } from './profil';
import { DejaProtege, effacerLeSeulProfil, lireLesCopies } from './protection';
import { clesDesSecrets, enregistrerChiffre } from './fichierChiffre';

/** Les écrans : au premier lancement, la passkey, le code, puis la copie s'il y a des données ; ensuite, le verrou. `panne` : la base ne s'ouvre pas. */
export type Ecran = 'passkey' | 'code' | 'copie' | 'verrouille' | 'panne';

/** Ce que le verrou demande à l'application. */
interface Application {
  page: 'ouverture' | 'protection' | 'active' | 'attente';
  proteger(secrets: ProfileSecrets): Promise<void>;
  ouvrirProfil(secret: ProfileSecret, o: { listeLisible: boolean }): Promise<void>;
}

const RIEN = 'Rien n’a changé.';
const dire = (err: unknown) => (err instanceof Error ? err.message : String(err));

export class Verrou {
  ecran = $state<Ecran>('passkey');
  /** Le geste en cours ; aucun autre ne part avant qu'il finisse. */
  occupe = $state<'' | 'passkey' | 'protection' | 'ouverture' | 'effacement' | 'copie'>('');
  /** Ce qu'il y a à dire du dernier geste. */
  avis = $state('');
  /** La base se fait attendre : d'autres pages de Tirelire sont à fermer. */
  baseAttendue = $state(false);
  /** Les jeux gardés en clair, à copier avant de protéger. */
  copies = $state.raw<Array<{ id: string; nom: string }>>([]);
  /** Pourquoi le code protégera seul : la page ne peut pas demander de passkey, ou celle-ci n'a pas de secret. `aRetirer` : le nom de celle qui vient de naître pour rien. */
  sansPasskey = $state.raw<{ raison: 'page' | 'sans-secret'; aRetirer?: string } | undefined>(undefined);
  /** Le geste de la passkey qui a échoué : recommencer le refait, lui et pas un autre, et le code seul se propose à côté. */
  echoue = $state<'' | 'creer' | 'choisir'>('');
  /** Le code neuf, montré une fois. */
  code = $state('');
  /** La protection sera-t-elle ouverte aussi par une passkey ? */
  avecPasskey = $state(false);
  /** Le nom de cette protection, pour la fenêtre du système et le gestionnaire de mots de passe. */
  nom = $state('');
  /** Verrouillée : une protection de l'appareil a-t-elle une passkey, et la page peut-elle la demander ? */
  parPasskey = $state(false);
  /** L'entrée de qui a perdu la passkey et le code est dépliée. */
  perdu = $state(false);

  private passkey: Uint8Array | undefined;
  /** Une copie est partie de cette page, que ce code et cette passkey ouvrent, même si elle ne protège rien (#905). */
  private copieFaite = false;
  /** La passkey vient de naître, et le système n'a pas encore rendu son secret : recommencer la redemande, sans en créer une autre. */
  private aRedemander: Uint8Array | undefined;

  constructor(private readonly app: Application) {}

  /** Au chargement de la page : quel écran ? Attend la base aussi longtemps qu'il faut, et le dit. */
  async demarrer(): Promise<void> {
    const attente = setTimeout(() => (this.baseAttendue = true), PATIENCE);
    try {
      await this.situer();
    } catch (err) {
      this.ecran = 'panne';
      this.avis = dire(err);
    } finally {
      clearTimeout(attente);
      this.baseAttendue = false;
    }
    this.app.page = 'protection';
  }

  /** L'appareil est-il protégé ? Tout ce que la page tenait d'une protection à faire s'en va. */
  private async situer(avis = ''): Promise<void> {
    const profils = await lireLesProfils();
    const copies = profils.length ? [] : (await lireLesCopies()).map(({ id, nom }) => ({ id, nom }));
    this.oublier();
    this.avis = avis;
    this.copies = copies;
    this.parPasskey = passkeyPossible() && profils.some(({ closed }) => aUnePasskey(closed));
    this.sansPasskey = passkeyPossible() ? undefined : { raison: 'page' };
    this.ecran = profils.length ? 'verrouille' : 'passkey';
  }

  private oublier(): void {
    this.passkey = this.aRedemander = this.sansPasskey = undefined;
    this.code = this.nom = this.avis = '';
    this.echoue = '';
    this.avecPasskey = this.perdu = this.copieFaite = false;
  }

  /** Un geste à la fois. */
  private async faire(quoi: Verrou['occupe'], geste: () => Promise<void>): Promise<void> {
    if (this.occupe) return;
    this.occupe = quoi;
    this.avis = '';
    try {
      await geste();
    } catch (err) {
      this.avis = dire(err);
    } finally {
      this.occupe = '';
    }
  }

  recommencer(): Promise<void> {
    return this.faire('ouverture', () => this.situer());
  }

  // ── Protéger ────────────────────────────────────────────────────────────────────────────────

  creer(): Promise<void> {
    this.nom ||= nomDeProtection();
    return this.prendre(() => (this.aRedemander ? demanderLaPasskey(this.aRedemander) : creerLaPasskey(this.nom)), this.nom);
  }

  choisir(): Promise<void> {
    return this.prendre(() => demanderLaPasskey());
  }

  private prendre(demander: () => Promise<Reponse>, creee?: string): Promise<void> {
    return this.faire('passkey', async () => {
      const r = await demander();
      if ('secret' in r) {
        this.passkey = r.secret;
        this.avecPasskey = true;
        this.montrerLeCode();
      } else if (r.refus === 'sans-secret') {
        this.sansPasskey = { raison: 'sans-secret', ...(creee ? { aRetirer: creee } : {}) };
      } else {
        if (creee) this.aRedemander = r.creee;
        this.echoue = creee ? 'creer' : 'choisir';
        this.avis = creee && r.creee
          ? 'La passkey est créée, mais votre appareil ne l’a pas donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti. Recommencez, ou protégez cet appareil par un code seul.'
          : 'Aucune passkey n’a été donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti. Recommencez, ou protégez cet appareil par un code seul.';
      }
    });
  }

  /** Montre le code neuf ; c'est le même tant que la page n'est pas rechargée. */
  montrerLeCode(): void {
    this.nom ||= nomDeProtection();
    this.code ||= newRescueCode();
    this.avis = '';
    this.ecran = 'code';
  }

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
      const copie = await this.siEnClair(async () => (await lireLesCopies()).find((c) => c.id === id));
      if (!copie) return;
      const { code, passkey } = this;
      await enregistrerChiffre(nomDeLaCopie(todayISO(), copie.nom), copie.octets, [...clesDesSecrets({ code, ...(passkey ? { passkey } : {}) }), ...copie.cles]);
      this.copieFaite = true;
    });
  }

  /** Refusé, l'écran reste, et recommencer reprend avec la même passkey et le même code. */
  proteger(): Promise<void> {
    return this.faire('protection', async () => {
      const { code, nom, passkey } = this;
      await this.siEnClair(async () => {
        await this.app.proteger({ code, ...(passkey ? { passkey } : {}) });
        proposerAuGestionnaire(nom, code);
        this.oublier();
      });
    });
  }

  /** Fait, ou montre l'écran verrouillé si une autre page a protégé l'appareil entre-temps. */
  private async siEnClair<T>(faire: () => Promise<T>): Promise<T | undefined> {
    try {
      return await faire();
    } catch (err) {
      if (!(err instanceof DejaProtege) && !(err instanceof AppareilProtege)) throw err;
      await this.situer(
        `Tirelire vient d’être protégé depuis une autre page de ce navigateur. Ouvrez-le avec la passkey ou le code que cette autre page vous a donnés : le code que vous venez de voir ici ${
          this.copieFaite ? 'n’ouvre pas cet appareil, mais il ouvre la copie que vous venez d’enregistrer. Gardez-le pour cette copie.' : 'n’ouvre rien, ne le gardez pas.'
        }`,
      );
      return undefined;
    }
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
      await this.app.ouvrirProfil(secret, { listeLisible: true });
      this.oublier();
    } catch (err) {
      if (err instanceof AutresPagesOuvertes) throw err;
      const profils = await lireLesProfils().catch(() => undefined);
      if (profils && !profils.length) return this.situer('Ce que cet appareil gardait a été effacé depuis une autre page de Tirelire. Protégez-le de nouveau pour vous en servir.');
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
      await effacerLeSeulProfil();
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
