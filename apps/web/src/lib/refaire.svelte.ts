/**
 * Refaire la protection de l'appareil, d'un profil ouvert (D107, #906) : une nouvelle passkey et un nouveau code. Rien ne
 * change avant « J'ai gardé ce code » ; y renoncer, quitter Réglages ou recharger la page laisse l'ancienne valoir. Tout
 * se passe dans la section « Protection » de Réglages (`SectionProtection.svelte`) ; ce qui se garde, dans `protection.ts`.
 */
import type { ProfileSecrets } from '@tirelire/core';
import { proposerAuGestionnaire } from './passkey';
import { ouvreDeja, ProtectionRefaite } from './protection';
import { dire, SecretsNeufs } from './secretsNeufs.svelte';

/** Ce que ce geste demande à l'application. */
interface Application {
  /** Relit la protection que l'appareil garde, et la rend. */
  protectionGardee(): Promise<unknown>;
  refaireLaProtection(secrets: ProfileSecrets, depart: unknown, nomDeLaPasskey?: string): Promise<void>;
}

export class Refaire extends SecretsNeufs<'protection'> {
  /** Où l'on en est ; rien : le geste n'est pas commencé. */
  etape = $state<'' | 'annonce' | 'passkey' | 'code' | 'fait'>('');
  private depart: unknown;

  constructor(private readonly app: Application) {
    super();
  }

  /** Dit d'abord ce qui change. La protection gardée à cet instant est celle que l'on refait, et aucune autre. */
  commencer(): Promise<void> {
    return this.faire('protection', async () => {
      this.depart = await this.app.protectionGardee();
      this.oublierLesSecrets();
      this.etape = 'annonce';
    });
  }

  continuer(): void {
    this.etape = 'passkey';
  }

  protected passerAuCode(): void {
    // Renoncé pendant que la fenêtre du système était ouverte : ce qu'elle rend ne sert à rien.
    if (this.etape === 'passkey') this.etape = 'code';
    else this.oublierLesSecrets();
  }

  protected override async refuserLaPasskey(passkey: Uint8Array): Promise<string> {
    return (await ouvreDeja(passkey)) ? 'Cette passkey ouvre déjà cet appareil : refaire la protection demande une passkey nouvelle. Créez-en une, ou choisissez-en une autre. Rien n’a changé.' : '';
  }

  /** Le code est gardé : la nouvelle protection remplace l'ancienne. Refusé, l'écran reste, et recommencer reprend avec la même passkey et le même code. */
  garder(): Promise<void> {
    return this.faire('protection', async () => {
      const { nom, code } = this;
      try {
        await this.app.refaireLaProtection(this.secrets, this.depart, this.nomDeLaPasskey);
      } catch (err) {
        if (!(err instanceof ProtectionRefaite)) throw err;
        this.renoncer();
        this.avis = dire(err);
        return;
      }
      proposerAuGestionnaire(nom, code);
      this.oublierLesSecrets();
      this.etape = 'fait';
    });
  }

  /** Renoncer, ou en avoir fini : rien de ce que la page tenait pour ce geste n'y reste. */
  renoncer(): void {
    this.oublierLesSecrets();
    this.depart = undefined;
    this.etape = '';
  }

  /** Réglages est quitté. Ce qui est déjà en train de se garder s'achève, et se dira au retour. */
  quitter(): void {
    if (this.occupe !== 'protection') this.renoncer();
  }
}
