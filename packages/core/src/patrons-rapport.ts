/**
 * Les patrons de rapport de l'utilisateur (#630, D101) : les lire avec ceux que l'application fournit, et les
 * gestes qui les créent, les modifient, les délient, les dupliquent et les suppriment. Un patron **lié** suit un
 * patron fourni : le fichier n'en garde que le nom et le périmètre. Un patron **personnel** porte tout, options
 * par défaut comprises : aucune mise à jour ne le change.
 *
 * Un geste rend ce qui s'écrirait, sans rien écrire (I10) : la ligne va à `store.upsert`, ou, supprimée, à
 * `store.remove`.
 */
import { uuidv7 } from './ids.js';
import { alive, type Id, type Ledger, type ReportTemplate } from './model.js';
import { SCOPE_KINDS } from './perimetre.js';
import { checkPattern, optionsRead, REPORT_OFFER, SCOPE_NAMES, type ReportOffer, type ReportPattern } from './rapport.js';

type Blocks = NonNullable<ReportTemplate['blocks']>;
type TemplateScope = NonNullable<ReportTemplate['scope']>;

/** Ce qui se compose d'un patron : sa phrase et ses blocs, dans l'ordre. */
export interface ReportComposition {
  description?: string;
  blocks: Blocks;
}

/** Ce qu'un geste sur un patron écrirait, ou pourquoi il ne se fait pas. */
export type ReportTemplateWrite =
  | {
      ok: true;
      template: ReportTemplate;
      /** Le geste délie le patron de celui qu'il suivait : à dire avant d'écrire. */
      unlinked?: { follows: string; message: string };
    }
  | { ok: false; message: string };

class Refus extends Error {}

/** Le geste, ou son refus en clair. */
function tenter(f: () => ReportTemplateWrite): ReportTemplateWrite {
  try {
    return f();
  } catch (err) {
    if (err instanceof Refus) return { ok: false, message: err.message };
    throw err;
  }
}

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const copie = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Une valeur JSON sous une forme où l'ordre des champs ne compte pas. */
const canonique = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (estObjet(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const memes = (a: unknown, b: unknown) => canonique(a) === canonique(b);

// ── Lire ──────────────────────────────────────────────────────────────────────────────────────

/** Le patron que porte une ligne du fichier, prêt pour `readReport` : lié, avec les blocs et la phrase du patron fourni qu'il suit. */
function patternOf(t: ReportTemplate, offer: ReportOffer): ReportPattern {
  const scope = t.scope ? { scope: t.scope } : {};
  if (t.follows === undefined) return { id: t.id, name: t.name, description: t.description ?? '', blocks: t.blocks ?? [], ...scope, origin: { kind: 'personal' } };
  const followed = offer.patterns.find((p) => p.id === t.follows);
  return {
    id: t.id,
    name: t.name,
    description: followed?.description ?? '',
    blocks: followed?.blocks ?? [],
    ...scope,
    origin: { kind: 'linked', follows: t.follows, ...(followed ? {} : { missing: true as const }) },
  };
}

/** Les patrons du projet : ceux de l'utilisateur, par ordre alphabétique, puis ceux que l'application fournit, chacun avec sa sorte. */
export function reportPatterns(ledger: Ledger, offer: ReportOffer = REPORT_OFFER): ReportPattern[] {
  const mine = alive(ledger.reportTemplates).map((t) => patternOf(t, offer));
  mine.sort((a, b) => a.name.localeCompare(b.name, 'fr') || (a.id < b.id ? -1 : 1));
  return [...mine, ...offer.patterns.map((p): ReportPattern => ({ ...p, origin: { kind: 'provided' } }))];
}

/** Un patron du projet par son identifiant ; celui d'un patron fourni désigne toujours ce patron, même si une ligne d'un fichier fabriqué le porte. */
export function findReportPattern(ledger: Ledger, id: string, offer: ReportOffer = REPORT_OFFER): ReportPattern | undefined {
  const all = reportPatterns(ledger, offer);
  return all.find((p) => p.id === id && p.origin!.kind === 'provided') ?? all.find((p) => p.id === id);
}

/** Des blocs avec toutes les options que chacun lit ; ce que cette version ne connaît pas y reste tel quel. */
function complete(blocks: ReportPattern['blocks'], offer: ReportOffer, frozen: (block: string) => boolean): Blocks {
  return blocks.map((b) => {
    const d = offer.blocks.find((x) => x.id === b.block);
    if (!d) return copie(b) as Blocks[number];
    const options = { ...b.options, ...optionsRead(d, b.options, frozen(b.block)) };
    return Object.keys(options).length ? { block: b.block, options } : { block: b.block };
  });
}

/** La composition d'un patron, options par défaut comprises, à la forme qu'elle prend pour en créer un ou le modifier ; aucune pour un patron lié dont le patron fourni manque. */
export function reportComposition(pattern: ReportPattern, offer: ReportOffer = REPORT_OFFER): ReportComposition | undefined {
  if (pattern.origin?.missing) return undefined;
  return { ...(pattern.description ? { description: pattern.description } : {}), blocks: complete(pattern.blocks, offer, () => pattern.origin?.kind === 'personal') };
}

// ── Ce qui se donne à un geste ────────────────────────────────────────────────────────────────

function nomLu(name: string): string {
  const n = name.trim();
  if (!n) throw new Refus('Donnez un nom au modèle.');
  return n;
}

/**
 * Le périmètre donné : chaque élément est dans le projet, ou déjà dans le périmètre que le patron portait
 * (`avant`), même s'il n'y est plus. Sans élément, aucun périmètre.
 */
function perimetreLu(ledger: Ledger, given: unknown, avant: TemplateScope = {}): TemplateScope | undefined {
  if (!estObjet(given)) throw new Refus('Le périmètre est un objet qui porte des listes d’identifiants.');
  const rows = { categories: ledger.categories, tirelires: ledger.tirelires, accounts: ledger.accounts, flows: ledger.plannedFlows };
  for (const k of Object.keys(given)) if (!(SCOPE_KINDS as readonly string[]).includes(k)) throw new Refus(`Le périmètre porte « ${k} », qui n’est pas un de ses genres (${SCOPE_KINDS.join(', ')}).`);
  const scope: TemplateScope = {};
  for (const k of SCOPE_KINDS) {
    const ids = given[k] ?? [];
    if (!Array.isArray(ids) || !ids.every((x): x is Id => typeof x === 'string')) throw new Refus(`« ${k} », dans le périmètre, est une liste d’identifiants.`);
    for (const id of ids) {
      if (avant[k]?.includes(id)) continue;
      const row = (rows[k] as Array<{ id: Id; name: string; deletedAt?: string }>).find((r) => r.id === id);
      if (!row || row.deletedAt) throw new Refus(`${SCOPE_NAMES[k]} « ${row?.name ?? id} » du périmètre ${row ? 'n’est plus' : 'n’existe pas'} dans ce projet.`);
    }
    if (ids.length) scope[k] = [...new Set(ids)];
  }
  return Object.keys(scope).length ? scope : undefined;
}

/**
 * Les blocs donnés, avec toutes leurs options. Un bloc ou une option que cette version ne connaît pas ne s'ajoute
 * pas ; s'il est déjà dans le patron (`avant`), il se garde tel quel.
 */
function blocsLus(given: unknown, offer: ReportOffer, avant?: ReportPattern): Blocks {
  if (!Array.isArray(given) || !given.length) throw new Refus('Un modèle porte au moins un bloc.');
  let leftAside;
  try {
    ({ leftAside } = checkPattern({ id: 'compose', name: 'compose', description: 'compose', blocks: given }, offer.blocks));
  } catch (err) {
    if (err instanceof RangeError) throw new Refus(err.message);
    throw err;
  }
  const field = leftAside.find((x) => x.kind === 'field');
  if (field?.kind === 'field') throw new Refus(`Un bloc porte « block » et « options », rien d’autre : « ${field.field} » est de trop.`);
  const portes = [...(avant?.blocks ?? [])];
  for (const b of given as Blocks) {
    const d = offer.blocks.find((x) => x.id === b.block);
    if (!d) {
      const i = portes.findIndex((p) => memes(p, b));
      if (i < 0) throw new Refus(`Le bloc « ${b.block} » n’est pas au catalogue de cette version : il ne s’ajoute pas${portes.some((p) => p.block === b.block) ? ', et celui du modèle se garde tel quel ou se retire' : ''}.`);
      portes.splice(i, 1);
      continue;
    }
    for (const [k, v] of Object.entries(b.options ?? {}))
      if (!Object.hasOwn(d.options, k) && !avant?.blocks.some((p) => p.block === b.block && p.options && Object.hasOwn(p.options, k) && memes(p.options[k], v)))
        throw new Refus(`L’option « ${k} » du bloc « ${d.name} » est inconnue de cette version : elle ne s’ajoute pas.`);
  }
  return complete(copie(given) as Blocks, offer, (block) => avant?.origin?.kind === 'personal' && avant.blocks.some((p) => p.block === block));
}

function compositionLue(given: unknown): { description?: string; blocks?: unknown } {
  if (!estObjet(given)) throw new Refus('Une composition est un objet qui porte « blocks » et, s’il en a une, « description ».');
  for (const k of Object.keys(given)) if (k !== 'blocks' && k !== 'description') throw new Refus(`Une composition porte « description » et « blocks », rien d’autre : « ${k} » est de trop.`);
  const d = given['description'];
  if (d !== undefined && typeof d !== 'string') throw new Refus('« description » est un texte.');
  return { ...(d !== undefined ? { description: d.trim() } : {}), ...(given['blocks'] !== undefined ? { blocks: given['blocks'] } : {}) };
}

/** Un patron lié à un patron dédié ne s'enregistre pas sans périmètre : il ne se lirait pas (#631, point 7). */
function lisible(follows: string, scope: TemplateScope | undefined, offer: ReportOffer): void {
  if (!scope && offer.requiresScope.has(follows))
    throw new Refus(`« ${offer.patterns.find((p) => p.id === follows)?.name ?? follows} » demande un périmètre : retenez au moins une catégorie, une tirelire, un compte ou un flux.`);
}

/** Le patron de l'utilisateur que le geste désigne ; un patron fourni ne se modifie ni ne se supprime. */
function leSien(ledger: Ledger, id: string, offer: ReportOffer): { t: ReportTemplate; pattern: ReportPattern } {
  const fourni = offer.patterns.find((p) => p.id === id);
  if (fourni) throw new Refus(`« ${fourni.name} » est fourni avec l’application : il ne se modifie pas et ne se supprime pas. Créez un modèle à partir de lui.`);
  const t = alive(ledger.reportTemplates).find((x) => x.id === id);
  if (!t) throw new Refus(`Aucun modèle de rapport de ce projet n’a l’identifiant « ${id} ».`);
  return { t, pattern: patternOf(t, offer) };
}

function leFourni(id: string, offer: ReportOffer): ReportPattern {
  const p = offer.patterns.find((x) => x.id === id);
  if (!p) throw new Refus(`L’application ne fournit pas de modèle « ${id} » : ${offer.patterns.map((x) => x.id).join(', ')}.`);
  return p;
}

const personnel = (id: Id, name: string, c: ReportComposition, scope: TemplateScope | undefined): ReportTemplate => ({
  id,
  name,
  ...(c.description ? { description: c.description } : {}),
  blocks: copie(c.blocks),
  ...(scope ? { scope } : {}),
});

/** Ce que dit un geste qui délie un patron, avant d'écrire. */
function delie(t: ReportTemplate, offer: ReportOffer): { follows: string; message: string } {
  const follows = t.follows!;
  return { follows, message: `« ${t.name} » devient personnel : il ne suivra plus les mises à jour de « ${offer.patterns.find((p) => p.id === follows)?.name ?? follows} ».` };
}

function sansPatronSuivi(pattern: ReportPattern): Refus {
  return new Refus(`« ${pattern.name} » suit le modèle « ${pattern.origin!.follows} », que cette version de l’application ne fournit pas : il n’a pas de blocs à garder ni à changer. Il peut se renommer ou se supprimer.`);
}

// ── Les gestes ────────────────────────────────────────────────────────────────────────────────

/** Ce dont naît un patron : lié à un patron fourni (`follows`), ou personnel, d'un patron fourni (`from`) ou d'une composition. */
export type ReportTemplateSource = { follows: string } | { from: string } | { composition: unknown };

/** Crée un patron. Sans nom, celui du patron fourni dont il naît. */
export function createReportTemplate(ledger: Ledger, source: ReportTemplateSource, given: { name?: string | undefined; scope?: unknown } = {}, nouvelId: () => Id = uuidv7, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  return tenter(() => {
    const provided = 'follows' in source ? leFourni(source.follows, offer) : 'from' in source ? leFourni(source.from, offer) : undefined;
    const name = nomLu(given.name ?? provided?.name ?? '');
    const scope = given.scope === undefined ? undefined : perimetreLu(ledger, given.scope);
    if ('follows' in source) lisible(source.follows, scope, offer);
    if ('follows' in source) return { ok: true, template: { id: nouvelId(), name, follows: source.follows, ...(scope ? { scope } : {}) } };
    let composition: ReportComposition;
    if ('composition' in source) {
      const c = compositionLue(source.composition);
      composition = { ...(c.description ? { description: c.description } : {}), blocks: blocsLus(c.blocks, offer) };
    } else composition = reportComposition(provided!, offer)!;
    return { ok: true, template: personnel(nouvelId(), name, composition, scope) };
  });
}

/**
 * Modifie un patron : ce qui n'est pas donné reste. Le nom et le périmètre d'un patron lié le laissent lié ; une
 * autre composition le rend personnel, ce que dit `unlinked` ; la même ne change rien.
 */
export function editReportTemplate(ledger: Ledger, id: Id, given: { name?: string | undefined; scope?: unknown; composition?: unknown }, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  return tenter(() => {
    const { t, pattern } = leSien(ledger, id, offer);
    const name = given.name === undefined ? t.name : nomLu(given.name);
    const scope = given.scope === undefined ? t.scope : perimetreLu(ledger, given.scope, t.scope);
    const avant = reportComposition(pattern, offer);
    let apres = avant;
    if (given.composition !== undefined) {
      if (!avant) throw sansPatronSuivi(pattern);
      const c = compositionLue(given.composition);
      const description = c.description ?? avant.description;
      apres = { ...(description ? { description } : {}), blocks: 'blocks' in c ? blocsLus(c.blocks, offer, pattern) : avant.blocks };
    }
    if (memes(avant, apres)) apres = avant;
    if (t.follows !== undefined && apres === avant) lisible(t.follows, scope, offer);
    if (t.follows !== undefined && apres === avant) return { ok: true, template: { id, name, follows: t.follows, ...(scope ? { scope } : {}) } };
    return { ok: true, template: personnel(id, name, apres!, scope), ...(t.follows !== undefined ? { unlinked: delie({ ...t, name }, offer) } : {}) };
  });
}

/**
 * Cette composition diffère-t-elle de celle du patron (#733, point 6) ? Les options laissées par défaut valent
 * leur défaut : les redire ne change rien. Faux pour un patron lié dont le patron fourni manque.
 */
export function changesComposition(pattern: ReportPattern, composition: ReportComposition, offer: ReportOffer = REPORT_OFFER): boolean {
  const before = reportComposition(pattern, offer);
  if (!before) return false;
  const description = composition.description?.trim() ?? '';
  return description !== (before.description ?? '') || !memes(complete(composition.blocks, offer, () => pattern.origin?.kind === 'personal'), before.blocks);
}

/** Part d'un patron fourni : nom et périmètre seuls changés, un patron lié ; une autre composition, un patron personnel. */
export function createFromProvided(ledger: Ledger, providedId: string, given: { name?: string | undefined; scope?: unknown; composition: ReportComposition }, nouvelId: () => Id = uuidv7, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  const provided = offer.patterns.find((p) => p.id === providedId);
  const donnes = { name: given.name, scope: given.scope };
  const lie = () => createReportTemplate(ledger, { follows: providedId }, donnes, nouvelId, offer);
  if (!provided) return lie();
  const seule = () => createReportTemplate(ledger, { composition: given.composition }, donnes, nouvelId, offer);
  // La composition se vérifie avant de se comparer (#774) : essayée sous un nom sûr et sans périmètre, pour ne juger qu'elle.
  const bienFormee = createReportTemplate(ledger, { composition: given.composition }, { name: provided.name }, () => '', offer).ok;
  return bienFormee && !changesComposition({ ...provided, origin: { kind: 'provided' } }, given.composition, offer) ? lie() : seule();
}

/** Rend personnel un patron lié, sans autre changement : mêmes blocs, mêmes options, même identifiant. */
export function makeReportTemplatePersonal(ledger: Ledger, id: Id, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  return tenter(() => {
    const { t, pattern } = leSien(ledger, id, offer);
    if (t.follows === undefined) throw new Refus(`« ${t.name} » est déjà personnel.`);
    const composition = reportComposition(pattern, offer);
    if (!composition) throw sansPatronSuivi(pattern);
    return { ok: true, template: personnel(id, t.name, composition, t.scope), unlinked: delie(t, offer) };
  });
}

/** Un second patron de même sorte et de même contenu, « … (copie) ». */
export function duplicateReportTemplate(ledger: Ledger, id: Id, nouvelId: () => Id = uuidv7, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  return tenter(() => {
    const { t } = leSien(ledger, id, offer);
    return { ok: true, template: { ...copie(t), id: nouvelId(), name: `${t.name} (copie)` } };
  });
}

/** Le patron à supprimer, par `store.remove` : une suppression logique (D58). */
export function removeReportTemplate(ledger: Ledger, id: Id, offer: ReportOffer = REPORT_OFFER): ReportTemplateWrite {
  return tenter(() => ({ ok: true, template: leSien(ledger, id, offer).t }));
}
