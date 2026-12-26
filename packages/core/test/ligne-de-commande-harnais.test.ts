/**
 * Harnais d'audit de #464 : la ligne de commande du cœur, qui lit un fichier comme l'application le
 * montre, sans rien écrire ni rien faire sortir. Tests du codeur, déplacés et classés par l'auditeur :
 * niveau 0 pour « rien ne s'écrit » (point 7) et « rien ne sort » (point 8, I7) ; niveau 1 pour ce que
 * les lectures rendent et ce qui passe au cœur (points 11 à 15, principe 13, D89 ; I2, I6) ; niveau 2
 * pour la table, l'aide, la vérification, la source, la date et la forme (points 1 à 6, 9 et 10 ;
 * D78, D58, D52) ; niveau 4 pour le contrôle du fichier fabriqué lui-même.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  PROCESS_ALERT_CODES,
  accountBalance,
  alive,
  budgetPeriodContaining,
  computePlan,
  exampleLedger,
  gapsBetweenOtherAccounts,
  indexLedger,
  operationsToProcess,
  periodReadingDate,
  principalNetOut,
  readAlerts,
  readPeriods,
  remainingToTransfer,
  settlementBalance,
  tirelireBalance,
  tirelireRealPosition,
  todayISO,
  unallocated,
  type Ledger,
} from '../src/index.js';
import { APPEL, COMMANDES, aide, executer, type Commande } from '../bin/commandes.js';
import { TEMOINS_ROUGES, lancerSansSortie } from './sans-sortie-cli.js';

const SQL = await initSqlJs();
const COEUR = resolve(import.meta.dirname, '..');
const RACINE = resolve(COEUR, '../..');
const LECTURES = ['soldes', 'plan', 'alertes', 'operations'] as const;
const DATE = '2026-10-15';

/** Joue la ligne de commande en mémoire : ce qu'elle écrit sur chaque sortie, et son code. */
async function jouer(args: string[], cwd = COEUR, commandes?: readonly Commande[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, commandes);
  return { code, sortie, erreur };
}
const json = (t: string) => JSON.parse(t) as Record<string, unknown>;
/** Ce que le cœur rend, tel qu'il passe en JSON. */
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Un fichier fabriqué, de données inventées (D84) : l'exemple écrit ligne à ligne, plus des opérations
 * importées non traitées et une paire possible de virement interne, pour que chaque lecture ait à dire.
 */
async function fichierFabrique(): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const op = (id: string, accountId: string, date: string, label: string, amount: number) =>
    store.upsert('operations', { id, accountId, origin: 'imported', date, label, normalizedLabel: label.toUpperCase(), amount, state: 'untreated' });
  op('op-fab-1', 'acc-principal', '2026-10-10', 'CARTE BOULANGERIE DU COIN', -1240);
  op('op-fab-2', 'acc-principal', '2026-10-12', 'VIR VERS LIVRET', -15000);
  op('op-fab-3', 'acc-livret', '2026-10-12', 'VIR DEPUIS COMPTE', 15000);
  const octets = store.export();
  store.close();
  return octets;
}
const FABRIQUE = await fichierFabrique();
/** Le grand livre du fichier fabriqué, tel que l'application l'ouvre. */
async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const l = s.load();
  s.close();
  return l;
}
function poser(octets: Uint8Array, nom = 'budget.sqlite'): { dossier: string; chemin: string } {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-464-'));
  writeFileSync(join(dossier, nom), octets);
  return { dossier, chemin: join(dossier, nom) };
}

describe('[niveau 2] #464 · 1 à 3. une seule table, dont l’aide est produite', () => {
  /** L'aide nomme-t-elle chaque commande, ce qu'elle rend, ses arguments et ses codes de sortie ? */
  const manques = (texte: string, commandes: readonly Commande[]) =>
    commandes.flatMap((c) => [
      ...(texte.includes(`\n${c.nom} `) || texte.includes(`\n${c.nom}\n`) ? [] : [`${c.nom} : nom`]),
      ...(texte.includes(c.rend) ? [] : [`${c.nom} : ce qu’elle rend`]),
      ...c.arguments.filter((a) => !texte.includes(`${a.forme} : ${a.dit}`)).map((a) => `${c.nom} : ${a.forme}`),
      ...Object.entries(c.sorties).filter(([k, d]) => !texte.includes(`${k} : ${d}`)).map(([k]) => `${c.nom} : sortie ${k}`),
    ]);

  it('sans commande, pour l’aide, la liste, qui nomme chaque commande de la table ; `aide tout`, l’aide entière ; une commande inconnue renvoie à la liste (#611)', async () => {
    for (const args of [[], ['aide'], ['--help'], ['-h']]) {
      const r = await jouer(args);
      expect(r.code, args.join(' ')).toBe(0);
      for (const c of COMMANDES) expect(r.sortie, c.nom).toMatch(new RegExp(`\n${c.nom}( \\(écrit\\))? : `));
    }
    const entiere = await jouer(['aide', 'tout']);
    expect(entiere.code).toBe(0);
    expect(manques(entiere.sortie, COMMANDES)).toEqual([]);
    const inconnue = await jouer(['n-existe-pas']);
    expect(inconnue.code).toBe(2);
    expect(inconnue.sortie).toBe('');
    expect(inconnue.erreur).toContain('Commande inconnue : n-existe-pas.');
    expect(inconnue.erreur).toContain(`${APPEL} aide`);
    expect(inconnue.erreur.length).toBeLessThan(300);
  });

  it('une commande ajoutée à la table paraît dans l’aide sans autre changement ; témoin : une aide qui l’omet rougit', async () => {
    const ajoutee: Commande = {
      nom: 'temoin',
      rend: 'rien, pour le test.',
      arguments: [{ forme: '--rien', dit: 'un argument témoin' }],
      sorties: { 0: 'toujours' },
      fait: [coeur.todayISO],
      lancer: async () => 0,
    };
    const table = [...COMMANDES, ajoutee];
    expect(manques((await jouer(['aide', 'tout'], COEUR, table)).sortie, table)).toEqual([]);
    expect(manques(aide(COMMANDES), table)).toEqual(['temoin : nom', 'temoin : ce qu’elle rend', 'temoin : --rien', 'temoin : sortie 0']);
  });

  it('chaque commande nomme au moins une fonction exportée du cœur, par la fonction elle-même ; on lit, de chaque export, si une commande le fait', () => {
    const exportees = new Set<unknown>(Object.values(coeur).filter((v) => typeof v === 'function'));
    for (const c of COMMANDES) {
      expect(c.fait.length, c.nom).toBeGreaterThan(0);
      for (const f of c.fait) expect(exportees.has(f), `${c.nom} : ${f.name}`).toBe(true);
    }
    const faites = new Set<unknown>(COMMANDES.flatMap((c) => c.fait));
    const couverture = Object.fromEntries(Object.entries(coeur).filter(([, v]) => typeof v === 'function').map(([n, v]) => [n, faites.has(v)]));
    // Ce que les écrans appellent pour ce que les lectures rendent (« Ce qui existe »).
    for (const n of ['verifierFichier', 'accountBalance', 'unallocated', 'settlementBalance', 'tirelireBalance', 'tirelireRealPosition', 'budgetPeriodContaining', 'periodReadingDate', 'computePlan', 'principalNetOut', 'remainingToTransfer', 'gapsBetweenOtherAccounts', 'readAlerts', 'operationsToProcess'])
      expect(couverture[n], n).toBe(true);
    expect(couverture['applyMatch']).toBe(true); // un geste qui écrit, fait depuis #527
  });

  it('un seul point d’entrée : le seul script des package.json qui lance un fichier de bin/ du cœur, et aucun autre fichier n’en donne l’appel d’une commande', () => {
    const fichiers = spawnSync('git', ['ls-files'], { cwd: RACINE, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    const scripts = fichiers
      .filter((f) => f.endsWith('package.json'))
      .flatMap((f) => Object.entries((JSON.parse(readFileSync(join(RACINE, f), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {}).map(([n, s]) => ({ f, n, s })))
      .filter(({ s }) => /bin\/[\w-]+\.ts/.test(s));
    expect(scripts.map(({ f, n }) => `${f}:${n}`)).toEqual(['packages/core/package.json:tirelire']);
    expect(APPEL).toBe('pnpm --silent --dir packages/core run tirelire');
    // Aucun texte du dépôt, hors de la table et des tests, n'appelle une commande : seule l'aide se nomme.
    const appels = fichiers
      .filter((f) => !f.startsWith('packages/core/bin/') && !f.startsWith('packages/core/test/') && /\.(md|ts|mjs|svelte|json|sh)$/.test(f))
      .flatMap((f) => [...readFileSync(join(RACINE, f), 'utf8').matchAll(/run tirelire ([\w-]+)/g)].map((m) => `${f} : ${m[1]}`))
      .filter((a) => !a.endsWith(' : aide'));
    expect(appels).toEqual([]);
  });
});

describe('[niveau 2] #464 · 4. verifier-fichier, une commande de la table, sous son nom', () => {
  it('même verdict et mêmes codes : 0 s’il s’ouvre, 1 s’il est refusé, 2 mal appelée ou illisible', async () => {
    const { dossier } = poser(FABRIQUE);
    const ouvre = await jouer(['verifier-fichier', 'budget.sqlite'], dossier);
    expect(ouvre.code).toBe(0);
    expect(ouvre.sortie).toBe('budget.sqlite : s’ouvre. Rien à compléter.\n');
    writeFileSync(join(dossier, 'pas-sqlite.sqlite'), 'bonjour');
    const refuse = await jouer(['verifier-fichier', 'pas-sqlite.sqlite'], dossier);
    expect(refuse.code).toBe(1);
    expect(refuse.sortie).toMatch(/^pas-sqlite\.sqlite : refusé\./);
    expect((await jouer(['verifier-fichier'], dossier)).code).toBe(2);
    expect((await jouer(['verifier-fichier', 'a.sqlite', 'b.sqlite'], dossier)).code).toBe(2);
    expect((await jouer(['verifier-fichier', 'absent.sqlite'], dossier)).code).toBe(2);
  });
});

describe('[niveau 2] #464 · 5 à 7. le fichier ou l’exemple, ouvert comme l’application l’ouvre, sans rien écrire', () => {
  it('un chemin relatif se lit depuis le dossier de l’appel ; --exemple lit l’exemple sans fichier', async () => {
    const { dossier } = poser(FABRIQUE);
    for (const c of LECTURES) {
      const f = await jouer([c, 'budget.sqlite', '--date', DATE], dossier);
      expect(f.code, c + f.erreur).toBe(0);
      expect(json(f.sortie)['source']).toEqual({ file: 'budget.sqlite' });
      const e = await jouer([c, '--exemple', '--date', DATE], mkdtempSync(join(tmpdir(), 'vide-')));
      expect(e.code, c + e.erreur).toBe(0);
      expect(json(e.sortie)['source']).toEqual({ example: true });
    }
    expect((await jouer(['soldes'])).code).toBe(2);
    expect((await jouer(['soldes', 'budget.sqlite', '--exemple'], dossier)).code).toBe(2);
  });

  it('un fichier que l’application refuse : le verdict de verifier-fichier, code 1, et rien d’autre', async () => {
    const { dossier } = poser(new TextEncoder().encode('pas une base'), 'mauvais.sqlite');
    const verdict = await jouer(['verifier-fichier', 'mauvais.sqlite'], dossier);
    for (const c of LECTURES) {
      const r = await jouer([c, 'mauvais.sqlite'], dossier);
      expect(r.code, c).toBe(1);
      expect(r.sortie, c).toBe('');
      expect(r.erreur, c).toBe(verdict.sortie);
    }
  });

  it('[niveau 0] ce que l’ouverture complète se complète en mémoire : un fichier à compléter se lit, et reste tel quel', async () => {
    const db = new SQL.Database(FABRIQUE);
    db.exec('DROP TABLE automations');
    const octets = db.export();
    db.close();
    const { dossier, chemin } = poser(octets);
    expect((await jouer(['verifier-fichier', 'budget.sqlite'], dossier)).sortie).toContain('table automations absente : ouverte vide');
    const r = await jouer(['soldes', 'budget.sqlite', '--date', DATE], dossier);
    expect(r.code, r.erreur).toBe(0);
    expect(readFileSync(chemin).equals(octets)).toBe(true);
  });

  it('[niveau 0] après chaque commande, le fichier est identique à l’octet près, et rien n’est apparu ni n’a changé dans son dossier', async () => {
    const { dossier, chemin } = poser(FABRIQUE);
    const etat = () => readdirSync(dossier).map((n) => { const s = statSync(join(dossier, n)); return `${n} ${s.size} ${s.mtimeMs}`; });
    const avant = etat();
    for (const c of ['verifier-fichier', ...LECTURES]) {
      await jouer(c === 'verifier-fichier' ? [c, 'budget.sqlite'] : [c, 'budget.sqlite', '--date', DATE], dossier);
      expect(readFileSync(chemin).equals(FABRIQUE), c).toBe(true);
      expect(etat(), c).toEqual(avant);
    }
  }, 60_000);
});

describe('[niveau 0] #464 · 8. rien ne sort de la machine (I7)', () => {
  it('chaque commande, avec toute connexion hors de la machine refusée, rend pourtant son résultat, la première par le point d’entrée', async () => {
    const { dossier } = poser(FABRIQUE);
    const jobs = [...LECTURES.map((nom) => ({ nom, args: ['budget.sqlite', '--date', DATE], cwd: dossier })), { nom: 'soldes', args: ['--exemple'], cwd: dossier }];
    const rejeu = await lancerSansSortie(['verifier-fichier', 'budget.sqlite'], dossier, jobs);
    expect(rejeu.manques, rejeu.stderr).toEqual([]);
    expect(rejeu.etapes.map((e) => [e.nom, e.code, e.sortie.length > 0])).toEqual(["point d'entrée", ...jobs.map((j) => j.nom)].map((nom) => [nom, 0, true]));
    // Témoins : une connexion tentée fait rougir en nommant la commande, erreur interceptée ou non.
    expect(rejeu.temoins, rejeu.stderr).toEqual(TEMOINS_ROUGES);
  }, 60_000);
});

describe('[niveau 2] #464 · 9 et 10. la date de lecture, et la forme', () => {
  it('une date mal formée : code 2, en le disant sur la sortie d’erreur ; sans date, le jour de la machine', async () => {
    for (const c of LECTURES)
      for (const d of ['15/10/2026', '2026-02-30', 'demain']) {
        const r = await jouer([c, '--exemple', '--date', d]);
        expect(r.code, `${c} ${d}`).toBe(2);
        expect(r.sortie).toBe('');
        expect(r.erreur).toContain(`« ${d} » n’en est pas une`);
      }
    expect((await jouer(['plan', '--exemple', '--periode', '2026-13-01'])).code).toBe(2);
    expect((await jouer(['alertes', '--exemple', '--depuis', 'hier'])).code).toBe(2);
    expect((await jouer(['alertes', '--exemple', '--periodes', '0'])).code).toBe(2);
    expect((await jouer(['alertes', '--exemple', '--genres', 'inconnu'])).code).toBe(2);
    expect((await jouer(['soldes', '--exemple', '--date'])).code).toBe(2);
    const auJour = await jouer(['soldes', '--exemple']);
    expect(json(auJour.sortie)['readingDate']).toBe(todayISO());
  });

  it('un document JSON ; chaque identifiant porte, à côté, le nom que l’application montre', async () => {
    const { dossier } = poser(FABRIQUE);
    const ledger = await ledgerDe(FABRIQUE);
    const noms = new Map<string, string>([...ledger.accounts, ...ledger.tirelires, ...ledger.categories, ...ledger.plannedFlows].map((r) => [r.id, r.name]));
    for (const o of ledger.operations) noms.set(o.id, o.label);
    // Un besoin : il porte un nom, quel qu'il soit (l'auditeur ; « besoin », point 10).
    const besoins = new Set(ledger.needs.map((n) => n.id));
    for (const c of LECTURES) {
      const doc = json((await jouer([c, 'budget.sqlite', '--date', DATE], dossier)).sortie);
      const sansNoms: string[] = [];
      expect(doc['readingDate']).toBe(DATE);
      const sansNom: string[] = [];
      const parcourir = (v: unknown, ou: string) => {
        if (Array.isArray(v)) return v.forEach((x, i) => parcourir(x, `${ou}[${i}]`));
        if (typeof v !== 'object' || v === null) return;
        const o = v as Record<string, unknown>;
        for (const [k, x] of Object.entries(o)) {
          parcourir(x, `${ou}.${k}`);
          const m = /^(.*)(Account|account|Tirelire|tirelire|Category|category|Flow|flow|Operation|operation|debit|credit)Id$/.exec(k);
          if (!m || typeof x !== 'string' || !noms.has(x)) continue;
          const base = k.slice(0, -2);
          if (o[`${base}Name`] !== noms.get(x) && o[`${base}Label`] !== noms.get(x)) sansNom.push(`${ou}.${k}`);
        }
        // Un besoin, et une liste d'identifiants (`flowIds`…) : chacun a son nom, à côté (l'auditeur).
        for (const [k, x] of Object.entries(o)) {
          if (/^(.*)(Need|need)Id$/.test(k) && typeof x === 'string' && besoins.has(x) && typeof o[`${k.slice(0, -2)}Name`] !== 'string') sansNom.push(`${ou}.${k}`);
          if (!/Ids$/.test(k) || !Array.isArray(x) || !x.some((i) => typeof i === 'string' && noms.has(i))) continue;
          const base = k.slice(0, -3);
          const cote = (o[`${base}Names`] ?? o[`${base}Labels`]) as unknown;
          if (!Array.isArray(cote) || cote.length !== x.length || x.some((i, j) => noms.has(i as string) && cote[j] !== noms.get(i as string))) sansNoms.push(`${ou}.${k}`);
        }
      };
      parcourir(doc, c);
      expect(sansNom, c).toEqual([]);
      expect(sansNoms, c).toEqual([]);
    }
  });
});

describe('[niveau 1] #464 · 11 à 15. chaque lecture rend ce que rend le cœur, à la même base et à la même date', () => {
  const cas = [
    { nom: 'l’exemple', args: ['--exemple'], ledger: async () => exampleLedger(), cwd: COEUR },
    { nom: 'un fichier fabriqué', args: ['budget.sqlite'], ledger: () => ledgerDe(FABRIQUE), cwd: poser(FABRIQUE).dossier },
  ];
  for (const k of cas)
    describe(k.nom, () => {
      const lire = async (c: string, ...plus: string[]) => {
        const r = await jouer([c, ...k.args, '--date', DATE, ...plus], k.cwd);
        expect(r.code, r.erreur).toBe(0);
        return json(r.sortie);
      };

      it('11. les soldes : comptes vivants (solde et non affecté, ou règlement d’un tiers) et tirelires vivantes (solde, position réelle)', async () => {
        const l = await k.ledger();
        const idx = indexLedger(l);
        const doc = await lire('soldes');
        expect(doc['accounts']).toMatchObject(
          alive(l.accounts).map((a) =>
            a.tracksSettlement
              ? { accountId: a.id, accountName: a.name, third: true, principalOwes: settlementBalance(a, l, idx, DATE) }
              : { accountId: a.id, accountName: a.name, third: false, balance: accountBalance(a, l, DATE), unallocated: unallocated(a, l, idx, DATE) },
          ),
        );
        expect(doc['tirelires']).toMatchObject(
          alive(l.tirelires).map((e) => ({ tirelireId: e.id, tirelireName: e.name, balance: tirelireBalance(e, idx, DATE), position: tirelireRealPosition(e, idx, DATE) })),
        );
      });

      it('12. le plan de la période qui contient la date demandée, lu comme l’écran Plan le lit', async () => {
        const l = await k.ledger();
        for (const periode of [undefined, '2026-11-20', '2026-09-01']) {
          const doc = await lire('plan', ...(periode ? ['--periode', periode] : []));
          const p = budgetPeriodContaining(periode ?? DATE, l.settings.periodStartDay);
          const asOf = periodReadingDate(p, DATE);
          const plan = computePlan(l, asOf, DATE);
          expect(doc['period']).toEqual(enJson(p));
          expect(doc['planReadingDate']).toBe(periode === '2026-11-20' || periode === '2026-09-01' ? p.start : DATE);
          expect(doc['plan']).toMatchObject(enJson(plan));
          expect(doc['principalNetOut']).toBe(principalNetOut(plan));
          expect(doc['gapsBetweenOtherAccounts']).toMatchObject(enJson(gapsBetweenOtherAccounts(l, plan)));
          expect(doc['remainingToTransfer']).toMatchObject(
            plan.transfers.flatMap((t) => t.breakdown.map((b) => ({ accountId: t.accountId, tirelireId: b.tirelireId, amount: remainingToTransfer(t, b.tirelireId)?.amount ?? null }))),
          );
        }
      });

      it('13. les alertes de la lecture, toutes ou seulement les genres demandés, telles que le cœur les rend', async () => {
        const l = await k.ledger();
        const toutes = await lire('alertes');
        expect(toutes['periods']).toEqual(enJson(readPeriods(l, { today: DATE })));
        expect(toutes['alerts']).toMatchObject(enJson(readAlerts(l, { today: DATE, from: DATE })));
        const plusieurs = await lire('alertes', '--depuis', '2026-09-01', '--periodes', '3', '--genres', 'missingFlow,untreatedOperations');
        expect(plusieurs['alerts']).toMatchObject(enJson(readAlerts(l, { today: DATE, from: '2026-09-01', count: 3 }, ['missingFlow', 'untreatedOperations'])));
        expect((plusieurs['periods'] as unknown[]).length).toBe(3);
      });

      it('14. les opérations à traiter : la liste « Non traitées » d’Opérations, dans son ordre, avec ce qui les y met', async () => {
        const l = await k.ledger();
        const doc = await lire('operations');
        const attendu = operationsToProcess(l, readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES));
        expect(doc['operations']).toMatchObject(
          enJson(attendu.map(({ operation: o, ...pourquoi }) => ({ operationId: o.id, date: o.date, label: o.label, accountId: o.accountId, amount: o.amount, state: o.state, ...pourquoi }))),
        );
      });
    });

  it('[niveau 4] le fichier fabriqué a de quoi dire : des opérations à traiter, dont une paire de virement interne', async () => {
    const doc = json((await jouer(['operations', 'budget.sqlite', '--date', DATE], cas[1]!.cwd)).sortie);
    const ops = doc['operations'] as Array<{ operationId: string; untreated: boolean; transferPairs: unknown[] }>;
    expect(ops.map((o) => o.operationId)).toEqual(expect.arrayContaining(['op-fab-1', 'op-fab-2', 'op-fab-3']));
    expect(ops.find((o) => o.operationId === 'op-fab-2')!.transferPairs.length).toBeGreaterThan(0);
  });
});

describe('[niveau 1] #464 · 15. ce que les écrans calculaient passe au cœur', () => {
  it('la liste à traiter : les non traitées, plus celles qui se proposent comme ordre ou comme côté de paire, quel que soit leur état, dans l’ordre de la liste', async () => {
    const l = await ledgerDe(FABRIQUE);
    const alertes = readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES);
    // Un côté de la paire proposée, qui n'est plus « non traitée » : il reste dans la liste.
    l.operations.find((o) => o.id === 'op-fab-3')!.state = 'reconciled';
    const liste = operationsToProcess(l, alertes);
    const ids = liste.map((x) => x.operation.id);
    expect(ids).toContain('op-fab-3');
    expect(liste.find((x) => x.operation.id === 'op-fab-3')!.untreated).toBe(false);
    expect(ids).toEqual(
      alive(l.operations)
        .filter((o) => o.state === 'untreated' || alertes.some((a) => (a.code === 'transferToOrder' && a.operationId === o.id) || (a.code === 'transferPairProposal' && (a.debitId === o.id || a.creditId === o.id))))
        .sort(coeur.operationListOrder)
        .map((o) => o.id),
    );
  });

  it('le plan : total net, reste à virer et écarts hors du compte principal, comme l’écran les calculait', () => {
    const l = exampleLedger();
    const plan = computePlan(l, DATE);
    expect(principalNetOut(plan)).toBe(plan.transfers.reduce((s, t) => s + t.net, 0));
    for (const t of plan.transfers)
      for (const b of t.breakdown) {
        const o = t.orders.find((x) => x.tirelireId === b.tirelireId);
        expect(remainingToTransfer(t, b.tirelireId)).toEqual(o && !o.back ? { amount: o.standing + o.exceptional, status: o.status } : undefined);
        // Ce qui est à ramener ne se dit plus « à virer » avec un signe négatif (#590, point 9).
        if (o?.back) expect(o.amount).toBe(-o.back);
      }
    const principal = l.accounts.find((a) => a.kind === 'principal')!.id;
    expect(gapsBetweenOtherAccounts(l, plan)).toEqual(plan.gaps.filter((g) => g.fromAccountId !== principal && g.toAccountId !== principal));
    // L'exemple n'a d'écart que depuis le compte principal : les trois sens, posés à la main (l'auditeur).
    const ecart = (fromAccountId: string, toAccountId: string) => ({ tirelireId: 't', tirelireName: 'T', fromAccountId, toAccountId, amount: 100, status: 'todo' as const });
    const gaps = [ecart(principal, 'acc-livret'), ecart('acc-livret', principal), ecart('acc-livret', 'acc-livret-jeune')];
    expect(gapsBetweenOtherAccounts(l, { ...plan, gaps })).toEqual([gaps[2]]);
  });

  it('la position réelle d’une tirelire : ses composantes non nulles, compte par compte', () => {
    const l = exampleLedger();
    const idx = indexLedger(l);
    for (const e of alive(l.tirelires))
      expect(tirelireRealPosition(e, idx, DATE)).toEqual([...coeur.tirelireComponents(e, idx, DATE)].filter(([, a]) => a !== 0).map(([accountId, amount]) => ({ accountId, amount })));
  });
});
