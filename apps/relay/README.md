# Relais Tirelire

Serveur minuscule (Node ≥ 20, aucune dépendance) qui garde un temps des paquets de changements
**chiffrés côté client**, par salon. Il ne peut pas lire les données.

```sh
PORT=8787 TIRELIRE_RELAY_DATA=/var/lib/tirelire node server.mjs
```

Dans l'application, sur l'appareil qui a les données : Plus → Synchronisation → Inviter un autre appareil →
Utiliser une autre adresse, et donner celle du serveur. L'invitation la porte ensuite : l'autre appareil la scanne ou
la colle, puis choisit « Rejoindre », sans rien saisir. Le salon et la clé de chiffrement viennent de la clé que
porte l'invitation, qui n'est jamais envoyée au serveur. Chaque appareil dépose ses changements et lit ceux des
autres.

Il lui faut une adresse en HTTPS, par un reverse proxy (Caddy, nginx) : l'application refuse une adresse en
`http://`, que le navigateur bloquerait, sauf sur la machine même (`localhost` ou `127.0.0.1` ; pas `[::1]`, qu'une page ne peut pas joindre). Aucun compte : le salon,
que personne ne devine, donne accès au dépôt ; la clé, que le serveur n'a pas, permet de le lire.

Le contrat — `POST /r/<salon>`, `GET /r/<salon>?site=&after=` et `DELETE /r/<salon>` — est le même que celui du relais PHP
(`apps/hebergement`) ; il est dans `docs/synchronisation.md`, « Le contrat du relais ».

**Ce que le serveur voit et garde** : le salon, des enveloppes chiffrées, l'heure de leur dépôt et, pour
chaque appareil, un pseudonyme propre au salon. Un dépôt s'efface après 90 jours, sans réglage : à la requête
suivante sur son salon ou, au plus un jour après, à une requête sur un autre ; plus tôt, si un appareil du
jeu le demande. Il ne reste alors que la génération et le compteur du salon. Changer la clé du jeu ferme
l'ancien salon : il ne garde que l'annonce, et refuse pour toujours tout dépôt et tout effacement. Un salon garde
100 Mio au plus, et le serveur 2 Gio. Vider ou perdre le dossier des données ne perd rien : à leur
synchronisation suivante, les appareils y redéposent tout ; mais le serveur oublie alors quels salons étaient fermés. Un seul serveur à la fois par dossier.
