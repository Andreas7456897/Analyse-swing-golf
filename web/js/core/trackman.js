// Lecture des valeurs d'une capture Trackman à partir du texte OCR.
// L'OCR n'est jamais parfait : l'app affiche toujours les valeurs lues pour correction.

export const TM_FIELDS = [
  { id: 'clubSpeed', label: 'Vitesse de club', unit: 'mph', keys: ['club speed', 'clubspeed', 'vitesse club', 'vitesse du club'] },
  { id: 'ballSpeed', label: 'Vitesse de balle', unit: 'mph', keys: ['ball speed', 'ballspeed', 'vitesse balle', 'vitesse de balle'] },
  { id: 'smash', label: 'Smash factor', unit: '', keys: ['smash fac', 'smash'] },
  { id: 'attackAngle', label: "Angle d'attaque", unit: '°', keys: ['attack ang', 'attack angle', "angle d'attaque", 'angle attaque'] },
  { id: 'clubPath', label: 'Chemin de club', unit: '°', keys: ['club path', 'chemin'] },
  { id: 'faceAngle', label: 'Angle de face', unit: '°', keys: ['face ang', 'face angle', 'angle de face'] },
  { id: 'faceToPath', label: 'Face / chemin', unit: '°', keys: ['face to path', 'face-to-path'] },
  { id: 'launchAngle', label: 'Angle de lancement', unit: '°', keys: ['launch ang', 'launch angle', 'angle de lancement', 'lancement'] },
  { id: 'launchDirection', label: 'Direction de départ', unit: '°', keys: ['launch dir', 'launch direction'] },
  { id: 'spinRate', label: 'Spin', unit: 'rpm', keys: ['spin rate', 'spin'] },
  { id: 'spinAxis', label: 'Axe de spin', unit: '°', keys: ['spin axis'] },
  { id: 'carry', label: 'Carry', unit: 'm ou yd', keys: ['carry'] },
  { id: 'total', label: 'Total', unit: 'm ou yd', keys: ['total'] },
];

// Trackman affiche les côtés en L/R (ex. « 2.1 L »). Convention : gauche = négatif.
const NUM = /([-+]?\d+(?:[.,]\d+)?)\s*([LR])?\b/i;

export function parseTrackmanText(text) {
  const lines = text.split(/\n+/).map((l) => l.trim().toLowerCase()).filter(Boolean);
  const out = {};
  // Les clés les plus longues d'abord (« spin axis » avant « spin »).
  const keys = TM_FIELDS.flatMap((f) => f.keys.map((k) => ({ k, id: f.id }))).sort((a, b) => b.k.length - a.k.length);
  for (let i = 0; i < lines.length; i++) {
    for (const { k, id } of keys) {
      if (out[id] !== undefined) continue;
      const pos = lines[i].indexOf(k);
      if (pos < 0) continue;
      // La valeur est sur la même ligne après le libellé, ou sur la ligne suivante/précédente.
      const cands = [lines[i].slice(pos + k.length), lines[i + 1] || '', lines[i - 1] || ''];
      for (const c of cands) {
        const m = c.match(NUM);
        if (m) {
          let v = parseFloat(m[1].replace(',', '.'));
          if (m[2] && m[2].toUpperCase() === 'L') v = -Math.abs(v);
          out[id] = v;
          break;
        }
      }
      break;
    }
  }
  return out;
}
