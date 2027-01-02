/**
 * Se donner de quoi ouvrir un appareil : une passkey, créée ou choisie, puis un code neuf (D107). Au premier lancement
 * (`verrou.svelte.ts`, #909) comme pour refaire la protection (`refaire.svelte.ts`, #906), les écrans sont les mêmes
 * (`ChoixDeLaPasskey.svelte`, `CodeNeuf.svelte`). Tout est dans la mémoire de la page, le temps du geste.
 */
import { newRescueCode, type ProfileSecrets } from '@tirelire/core';
import { creerLaPasskey, demanderLaPasskey, nomDeProtection, passkeyPossible, type Reponse } from './passkey';

export const dire = (err: unknown) => (err instanceof Error ? err.message : String(err));

export abstract class SecretsNeufs<Geste extends string> {
  /** Le geste en cours ; aucun autre ne part avant qu'il finisse. */
  occupe = $state<'' | 'passkey' | Geste>('');
  /** Ce qu'il y a à dire du dernier geste. */
  avis = $state('');
  /** Pourquoi le code protégera seul : la page ne peut pas demander de passkey, ou celle-ci n'a pas de secret. `aRetirer` : le nom de celle qui vient de naître pour rien. */
  sansPasskey = $state.raw<{ raison: 'page' | 'sans-secret'; aRetirer?: string } | undefined>(undefined);
  /** Le geste de la passkey qui a échoué : recommencer le refait, lui et pas un autre. */
  echoue = $state<'' | 'creer' | 'choisir'>('');
  /** Le code neuf, montré une fois. */
  code = $state('');
  /** La protection sera-t-elle ouverte aussi par une passkey ? */
  avecPasskey = $state(false);
  /** Le nom de cette protection, pour la fenêtre du système et le gestionnaire de mots de passe. */
  nom = $state('');

  protected passkey: Uint8Array | undefined;
  /** Le nom de la passkey chez le gestionnaire, si Tirelire vient de la créer ; rien si elle a été choisie. */
  protected nomDeLaPasskey: string | undefined;
  /** La passkey vient de naître, et le système n'a pas encore rendu son secret : recommencer la redemande, sans en créer une autre. */
  private aRedemander: Uint8Array | undefined;

  /** L'écran du code paraît. */
  protected abstract passerAuCode(): void;
  /** Pourquoi cette passkey ne convient pas ; rien si elle convient. */
  protected async refuserLaPasskey(_passkey: Uint8Array): Promise<string> {
    return '';
  }

  /** Un geste à la fois. */
  protected async faire(quoi: '' | 'passkey' | Geste, geste: () => Promise<void>): Promise<void> {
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

  protected oublierLesSecrets(): void {
    this.passkey = this.aRedemander = this.nomDeLaPasskey = undefined;
    this.sansPasskey = passkeyPossible() ? undefined : { raison: 'page' };
    this.code = this.nom = this.avis = '';
    this.echoue = '';
    this.avecPasskey = false;
  }

  protected get secrets(): ProfileSecrets {
    const { code, passkey } = this;
    return { code, ...(passkey ? { passkey } : {}) };
  }

  creer(): Promise<void> {
    this.nom ||= nomDeProtection();
    return this.prendre(() => (this.aRedemander ? demanderLaPasskey(this.aRedemander) : creerLaPasskey(this.nom)), this.nom);
  }

  choisir(): Promise<void> {
    return this.prendre(() => demanderLaPasskey());
  }

  /** Après une passkey sans secret, le choix tel qu'il était d'abord (#1072). */
  autrePasskey(): void {
    if (this.occupe || !passkeyPossible()) return;
    this.sansPasskey = undefined;
    this.avis = '';
  }

  private prendre(demander: () => Promise<Reponse>, creee?: string): Promise<void> {
    return this.faire('passkey', async () => {
      const r = await demander();
      if ('secret' in r) {
        const refus = await this.refuserLaPasskey(r.secret);
        if (refus) return void (this.avis = refus);
        this.passkey = r.secret;
        this.nomDeLaPasskey = creee;
        this.avecPasskey = true;
        this.montrerLeCode();
      } else if (r.refus === 'sans-secret') {
        this.sansPasskey = { raison: 'sans-secret', ...(creee ? { aRetirer: creee } : {}) };
        // Rien d'elle ne sert ensuite (#1072) : ni son nom, ni ce qui la redemanderait.
        this.nom = '';
        this.aRedemander = undefined;
        this.echoue = '';
      } else {
        if (creee) this.aRedemander = r.creee;
        this.echoue = creee ? 'creer' : 'choisir';
        this.avis = creee && r.creee
          ? 'La passkey est créée, mais votre appareil ne l’a pas donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti. Recommencez, ou protégez cet appareil par un code seul.'
          : 'Aucune passkey n’a été donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti. Recommencez, ou protégez cet appareil par un code seul.';
      }
    });
  }

  /** Montre le code neuf ; c'est le même tant que le geste n'est pas quitté, ni la page rechargée. */
  montrerLeCode(): void {
    this.nom ||= nomDeProtection();
    this.code ||= newRescueCode();
    this.avis = '';
    this.passerAuCode();
  }
}
