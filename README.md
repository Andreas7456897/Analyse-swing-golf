# Analyse Swing : web app d'analyse de swing de golf sur iPhone

Application web (PWA) à ajouter à l'écran d'accueil de l'iPhone depuis Safari. Tu choisis une vidéo de ton swing (de face ou de derrière) et l'app :

1. détecte le golfeur image par image (MediaPipe Pose, **calculé sur l'iPhone**, rien n'est envoyé sur un serveur) ;
2. découpe le swing en 8 phases (adresse, takeaway, mi-backswing, sommet, mi-descente, impact, mi-traversée, finish) ;
3. mesure des repères biomécaniques selon la vue (posture, sway, early extension, tempo, chemin des mains…) ;
4. les compare à des plages de référence **sourcées** selon le club, ainsi qu'à ta référence perso (tes bons coups) ;
5. donne un feedback « façon prof » : 1 à 3 priorités, chacune avec un exercice ;
6. affiche la vidéo annotée (squelette, lignes de posture à l'adresse, trajectoire des mains) ;
7. lit si besoin une capture Trackman (OCR sur l'iPhone) pour affiner le feedback ;
8. garde l'historique sur l'iPhone et peut tout enregistrer dans Google Drive.

**100 % gratuit** : hébergement GitHub Pages, calcul sur l'iPhone, sans aucune IA payante.

## Structure

```
web/                  l'app (fichiers statiques, servis tels quels)
  js/core/            cœur d'analyse, sans dépendance (testé dans Node)
    signal.js         géométrie, lissage, correction gauche/droite
    events.js         8 phases (méthode v0 + modèle appris si présent)
    event-model.js    inférence du modèle appris (JSON exporté par l'entraînement)
    metrics.js        mesures par vue
    reference.js      clubs, plages de référence, statut, référence perso
    coach.js          règles de feedback et exercices
    trackman.js       lecture du texte d'une capture Trackman
    report.js         rapport texte et ligne de suivi
    analyze.js        orchestration
  js/app.js           écrans et navigation
  js/pose-browser.js  MediaPipe dans Safari
  js/overlay.js       vidéo annotée
  js/store.js         stockage local (IndexedDB)
  js/drive.js         sauvegarde Google Drive (facultatif)
  js/ocr.js           OCR Tesseract (chargé seulement si besoin)
  data/references.json  plages de référence générées
  models/             modèle de pose MediaPipe (+ events.json une fois entraîné)
  vendor/             MediaPipe Tasks Vision 0.10.35, Tesseract.js 6
training/             scripts Python (références, dataset GolfDB, entraînement)
tools/metrics_cli.mjs mesures de l'app en ligne de commande (utilisé par l'entraînement)
tests/                tests Node + test de bout en bout (Chrome headless)
docs/                 guides : déploiement, Google Drive, entraînement
```

## Données et références

| Source | Ce qu'on en tire | Licence |
|---|---|---|
| [GolfDB](https://github.com/wmcnally/golfdb), 1 400 swings de pros annotés | Tempo des pros par club ; répartition des phases ; (après entraînement) plages « pros » de toutes les mesures et modèle de phases | CC BY-NC 4.0 (usage perso) |
| [CaddieSet](https://github.com/damilab/CaddieSet), 1 757 coups avec vol de balle | Plages des coups **droits** pour les angles articulaires, la posture, la stance et l'inclinaison des épaules | MIT |

Les seuils qui n'ont pas encore de référence chiffrée sont marqués « seuil à calibrer » dans l'app : ce sont des heuristiques du projet, remplacées par les plages pros dès que `training/pro_references.py` a tourné.

## Commandes

```bash
npm install                 # uniquement pour le test de bout en bout
npm test                    # tests du cœur d'analyse
npm run serve               # sert l'app sur http://localhost:8765
python3 training/build_references.py   # régénère web/data/references.json
```

Voir `docs/deploiement.md` (mise en ligne sur GitHub Pages et installation sur l'iPhone), `docs/google-drive.md` et `docs/entrainement.md`.

## Limites connues (v0)

- Les phases sont détectées par une méthode cinématique, en attendant l'entraînement du modèle sur GolfDB.
- Pas encore de détection du club ni de la balle : le tracé de balle viendra dans une étape suivante.
- Les angles mesurés en 2D dépendent de la position de la caméra : filme toujours au même endroit pour comparer.
- Une vidéo au ralenti iPhone peut fausser le tempo (le ralenti ne couvre qu'une partie de la vidéo).
