# Activer la sauvegarde Google Drive (gratuit, une seule fois)

L'app enregistre chaque analyse dans ton dossier Drive « Analyse Swing Golf » :
la vidéo d'origine dans `01_Videos_originales`, un sous-dossier par swing dans `02_Analyses`
(vidéo annotée, rapport, mesures) et la capture Trackman dans `03_Trackman`.

1. Va sur https://console.cloud.google.com et crée un projet (gratuit, pas de carte bancaire).
2. **API et services > Bibliothèque** : active « Google Drive API » et « Google Sheets API ».
3. **Écran de consentement OAuth** : type « Externe », statut « Test », et ajoute ton adresse Gmail comme utilisateur test.
4. **Identifiants > Créer des identifiants > ID client OAuth** : type « Application Web ».
   Dans « Origines JavaScript autorisées », mets l'adresse de l'app, par exemple `https://<ton-pseudo>.github.io`.
5. Copie l'ID client (`xxxx.apps.googleusercontent.com`) dans l'app : **Réglages > Google Drive**.
6. Facultatif : colle aussi l'ID du Google Sheets « Suivi des swings » (la partie entre `/d/` et `/edit` dans son adresse).

Au premier envoi, Google affiche « application non validée » : c'est normal pour une app perso en mode test.
Clique sur « Paramètres avancés » puis « Accéder à l'application ».
