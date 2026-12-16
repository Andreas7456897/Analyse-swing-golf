# Activer la sauvegarde Google Drive (gratuit, une seule fois)

Au premier envoi, l'app crée dans ton Drive un dossier « Analyse Swing Golf (app) » :
- `01_Videos_originales` : tes vidéos d'origine ;
- `02_Analyses` : un sous-dossier par swing (vidéo annotée, rapport texte, mesures) ;
- `03_Trackman` : tes captures Trackman ;
- « Suivi des swings » : un Google Sheets avec une ligne par swing, pour suivre ta progression.

L'app ne demande que l'autorisation minimale « fichiers créés par l'app » : elle ne voit rien d'autre dans ton Drive.

1. Va sur https://console.cloud.google.com et crée un projet (gratuit, pas de carte bancaire).
2. **API et services > Bibliothèque** : active « Google Drive API » et « Google Sheets API ».
3. **Écran de consentement OAuth** : type « Externe », statut « Test », et ajoute ton adresse Gmail comme utilisateur test.
4. **Identifiants > Créer des identifiants > ID client OAuth** : type « Application Web ».
   Dans « Origines JavaScript autorisées », mets l'adresse de l'app, par exemple `https://<ton-pseudo>.github.io`.
5. Copie l'ID client (`xxxx.apps.googleusercontent.com`) dans l'app : **Réglages > Google Drive**.

Au premier envoi, Google affiche « application non validée » : c'est normal pour une app perso en mode test.
Touche « Paramètres avancés », puis « Accéder à l'application ».
