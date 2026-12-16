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


def cut(src, dst, start, end, bbox):
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    x, y, w, h = bbox
    x0, y0 = max(0, int(x * W)), max(0, int(y * H))
    x1, y1 = min(W, int((x + w) * W)), min(H, int((y + h) * H))
    out = cv2.VideoWriter(dst, cv2.VideoWriter_fourcc(*"mp4v"), fps, (x1 - x0, y1 - y0))
    cap.set(cv2.CAP_PROP_POS_FRAMES, start)
    for _ in range(start, end + 1):
        ok, frame = cap.read()
        if not ok:
            break
        out.write(frame[y0:y1, x0:x1])
    out.release()
    return fps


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
        clip = os.path.join(WORK, "clips", f"{sid}.mp4")
        fps = cut(src, clip, ev[0], ev[9], x["bbox"])
        pose = extract(clip, MODEL)
        pose.update({
            "id": sid, "club": str(x["club"]), "view": str(x["view"]), "slow": int(x["slow"]), "split": int(x["split"]),
            "events": (ev[1:9] - ev[0]).tolist(), "source_fps": fps,
        })
        with open(out, "w") as f:
            json.dump(pose, f)
        done += 1
        print(f"{sid}: ok ({len(pose['frames'])} images)")


if __name__ == "__main__":
    main()
