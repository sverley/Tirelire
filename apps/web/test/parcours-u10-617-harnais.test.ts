// @vitest-environment jsdom
/**
 * Harnais d'audit de #617, cité en entier par le registre sous I3 (U10) ; écrit par le codeur, retenu par l'auditeur.
 * Le parcours d'U10 : d'une base vide, un copilote renseigné dans l'application aide à examiner ses
 * comptes, à classer, à tirer un flux d'opérations semblables, à faire un budget et à le changer. L'application est
 * montée entière, sans navigateur ; chaque geste de l'utilisateur passe par l'écran. Les étapes sont celles du
 * « Fait quand ».
 *
 * Le LLM est simulé : ses réponses sont écrites ici, et partent dans l'ordre. Il ne connaît des données que ce que
 * les échanges lui ont porté (`recu`), et `appel` refuse un identifiant qui n'y est pas.
 *
 * À chaque proposition, le parcours vérifie que rien ne s'écrit avant le geste, puis que « Valider » écrit ce qui
 * est montré, et rien d'autre ; et, du début à la fin, que rien ne part hors de l'essai et des messages envoyés.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { alive, liveSubOperations } from '@tirelire/core';
import { allerA, app, attendre, cliquerExactement, ecran, fixerLeJour, JOUR, presser, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { ADRESSE, bouton, CLE, commande, converser, demander, dernier, dire, envois, ici, leServiceRepond, lignes, ouvrir, type Rendue, toucher, verifierEcrit } from './copilote-616';

// ─── Les données inventées (D84) : six mois d'un compte, au jour des tests, le 20 septembre 2026 ────────────

type Ligne = [jour: string, libelle: string, montant: number];
/** 1 500 € au 1er septembre, puis les lignes de septembre : +2 000 −650 −69 −58 −71 −37. */
const SOLDE = 261500;
const LOYER = 'PRLV AGENCE DES QUAIS LOYER';
const COURSES = 'SUPERMARCHE DU PORT';
const RELEVE: Ligne[] = [4, 5, 6, 7, 8, 9].flatMap((m): Ligne[] => {
  const le = (j: string) => `${j}/0${m}/2026`;
  return [
    [le('01'), 'VIR SALAIRE EMPLOYEUR FICTIF', 2000],
    [le('05'), LOYER, -650],
    [le('07'), `CARTE ${COURSES} CAISSE 4`, -(60 + m)],
    [le('11'), `CARTE ${COURSES} RETRAIT`, -(40 + 2 * m)],
    [le('18'), `CARTE ${COURSES} STATION`, -(80 - m)],
    // Une dépense qui n'est pas des courses, au libellé voisin : elle ne doit pas être classée avec elles.
    [le('12'), `CARTE PHARMACIE DU PORT ${m}`, -(10 + 3 * m)],
  ];
});
const enCsv = (lignes: readonly Ligne[]) => ['Date;Libellé;Montant', ...lignes.map(([d, l, m]) => `${d};${l};${m.toFixed(2).replace('.', ',')}`)].join('\r\n');

// ─── Le LLM simulé ─────────────────────────────────────────────────────────────────────────────────────────────

/** Ce que cette conversation lui a rendu en dernier d'une commande. */
function recu<T>(nom: string): T {
  const messages = dernier().corps.messages;
  const id = messages.flatMap((m) => m.tool_calls ?? []).filter((a) => (JSON.parse(a.function.arguments) as { commande?: string }).commande === nom).at(-1)?.id;
  const rendu = messages.find((m) => m.tool_call_id === id && id)?.content;
  if (!rendu) throw new Error(`cette conversation n’a rien reçu de « ${nom} »`);
  return JSON.parse(rendu) as T;
}
/** Une réponse qui appelle une commande ; un identifiant des données qu'aucun échange de la conversation n'a porté est une erreur du test. */
const appel = (nom: string, args: () => unknown[] = () => []) => () => {
  const donnes = args();
  expect(donnes.every((x) => typeof x === 'string'), `un argument n’est pas un texte : ${JSON.stringify(donnes)}`).toBe(true);
  const dits = JSON.stringify(donnes);
  const connus = JSON.stringify(dernier().corps.messages);
  const inconnus = [...lignes().keys()].map((k) => k.slice(k.indexOf('/') + 1)).filter((id) => dits.includes(id) && !connus.includes(id));
  expect(inconnus, 'le LLM donne un identifiant qu’il n’a pas reçu').toEqual([]);
  return dire(null, [commande(nom, ...donnes)]);
};
const texte = (quoi: string | (() => string)) => () => dire(typeof quoi === 'string' ? quoi : quoi());
const enEuros = (centimes: number) => t({ textContent: new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(centimes / 100) } as Element);

// ─── Les contrôles de toutes les étapes ───────────────────────────────────────────────────────────────────────

/** Les requêtes que le parcours attend jusqu'ici : l'essai, et les échanges de chaque message envoyé. */
let attendues = 0;
const rienDePlusNEstParti = () => expect(envois, 'une requête est partie sans message envoyé').toHaveLength(attendues);

type Reponse = () => Response;
/** Envoie un message ; le LLM répond ce qui est écrit, et l'échange compte autant de requêtes que de réponses. */
async function envoyer(envoi: (dites: Reponse[]) => Promise<void>, reponses: Reponse[]): Promise<void> {
  rienDePlusNEstParti();
  const avant = lignes();
  vi.setSystemTime(Date.now() + 60_000); // une minute passe entre deux messages : chaque geste a son instant
  let erreurDuLLM: unknown;
  // Ce qui échoue en composant une réponse passerait, dans l'application, pour une panne du service : cela se garde, et se dit.
  const dites = reponses.map((r) => () => {
    try {
      return r();
    } catch (err) {
      erreurDuLLM = err;
      throw err;
    }
  });
  await envoi(dites);
  attendues += reponses.length;
  if (erreurDuLLM) throw erreurDuLLM;
  rienDePlusNEstParti();
  expect(tous('main [data-tour]').at(-1)?.dataset['tour'], ici().slice(-600)).toBe('fini');
  expect(lignes(), 'des données ont changé avant « Valider »').toEqual(avant);
}
const demanderA = (message: string, ...reponses: Reponse[]) => envoyer((dites) => demander(message, ...dites), reponses);
const continuer = (...reponses: Reponse[]) =>
  envoyer(async (dites) => {
    leServiceRepond(...dites);
    await toucher('Continuer');
    await attendre(() => !app.conversation.enCours, 'la fin de la réponse');
    await rendu();
  }, reponses);
/** Ce que l'application a joint au dernier message : ce que l'utilisateur a fait des propositions. */
const notes = () => dernier().corps.messages.filter((m) => m.role === 'user').at(-1)!.content!;

/** La proposition qui attend l'utilisateur : ce que la commande en a rendu au copilote, et ce qu'en montre l'écran. */
function proposition(): { rendue: Rendue; carte: string } {
  const cartes = tous('main [data-proposition="attente"]');
  expect(cartes, ici().slice(-600)).toHaveLength(1);
  const rendue = JSON.parse(dernier().corps.messages.at(-1)!.content!) as Rendue;
  expect(cartes[0]!.querySelectorAll('li'), 'l’écran ne montre pas chaque ligne').toHaveLength(rendue.changes.length);
  expect(cartes[0]!.querySelectorAll('.colonne'), 'l’écran ne montre pas chaque colonne').toHaveLength(rendue.changes.flatMap((c) => c.columns).length);
  return { rendue, carte: t(cartes[0]) };
}
/** Répond par son bouton : « Valider » écrit ce qui est montré et rien d'autre, « Refuser » n'écrit rien. */
async function repondre(geste: 'Valider' | 'Refuser', rendue: Rendue): Promise<void> {
  const avant = lignes();
  await toucher(geste);
  await attendre(() => !app.conversation.enAttente, 'la réponse à la proposition');
  await rendu();
  verifierEcrit(avant, lignes(), geste === 'Valider' ? rendue : { changes: [] });
  expect(ici()).toContain(geste === 'Valider' ? 'Proposition écrite' : 'Proposition refusée');
  rienDePlusNEstParti();
}
const deLaTable = (rendue: Rendue, table: string) => rendue.changes.filter((c) => c.table === table).map((c) => c.id);

async function allerAChaqueOnglet(): Promise<void> {
  for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus']) {
    await allerA(onglet);
    expect(ici(), onglet).not.toBe('');
    expect(boutonDuCopilote(), onglet).toBeUndefined();
  }
  rienDePlusNEstParti();
}
const boutonDuCopilote = () => bouton('Copilote', document.querySelector('.bas')!);
const main = () => document.querySelector('main')!;

// ─── Les étapes ───────────────────────────────────────────────────────────────────────────────────────────────

/** Étapes 1 et 2 : une base vide, sans copilote, puis le réglage renseigné, accepté et essayé. */
async function renseigner(): Promise<void> {
  attendues = 0;
  await ouvrir({ exemple: false, pret: false });
  await rouvrirLApplication(); // l'ouverture elle-même, le service en place : elle ne fait rien partir non plus
  const l = projet();
  expect([l.operations, l.tirelires, l.needs, l.plannedFlows, l.categories, l.automations].map((x) => x.length)).toEqual([0, 0, 0, 0, 0, 0]);
  await allerAChaqueOnglet();

  await ecran('Copilote');
  const saisie = (libelle: string) => tous('main label.f').find((x) => t(x).startsWith(libelle))!.querySelector('input')!;
  await saisir(saisie('Adresse'), ADRESSE);
  await saisir(saisie('Clé'), CLE);
  await toucher('Enregistrer');
  await attendre(() => !!bouton('Accepter', main()), 'l’avertissement');
  expect(ici()).toMatch(/Avant de l'utiliser/);
  expect(t(document.querySelector('main .card.warn'))).toContain('service.exemple.fr');
  expect(boutonDuCopilote()).toBeUndefined();
  rienDePlusNEstParti();
  await toucher('Accepter');
  await attendre(() => !!bouton('Essayer le copilote', main()), 'l’essai');
  rienDePlusNEstParti();

  leServiceRepond(dire(null, [['essai_du_copilote', { mot: 'bonjour' }]]));
  await toucher('Essayer le copilote');
  await attendre(() => ici().includes('Le copilote est prêt.'), 'le verdict de l’essai');
  attendues = 1;
  rienDePlusNEstParti();
  const principal = alive(projet().accounts)[0]!;
  expect(String(dernier().init.body)).not.toMatch(new RegExp(`${principal.id}|${principal.name}|${CLE}`));
  expect(dernier().corps.messages).toHaveLength(1);
  expect(boutonDuCopilote()).toBeDefined();
}

type Comptes = { accounts: Array<{ accountId: string; name: string; balance: number }> };

/** Étape 3 : sur la base vide, le compte principal. */
async function renseignerLeCompte(): Promise<void> {
  await converser();
  await demanderA(
    'Je débute : par quoi commencer ?',
    appel('comptes'),
    appel('corriger-compte', () => ['--compte', recu<Comptes>('comptes').accounts[0]!.accountId, '--nom', 'Compte des quais', '--solde', '150000']),
    texte('Commençons par votre compte principal : son nom et son solde.'),
  );
  const { rendue, carte } = proposition();
  expect(carte).toContain('Compte des quais');
  expect(carte).toContain('1 500,00 €');
  await repondre('Valider', rendue);
  expect(alive(projet().accounts).map((a) => [a.name, a.openingBalance, a.kind])).toEqual([['Compte des quais', 150000, 'principal']]);
  await ecran('Comptes');
  expect(tous<HTMLInputElement>('main .ligne-compte.principal input').map((x) => x.value)).toEqual(expect.arrayContaining(['Compte des quais', '1500,00']));
}

/** Étape 4 : l'utilisateur importe lui-même. */
async function importerLeReleve(): Promise<void> {
  await allerA('Import');
  const champ = document.querySelector<HTMLInputElement>('main input[type="file"]')!;
  const fichier = new File([], 'releve.csv');
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(enCsv(RELEVE)).buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  const compte = tous('main label').find((l) => t(l).startsWith('Compte cible'))!.querySelector('select')!;
  await saisir(compte, [...compte.options].find((o) => t(o) === 'Compte des quais')!.value);
  expect(await cliquerExactement('Vérifier les doublons')).toBe(true);
  expect(await cliquerExactement(`Importer ${RELEVE.length} opérations`)).toBe(true);
  expect(ici()).toContain('Import terminé');
  expect(alive(projet().operations)).toHaveLength(RELEVE.length);
  rienDePlusNEstParti();
}

type Operations = { operations: Array<{ operationId: string }> };
const operationsDe = (libelle: string) => projet().operations.filter((o) => o.label.includes(libelle)).map((o) => o.id).sort();

/** Étape 5 : le solde cité est celui de la lecture montrée sous la réponse, et celui de l'écran Comptes. */
async function examiner(): Promise<void> {
  await converser();
  await demanderA(
    'Examinez mes comptes.',
    appel('comptes'),
    appel('operations', () => ['--filtre', 'all']),
    texte(() => `Au ${JOUR}, « ${recu<Comptes>('comptes').accounts[0]!.name} » porte ${enEuros(recu<Comptes>('comptes').accounts[0]!.balance)}.`),
  );
  const reponse = tous('main .reponse').at(-1)!;
  const cite = t(reponse.querySelector('.texte')).match(/porte (.+ €)/)![1]!;
  expect(cite).toBe(enEuros(SOLDE));
  const lecture = tous<HTMLDetailsElement>('.lectures details', reponse)[0]!;
  expect(t(lecture)).toMatch(/^Les comptes tels que l’écran Comptes les montre/);
  lecture.open = true;
  lecture.dispatchEvent(new Event('toggle'));
  await rendu();
  expect((JSON.parse(lecture.querySelector('pre')!.textContent!) as Comptes).accounts[0]!.balance).toBe(SOLDE);
  expect(tous('main [data-proposition="attente"]')).toEqual([]);
  await ecran('Comptes');
  expect(t(tous('main .row').find((r) => t(r).startsWith('Solde reconstruit'))!.querySelector('.num'))).toBe(cite);
}

/** Étape 6 : une catégorie, puis, à « Continuer », les courses qui s'y rattachent, et elles seules. */
async function classer(): Promise<void> {
  await converser();
  await demanderA('Aidez-moi à classer mes courses.', appel('ajouter-categorie', () => ['--nom', 'Courses', '--nature', 'expense']), texte('Il vous faut d’abord une catégorie.'));
  const categorie = proposition();
  expect(categorie.carte).toMatch(/Catégorie « Courses ».*Nature Dépense/);
  await repondre('Valider', categorie.rendue);
  await continuer(
    appel('operations', () => ['--filtre', 'all', '--libelle', COURSES]),
    appel('action-groupee', () => ['--operations', recu<Operations>('operations').operations.map((o) => o.operationId).join(','), '--categorie', recu<Rendue>('ajouter-categorie').changes[0]!.id]),
    texte('Voici vos courses, dans cette catégorie.'),
  );
  expect(notes()).toMatch(/ajouter-categorie \(1 ligne\) est validée/);
  const classement = proposition();
  expect(classement.carte).toContain('Catégorie « Courses »');
  expect(classement.carte).not.toMatch(/PHARMACIE|LOYER|SALAIRE/);
  await repondre('Valider', classement.rendue);

  const { categories, subOperations } = projet();
  expect(categories.map((c) => [c.name, c.nature])).toEqual([['Courses', 'expense']]);
  const classees = liveSubOperations(subOperations);
  expect(classees.map((s) => s.operationId).sort()).toEqual(operationsDe(COURSES));
  expect(new Set(classees.map((s) => s.categoryId))).toEqual(new Set([categories[0]!.id]));
  await allerA('Opérations');
  await saisir(tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'all'))!, 'all');
  const rangees = tous('main [data-operation]');
  expect(rangees).toHaveLength(RELEVE.length);
  expect(rangees.filter((r) => t(r).includes('· Courses')).map((r) => r.dataset['operation']).sort()).toEqual(operationsDe(COURSES));
}

type Series = { series: Array<{ flow: { labelPattern: string }; operationIds: string[] }> };

/** Étape 7 : le loyer en flux prévu, refusé, puis validé sous un autre nom. */
async function faireUnFlux(): Promise<void> {
  const duLoyer = (nom: string) => () => ['--operations', recu<Series>('series-reperees').series.find((s) => s.flow.labelPattern === LOYER)!.operationIds.join(','), '--nom', nom];
  await converser();
  await demanderA('Mon loyer revient chaque mois : faites-en un flux prévu.', appel('series-reperees'), appel('faire-flux', duLoyer('Agence des quais')), texte('Le voici.'));
  const premiere = proposition();
  expect(premiere.carte).toContain('Flux prévu « Agence des quais »');
  await repondre('Refuser', premiere.rendue);
  expect(projet().plannedFlows).toEqual([]);

  await demanderA('Appelez-le plutôt « Loyer du studio ».', appel('faire-flux', duLoyer('Loyer du studio')), texte('Le voici, renommé.'));
  expect(notes()).toMatch(/faire-flux \(7 lignes\) est refusée par l’utilisateur/);
  const seconde = proposition();
  expect(seconde.carte).toMatch(/Flux prévu « Loyer du studio ».*Montant −650,00 €.*Rythme chaque mois \(dès le 5 avr\. 2026\)/);
  const reprises = deLaTable(seconde.rendue, 'operations').sort();
  expect(reprises).toEqual(operationsDe(LOYER));
  for (const mois of ['avr.', 'mai', 'juin', 'juil.', 'août', 'sept.']) expect(seconde.carte).toContain(`Opération « ${LOYER} · 5 ${mois} 2026`);
  await repondre('Valider', seconde.rendue);

  const { plannedFlows, operations } = projet();
  expect(plannedFlows).toMatchObject([{ name: 'Loyer du studio', kind: 'fixedCharge', amount: -65000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-04-05' } }]);
  expect(operations.filter((o) => o.plannedFlowId).map((o) => [o.id, o.plannedFlowId]).sort()).toEqual(reprises.map((id) => [id, plannedFlows[0]!.id]));
  await ecran('Flux prévus');
  const flux = tous('main .ligne-flux').map((l) => tous<HTMLInputElement>('input, select', l).slice(0, 5).map((x) => x.value));
  expect(flux).toEqual([['Loyer du studio', '650,00', '5', '1', 'month']]);
}

/** Étape 8 : rechargée, l'application a tout ce qui a été validé et le réglage, et plus la conversation. */
async function recharger(): Promise<void> {
  const avant = lignes();
  await rouvrirLApplication();
  expect(lignes()).toEqual(avant);
  expect(boutonDuCopilote()).toBeDefined();
  await converser();
  expect(tous('main [data-tour]')).toEqual([]);
  expect(ici()).not.toMatch(/Loyer du studio|Examinez mes comptes\./);
  rienDePlusNEstParti();
}

type Proposees = { proposals: Array<{ key: string; tirelire: { name: string } }> };
type Tirelires = { shelves: Array<{ tirelires: Array<{ tirelireName: string; needs: Array<{ needId: string }> }> }> };

/** Ce que l'écran Plan dote pour les courses, à la période que porte ce bouton. */
async function dotationAuPlan(periode: string): Promise<string[]> {
  await allerA('Plan');
  await presser(tous('main button').find((b) => t(b) === periode)!);
  const ligne = tous('main .row').find((r) => t(r.querySelector('strong')) === 'Courses' && t(r).includes('par période'))!;
  return [t(tous('main .stat').find((s) => t(s).endsWith('Dotations'))!.querySelector('.v')), t(ligne).match(/· Compte des quais (.+ €) par période/)![1]!];
}

/** Étape 9 : le budget que le moteur propose d'après les dépenses classées, puis un autre montant dès la période suivante. */
async function faireLeBudget(): Promise<void> {
  await demanderA(
    'Faites-moi un budget pour les courses.',
    appel('tirelires-proposees'),
    appel('garder-tirelire-proposee', () => ['--cle', recu<Proposees>('tirelires-proposees').proposals.find((p) => p.tirelire.name === 'Courses')!.key]),
    texte('Le moteur propose ce budget, d’après vos dépenses.'),
  );
  // La conversation d'avant le rechargement n'est pas partie : la consigne, puis ce seul message et ce qu'il a fait lire.
  expect(dernier().corps.messages.filter((m) => m.role === 'user')).toHaveLength(1);
  expect(JSON.stringify(dernier().corps.messages.slice(1))).not.toContain('Loyer du studio');
  const budget = proposition();
  expect(budget.carte).toMatch(/Tirelire « Courses ».*Montant 200,00 €/);
  await repondre('Valider', budget.rendue);
  expect(await dotationAuPlan('septembre 2026')).toEqual(['200,00 €', '200,00 €']);

  await converser();
  await demanderA(
    'Passez-le à 250 €.',
    appel('tirelires'),
    appel('reviser-besoin', () => ['--besoin', recu<Tirelires>('tirelires').shelves.flatMap((s) => s.tirelires).find((x) => x.tirelireName === 'Courses')!.needs[0]!.needId, '--montant', '25000']),
    texte('Dès la période suivante, il serait de 250 €.'),
  );
  const revision = proposition();
  expect(revision.carte).toMatch(/après : 30 sept\. 2026.*Montant 250,00 €.*Valable du 1 oct\. 2026/);
  await repondre('Valider', revision.rendue);
  expect(await dotationAuPlan('septembre 2026')).toEqual(['200,00 €', '200,00 €']);
  expect(await dotationAuPlan('octobre 2026')).toEqual(['250,00 €', '250,00 €']);
}

/** Étape 10 : ce que le copilote a fait écrire se corrige à l'écran, sans lui. */
async function corrigerAlEcran(): Promise<void> {
  const avant = lignes();
  const besoin = projet().needs.find((n) => n.amount === 25000)!;
  await ecran('Tirelires');
  await saisir(document.querySelector<HTMLInputElement>(`main [data-besoin="${besoin.id}"] input.mt`)!, '240');
  verifierEcrit(avant, lignes(), { changes: [{ table: 'needs', id: besoin.id, columns: [{ column: 'amount', after: 24000 }] }] });
  expect(await dotationAuPlan('octobre 2026')).toEqual(['240,00 €', '240,00 €']);
  rienDePlusNEstParti();
}

/** Étape 11 : le copilote retiré, tout ce qui a été validé reste. */
async function retirer(): Promise<void> {
  const avant = lignes();
  await ecran('Copilote');
  await toucher('Retirer le copilote');
  await attendre(() => ici().includes('Copilote retiré'), 'le retrait');
  await rouvrirLApplication();
  expect(app.copilote).toBeUndefined();
  expect(lignes()).toEqual(avant);
  await allerAChaqueOnglet();
}

describe('[niveau 0] harnais du registre · I3 (U10) · #617', () => {
  afterEach(() => {
    vi.doUnmock('../src/lib/copilote');
    fixerLeJour(JOUR);
  });

  describe('parcours U10 · dans l’application, d’une base vide : le copilote lit et propose, l’utilisateur valide', () => {
    it('examiner, classer, tirer un flux, faire un budget et le changer ; rien ne s’écrit sans validation, et sans copilote rien ne part', async () => {
      await renseigner();
      await renseignerLeCompte();
      await importerLeReleve();
      await examiner();
      await classer();
      await faireUnFlux();
      await recharger();
      await faireLeBudget();
      await corrigerAlEcran();
      await retirer();
      // L'essai, et les échanges de huit messages.
      expect(envois.map((e) => e.url)).toEqual(Array(23).fill(`${ADRESSE}/chat/completions`));
    });

    it.fails('témoin rouge · une application où une proposition s’écrit dès que le copilote la fait', async () => {
      vi.doMock('../src/lib/copilote', async (original) => {
        const vrai = await original<typeof import('../src/lib/copilote')>();
        return {
          ...vrai,
          appeler: async (a: Parameters<typeof vrai.appeler>[0]) => {
            const r = await vrai.appeler(a);
            if (r.ok && r.proposition) vrai.valider(r.proposition);
            return r;
          },
        };
      });
      await renseigner();
      // Seul l'échec attendu compte : un autre laisse ce témoin sans échec, donc rouge.
      const erreur = await renseignerLeCompte().then(() => undefined, (e: Error) => e);
      if (erreur?.message.includes('des données ont changé avant « Valider »')) throw erreur;
    });
  });
});
