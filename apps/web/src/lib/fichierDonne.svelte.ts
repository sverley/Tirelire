/**
 * Un fichier que l'utilisateur donne, chiffré ou en clair, là où l'application attend un jeu de données ou un budget (#905).
 * En clair, ou ouvert par une clé que la page tient, il suit aussitôt le chemin de l'écran (`suite`). Sinon il attend ici
 * la passkey ou le code qui l'ouvre (`FichierAOuvrir.svelte`). Renoncer, donner un autre fichier ou quitter l'écran
 * l'oublie ; le secret donné ne sert qu'à lui, et ne se garde pas.
 */
import { fileKeyFromSecret, openSealedFile, ProfileRefused, readFileKind, SealedFileRefused, type FileKey, type OpenedFile } from '@tirelire/core';
import { demanderLaPasskey, passkeyPossible } from './passkey';
import { veille } from './veille.svelte';

const RIEN = 'Rien n’a changé.';
/** Ce que l'on dit de l'autre sorte de fichier, et où elle s'ouvre. */
const AILLEURS = {
  dataset: `Ce fichier porte un budget, pas un jeu de données. Il s’ouvre dans Configuration, « Importer un budget (JSON) ». ${RIEN}`,
  budget: `Ce fichier porte un jeu de données, pas un budget. Il s’ouvre dans Réglages, « Importer un fichier… », ou dans Jeux de données, « Créer depuis un fichier… ». ${RIEN}`,
};
const PAS_UN_CODE = `Ce code n’ouvre pas ce fichier : ce n’est pas un code de secours de Tirelire. Vérifiez que vous l’avez recopié en entier. ${RIEN}`;

/**
 * Ce que le choix de fichier filtre. Rien sur Android : `.tirelire` n'y est pas un type connu, et un filtre y griserait
 * ces fichiers ; ce qui est choisi se reconnaît à son contenu.
 */
export const filtre = (types: string): string | undefined => (/android/i.test(navigator.userAgent) ? undefined : `.tirelire,${types}`);

export class FichierDonne {
  /** Le fichier chiffré qui attend son secret, et ce qui peut l'ouvrir ici. `passkeyAilleurs` : une passkey l'ouvre, que cette page ne peut pas demander. */
  demande = $state.raw<{ octets: Uint8Array; passkey: boolean; code: boolean; passkeyAilleurs: boolean } | undefined>(undefined);
  /** Ce qu'il y a à dire du dernier geste. */
  avis = $state('');
  occupe = $state(false);
  /** Change quand le fichier s'oublie : ce qui était en cours pour lui ne fait plus rien. */
  private tour = 0;

  /** `suite` : le chemin du fichier en clair ; `enClair` : l'utilisateur l'a donné ainsi. `nosCles` : tout ce que la page tient. */
  constructor(
    private readonly attendu: 'dataset' | 'budget',
    private readonly suite: (octets: Uint8Array, enClair: boolean) => unknown,
    private readonly nosCles: () => Promise<FileKey[]>,
  ) {}

  /** Prend un fichier ; celui d'avant s'oublie. */
  async prendre(octets: Uint8Array): Promise<void> {
    this.oublier();
    const lu = readFileKind(octets);
    if (lu.kind !== 'sealed') return this.suivre({ kind: lu.kind, bytes: octets }, true);
    await this.ouvrir(octets, this.nosCles, (err) => {
      const passkeyAilleurs = lu.openers.includes('passkey') && !passkeyPossible();
      const demande = { octets, passkey: lu.openers.includes('passkey') && !passkeyAilleurs, code: lu.openers.includes('code'), passkeyAilleurs };
      if (['aucune-cle', 'mauvais-secret'].includes(err.reason) && (demande.passkey || demande.code)) this.demande = demande;
      else this.avis = err.message;
    });
  }

  parCode(code: string): Promise<void> {
    return this.ouvrirLaDemande(async () => {
      try {
        return { code: fileKeyFromSecret({ code }) };
      } catch (err) {
        if (err instanceof ProfileRefused) return PAS_UN_CODE;
        throw err;
      }
    });
  }

  parPasskey(): Promise<void> {
    return this.ouvrirLaDemande(async () => {
      const r = await demanderLaPasskey();
      if ('secret' in r) return { passkey: fileKeyFromSecret({ passkey: r.secret }) };
      const ouLeCode = this.demande?.code ? ', ou essayez le code de secours' : '';
      return r.refus === 'sans-secret'
        ? `Cette passkey ne donne pas à Tirelire de quoi ouvrir un fichier. Essayez-en une autre${ouLeCode}. ${RIEN}`
        : `Rien ne s’est ouvert : la fenêtre s’est fermée, ou aucune passkey de Tirelire n’a été trouvée. Recommencez${ouLeCode}. ${RIEN}`;
    });
  }

  oublier(): void {
    this.tour++;
    this.demande = undefined;
    this.avis = '';
    this.occupe = false;
  }

  /** Ouvre le fichier qui attend avec la clé que `demander` obtient, ou dit pourquoi il n'en a pas ; il attend encore tant que rien ne l'ouvre. */
  private async ouvrirLaDemande(demander: () => Promise<FileKey | string>): Promise<void> {
    const { demande, tour } = this;
    if (!demande || this.occupe) return;
    this.occupe = true;
    this.avis = '';
    const cle = await demander();
    if (tour !== this.tour) return;
    if (typeof cle === 'string') {
      this.occupe = false;
      this.avis = cle;
      return;
    }
    await this.ouvrir(demande.octets, async () => [cle], (err) => {
      if (err.reason === 'abime') this.demande = undefined; // aucun autre secret n'y changerait rien
      this.avis = err.message;
    });
  }

  private async ouvrir(octets: Uint8Array, cles: () => Promise<FileKey[]>, refuse: (err: SealedFileRefused) => void): Promise<void> {
    const { tour } = this;
    this.occupe = true;
    let ouvert: OpenedFile;
    try {
      ouvert = await openSealedFile(octets, await cles());
    } catch (err) {
      if (tour !== this.tour) return;
      this.occupe = false;
      if (!(err instanceof SealedFileRefused)) throw err;
      return refuse(err);
    }
    if (tour !== this.tour) return;
    this.oublier();
    await this.suivre(ouvert, false);
  }

  private async suivre({ kind, bytes }: OpenedFile, enClair: boolean): Promise<void> {
    const { tour } = this;
    // Verrouillée entre-temps, la page n'en montre rien et ne demande rien : il se prend une fois ouverte (#906).
    if (veille.ferme) await veille.quandOuvert();
    if (tour !== this.tour) return;
    if (kind === (this.attendu === 'dataset' ? 'budget' : 'dataset')) this.avis = AILLEURS[this.attendu];
    else await this.suite(bytes, enClair);
  }
}
