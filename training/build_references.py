"""Construit web/data/references.json à partir de données publiques réelles.

Sources :
- GolfDB (McNally et al., CVPR Workshops 2019, CC BY-NC 4.0) : 1 400 swings de pros
  annotés en 8 événements. On en tire le tempo (backswing / descente) par club,
  et la répartition temporelle médiane des phases intermédiaires.
- CaddieSet (Jung et al., CVPR Workshops 2025, licence MIT) : 1 757 coups de 8 golfeurs
  avec mesures articulaires par phase et vol de balle. On ne garde que les coups
  « droits » (seuils de l'article : |direction| <= 6° et |axe de spin| <= 10°) et
  seulement les mesures dont la définition géométrique est la même que la nôtre
  (angles articulaires, inclinaison des épaules, ratio de stance, angle de colonne).

Usage : python training/build_references.py
"""
import json, os
import numpy as np
import pandas as pd
import scipy.io as sio

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "training", "data")
OUT = os.path.join(ROOT, "web", "data", "references.json")
PCTS = [10, 25, 50, 75, 90]
MIN_N = 15


def pct(values):
    v = np.asarray([x for x in values if np.isfinite(x)], dtype=float)
    if len(v) < MIN_N:
        return None
    p = np.percentile(v, PCTS)
    return {f"p{k}": round(float(x), 3) for k, x in zip(PCTS, p)} | {"n": int(len(v))}


def golfdb():
    g = sio.loadmat(os.path.join(DATA, "golfDB.mat"), squeeze_me=True)["golfDB"]
    tempo, timing = {}, {"toeup": [], "midback": [], "middown": [], "midfollow": []}
    for x in g:
        a, tu, mb, top, md, imp, mf, fin = x["events"][1:9].astype(float)
        timing["toeup"].append((tu - a) / (top - a))
        timing["midback"].append((mb - a) / (top - a))
        timing["middown"].append((md - top) / (imp - top))
        timing["midfollow"].append((mf - imp) / (fin - imp))
        if int(x["slow"]) == 0:  # le ralenti YouTube peut fausser les durées
            tempo.setdefault(str(x["club"]), []).append((top - a) / (imp - top))
            tempo.setdefault("all", []).append((top - a) / (imp - top))
    return ({k: pct(v) for k, v in tempo.items()},
            {k: round(float(np.median(v)), 3) for k, v in timing.items()})


# id de mesure de l'app -> (vue, fonction qui calcule la valeur à partir d'une ligne CaddieSet)
CADDIE_MAP = {
    "face": {
        "stance_ratio": lambda r: r["0-STANCE-RATIO"],
        "shoulder_tilt_address": lambda r: r["0-SHOULDER-ANGLE"],
        "lead_arm_midback": lambda r: r["2-LEFT-ARM-ANGLE"],
        "trail_knee_top": lambda r: r["3-RIGHT-LEG-ANGLE"],
        "shoulder_tilt_impact": lambda r: r["5-SHOULDER-ANGLE"],
        "lead_arm_impact": lambda r: r["5-LEFT-ARM-ANGLE"],
    },
    "dtl": {
        # Angle de colonne, coude arrière et jambe avant : exclus après relecture. Leurs valeurs
        # CaddieSet ne correspondent pas à nos mesures (points du corps différents, projection
        # 2D de derrière, jambe avant masquée). Ces mesures attendent les plages « pros ».
        "trail_knee_address": lambda r: r["0-LOWER-ANGLE"],
    },
}
CADDIE_GROUPS = {"driver": ["W1"], "bois": ["W3"], "fers": ["I4", "I5", "I6", "I7", "I8", "I9"]}


def caddieset():
    d = pd.read_csv(os.path.join(DATA, "CaddieSet.csv")).replace([np.inf, -np.inf], np.nan)
    good = d[(d.DirectionAngle.abs() <= 6) & (d.SpinAxis.abs() <= 10)]
    out = {}
    for view, metrics in CADDIE_MAP.items():
        sub = good[good.View == ("FACEON" if view == "face" else "DTL")]
        for group, clubs in CADDIE_GROUPS.items():
            rows = sub[sub.ClubType.isin(clubs)]
            for mid, fn in metrics.items():
                vals = rows.apply(fn, axis=1)
                # Un angle articulaire à 0° exact signifie une détection ratée dans CaddieSet
                # (une inclinaison d'épaules à 0°, elle, est possible).
                if "ARM" in mid.upper() or "knee" in mid:
                    vals = vals[vals != 0]
                r = pct(vals.values)
                if r:
                    golfers = int(rows.loc[vals.dropna().index, "GolferId"].nunique())
                    out[f"{view}:{mid}:{group}"] = r | {"golfers": golfers}
    return out, int(len(good)), int(len(d))


def main():
    tempo, timing = golfdb()
    caddie, n_good, n_all = caddieset()
    ref = {
        "generated_by": "training/build_references.py",
        "sources": {
            "golfdb": "GolfDB, McNally et al. 2019, 1 400 swings de pros (CC BY-NC 4.0). Tempo : vidéos à vitesse réelle uniquement.",
            "caddieset": f"CaddieSet, Jung et al. 2025 (MIT). Coups droits uniquement : {n_good}/{n_all} coups, 8 golfeurs de niveaux variés.",
        },
        "club_groups": {
            "golfdb": {"driver": "driver", "bois": "fairway", "hybride": "hybrid", "fers": "iron", "wedges": "wedge"},
            "caddieset": {"driver": "driver", "bois": "bois", "hybride": "fers", "fers": "fers", "wedges": "fers"},
        },
        "tempo": tempo,
        "phase_timing": timing,
        "metrics": caddie,
    }
    # On garde ce que l'entraînement a ajouté (plages pros, modèle de phases).
    if os.path.exists(OUT):
        old = json.load(open(OUT))
        for k in ("pros", "event_model"):
            if k in old:
                ref[k] = old[k]
        if "pros" in old.get("sources", {}):
            ref["sources"]["pros"] = old["sources"]["pros"]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(ref, f, indent=1, ensure_ascii=False)
    print(f"{OUT}: {len(caddie)} plages CaddieSet, tempo {list(tempo)}")


if __name__ == "__main__":
    main()
