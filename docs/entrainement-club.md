# Entraîner le détecteur de club (gratuit, ~1 h)

But : un petit modèle qui repère la **tête de club** et le **shaft** sur chaque image,
pour tracer la trajectoire du club, surtout en vue de derrière.

Tout est gratuit : Google Colab (GPU T4 offert) et des jeux d'images publics sur Roboflow.

## 1. Créer un compte Roboflow (gratuit)

1. Va sur roboflow.com et crée un compte (offre « Public », gratuite).
2. Menu de ton profil → **Settings** → **API Keys** : copie la « Private API Key ».
   Ne la partage avec personne.

## 2. Lancer l'entraînement sur Colab

1. Ouvre `training/club.ipynb` depuis GitHub dans Colab
   (colab.research.google.com → onglet GitHub → `Andreas7456897/Analyse-swing-golf`).
2. Menu **Exécution → Modifier le type d'exécution → GPU T4**.
3. Menu **Exécution → Tout exécuter**. Quand on te le demande, colle ta clé Roboflow.
4. Laisse l'onglet ouvert (environ 45 à 60 min).
5. À la fin, deux fichiers se téléchargent : `club.onnx` et `club_sources.json`.

## 3. Me les renvoyer

Envoie les deux fichiers dans le projet. Je les ajoute à l'app : le shaft et la trace
de la tête de club apparaîtront sur la vidéo, et seront activés seulement si le modèle
est assez précis (les scores sont dans `club_sources.json`).

## Licences

Les jeux d'images viennent de Roboflow Universe (projets publics, licences indiquées
sur chaque page, en général CC BY 4.0) : ils sont cités dans `club_sources.json` et
seront crédités dans l'app. Le modèle YOLO (Ultralytics) est sous licence AGPL-3.0,
compatible avec un dépôt public.
