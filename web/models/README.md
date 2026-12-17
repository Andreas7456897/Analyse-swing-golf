# Modèles

- `pose_landmarker_full.task` : MediaPipe Pose (Google, Apache 2.0).
- `club.onnx` : détecteur de tête de club (YOLO11n d'Ultralytics, AGPL-3.0), entraîné le 17/12/2026 sur Colab avec `training/train_club.py`.
  Validation : tête de club mAP50 = 0.91 (images des jeux de données). Sur de vraies vidéos de téléphone, c'est nettement moins bon pendant le swing (flou) : l'app ne dessine le club que s'il est trouvé sur au moins 40 % du swing, et seulement en vue de derrière.

Images d'entraînement (Roboflow Universe, licences indiquées sur chaque page, en général CC BY 4.0) :

- public-bezoe/golf-club---head-object-detection v2 : https://universe.roboflow.com/public-bezoe/golf-club---head-object-detection
- public-bezoe/golf-head-object-detection-ver2 v1 : https://universe.roboflow.com/public-bezoe/golf-head-object-detection-ver2
- club-head-tracking/golf-club-tracking v2 : https://universe.roboflow.com/club-head-tracking/golf-club-tracking
- jonathan-tidbury-kt5x7/golf-club-head v2 : https://universe.roboflow.com/jonathan-tidbury-kt5x7/golf-club-head
- saurabh-singh-yxj1p/club-head v3 : https://universe.roboflow.com/saurabh-singh-yxj1p/club-head
- project-00eed/club-head-1chrz v6 : https://universe.roboflow.com/project-00eed/club-head-1chrz
- jongho-kim-7dxgj/golf-club-path-analysis v1 : https://universe.roboflow.com/jongho-kim-7dxgj/golf-club-path-analysis
- golf-club-8jior/golf-club-urzzy v1 : https://universe.roboflow.com/golf-club-8jior/golf-club-urzzy
