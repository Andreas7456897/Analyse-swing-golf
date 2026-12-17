"""Entraîne un petit détecteur de tête de club (YOLO) sur des jeux de données publics Roboflow,
puis l'exporte en ONNX pour l'app (web/models/club.onnx).

À lancer sur Colab avec un GPU gratuit (voir training/club.ipynb et docs/entrainement-club.md).
Usage : python training/train_club.py --api-key CLE_ROBOFLOW [--epochs 80] [--imgsz 640]

Classes de sortie : 0 = tête de club, 1 = club (shaft ou club entier), 2 = balle.
Chaque jeu de données garde sa licence (souvent CC BY 4.0) : les sources sont écrites
dans club_sources.json, à citer dans l'app.
"""
import argparse, glob, json, os, shutil, zlib

# Jeux publics de Roboflow Universe (espace de travail, projet). On prend la dernière version.
DATASETS = [
    ("public-bezoe", "golf-club---head-object-detection"),
    ("public-bezoe", "golf-head-object-detection-ver2"),
    ("club-head-tracking", "golf-club-tracking"),
    ("jonathan-tidbury-kt5x7", "golf-club-head"),
    ("saurabh-singh-yxj1p", "club-head"),
    ("project-00eed", "club-head-1chrz"),
    ("jongho-kim-7dxgj", "golf-club-path-analysis"),
    ("golf-club-8jior", "golf-club-urzzy"),
]
OUT_NAMES = ["clubhead", "club", "ball"]


def map_class(name):
    n = name.lower().replace("_", " ").replace("-", " ")
    if "head" in n:
        return 0
    if "club" in n or "shaft" in n or "stick" in n:
        return 1
    if "ball" in n:
        return 2
    return None


def download(api_key, dest):
    from roboflow import Roboflow
    rf = Roboflow(api_key=api_key)
    got = []
    for ws, proj in DATASETS:
        try:
            p = rf.workspace(ws).project(proj)
            versions = sorted((int(v.version) for v in p.versions()), reverse=True)
            if not versions:
                raise RuntimeError("aucune version")
            ds = p.version(versions[0]).download("yolov8", location=os.path.join(dest, f"{ws}__{proj}"), overwrite=True)
            got.append({"workspace": ws, "project": proj, "version": versions[0], "path": ds.location,
                        "url": f"https://universe.roboflow.com/{ws}/{proj}"})
            print("OK", ws, proj, "v", versions[0])
        except Exception as e:  # un jeu indisponible n'empêche pas les autres
            print("ignoré", ws, proj, ":", e)
    return got


def merge(sources, out):
    import yaml
    if os.path.exists(out):
        shutil.rmtree(out)
    counts = {k: 0 for k in OUT_NAMES}
    for split in ("train", "valid", "test"):
        os.makedirs(f"{out}/{split}/images", exist_ok=True)
        os.makedirs(f"{out}/{split}/labels", exist_ok=True)
    for s in sources:
        y = yaml.safe_load(open(os.path.join(s["path"], "data.yaml")))
        names = y["names"] if isinstance(y["names"], list) else [y["names"][k] for k in sorted(y["names"])]
        remap = {i: map_class(n) for i, n in enumerate(names)}
        s["classes"] = {n: (OUT_NAMES[remap[i]] if remap[i] is not None else None) for i, n in enumerate(names)}
        tag = f"{s['workspace']}__{s['project']}"
        for split in ("train", "valid", "test"):
            for img in glob.glob(os.path.join(s["path"], split, "images", "*")):
                base = os.path.splitext(os.path.basename(img))[0]
                lab = os.path.join(s["path"], split, "labels", base + ".txt")
                lines = []
                if os.path.exists(lab):
                    for line in open(lab):
                        parts = line.split()
                        if len(parts) < 5:
                            continue
                        c = remap.get(int(parts[0]))
                        if c is None:
                            continue
                        if len(parts) > 5:  # polygone -> boîte englobante
                            xs = list(map(float, parts[1::2])); ys = list(map(float, parts[2::2]))
                            x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
                            parts = [str(c), f"{(x0 + x1) / 2:.6f}", f"{(y0 + y1) / 2:.6f}", f"{x1 - x0:.6f}", f"{y1 - y0:.6f}"]
                        else:
                            parts[0] = str(c)
                        lines.append(" ".join(parts[:5]))
                        counts[OUT_NAMES[c]] += 1
                # Beaucoup d'images sans club ni balle : on n'en garde qu'une sur dix.
                if not lines and zlib.crc32(base.encode()) % 10:
                    continue
                # Le split « test » sert aussi à valider.
                dst = "valid" if split == "test" else split
                shutil.copy(img, f"{out}/{dst}/images/{tag}__{os.path.basename(img)}")
                open(f"{out}/{dst}/labels/{tag}__{base}.txt", "w").write("\n".join(lines))
    yaml.safe_dump({"path": os.path.abspath(out), "train": "train/images", "val": "valid/images",
                    "names": {i: n for i, n in enumerate(OUT_NAMES)}}, open(f"{out}/data.yaml", "w"))
    print("Boîtes par classe :", counts)
    return counts


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--api-key", required=True)
    ap.add_argument("--epochs", type=int, default=15)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--model", default="yolo11n.pt")
    a = ap.parse_args()
    srcs = download(a.api_key, "club_data/raw")
    if not srcs:
        raise SystemExit("Aucun jeu de données téléchargé : vérifie la clé Roboflow.")
    counts = merge(srcs, "club_data/merged")
    from ultralytics import YOLO
    m = YOLO(a.model)
    m.train(data="club_data/merged/data.yaml", epochs=a.epochs, imgsz=a.imgsz, patience=20,
            degrees=10, fliplr=0.5, mosaic=1.0, project="club_runs", name="train", exist_ok=True)
    # Ultralytics range les résultats sous runs/detect/... selon la version : on lit le vrai dossier.
    best = YOLO(os.path.join(str(m.trainer.save_dir), "weights", "best.pt"))
    metrics = best.val(data="club_data/merged/data.yaml", imgsz=a.imgsz)
    onnx = best.export(format="onnx", imgsz=a.imgsz, opset=12, simplify=True, dynamic=False)
    os.makedirs("out", exist_ok=True)
    shutil.copy(onnx, "out/club.onnx")
    per_class = {}
    try:
        for i, n in enumerate(OUT_NAMES):
            per_class[n] = {"map50": float(metrics.box.ap50[i]), "map50_95": float(metrics.box.ap[i])}
    except Exception:
        pass
    json.dump({"imgsz": a.imgsz, "names": OUT_NAMES, "boxes": counts, "metrics": per_class,
               "sources": [{k: s[k] for k in ("workspace", "project", "version", "url", "classes")} for s in srcs]},
              open("out/club_sources.json", "w"), ensure_ascii=False, indent=1)
    print(json.dumps(per_class, indent=1))
    print("Terminé : out/club.onnx et out/club_sources.json")
