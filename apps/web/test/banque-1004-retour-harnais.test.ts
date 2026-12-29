// Harnais d'audit de #1004 : la page de retour, sans navigateur, telle que la construction du site l'assemble. La première suite est
// au registre (I7) ; l'autre, au niveau 2, y ajoute ce que la construction de l'APK reçoit du site (point 4). Tests du codeur retenus et
// complétés par l'auditeur. À part de `banque-1004-harnais.test.ts` : la construction ne se charge pas sous jsdom. Données inventées (D84).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-ignore — paquet sans déclaration de types
import { JSDOM } from 'jsdom';
import { resolveConfig, type Plugin } from 'vite';
// @ts-ignore — module JavaScript sans déclaration de types
import { interpoler, jobs, étapes } from '../../../packages/gardes/workflow-a-blanc.mjs';
import { adresseDuLien, pageDeRetour } from '../src/lib/pageDeRetour';

const WEB = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEPOT = resolve(WEB, '../..');
const lire = (chemin: string) => readFileSync(join(DEPOT, chemin), 'utf8');
const PAGE = 'https://site.invalid/tirelire/banque.html';
const CODE = '5f0c7a1e-90ab-4c1d-9e55-0123456789ab';

/** La configuration du build, relue avec cet environnement. */
async function configuration(env: Record<string, string>) {
  for (const [nom, valeur] of Object.entries({ TIRELIRE_APK: '', TIRELIRE_SITE_URL: '', TIRELIRE_BASE: '', ...env })) vi.stubEnv(nom, valeur || undefined);
  try {
    return await resolveConfig({ root: WEB, configFile: join(WEB, 'vite.config.ts'), logLevel: 'silent' }, 'build', 'production');
  } finally {
    vi.unstubAllEnvs();
  }
}
async function assemblee(env: Record<string, string> = {}): Promise<string | undefined> {
  const greffon = (await configuration(env)).plugins.find((p) => p.name === 'tirelire-page-de-retour') as Plugin | undefined;
  let source: string | undefined;
  (greffon?.generateBundle as unknown as ((this: unknown) => void) | undefined)?.call({ emitFile: (f: { fileName: string; source: string }) => void (f.fileName === 'banque.html' && (source = f.source)) });
  return source;
}

let html: string;
beforeAll(async () => {
  html = (await assemblee())!;
});

let fenetre: any;
let copies: string[];
let requetes: string[];
/** La page ouverte à cette adresse ; le presse-papiers refuse si on le demande. */
function ouvrir(suite: string, presse = true) {
  copies = [];
  requetes = [];
  fenetre = new JSDOM(html, {
    url: PAGE + suite,
    runScripts: 'dangerously',
    beforeParse(w: any) {
      Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: (x: string) => (presse ? void copies.push(x) : Promise.reject(new Error('refusé'))) } });
      w.fetch = w.XMLHttpRequest = w.navigator.sendBeacon = (...a: unknown[]) => void requetes.push(String(a[0]));
    },
  }).window;
  return fenetre.document;
}
/** Ce que la page montre. */
const vu = (d: any) => [...d.querySelectorAll('h1, main p, main a, main button')].filter((e: any) => !e.closest('[hidden], noscript')).map((e: any) => e.textContent.trim()).filter(Boolean).join(' · ');
afterEach(() => {
  if (!fenetre) return;
  expect(requetes).toEqual([]);
  expect([fenetre.localStorage.length, fenetre.sessionStorage.length, fenetre.document.cookie]).toEqual([0, 0, '']);
  fenetre = undefined;
});

/** La page n'exécute que son script, nommé par son empreinte, et sa règle ne lui laisse joindre personne ; le témoin rouge lui en ajoute un. */
function seuleAvecSonScript(page: string) {
  const d = new JSDOM(page).window.document;
  const regle = d.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content') as string;
  const empreinte = (e: string) => `'sha256-${createHash('sha256').update(d.querySelector(e).textContent).digest('base64')}'`;
  expect(d.querySelectorAll('script')).toHaveLength(1);
  expect(Object.fromEntries(regle.split('; ').map((r: string) => r.split(/ (.*)/).slice(0, 2)))).toEqual({
    'default-src': "'none'", 'script-src': empreinte('script'), 'style-src': empreinte('style'), 'img-src': "'self'", 'form-action': "'none'", 'base-uri': "'none'",
  });
  expect(d.querySelector('meta[name="referrer"]').getAttribute('content')).toBe('no-referrer');
  expect([...d.querySelectorAll('[src], link')].map((e: any) => e.getAttribute('href') ?? e.getAttribute('src'))).toEqual(['icon.svg']);
}

describe('[niveau 1] I7 · #1004 · la page de retour ne joint personne, ne garde rien et n’exécute que son script', () => {
  it('9, 24, 25. l’accord donné : ni « fini » ni le code, et un lien que seule l’application Android ouvre, portant l’adresse entière', () => {
    const suite = `?state=abc&code=${CODE}`;
    const d = ouvrir(suite);
    expect(vu(d)).toContain('La banque a donné son accord');
    expect(vu(d)).toContain('rien n’est encore lu');
    expect(d.querySelector('main').textContent).not.toContain(CODE);
    const lien = d.getElementById('revenir').getAttribute('href') as string;
    expect(d.getElementById('revenir').textContent).toBe('Revenir dans Tirelire');
    expect(lien).toMatch(/^intent:\/\/banque\?adresse=[^#]+#Intent;scheme=tirelire;package=fr\.tirelire\.app;S\.browser_fallback_url=[^;]+;end$/);
    // Ce qu'Android en fait : le lien du schéma nommé, tel que l'application le lit.
    expect(adresseDuLien(lien.replace(/^intent:/, 'tirelire:').replace(/#Intent;.*$/, ''))).toBe(PAGE + suite);
    // L'application le reçoit : son manifeste l'annonce.
    const manifeste = lire('apps/web/android/app/src/main/AndroidManifest.xml');
    expect(manifeste).toMatch(/android:scheme="tirelire"/);
    expect(manifeste).toMatch(/android:host="banque"/);
    expect(lire('apps/web/android/app/build.gradle')).toContain('applicationId "fr.tirelire.app"');
  });

  it('25. ce qui vient de l’adresse ne s’écrit que comme du texte', () => {
    const d = ouvrir(`?error=${encodeURIComponent('<img src=x onerror=alert(1)>')}&error_description=${encodeURIComponent('"><script>1</script>')}`);
    expect(d.querySelectorAll("img")).toHaveLength(0);
    expect(d.querySelectorAll("script")).toHaveLength(1);
    expect(vu(d)).toContain('<img src=x onerror=alert(1)>');
    expect(d.getElementById('revenir').getAttribute('href')).toMatch(/^intent:\/\/banque\?/);
  });

  it('25. sa règle ne laisse exécuter que son script, nommé par son empreinte, et ne joint personne', () => seuleAvecSonScript(html));
  it.fails('témoin rouge · une page de retour qui charge un script d’ailleurs', () => seuleAvecSonScript(html.replace('</body>', '<script src="https://ailleurs.invalid/mesure.js"></script></body>')));
});

describe('[niveau 2] #1004 · la page de retour, et l’adresse que l’APK propose', () => {
  it.each([
    ['refusé', '?state=abc&error=access_denied', 'L’accord n’a pas été donné', 'recommencer'],
    ['non abouti, avec son motif', '?state=abc&error=server_error&error_description=banque+en+panne', 'L’accord n’a pas abouti', 'Motif rendu : server_error : banque en panne'],
    ['non abouti, sans motif', '?state=abc', 'L’accord n’a pas abouti', 'Aucun motif n’est rendu'],
  ])('24. %s', (_nom, suite, titre, reste) => {
    const d = ouvrir(suite);
    expect(vu(d)).toContain(titre);
    expect(vu(d)).toContain(reste);
    expect(vu(d)).toContain('Revenir dans Tirelire');
  });

  it('24. ouverte sans rien, elle dit à quoi elle sert et n’offre rien', () => {
    const d = ouvrir('');
    expect(vu(d)).toContain('sert à l’application Android de Tirelire');
    expect(vu(d)).not.toContain('Revenir dans Tirelire');
  });

  it('25. l’adresse se copie ; refusée au presse-papiers, elle se montre pour être copiée à la main', async () => {
    const suite = `?state=abc&code=${CODE}`;
    let d = ouvrir(suite);
    d.getElementById('copier').click();
    await vi.waitFor(() => expect(vu(d)).toContain('Adresse copiée'));
    expect(copies).toEqual([PAGE + suite]);
    d = ouvrir(suite, false);
    d.getElementById('copier').click();
    await vi.waitFor(() => expect(vu(d)).toContain('Rien n’a été copié'));
    expect(d.getElementById('adresse').hidden).toBe(false);
    expect(d.getElementById('adresse').value).toBe(PAGE + suite);
  });

  it('26. ni l’hébergement ni le service worker ne la gardent ; l’APK ne la porte pas', async () => {
    const regles = [...lire('apps/hebergement/serveur/.htaccess').matchAll(/<FilesMatch "(.+)">\s*Header set Cache-Control "(.+)"/g)].filter((m) => new RegExp(m[1]!).test('banque.html'));
    expect(regles.map((m) => m[2])).toEqual(['no-store']);
    expect(await assemblee({ TIRELIRE_APK: '1' })).toBeUndefined();
  });

  it('4. l’APK propose la page du site que sa construction reçoit, et n’en propose pas sinon ; le site ne la connaît pas', async () => {
    const donnee = async (env: Record<string, string>) => JSON.parse((await configuration(env)).define!['__TIRELIRE_SITE_URL__'] as string) as string;
    const [construire] = (étapes(jobs(lire('.github/workflows/ci.yml')).get('android').lignes) as { lignes: string[] }[]).filter((e) => /run: pnpm build\s*$/.test(e.lignes[0]!));
    const [, valeur] = construire!.lignes.join('\n').match(/^ {10}TIRELIRE_SITE_URL: (.*)$/m)!;
    const site = interpoler(valeur, { vars: { TIRELIRE_SITE_URL: 'https://site.invalid/tirelire' } }) as string;
    expect(pageDeRetour(await donnee({ TIRELIRE_APK: '1', TIRELIRE_SITE_URL: site }))).toBe(PAGE);
    expect(pageDeRetour(await donnee({ TIRELIRE_APK: '1' }))).toBeUndefined();
    expect(await donnee({ TIRELIRE_SITE_URL: site })).toBe('');
    expect(pageDeRetour('http://site.invalid/')).toBeUndefined();
  });
});
