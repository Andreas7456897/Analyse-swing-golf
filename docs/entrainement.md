# Entraîner le modèle de phases et calculer les références « pros » (Google Colab, gratuit)

Ces étapes demandent de télécharger les vidéos YouTube de GolfDB : on les lance sur Google Colab
(gratuit), car le téléphone n'est pas fait pour ça.

1. Ouvre `training/colab.ipynb` dans Google Colab (Fichier > Importer un notebook, ou depuis GitHub).
2. Exécute les cellules dans l'ordre :
   - installation (MediaPipe, yt-dlp, PyTorch est déjà présent sur Colab) ;
   - `golfdb_dataset.py` : téléchargement des swings et extraction de la pose (compte 1 à 3 h pour les 1 400 swings, le script reprend là où il s'est arrêté) ;
   - `train_events.py` : entraînement du détecteur de phases (quelques minutes), avec le score PCE sur les swings de test ;
   - `pro_references.py` : plages « pros » de toutes les mesures, par vue et par club.
3. Récupère `web/models/events.json` et `web/data/references.json` (dernière cellule) et pousse-les dans le dépôt.

L'app utilise automatiquement le modèle et les plages pros dès qu'ils sont présents.
Les vidéos GolfDB viennent de YouTube : une partie n'est plus disponible, et YouTube limite parfois les téléchargements depuis Colab.
