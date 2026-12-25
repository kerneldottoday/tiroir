/* Languages: the interface is written in French (the original); EN translates it.
   Language = localStorage "tiroir-lang" if set, else the browser language (fr* -> French, anything else -> English).
   t('texte {name}', { name: x }) translates then fills {placeholders}; static HTML text and labels are translated on load. */
(function () {
  'use strict';
  var EN = {
    /* states */
    'À faire': 'To do', 'En cours': 'Doing', 'Info': 'Info', 'Fait': 'Done', 'Tout': 'All', 'État': 'Status',
    /* wall */
    'Tous les projets': 'All drawers', 'Sans dossier': 'No tab', 'Corbeille': 'Trash', 'En ligne': 'Online', 'Hors ligne': 'Offline',
    'Connexion': 'Connecting', 'Nouvelle note': 'New note', 'Note effacée définitivement': 'Note deleted for good',
    'Note mise à la corbeille': 'Note moved to the trash', 'Annuler': 'Undo', 'Invité · édition': 'Guest · edit', 'Invité · lecture': 'Guest · read',
    'Sans titre': 'Untitled', 'Aucun résultat': 'No result', 'Rien pour l’instant': 'Nothing yet', 'Effacer définitivement': 'Delete for good',
    'Supprimer': 'Delete', 'Modifiée le {d}': 'Edited {d}', 'Source : {s}': 'Source: {s}', 'Restaurer': 'Restore', 'Effacer': 'Delete',
    'Sûr ?': 'Sure?', 'Sûr ? (corbeille)': 'Sure? (trash)', 'Confirmer ?': 'Confirm?', 'Nouveau nom du dossier': 'New tab name',
    'Tiroirs dans la corbeille': 'Drawers in the trash', 'Intercalaires dans la corbeille': 'Tabs in the trash', 'sans tiroir': 'no drawer',
    '« {name} » mis à la corbeille': '“{name}” moved to the trash', '« {name} » effacé définitivement': '“{name}” deleted for good',
    '« {name} » rangé dans les archives': '“{name}” archived', '« {name} » sorti des archives': '“{name}” unarchived',
    'Liste': 'List', 'Tout voir': 'Fit all', '+ Note': '+ Note', 'Quitter': 'Log out', 'Renommer': 'Rename', 'Fermer': 'Close',
    'Centrer': 'Center', 'Dossier': 'Tab', 'Titre': 'Title', 'Contenu': 'Content', '← Tiroir': '← Drawer', 'Chercher…': 'Search…',
    'dossier vide\ndouble-clic sur le mur, ou « + note »': 'empty tab\ndouble-click on the wall, or “+ note”',
    'Carte du mur : cliquer pour se déplacer': 'Wall map: click to move', 'Chercher une note': 'Search a note', 'Dézoomer': 'Zoom out',
    'Zoomer': 'Zoom in', 'Fiche de la note': 'Note details', 'Filtrer par état': 'Filter by status', 'Liste des notes': 'Notes list',
    'Mur de notes': 'Notes wall', 'Notes enregistrées sur ton serveur': 'Notes saved on your server', 'Ouvrir la liste des notes': 'Open the notes list',
    'Revenir au tiroir des projets': 'Back to the drawer', 'Zoom 100 %': 'Zoom 100%',
    /* drawers and tabs */
    'général': 'general', 'idées': 'ideas', 'tiroir': 'drawer', 'tiroirs': 'drawers', 'intercalaire': 'tab', 'intercalaires': 'tabs',
    'note': 'note', 'notes': 'notes', 'tout': 'all', 'archives': 'archives', 'corbeille': 'trash', 'ranger': 'put away', 'remettre': 'bring back',
    'désarchiver': 'unarchive', 'retirer': 'remove', '30 jours': '30 days', 'partager': 'share', 'quitter': 'log out', '← meuble': '← cabinet',
    'tiroir « {name} » rangé aux archives': 'drawer “{name}” archived', 'tiroir « {name} » remis dans le meuble': 'drawer “{name}” back in the cabinet',
    'tiroir « {name} » mis à la corbeille': 'drawer “{name}” moved to the trash', 'tiroir « {name} » effacé définitivement': 'drawer “{name}” deleted for good',
    'nouvel intercalaire': 'new tab', 'Créer un dossier': 'Create a tab', 'Ouvrir {name}, {n} notes': 'Open {name}, {n} notes',
    'invité · édition': 'guest · edit', 'invité · lecture': 'guest · read', 'nom de l’intercalaire': 'tab name', 'Nom du nouvel intercalaire': 'New tab name',
    'Ouvrir le tiroir {name}': 'Open drawer {name}', 'double-clic : renommer': 'double-click: rename',
    'Mettre le tiroir {name} à la corbeille': 'Move drawer {name} to the trash', 'sûr ? {n} → corbeille': 'sure? {n} → trash', 'sûr ? → corbeille': 'sure? → trash',
    'Ajouter un tiroir (un projet)': 'Add a drawer (a project)', '+ nouveau tiroir': '+ new drawer', 'nom du projet': 'project name',
    'Nom du nouveau projet': 'New project name', 'Nouveau nom du projet': 'New project name',
    'Le meuble : un tiroir par projet': 'The cabinet: one drawer per project', 'Projets': 'Projects', 'Tiroirs archivés': 'Archived drawers',
    'Revenir au meuble': 'Back to the cabinet', 'Tiroir ouvert : les intercalaires du projet': 'Open drawer: the tabs of the project',
    'Dossiers de projets': 'Project tabs',
    /* cabinets */
    'meuble précédent': 'previous cabinet', 'meuble suivant': 'next cabinet', 'nouveau meuble': 'new cabinet', 'nom du meuble': 'cabinet name',
    'retirer ce meuble': 'remove this cabinet', 'sûr ?': 'sure?', 'tiroir « {name} » rangé dans « {c} »': 'drawer “{name}” moved to “{c}”',
    /* questions, cases, recherche, façades */
    'réponse envoyée à {a}': 'answer sent to {a}', 'Répondre': 'Answer', '❓ Ta réponse à l’agent': '❓ Your answer to the agent',
    '+ case à cocher': '+ checkbox', 'Chercher partout': 'Search everywhere', 'Chercher dans tous les meubles…': 'Search every cabinet…',
    'chercher': 'search', '{n} nouvelle': '{n} new', '{n} nouvelles': '{n} new', '{n} à faire': '{n} to do',
    /* partage d'un meuble */
    'meuble « {name} »': 'cabinet “{name}”', 'tout le Tiroir': 'all of Tiroir', 'Accès à': 'Access to', 'un meuble': 'a cabinet',
    'des intercalaires': 'some tabs', 'Les tiroirs que tu ajouteras plus tard à ce meuble seront visibles aussi.': 'Drawers you add to this cabinet later will be visible too.',
    'Choisis au moins un intercalaire.': 'Pick at least one tab.', 'Aucun lien pour l’instant.': 'No link yet.', 'Copier le lien': 'Copy the link',
    'Impossible de charger les liens.': 'Could not load the links.', 'Erreur : {m}': 'Error: {m}',
    /* courrier, fils, agents, journal */
    'courrier': 'mail', 'Courrier': 'Mail', '{n} à trier': '{n} to sort', 'annuler': 'undo', 'Échap': 'Esc', 'Suppr': 'Del', 'Ta réponse': 'Your answer',
    'fait': 'done', 'plus tard': 'later', 'ouvrir': 'open', 'jeter': 'throw away', 'ranger dans': 'file in', 'Ranger dans un tiroir': 'File in a drawer',
    'tout est rangé': 'all sorted', 'le reste attend plus tard': 'the rest waits for later', 'les revoir': 'see them again',
    '{n} note triée': '{n} note sorted', '{n} notes triées': '{n} notes sorted',
    'Fils': 'Threads', '+ relier à une note': '+ tie to a note', 'touche l’autre note à relier': 'now pick the other note', 'couper': 'cut',
    'Couper le fil vers {t}': 'Cut the thread to {t}', 'Conversation': 'Conversation', 'Ton message': 'Your message', 'Envoyer': 'Send', 'toi': 'you', 'tu': 'you',
    'message pas envoyé : {m}': 'message not sent: {m}', 'agents': 'agents', 'confier aux agents': 'give to the agents',
    'confiée aux agents, prise par {a}': 'given to the agents, taken by {a}', 'confiée aux agents, faite par {a}': 'given to the agents, done by {a}',
    'confiée aux agents : {a} ne répond plus, un autre peut la prendre': 'given to the agents: {a} went silent, another one may take it',
    'dormantes': 'dormant', 'Notes dormantes': 'Dormant notes', 'garder': 'keep', 'suggéré': 'suggested', 'Entrée': 'Enter',
    'sans changement depuis {n} jours': 'no change for {n} days', 'rien ne dort': 'nothing is dormant',
    'cette question est déjà réglée': 'this question is already settled',
    'cette note a changé ailleurs : ta version est à côté': 'this note changed elsewhere: your version is next to it',
    'refusé par le serveur : {m}': 'refused by the server: {m}',
    'journal': 'journal', 'Impossible de charger le journal.': 'Could not load the journal.', 'a créé': 'created', 'a modifié': 'edited', 'a rangé': 'moved',
    'a terminé': 'finished', 'a répondu à': 'answered', 'a relié': 'tied', 'a jeté': 'threw away', 'a restauré': 'restored', 'a effacé': 'deleted',
    'a pris': 'took', 'a écrit dans': 'wrote in', 'a rendu compte de': 'reported on', 'une note': 'a note', 'un intercalaire': 'a tab', 'un tiroir': 'a drawer',
    'un lien de partage': 'a share link',
    /* theme */
    'sombre': 'dark', 'clair': 'light', 'Passer en thème clair': 'Switch to the light theme', 'Passer en thème sombre': 'Switch to the dark theme',
    /* sharing */
    'tous les dossiers': 'every tab', 'aucun dossier (supprimés)': 'no tab (deleted)', 'Copié ✓': 'Copied ✓', 'Copie ce lien :': 'Copy this link:',
    'Partager le Tiroir': 'Share Tiroir', 'fermer': 'close', 'Nom de la personne': 'Name of the person', 'ex. Alex': 'e.g. Alex', 'Accès': 'Access',
    'Lecture': 'Read', 'Édition': 'Edit', 'Dossiers': 'Tabs', 'Tous (y compris les futurs)': 'All (including future ones)', 'Créer le lien': 'Create the link',
    'Liens actifs': 'Active links', 'édition': 'edit', 'lecture': 'read', 'Révoquer': 'Revoke', 'Donne un nom à ce lien.': 'Give this link a name.',
    'Lien créé et copié : envoie-le à {name}.': 'Link created and copied: send it to {name}.', 'Lien révoqué : {name} n’a plus accès.': 'Link revoked: {name} has no access anymore.',
    'Un lien ouvre le Tiroir sans mot de passe. Lecture = consulter ; édition = créer et modifier des post-it. Seul toi peux supprimer.':
      'A link opens Tiroir without the password. Read = look; edit = create and change sticky notes. Only you can delete.'
  };

  var lang = 'fr';
  try { lang = localStorage.getItem('tiroir-lang') || ''; } catch (e) { lang = ''; }
  if (lang !== 'fr' && lang !== 'en') lang = /^fr\b/i.test(navigator.language || '') ? 'fr' : 'en';
  document.documentElement.lang = lang;

  function t(s, vars) {
    var out = lang === 'en' && Object.prototype.hasOwnProperty.call(EN, s) ? EN[s] : s;
    if (vars) Object.keys(vars).forEach(function (k) { out = out.split('{' + k + '}').join(String(vars[k])); });
    return out;
  }
  window.t = t;
  window.T = t;
  window.tiroirLang = lang;

  /* static HTML: text nodes and the labels people read */
  function translatePage() {
    if (lang === 'fr') return;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (var n = walker.nextNode(); n; n = walker.nextNode()) {
      var key = n.nodeValue.trim();
      if (n.parentElement && n.parentElement.closest('.h-brand, #brand')) continue; /* the name stays « tiroir » */
      if (key && Object.prototype.hasOwnProperty.call(EN, key)) n.nodeValue = n.nodeValue.replace(key, EN[key]);
    }
    ['aria-label', 'placeholder', 'title'].forEach(function (a) {
      document.querySelectorAll('[' + a + ']').forEach(function (el) { el.setAttribute(a, t(el.getAttribute(a))); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', translatePage);
  else translatePage();
})();
