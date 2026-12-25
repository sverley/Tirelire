// @vitest-environment jsdom
/**
 * Harnais d'audit de #818 (C8, C4, D30) : ce que la `v0.4` gardait dans ce navigateur se reprend en entier, sur un geste,
 * ou reste tel quel ; l'accueil le dit. Du registre : niveaux 0 et 1 ; les autres points sont dans `reprise-version-precedente-818-cas-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { app, attendre, ouvrirLApplication, ouvrirLesSignaux, pause, projet, rendu, rouvrirLApplication, t } from './ecran';
import { bouton, categorie, deuxJeux, garde, magasin, page, presser, retenu } from './jeuxDEssai';
import { ANNONCE, apresLaV04, base64, demanderLOuverture, demandes, formatGarde, INSTANCE, remis, toutCeQuiEstGarde, V04 } from './reprise-818-scene';

describe('[niveau 0] #818 · point 4 — l’écran qui précède l’ouverture', () => {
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

describe('[niveau 0] #818 · point 5 — « Ouvrir mes données »', () => {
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
});

describe('[niveau 0] #818 · point 8 — interrompue ou refusée, la reprise ne laisse jamais de mélange', () => {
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

  it('le fichier, l’instance et la marque s’écrivent ensemble : une seule transaction, ou rien', async () => {
    await apresLaV04();
    const ouvrir = indexedDB.open.bind(indexedDB);
    const ecrites: string[][] = [];
    indexedDB.open = ((nom: string) => {
      const r = ouvrir(nom);
      queueMicrotask(() => {
        const suite = r.onsuccess as unknown as () => void;
        r.onsuccess = () => {
          const { transaction } = r.result;
          r.result.transaction = ((...args: Parameters<typeof transaction>) => {
            const tx = transaction(...args);
            const cles: string[] = [];
            if (args[1] === 'readwrite') ecrites.push(cles);
            const magasin = tx.objectStore('files');
            const { put, delete: oter } = magasin;
            magasin.put = ((v: unknown, cle: string) => (cles.push(cle), put(v, cle))) as typeof put;
            magasin.delete = ((cle: string) => (cles.push(`${cle} ôté`), oter(cle))) as typeof oter;
            return tx;
          }) as typeof transaction;
          suite();
        };
      });
      return r;
    }) as typeof indexedDB.open;
    try {
      await demanderLOuverture();
    } finally {
      indexedDB.open = ouvrir;
    }
    expect(ecrites.map((cles) => cles.sort())).toEqual([['instance.json', 'ledger.sqlite', 'marque']]);
  });
});

describe('[niveau 0] #818 · point 4 — à plusieurs jeux', () => {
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

describe('[niveau 1] #818 · point 10 — le signal de l’accueil', () => {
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
