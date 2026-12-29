/**
 * Masquer un secret dans ce qu'un service répond, avant de le montrer : la clé du copilote (D103), et ce qui ouvre
 * la banque (I7).
 */

/** Une clé plus courte est un mot de passe de façade (« x », « ollama ») : elle ne se masque que seule, sinon elle rongerait les mots. */
const CLE_ENTIERE = 8;

/** Les écritures sous lesquelles un service peut citer un secret. */
const formesDe = (key: string): string[] => [...new Set([key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1), key.replaceAll('/', '\\/')])];

/** Un texte du service, la clé masquée sous toutes ses formes. */
export function sansLaCle(texte: string, key: string | undefined): string {
  if (!key) return texte;
  let masque = texte;
  for (const f of formesDe(key)) {
    const motif = f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    masque = masque.replace(new RegExp(key.length < CLE_ENTIERE ? `(?<![\\p{L}\\p{N}_-])${motif}(?![\\p{L}\\p{N}_-])` : motif, 'giu'), '•••');
  }
  return masque;
}

/** Une valeur du service, la clé masquée dans chacun de ses textes. */
export function valeurSansLaCle(v: unknown, key: string | undefined): unknown {
  if (typeof v === 'string') return sansLaCle(v, key);
  if (Array.isArray(v)) return v.map((x) => valeurSansLaCle(x, key));
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [sansLaCle(k, key), valeurSansLaCle(x, key)]));
}

/** Une valeur du service, chacun de ces secrets masqué. Une longue réponse qui n'en cite aucun se rend telle quelle. */
export function valeurSansSecrets(v: unknown, secrets: Iterable<string>): unknown {
  const texte = (JSON.stringify(v) ?? '').toLowerCase();
  let masque = v;
  for (const s of new Set(secrets)) {
    // La réponse est comparée une fois écrite en JSON : chaque forme du secret s'y cherche écrite de même.
    if (s && formesDe(s).some((f) => texte.includes(JSON.stringify(f).slice(1, -1).toLowerCase()))) masque = valeurSansLaCle(masque, s);
  }
  return masque;
}
