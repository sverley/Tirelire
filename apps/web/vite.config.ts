import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { versionConstruite } from './src/lib/version';
import { greffonDesMots } from '../../packages/core/mots-de-l-ecran';

// `--base` (ou TIRELIRE_BASE) permet de servir le site depuis un sous-dossier d'un hébergement.
const base = process.env.TIRELIRE_BASE ?? '/';

/**
 * `TIRELIRE_APK=1` construit le contenu de l'APK (job `android` de `ci.yml`), sans elle, le site (#896).
 * Dans l'APK, l'interface est déjà sur l'appareil : un service worker n'y sert pas le hors-ligne, et
 * montrerait l'interface d'avant après une mise à jour. L'APK n'en inscrit donc pas, et son `sw.js` retire
 * celui d'un APK d'avant.
 */
const apk = process.env.TIRELIRE_APK === '1';

const retraitDuServiceWorker: Plugin = {
  name: 'tirelire-retrait-du-service-worker',
  apply: () => apk,
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(new URL('./src/service-worker-retrait.js', import.meta.url), 'utf8') });
  },
};

/** La page de retour de la banque (#1004), en un seul fichier : son script et son style, nommés par leur empreinte dans sa règle. */
function assemblerLaPageDeRetour(): string {
  const lire = (nom: string) => readFileSync(new URL(`./src/page-de-retour/${nom}`, import.meta.url), 'utf8');
  const [js, css] = [lire('banque.js'), lire('banque.css')];
  const empreinte = (texte: string) => `sha256-${createHash('sha256').update(texte).digest('base64')}`;
  const poser: Record<string, string> = { '%EMPREINTE_JS%': empreinte(js), '%EMPREINTE_CSS%': empreinte(css), '%JS%': js, '%CSS%': css };
  return lire('banque.html').replace(/%[A-Z_]+%/g, (nom) => poser[nom] ?? nom);
}

/** Le site la sert à côté de l'application ; l'APK, à qui elle rend la main, ne la porte pas. */
const pageDeRetour: Plugin = {
  name: 'tirelire-page-de-retour',
  apply: () => !apk,
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'banque.html', source: assemblerLaPageDeRetour() });
  },
};

/** Le commit d'une construction locale, s'il se lit ; rien n'est inventé sinon (#142). */
function commitLocal(): string | undefined {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Les navigations que le service worker laisse au serveur, au lieu d'y répondre par la page de
 * l'application : les sous-dossiers `pr-<numéro>` sous `racine`, la base du site. À la racine de la
 * recette, la version de développement a pour portée toute la recette ; sans cela, elle servirait sa
 * propre page à la place de chaque aperçu, qui doit rester servi par lui-même, avec son service
 * worker (#233). Et la page de retour de la banque, que le serveur sert toujours lui-même (#1004).
 */
export function navigationsLaisséesAuServeur(racine: string): RegExp[] {
  const préfixe = (racine.endsWith('/') ? racine : `${racine}/`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [new RegExp(`^${préfixe}pr-[1-9][0-9]*(?:[/?]|$)`), new RegExp(`^${préfixe}banque\\.html(?:\\?|$)`)];
}

export default defineConfig({
  base,
  // La version que ce code exécutera, fixée ici : ce que l'application affiche (#142, `version.ts`).
  define: {
    __TIRELIRE_VERSION__: JSON.stringify(versionConstruite(process.env, commitLocal)),
    // L'adresse du site de référence, d'où l'APK propose l'adresse de retour de la banque (#1004) ; rien sur le site, qui n'en propose pas.
    __TIRELIRE_SITE_URL__: JSON.stringify(apk ? (process.env.TIRELIRE_SITE_URL ?? '') : ''),
  },
  plugins: [
    svelte(),
    // Le copilote reçoit les mots de l'écran tels que le glossaire les donne (D105, D111).
    greffonDesMots((f) => readFileSync(f, 'utf8'), new URL('../../docs/glossaire.md', import.meta.url).pathname),
    retraitDuServiceWorker,
    pageDeRetour,
    VitePWA({
      // Désactivé, le greffon n'écrit ni service worker ni manifeste, et `registerSW` n'inscrit rien.
      disable: apk,
      // Sur le site, une nouvelle version s'installe puis attend : l'application le signale et
      // l'utilisateur choisit quand recharger ; rien ne se recharge à son insu (#142, principe 4). Dans
      // l'APK, l'utilisateur vient d'installer la nouvelle version : l'afficher est ce qu'il a demandé (#896).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Tirelire',
        short_name: 'Tirelire',
        description: 'Comptes de la famille : tirelires, dépenses à échéance, plan de virements.',
        lang: 'fr',
        theme_color: '#1f6b58',
        background_color: '#f7f8f5',
        display: 'standalone',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,wasm}'],
        // La page de retour ne se garde pas (#1004). La première exclusion est celle de Workbox, que ce réglage remplace.
        globIgnores: ['**/node_modules/**/*', 'banque.html'],
        maximumFileSizeToCacheInBytes: 5_000_000,
        navigateFallbackDenylist: navigationsLaisséesAuServeur(base),
      },
    }),
  ],
  optimizeDeps: { exclude: ['sql.js'] },
  build: { target: 'es2022' },
});
