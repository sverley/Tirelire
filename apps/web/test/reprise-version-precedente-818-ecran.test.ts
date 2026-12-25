// @vitest-environment jsdom
/**
 * #818 — ce que la `v0.4` gardait dans ce navigateur, et ses fichiers, dans l'application montée sans navigateur.
 * Le projet est celui que la `v0.4` a écrit (`packages/core/test/version-precedente`), inventé (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, LedgerStore, type InstanceState } from '@tirelire/core';
import { fichierV04, lignes, ouvrirSql, sqlJs, viergeV04 } from '../../../packages/core/test/version-precedente/projet';
import { abriter } from '../src/lib/abri';
import { app, attendre, ecran, fixerLeJour, ouvrirLApplication, ouvrirLesSignaux, pause, projet, rendu, rouvrirLApplication, t } from './ecran';
import { bouton, categorie, deuxJeux, donner, garde, magasin, page, presser, retenu } from './jeuxDEssai';

const V04 = fichierV04();
const INSTANCE = {
  siteId: 'aaaaaaaaaaaa',
  lastHlc: '1773993737000:0000:aaaaaaaaaaaa',
  knowledge: { aaaaaaaaaaaa: '1773993737000:0000:aaaaaaaaaaaa' },
  local: { derniere_sauvegarde: JSON.stringify({ date: '2026-03-18', marque: '1.a.b' }) },
};
const ANNONCE = 'Vos données viennent de la version précédente de Tirelire, la v0.4';
const base64 = (o: Uint8Array) => Buffer.from(o).toString('base64');

let remis: Array<{ nom: string; octets: Promise<ArrayBuffer> }> = [];
let demandes: string[] = [];
let accord = true;
beforeEach(() => {
  fixerLeJour('2026-03-20');
  localStorage.clear();
  sessionStorage.clear();
  remis = [];
  demandes = [];
  accord = true;
  let dernier: Blob;
  URL.createObjectURL = (b) => ((dernier = b as Blob), 'blob:essai');
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download) remis.push({ nom: this.download, octets: lireLeBlob(dernier) });
  };
  window.confirm = (m) => (demandes.push(String(m)), accord);
});
const lireLeBlob = (b: Blob) =>
  new Promise<ArrayBuffer>((fin) => {
    const r = new FileReader();
    r.onload = () => fin(r.result as ArrayBuffer);
    r.readAsArrayBuffer(b);
  });

/** Le navigateur garde ce que la `v0.4` y avait mis ; `abrite` : ce que sa page n'avait pas fini d'enregistrer. */
async function apresLaV04({ octets = V04, instance = INSTANCE as InstanceState, abrite }: { octets?: Uint8Array; instance?: InstanceState; abrite?: Uint8Array } = {}) {
  await ouvrirLApplication();
  await retenu();
  await app.ecrireMaintenant();
  await pause();
  const m = await magasin('readwrite');
  m.put(octets, 'ledger.sqlite');
  m.put(JSON.stringify(instance), 'instance.json');
  m.put('marque-v04', 'marque');
  await pause();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('tirelire.deviceName', 'Téléphone');
  if (abrite) expect(abriter('tirelire/abri/', { octets: abrite, instance: JSON.stringify(instance) }, [{ marque: 'marque-v04', octets }])).toBe(true);
  // Celui d'un état que rien ne garde plus : la `v0.4` l'aurait effacé, et rien ne s'efface ici non plus.
  localStorage.setItem('tirelire/abri/perime', JSON.stringify({ forme: 1, le: 1, marques: ['autre'], taille: 1, somme: 1, blocs: [], contenu: '', instance: '{}' }));
  const avant = await toutCeQuiEstGarde();
  await rouvrirLApplication();
  return avant;
}
const toutCeQuiEstGarde = async () => ({ base: await garde(), local: { ...localStorage } });
const demanderLOuverture = async () => {
  await presser('Ouvrir mes données');
  await attendre(() => app.ready, 'l’ouverture');
};
const FORMAT = `SELECT value FROM meta WHERE key = 'format_version'`;
const formatGarde = async () => lignes(ouvrirSql(Buffer.from((await garde())['ledger.sqlite'] as string, 'base64')), FORMAT)[0]!['value'];

describe('[niveau 4] #818 · point 4 — l’écran qui précède l’ouverture', () => {
  it('il dit d’où viennent les données, et ne propose qu’une copie et l’ouverture ; rien de ce que garde le navigateur ne change, et rouvrir y ramène', async () => {
    const avant = await apresLaV04();
    for (let i = 0; i < 2; i++) {
      expect(page()).toContain(ANNONCE);
      expect(page()).toContain('sans rien perdre');
      expect(bouton('Enregistrer une copie')).toBeDefined();
      expect(bouton('Ouvrir mes données')).toBeDefined();
      expect([...document.querySelectorAll('main button')].map(t)).toEqual(['Enregistrer une copie', 'Ouvrir mes données']);
      expect(demandes).toEqual([]);
      await pause(50);
      expect(await toutCeQuiEstGarde()).toEqual(avant);
      await rouvrirLApplication();
    }
  });

  it('la copie est ce que tenait la v0.4, octet pour octet, ce que la page avait mis à l’abri compris', async () => {
    const saisi = fichierV04((db) => void db.run(`UPDATE operations SET label = 'Dernière saisie' WHERE id = 's-especes'`));
    const avant = await apresLaV04({ abrite: saisi });
    await presser('Enregistrer une copie');
    expect(remis.map((r) => r.nom)).toEqual(['tirelire-v0.4-2026-03-20.sqlite']);
    expect(base64(new Uint8Array(await remis[0]!.octets))).toBe(base64(saisi));
    expect(await toutCeQuiEstGarde()).toEqual(avant);
    await demanderLOuverture();
    expect(projet().operations.find((o) => o.id === 's-especes')?.label).toBe('Dernière saisie');
  });

  it('des données de la v0.4 qui ne respectent pas son format se refusent comme aujourd’hui, sans rien changer', async () => {
    const avant = await apresLaV04({ octets: fichierV04((db) => void db.run(`PRAGMA ignore_check_constraints = 1; UPDATE operations SET state = 'autre' WHERE id = 's-especes'`)) });
    expect(page()).toContain('Ces données ne s\'ouvrent pas ici');
    expect(await toutCeQuiEstGarde()).toEqual(avant);
  });
});

describe('[niveau 4] #818 · points 5 et 7 — « Ouvrir mes données »', () => {
  it('les reprend, les enregistre, et ouvre le Plan ; le nom de l’appareil et la dernière sauvegarde restent', async () => {
    await apresLaV04();
    await demanderLOuverture();
    expect(app.view).toBe('plan');
    expect(page()).toContain('Revenus');
    expect(await formatGarde()).not.toBe('11');
    expect(projet().operations.length).toBeGreaterThan(20);
    expect(app.sauvegarde?.date).toBe('2026-03-18');
    expect(localStorage.getItem('tirelire.deviceName')).toBe('Téléphone');
    expect(app.store.siteId).toBe('aaaaaaaaaaaa');
    await rouvrirLApplication();
    expect(app.ready).toBe(true);
    expect(page()).not.toContain(ANNONCE);
  });

  it('dit une fois que les données sont reprises, combien de paires sont dites distinctes et où le défaire, et qu’il faut réinviter les autres appareils', async () => {
    await apresLaV04();
    await demanderLOuverture();
    for (const dit of ['Vos données sont reprises', '5 paires d’opérations', '« Ne plus les dire différentes »', '« Inviter un autre appareil »']) expect(page(), dit).toContain(dit);
    await presser('J’ai vu');
    expect(page()).not.toContain('Vos données sont reprises');
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    expect(page()).not.toContain('Vos données sont reprises');
  });

  it('sans autre appareil connu ni paire qui se ressemble, il n’en est rien dit', async () => {
    await apresLaV04({ octets: fichierV04((db) => void db.run(`DELETE FROM devices WHERE id = 'bbbbbbbbbbbb'; DELETE FROM operations WHERE origin = 'imported'; DELETE FROM sub_operations; UPDATE operations SET resumed_operation_id = NULL`)) });
    await demanderLOuverture();
    expect(page()).toContain('Vos données sont reprises');
    expect(page()).not.toContain('Inviter un autre appareil');
    expect(page()).not.toContain('Ne plus les dire différentes');
  });

  it('des données vierges s’ouvrent sans cet écran, et sans rien dire', async () => {
    await apresLaV04({ octets: viergeV04(), instance: { siteId: 'aaaaaaaaaaaa' } });
    expect(app.ready).toBe(true);
    expect(page()).not.toContain(ANNONCE);
    expect(page()).not.toContain('Vos données sont reprises');
    expect(await formatGarde()).not.toBe('11');
  });
});

describe('[niveau 4] #818 · point 8 — interrompue ou refusée, la reprise ne laisse jamais de mélange', () => {
  it('le navigateur refuse d’écrire : c’est dit comme ailleurs, et les données de la v0.4 restent entières', async () => {
    const avant = await apresLaV04();
    // La lecture aboutit ; la première écriture, elle, n'a pas de place.
    const ouvrir = indexedDB.open.bind(indexedDB);
    let fois = 0;
    indexedDB.open = ((n: string) => {
      if (++fois === 1) return ouvrir(n);
      const r = { error: new Error('plus de place') } as unknown as { onerror?: () => void };
      setTimeout(() => r.onerror?.(), 0);
      return r;
    }) as unknown as typeof indexedDB.open;
    try {
      await demanderLOuverture();
      expect(document.querySelector('.refus-enregistrement')).not.toBeNull();
      expect(projet().operations.length).toBeGreaterThan(20);
    } finally {
      indexedDB.open = ouvrir as typeof indexedDB.open;
    }
    expect((await toutCeQuiEstGarde()).base).toEqual(avant.base);
    await rouvrirLApplication();
    expect(page()).toContain(ANNONCE);
  });
});

describe('[niveau 4] #818 · points 6 et 7 — un fichier de la v0.4 donné à l’application', () => {
  it('« Importer un fichier… » dans une application vierge : la question dit d’où il vient, et qu’il ne change pas', async () => {
    await ouvrirLApplication();
    await ecran('Réglages');
    await donner('Importer un fichier', V04);
    await attendre(() => app.ledger.operations.length > 20 || !!bouton('Remplacer les données ouvertes'), 'la question');
    const dit = [...demandes, page()].join(' ');
    expect(dit).toContain('Il vient de la version précédente de Tirelire, la v0.4');
    expect(dit).toContain('ne changera pas');
    if (bouton('Remplacer les données ouvertes')) await presser('Remplacer les données ouvertes');
    await attendre(() => app.ledger.operations.length > 20, 'les données');
    for (const texte of ['Vos données sont reprises', 'Le fichier choisi vient de la version précédente', '5 paires d’opérations']) expect(page()).toContain(texte);
    expect(page()).not.toContain('Inviter un autre appareil');
  });

  it('« Ouvrir à côté » : les données ouvertes ne changent pas, et le nouveau jeu dit d’où il vient', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await retenu();
    await ecran('Réglages');
    await donner('Importer un fichier', V04);
    await attendre(() => !!bouton('Ouvrir à côté'), 'le choix');
    expect(page()).toContain('Il vient de la version précédente de Tirelire, la v0.4');
    await presser('Ouvrir à côté');
    await attendre(() => app.jeu !== 'premier' && app.ready, 'le jeu');
    expect(page()).toContain('Le fichier choisi vient de la version précédente');
    expect(app.ledger.operations.length).toBeGreaterThan(20);
    await app.ouvrirJeu('premier');
    expect(app.ledger.categories.map((c) => c.id)).toEqual(['foyer']);
    expect(app.reprise).toBeUndefined();
  });

  it('« Créer depuis un fichier… » : de même', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await retenu();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', V04);
    await attendre(() => app.jeu !== 'premier' && app.ready, 'le jeu');
    expect(page()).toContain('Le fichier choisi vient de la version précédente');
    expect(page()).toContain('5 paires d’opérations');
  });

  it('remplacer les données efface ce qu’une reprise d’avant avait encore à dire', async () => {
    await apresLaV04();
    await demanderLOuverture();
    await app.replaceWith(exampleLedger());
    await rendu();
    expect(page()).not.toContain('Vos données sont reprises');
  });
});

describe('[niveau 4] #818 · point 4 — à plusieurs jeux', () => {
  it('l’écran laisse ouvrir un autre jeu, et la v0.4 y reste telle quelle', async () => {
    await ouvrirLApplication();
    const second = await deuxJeux();
    await app.ouvrirJeu('premier');
    await retenu();
    await app.ouvrirJeu(second);
    await retenu();
    await app.ecrireMaintenant();
    await pause();
    const m = await magasin('readwrite');
    m.put(V04, 'ledger.sqlite');
    m.put(JSON.stringify(INSTANCE), 'instance.json');
    await pause();
    const avant = (await garde())['ledger.sqlite'];
    await app.ouvrirJeu('premier');
    await rendu();
    expect(page()).toContain(ANNONCE);
    await presser('Jeux de données');
    expect(app.view).toBe('jeux');
    await app.ouvrirJeu(second);
    await rendu();
    expect(app.ready).toBe(true);
    expect((await garde())['ledger.sqlite']).toBe(avant);
  });
});

describe('[niveau 4] #818 · point 10 — le signal de l’accueil', () => {
  it('ne dit plus qu’un fichier d’aujourd’hui peut ne plus s’ouvrir à la version suivante', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await rendu();
    await attendre(() => page().includes('Sauvegarde à faire'), 'le signal');
    await ouvrirLesSignaux();
    expect(page()).toContain('la version suivante de Tirelire ouvrira un fichier d\'aujourd\'hui');
    expect(page()).toContain('une version plus lointaine peut le refuser');
    expect(page()).not.toContain('ne plus s\'ouvrir');
  });
});

// Le fichier d'essai est bien au format de la `v0.4`, et cette version ne l'ouvre pas sans le reprendre.
it('[niveau 4] #818 — témoin : sans reprise, ce fichier ne s’ouvre pas', async () => {
  await expect(LedgerStore.create({ sqlJs, bytes: V04 })).rejects.toThrow('version précédente');
});
