"""Plages de référence « pros » : mesure les swings GolfDB avec le code de l'app.

Pour chaque swing de pro (poses de golfdb_dataset.py, phases annotées à la main par
GolfDB), on calcule les mêmes mesures que l'app (tools/metrics_cli.mjs, via Node), puis
les percentiles par vue et par groupe de club. Le résultat s'ajoute à
web/data/references.json sous "pros" ; l'app les utilise en priorité quand ils existent.
Usage : python training/pro_references.py
"""
import glob, json, os, subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REF = os.path.join(ROOT, "web", "data", "references.json")
IDS = ["address", "toeup", "midback", "top", "middown", "impact", "midfollow", "finish"]
VIEW = {"face-on": "face", "down-the-line": "dtl"}
GROUP = {"driver": "driver", "fairway": "bois", "hybrid": "hybride", "iron": "fers", "wedge": "wedges"}


def main():
    batch = []
    for p in sorted(glob.glob(os.path.join(HERE, "work", "poses", "*.json"))):
        d = json.load(open(p))
        if d["view"] not in VIEW or d.get("slow"):
            continue
        batch.append({"id": d["id"], "view": VIEW[d["view"]], "club": GROUP.get(d["club"], "fers"), "frames": d["frames"],
                      "width": d["width"], "height": d["height"], "fps": d["fps"], "events": dict(zip(IDS, d["events"]))})
    meta = {b["id"]: b for b in batch}
    res = subprocess.run(["node", os.path.join(ROOT, "tools", "metrics_cli.mjs")], input=json.dumps(batch),
                         capture_output=True, text=True, check=True)
    values = {}
    for r in json.loads(res.stdout):
        if "error" in r:
            continue
        b = meta[r["id"]]
        for mid, v in r["metrics"].items():
            values.setdefault(f"{b['view']}:{mid}:{b['club']}", []).append(v)
    pros = {}
    for k, v in values.items():
        if len(v) >= 15:
            p = np.percentile(v, [10, 25, 50, 75, 90])
            pros[k] = {**{f"p{q}": round(float(x), 3) for q, x in zip([10, 25, 50, 75, 90], p)}, "n": len(v)}
    ref = json.load(open(REF))
    ref["pros"] = pros
    ref["sources"]["pros"] = "GolfDB, swings de pros à vitesse réelle, mesurés avec le code de l'app (phases annotées à la main)."
    json.dump(ref, open(REF, "w"), indent=1, ensure_ascii=False)
    print(f"{len(pros)} plages pros ajoutées à {REF}")


if __name__ == "__main__":
    main()
