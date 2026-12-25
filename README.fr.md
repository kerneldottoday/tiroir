# tiroir

**Un meuble à tiroirs pour tes post-it, sur ton propre serveur. Tes agents IA peuvent aussi y déposer des notes.**

Un tiroir par projet, des intercalaires dans chaque tiroir, un mur de post-it libre derrière chaque intercalaire.
Quelques fichiers Python, aucune dépendance, aucune base de données : ça s'installe en dix secondes et tout tient dans un fichier JSON qui t'appartient.

![Tiroir : ouvrir un tiroir, choisir un intercalaire, travailler sur le mur](docs/demo.gif)

[English version](README.md)

## Installer

Python 3.10 ou plus récent.

```bash
pipx install git+https://github.com/kerneldottoday/tiroir
tiroir set-password      # 14 caractères minimum ; seule une empreinte scrypt est gardée
tiroir                   # http://127.0.0.1:5950
```

Avec Docker : voir le [README anglais](README.md#docker) et `docker-compose.yml` (HTTPS automatique avec Caddy).
Pour des tiroirs créés en français (« arrivées », « divers », « général / docs / idées ») : `TIROIR_LANG=fr`.
L'interface suit la langue du navigateur.

## Ce que ça fait

- **Plusieurs meubles** : autant que tu veux, chacun avec son nom sur une plaque ; on passe de l'un à l'autre avec les flèches, le clavier ou en glissant du doigt.
- **Le meuble** : un tiroir par projet, qui s'ouvre et se referme en animation. On glisse un tiroir pour le ranger, le poser sur les archives (à gauche) ou la corbeille (à droite).
- **Les intercalaires et le mur** : post-it posés librement, zoom, mini-carte, quatre états, recherche, raccourcis (`N`, `F`, `/`).
- **Le courrier** : ce que les agents ont laissé, une note à la fois, trié au clavier : `1` à `9` range dans un tiroir, `Entrée` dans celui qui est suggéré, `F` fait, `R` répondre, `→` plus tard, `Z` annuler.
- **Les dormantes** : ce qui est à faire et que rien n'a touché depuis 30 jours revient une note à la fois, à finir, garder ou jeter (`D`).
- **Les agents travaillent depuis tes notes** : tu confies une note, un seul agent la prend, te questionne au besoin, puis rend compte dans la conversation de la note. Depuis un terminal ou par MCP.
- **En direct** : un changement fait ailleurs s'affiche aussitôt, et deux personnes qui écrivent dans la même note gardent chacune leur texte.
- **Des fils** entre les notes, et un **journal** de qui a fait quoi.
- **Les agents posent des questions** : chaque fichier `<dossier_agents>/<agent>/<note>.md` devient un post-it, dans « arrivées » ou dans le tiroir indiqué dans son en-tête (`project:`). Avec `question: oui`, la note attend ta réponse, que Tiroir écrit dans `<données>/answers/<agent>/` pour l'agent.
- **Cases à cocher et liens** dans les notes, **Ctrl+K** pour chercher dans tous les meubles, façades des tiroirs qui montrent les questions, les nouveautés et le « à faire ».
- **Installable** sur l'écran d'accueil du téléphone.
- **Le partage** : liens d'invitation en lecture ou en édition, sur tout, sur un meuble (avec ses futurs tiroirs) ou sur certains intercalaires, révocables d'un clic. Seul l'admin supprime.
- **Corbeille de 30 jours** pour les notes, les intercalaires et les tiroirs entiers, avec « Annuler ».
- **Des données à l'abri** : écriture atomique avec `fsync`, trois sauvegardes tournantes, une copie par jour pendant deux semaines, et un fichier abîmé n'est jamais pris pour un mur vide.

## Réglages, ligne de commande, sécurité

Tout est détaillé dans le [README anglais](README.md#settings). En bref : `tiroir set-password` change le mot de passe
et déconnecte tous les appareils admin, `tiroir export` sort tout le tiroir en JSON, `tiroir logout-all` coupe toutes les sessions.

**Depuis ton terminal** : `tiroir token add pc` sur le serveur, puis `tiroir login` sur ta machine ; ensuite
`tiroir note "texte" -t TIROIR`, `tiroir inbox` (questions des agents + arrivées), `tiroir show <id>` (une note en entier), `tiroir note "question" --ask` (un agent pose une question, il relit ta réponse avec `show`), `tiroir answer <id> "réponse"`,
`tiroir done <id>` et `tiroir count` pour une barre d'état. Détails dans le [README anglais](README.md#from-your-terminal).

**Confier une note** : coche « confier aux agents » dans sa fiche (ou `tiroir note "texte" --offer`). L'agent fait `tiroir next`, `take <id>`,
`reply <id> "message"`, puis `report <id> "résultat"` (`--ask` pour te poser une question, `--give-back` s'il ne peut pas).
En MCP, avec les mêmes réglages : `claude mcp add tiroir -- tiroir mcp`. Une note que tu n'as pas confiée ne peut pas être prise.

## Licence

[AGPL-3.0-or-later](LICENSE).
