# Relais Tirelire

Serveur minuscule (Node ≥ 20, aucune dépendance) qui garde un temps des paquets de changements
**chiffrés côté client**, par salon. Il ne peut pas lire les données.

```sh
PORT=8787 TIRELIRE_RELAY_DATA=/var/lib/tirelire node server.mjs
```

Dans l'application : Plus → Synchronisation : relier les appareils par une invitation, puis donner
l'adresse du serveur. Le salon et la clé de chiffrement viennent de la clé que porte l'invitation : rien
d'autre n'est à saisir, et la clé n'est jamais envoyée. Chaque appareil pousse ses changements et tire
ceux des autres.

Derrière un reverse proxy HTTPS de préférence (Caddy, nginx). Aucun compte : le salon,
que personne ne devine, donne accès au dépôt ; la clé, que le serveur n'a pas, permet de le lire.

Le contrat — `POST /r/<salon>` et `GET /r/<salon>?site=&after=` — est le même que celui du relais PHP
(`apps/hebergement`) ; il est dans `docs/synchronisation.md`, « Le contrat du relais ».

**Ce que le serveur voit et garde** : le salon, des enveloppes chiffrées, l'heure de leur dépôt et, pour
chaque appareil, un pseudonyme propre au salon. Un dépôt s'efface après 90 jours, sans réglage : à la requête
suivante sur son salon ou, au plus un jour après, à une requête sur un autre. Il ne reste alors que la
génération et le compteur du salon. Vider ou perdre le dossier des données ne perd rien : à leur
synchronisation suivante, les appareils y redéposent tout. Un seul serveur à la fois par dossier.
