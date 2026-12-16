"""Entraîne le détecteur des 8 phases sur les poses GolfDB et l'exporte pour l'app.

Entrée : training/work/poses/*.json (golfdb_dataset.py). Sortie : web/models/events.json,
lu directement par l'app (web/js/core/event-model.js). Petit réseau convolutif temporel :
il s'entraîne en quelques minutes sur le CPU gratuit de Colab.

Évaluation : PCE (pourcentage d'événements détectés à ±tol images de l'annotation), sur
le découpage officiel de GolfDB (split 1 en test, les autres en entraînement).
Usage : python training/train_events.py [--epochs 40] [--tol 2]
"""
import argparse, glob, json, os
import numpy as np
import torch
from torch import nn

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "web", "models", "events.json")
# Mêmes indices que POINTS dans event-model.js
POINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
N_CLASSES = 9  # 8 phases + « rien »


LIMB_GROUPS = [
    [(11, 12), (13, 14), (15, 16), (17, 18), (19, 20), (21, 22)],
    [(23, 24), (25, 26), (27, 28), (29, 30), (31, 32)],
]


def fix_swaps(arr):
    """Même logique que fixLeftRightSwaps (signal.js) : étiquetage gauche/droite le plus continu."""
    out = arr.copy()
    for i in range(1, len(out)):
        for g in LIMB_GROUPS:
            keep = sum(np.linalg.norm(out[i, l] - out[i - 1, l]) + np.linalg.norm(out[i, r] - out[i - 1, r]) for l, r in g)
            swap = sum(np.linalg.norm(out[i, l] - out[i - 1, r]) + np.linalg.norm(out[i, r] - out[i - 1, l]) for l, r in g)
            if swap < keep * 0.6:
                for l, r in g:
                    out[i, [l, r]] = out[i, [r, l]]
    return out


def smooth(arr, w=1):
    """Moyenne glissante centrée (smoothFrames, demi-largeur w, bords tronqués)."""
    out = np.empty_like(arr)
    for i in range(len(arr)):
        out[i] = arr[max(0, i - w): i + w + 1].mean(0)
    return out


def prepare(frames, width, height):
    """Comme prepareFrames de l'app : pixels, trous comblés, gauche/droite corrigés, lissage w=1."""
    arr = np.full((len(frames), 33, 2), np.nan)
    for i, f in enumerate(frames):
        if f:
            arr[i] = [[p[0] * width, p[1] * height] for p in f]
    idx = np.arange(len(frames))
    ok = ~np.isnan(arr[:, 0, 0])
    if ok.sum() < 2:
        return None
    for k in range(33):
        for c in range(2):
            arr[:, k, c] = np.interp(idx, idx[ok], arr[ok, k, c])
    return smooth(fix_swaps(arr), 1)


def features(arr):
    """Doit rester identique à features() de web/js/core/event-model.js."""
    hip = (arr[:, 23] + arr[:, 24]) / 2
    sh = (arr[:, 11] + arr[:, 12]) / 2
    torso = np.median(np.linalg.norm(sh - hip, axis=1)) or 1.0
    pos = ((arr[:, POINTS] - hip[:, None, :]) / torso).reshape(len(arr), -1)
    vel = np.vstack([np.zeros((1, pos.shape[1])), np.diff(pos, axis=0)])
    hand = np.hypot(vel[:, 10] + vel[:, 12], vel[:, 11] + vel[:, 13]) / 2
    vmax = hand.max() or 1.0
    return np.hstack([pos, vel / vmax]).astype(np.float32)


class Net(nn.Module):
    def __init__(self, nin, h=64):
        super().__init__()
        self.layers = nn.ModuleList([
            nn.Conv1d(nin, h, 5, padding=2, dilation=1),
            nn.Conv1d(h, h, 5, padding=4, dilation=2),
            nn.Conv1d(h, h, 5, padding=8, dilation=4),
            nn.Conv1d(h, h, 5, padding=16, dilation=8),
            nn.Conv1d(h, N_CLASSES, 1),
        ])

    def forward(self, x):  # x : (B, C, T)
        for i, l in enumerate(self.layers):
            x = l(x)
            if i < len(self.layers) - 1:
                x = torch.relu(x)
        return x


def decode(probs):
    """Programmation dynamique : 8 positions croissantes. Identique à decode() en JS."""
    T, E = len(probs), 8
    lp = np.log(probs[:, :E] + 1e-9)
    prev, back = lp[:, 0].copy(), []
    for e in range(1, E):
        cur, arg = np.full(T, -np.inf), np.full(T, -1)
        best, bi = -np.inf, -1
        for t in range(1, T):
            if prev[t - 1] > best:
                best, bi = prev[t - 1], t - 1
            cur[t], arg[t] = best + lp[t, e], bi
        back.append(arg); prev = cur
    t = int(np.argmax(prev)); pos = [t]
    for e in range(E - 2, -1, -1):
        t = int(back[e][t]); pos.insert(0, t)
    return pos


def load(pattern):
    data = []
    for p in sorted(glob.glob(pattern)):
        d = json.load(open(p))
        arr = prepare(d["frames"], d["width"], d["height"])
        if arr is None:
            continue
        y = np.full(len(arr), 8, dtype=np.int64)
        for k, e in enumerate(d["events"]):
            for t in (e - 1, e, e + 1):  # léger flou temporel autour de l'annotation
                if 0 <= t < len(y):
                    y[t] = k
        data.append({"x": features(arr), "y": y, "events": d["events"], "split": d.get("split", 0), "id": d.get("id")})
    return data


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--poses", default=os.path.join(HERE, "work", "poses", "*.json"))
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--tol", type=int, default=2)
    ap.add_argument("--test-split", type=int, default=1)
    ap.add_argument("--val-split", type=int, default=2)
    a = ap.parse_args()
    data = load(a.poses)
    # Test (split 1) jamais regardé pendant l'entraînement ; suivi sur un split de validation.
    train = [d for d in data if d["split"] not in (a.test_split, a.val_split)] or data
    val = [d for d in data if d["split"] == a.val_split] or train
    test = [d for d in data if d["split"] == a.test_split] or data
    print(f"{len(train)} swings d'entraînement, {len(val)} de validation, {len(test)} de test")
    allx = np.vstack([d["x"] for d in train])
    mean, std = allx.mean(0), allx.std(0) + 1e-6
    torch.manual_seed(0)
    net = Net(allx.shape[1])
    opt = torch.optim.Adam(net.parameters(), lr=2e-3, weight_decay=1e-4)
    w = torch.ones(N_CLASSES); w[8] = 0.1  # « rien » est très majoritaire
    lossf = nn.CrossEntropyLoss(weight=w)
    for ep in range(a.epochs):
        net.train(); tot = 0
        for i in np.random.permutation(len(train)):
            d = train[i]
            x = torch.from_numpy(((d["x"] - mean) / std).T[None])
            x = x + 0.02 * torch.randn_like(x)  # petite augmentation
            loss = lossf(net(x)[0].T, torch.from_numpy(d["y"]))
            opt.zero_grad(); loss.backward(); opt.step(); tot += loss.item()
        if ep % 5 == 4 or ep == a.epochs - 1:
            print(f"époque {ep + 1} : perte {tot / len(train):.3f}, PCE validation {evaluate(net, val, mean, std, a.tol):.1%}")
    export(net, mean, std, evaluate(net, test, mean, std, a.tol), len(train), a.tol)


def evaluate(net, data, mean, std, tol):
    net.eval(); ok = n = 0
    with torch.no_grad():
        for d in data:
            p = torch.softmax(net(torch.from_numpy(((d["x"] - mean) / std).T[None]))[0].T, -1).numpy()
            pos = decode(p)
            ok += sum(abs(a - b) <= tol for a, b in zip(pos, d["events"])); n += 8
    return ok / max(1, n)


def export(net, mean, std, pce, n_train, tol):
    layers = []
    for l in net.layers:
        layers.append({"w": l.weight.detach().numpy().round(5).tolist(), "b": l.bias.detach().numpy().round(5).tolist(), "dil": l.dilation[0]})
    model = {"version": 1, "fps": 30, "mean": mean.round(5).tolist(), "std": std.round(5).tolist(), "layers": layers,
             "trained_on": f"GolfDB, {n_train} swings", "pce_test": round(float(pce), 4), "tolerance_frames": tol}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(model, open(OUT, "w"))
    # Signale à l'app qu'un modèle est disponible (elle ne le cherche pas sinon).
    ref_path = os.path.join(os.path.dirname(HERE), "web", "data", "references.json")
    ref = json.load(open(ref_path))
    ref["event_model"] = {"path": "models/events.json", "pce_test": model["pce_test"]}
    json.dump(ref, open(ref_path, "w"), indent=1, ensure_ascii=False)
    print(f"Modèle exporté : {OUT} (PCE test {pce:.1%})")


if __name__ == "__main__":
    main()
