"""Extrait les 33 points MediaPipe de chaque image d'une vidéo -> JSON.

Même modèle que la web app (pose_landmarker_*.task), pour produire des
fixtures de test et, sur Colab, les séquences d'entraînement GolfDB.
Usage : python extract_pose.py video.mp4 sortie.json [--model chemin.task]
"""
import argparse, json
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision


def extract(video_path, model_path):
    opts = vision.PoseLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=model_path),
        running_mode=vision.RunningMode.VIDEO, num_poses=1,
        min_pose_detection_confidence=0.5, min_tracking_confidence=0.5)
    cap = cv2.VideoCapture(video_path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)); h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    frames = []
    with vision.PoseLandmarker.create_from_options(opts) as lm:
        i = 0
        while True:
            ok, bgr = cap.read()
            if not ok:
                break
            img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            r = lm.detect_for_video(img, int(i * 1000 / fps))
            if r.pose_landmarks:
                frames.append([[round(p.x, 5), round(p.y, 5), round(p.z, 5), round(p.visibility, 3)]
                               for p in r.pose_landmarks[0]])
            else:
                frames.append(None)
            i += 1
    return {"fps": fps, "width": w, "height": h, "frames": frames}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("video"); ap.add_argument("out")
    ap.add_argument("--model", default="web/models/pose_landmarker_full.task")
    a = ap.parse_args()
    data = extract(a.video, a.model)
    with open(a.out, "w") as f:
        json.dump(data, f)
    n = sum(1 for x in data["frames"] if x)
    print(f"{n}/{len(data['frames'])} images avec pose, {data['fps']:.2f} i/s, {data['width']}x{data['height']}")
