# Relais Tirelire

Serveur minuscule (Node ≥ 20, aucune dépendance) qui stocke des paquets de changements
**chiffrés côté client** par salon. Il ne peut pas lire les données.

```sh
PORT=8787 TIRELIRE_RELAY_DATA=/var/lib/tirelire node server.mjs
```

Dans l'application : Plus → Synchronisation : relier les appareils par une invitation, puis donner
l'adresse du serveur. Le salon et la clé de chiffrement viennent de la clé que porte l'invitation : rien
d'autre n'est à saisir, et la clé n'est jamais envoyée. Chaque appareil pousse ses changements et tire
ceux des autres.

Derrière un reverse proxy HTTPS de préférence (Caddy, nginx). Aucun compte : le salon,
que personne ne devine, donne accès au dépôt ; la clé, que le serveur n'a pas, permet de le lire.
