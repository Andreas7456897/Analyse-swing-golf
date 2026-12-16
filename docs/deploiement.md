# Mettre l'app en ligne (gratuit) et l'installer sur l'iPhone

## 1. GitHub Pages
1. Crée un compte sur github.com (gratuit) et relie-le à Claude : https://claude.ai/connect-github
2. Claude crée le dépôt et y pousse le code.
3. Sur GitHub : dépôt > **Settings** > **Pages** > Source : **GitHub Actions**. Le workflow `.github/workflows/pages.yml` lance les tests puis publie le dossier `web/` à chaque mise à jour.
4. L'adresse sera du type `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

Note : un dépôt privé ne peut être publié sur Pages qu'avec un compte payant. Le dépôt doit donc être **public** pour rester gratuit. Il ne contient aucune donnée perso : tes vidéos et analyses restent sur ton iPhone (et dans ton Drive).

## 2. Sur l'iPhone
1. Ouvre l'adresse dans **Safari**.
2. Bouton Partager > **Sur l'écran d'accueil**.
3. Ouvre l'app depuis l'icône « Swing ». La première analyse télécharge le modèle (~30 Mo), ensuite tout marche hors ligne.
