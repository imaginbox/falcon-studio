# FALCON STUDIO — Desktop

Application de bureau Windows (Electron) pour **Falcon Studio**, le studio vidéo IA local.

L'interface React/Vite est empaquetée dans l'application ; le backend Python est démarré automatiquement au lancement. Les mises à jour sont vérifiées au démarrage et installées depuis les [releases GitHub](https://github.com/imaginbox/falcon-studio/releases).

## Installation

1. Téléchargez `Falcon Studio Setup x.y.z.exe` depuis l'onglet **Releases**.
2. Lancez l'installateur (installation par utilisateur, raccourcis Bureau et menu Démarrer).
3. Au premier lancement, l'application prépare son environnement Python dans `%APPDATA%\Falcon Studio\backend` (cela peut prendre une à deux minutes).

> Le moteur ComfyUI et FFmpeg restent des composants externes : installez-les séparément pour les rendus réels. Sans eux, l'application fonctionne en **mode aperçu** avec des données simulées.

## Données utilisateur

Toutes les données modifiables (workflows importés, historique, vidéos générées, environnement Python) sont stockées dans :

```
%APPDATA%\Falcon Studio\backend
```

La mise à jour de l'application ne supprime pas ce dossier.

## Gestion des vidéos

Le bouton **+** de la barre supérieure prépare une **nouvelle vidéo** (fiche vierge, focus sur le prompt).
Le bouton **Film** ouvre le **gestionnaire de vidéos** : recherche par prompt/identifiant, filtres par mode, tri, sélection multiple, lecture, téléchargement, suppression d'une vidéo ou vidage complet de la bibliothèque. Les suppressions retirent aussi les fichiers générés côté backend.

## Développement

```bash
npm install
npm run icon            # génère build/icon.png (Pillow requis)
npm run dev             # interface seule, http://127.0.0.1:5173
npm run electron:dev    # Electron + interface (backend local non démarré automatiquement)
```

## Construire l'installateur

```bash
npm run dist            # génère release/Falcon Studio Setup <version>.exe + latest.yml
```

## Publier une mise à jour

1. Mettez à jour `"version"` dans `package.json`.
2. Créez et poussez un tag correspondant :

```bash
git tag v1.0.0
git push origin v1.0.0
```

3. Le workflow GitHub Actions (`.github/workflows/release.yml`) construit l'installateur, crée la release et y joint `latest.yml`.
4. Les applications installées détectent la nouvelle version, téléchargent l'installateur et proposent le redémarrage.

## Workflows et modèles

Falcon Studio n'importe **pas** automatiquement les workflows enregistrés dans ComfyUI (ils vivent dans le navigateur de ComfyUI). Pour générer, importez un graphique exporté depuis ComfyUI via **Save (API Format)** :

- bouton **+** du sélecteur de workflow, ou glisser-déposer dans le **Workflow Mapper** ;
- dans l'application installée, le bouton dossier du Workflow Mapper ouvre `%APPDATA%\Falcon Studio\backend\workflows`, où vous pouvez aussi copier vos `.json` (sous-dossiers `t2v`, `frames`, `references`, `edit`, `extend`).

Les **modèles** (checkpoints, LoRA…) restent gérés par ComfyUI : c'est le nœud `CheckpointLoader` de votre workflow qui les sélectionne. Falcon Studio n'a pas besoin de les lister, il transmet le graphe à ComfyUI.

## Connexion ComfyUI

Dans **Paramètres → Studio**, une ligne **ComfyUI · état de connexion** affiche en direct **Connecté** ou **Hors ligne**, avec un bouton de test. Le champ **URL ComfyUI** (par défaut `http://127.0.0.1:8188`) est transmis au backend, qui s'y connecte.

L'**API locale** est l'URL du backend Falcon (`http://127.0.0.1:8000`) : ne mettez pas l'URL de ComfyUI dans ce champ, sinon l'application passera en mode aperçu.

## Mises à jour

L'application vérifie GitHub au démarrage. Une bannière dans l'application affiche la progression du téléchargement, puis un bouton **Redémarrer** apparaît quand la mise à jour est prête. Le téléchargement est incrémental grâce au fichier `.blockmap` publié avec chaque release : seules les parties modifiées sont récupérées. L'installation se fait silencieusement au redémarrage, sans assistant ni réinstallation manuelle, et sans toucher à `%APPDATA%\Falcon Studio`.

Le détail est accessible dans **Paramètres → Mises à jour** (version installée, état, vérification manuelle).

La première mise à jour depuis une version installée manuellement peut nécessiter un téléchargement complet ; les suivantes sont incrémentales.

## Licence

Projet privé — tous droits réservés.
