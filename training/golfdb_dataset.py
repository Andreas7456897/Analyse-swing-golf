"""Prépare les séquences de pose des swings GolfDB (à lancer sur Google Colab, gratuit).

Pour chaque swing annoté de GolfDB : télécharge la vidéo YouTube (yt-dlp), garde
l'extrait entre les événements de début et de fin, recadre sur le golfeur (bbox GolfDB),
puis extrait la pose MediaPipe (même modèle que l'app). Résultat : un JSON par swing
dans training/work/poses/, avec les 8 phases annotées (indices relatifs à l'extrait).

Les vidéos de GolfDB viennent de YouTube : certaines ne sont plus en ligne, et YouTube
peut limiter les téléchargements. Le script reprend là où il s'est arrêté.
Usage : python training/golfdb_dataset.py [--limit 200]
"""
import argparse, json, os, subprocess, sys
import cv2
import numpy as np
import scipy.io as sio

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
sys.path.insert(0, HERE)
from extract_pose import extract  # noqa: E402

MODEL = os.path.join(os.path.dirname(HERE), "web", "models", "pose_landmarker_full.task")


def download(yid, out):
    if os.path.exists(out):
        return True
    cmd = ["yt-dlp", "-q", "-f", "mp4[height<=480]/best[height<=480]", "-o", out, f"https://www.youtube.com/watch?v={yid}"]
    return subprocess.run(cmd, capture_output=True).returncode == 0 and os.path.exists(out)


def cut(src, dst, start, end, bbox, step):
    """Extrait les images [start, end] (une sur `step`), recadrées. Lecture séquentielle :
    le positionnement direct (CAP_PROP_POS_FRAMES) est imprécis en H.264."""
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    x, y, w, h = bbox
    x0, y0 = max(0, int(x * W)), max(0, int(y * H))
    x1, y1 = min(W, int((x + w) * W)), min(H, int((y + h) * H))
    out = cv2.VideoWriter(dst, cv2.VideoWriter_fourcc(*"mp4v"), fps / step, (x1 - x0, y1 - y0))
    i = written = 0
    while i <= end:
        ok = cap.grab()
        if not ok:
            break
        if i >= start and (i - start) % step == 0:
            ok, frame = cap.retrieve()
            out.write(frame[y0:y1, x0:x1]); written += 1
        i += 1
    out.release()
    return fps, written


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    g = sio.loadmat(os.path.join(HERE, "data", "golfDB.mat"), squeeze_me=True)["golfDB"]
    for d in ("videos", "clips", "poses"):
        os.makedirs(os.path.join(WORK, d), exist_ok=True)
    done = 0
    for x in g:
        sid = int(x["id"])
        out = os.path.join(WORK, "poses", f"{sid}.json")
        if os.path.exists(out):
            continue
        if a.limit and done >= a.limit:
            break
        ev = x["events"].astype(int)
        src = os.path.join(WORK, "videos", f"{x['youtube_id']}.mp4")
        if not download(str(x["youtube_id"]), src):
            print(f"{sid}: vidéo indisponible"); continue
        cap = cv2.VideoCapture(src)
        fps, n_total = cap.get(cv2.CAP_PROP_FPS) or 30, int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        cap.release()
        # Marges aléatoires (0 à 1,5 s) autour du swing, comme dans une vraie vidéo d'iPhone.
        rng = np.random.default_rng(sid)
        start = max(0, ev[0] - int(rng.uniform(0, 1.5) * fps))
        end = min(n_total - 1, ev[9] + int(rng.uniform(0, 1.5) * fps))
        step = max(1, round(fps / 30))  # le modèle travaille à ~30 i/s
        clip = os.path.join(WORK, "clips", f"{sid}.mp4")
        fps, written = cut(src, clip, start, end, x["bbox"], step)
        if written < (ev[9] - start) // step:
            print(f"{sid}: vidéo plus courte que les annotations, ignorée"); continue
        pose = extract(clip, MODEL)
        pose.update({
            "id": sid, "club": str(x["club"]), "view": str(x["view"]), "slow": int(x["slow"]), "split": int(x["split"]),
            "events": [int(round((e - start) / step)) for e in ev[1:9]], "source_fps": fps,
        })
        with open(out, "w") as f:
            json.dump(pose, f)
        done += 1
        print(f"{sid}: ok ({len(pose['frames'])} images)")


if __name__ == "__main__":
    main()
