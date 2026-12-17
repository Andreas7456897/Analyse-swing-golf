// Fiches explicatives des mesures, pour quelqu'un qui débute : ce que c'est, pourquoi ça
// compte, ce que veut dire une valeur trop basse ou trop haute, et quoi travailler.
// Aucune norme chiffrée ici : les chiffres viennent des plages de référence (sourcées ou estimées).

const UNIT_HELP = {
  '% ép.': 'en % de la largeur de tes épaules (ça ne dépend pas de ta distance à la caméra)',
  '% tronc': 'en % de la longueur de ton tronc (épaules → hanches)',
  '% taille': 'en % de ta taille à l’écran',
  '°': 'en degrés',
  '×': 'en nombre de fois la largeur de tes épaules',
  ':1': 'durée de la montée divisée par celle de la descente',
  s: 'en secondes, à vitesse réelle',
};

export const EXPLAIN = {
  tempo: {
    what: 'Le rapport entre la durée de ta montée (backswing) et celle de ta descente. 3:1 veut dire que tu montes trois fois plus longtemps que tu ne descends.',
    why: 'Un rythme régulier aide à enchaîner les mouvements dans le bon ordre. Un tempo très différent d’un swing à l’autre donne des coups irréguliers.',
    low: 'Ta montée est rapide par rapport à ta descente : souvent un backswing précipité, qui laisse peu de temps pour finir la rotation.',
    high: 'Ta montée est très lente par rapport à ta descente, ou tu fais une longue pause en haut.',
    tipLow: 'Compte « un-deux-trois » à la montée et « quatre » à l’impact. Un métronome vers 70 bpm aide aussi.',
    tipHigh: 'Garde un mouvement continu en haut du swing, sans t’arrêter : la descente doit commencer pendant que le club finit de monter.',
  },
  backswing_time: {
    what: 'Le temps entre le moment où le club quitte la balle et le haut du swing.',
    why: 'C’est surtout utile pour te comparer à toi-même : un temps stable d’un swing à l’autre est signe d’un rythme régulier.',
  },
  stance_ratio: {
    what: 'L’écart entre tes pieds, comparé à la largeur de tes épaules.',
    why: 'Les pieds forment ta base. Trop étroits, tu manques d’équilibre ; trop larges, tes hanches tournent mal.',
    low: 'Tes pieds sont plus serrés que chez les joueurs de référence avec ce club : tu risques de perdre l’équilibre sur un swing complet.',
    high: 'Tes pieds sont plus écartés que chez les joueurs de référence avec ce club : la rotation des hanches est freinée.',
    tipLow: 'Écarte un peu les pieds. Pose deux bâtons au sol pour repérer la bonne largeur, puis répète ta mise en place 10 fois sans balle.',
    tipHigh: 'Resserre un peu les pieds. Pose deux bâtons au sol pour repérer la bonne largeur, puis répète ta mise en place 10 fois sans balle.',
  },
  shoulder_tilt_address: {
    what: 'L’inclinaison de la ligne de tes épaules à l’adresse (vu de face). L’épaule arrière est normalement un peu plus basse, car la main arrière tient le club plus bas.',
    why: 'Cette inclinaison prépare un angle d’attaque correct et une colonne légèrement penchée à l’opposé de la cible.',
    low: 'Tes épaules sont presque à plat : tu peux avoir tendance à frapper la balle trop « vers le bas ».',
    high: 'Tes épaules sont très inclinées : ça favorise un swing qui remonte trop tôt.',
    tipLow: 'À l’adresse, laisse l’épaule arrière descendre un peu, comme si ta main arrière glissait le long de ta cuisse.',
    tipHigh: 'À l’adresse, remonte légèrement l’épaule arrière et garde le poids réparti sur les deux pieds.',
  },
  spine_tilt_address: {
    what: 'L’inclinaison de ton buste vers la droite ou la gauche à l’adresse, vu de face. Positif = buste penché à l’opposé de la cible.',
    why: 'Un léger penché à l’opposé de la cible aide à rester derrière la balle à l’impact, surtout au driver.',
  },
  hip_sway_top: {
    what: 'De combien ton bassin glisse sur le côté entre l’adresse et le haut du swing. Négatif = il part à l’opposé de la cible.',
    why: 'Le bassin doit tourner, pas glisser. S’il glisse vers l’arrière (on dit « sway »), il faut le ramener en descente, et le contact devient irrégulier.',
    low: 'Ton bassin glisse vers l’arrière au backswing au lieu de tourner : c’est un « sway ».',
    high: 'Ton bassin part vers la cible au backswing : le poids risque de rester sur le pied avant puis de repartir en arrière (« reverse pivot »).',
    tipLow: 'Pose un sac ou une chaise contre l’extérieur de ta hanche arrière. Fais ton backswing sans la toucher, en sentant le poids à l’intérieur du pied arrière.',
    tipHigh: 'Au backswing, sens le poids aller vers l’intérieur du pied arrière, en tournant les hanches plutôt qu’en les poussant.',
  },
  head_move_top: {
    what: 'De combien ta tête bouge sur le côté entre l’adresse et le haut du swing. Négatif = vers l’arrière (à l’opposé de la cible).',
    why: 'Un léger recul de la tête est normal, car le buste tourne. Un grand déplacement change le point bas du swing et rend le contact irrégulier.',
    low: 'Ta tête recule beaucoup au backswing : ton buste glisse avec elle au lieu de tourner.',
    high: 'Ta tête part vers la cible au backswing : c’est souvent un « reverse pivot » (poids du mauvais côté).',
    tipLow: 'Filme-toi avec un repère vertical au niveau de ta tête et garde ta tête dans cette zone sur des demi-swings.',
    tipHigh: 'Laisse ta tête et ton buste tourner un peu vers l’arrière au backswing, le poids va sur le pied arrière.',
  },
  trail_knee_top: {
    what: 'L’angle de ton genou arrière en haut du swing (180° = jambe tendue).',
    why: 'Garder de la flexion dans le genou arrière stabilise la rotation. Une jambe qui se tend complètement fait souvent pivoter tout le corps trop haut.',
    low: 'Ton genou arrière est plus plié que chez les joueurs de référence : tu t’affaisses peut-être au backswing.',
    high: 'Ta jambe arrière se tend plus que chez les joueurs de référence au backswing.',
    tipLow: 'Garde la même hauteur de bassin au backswing : imagine que tu tournes dans un tonneau.',
    tipHigh: 'Garde la flexion du genou arrière jusqu’en haut du swing : fais des backswings lents en surveillant ton genou dans un miroir.',
  },
  lead_arm_midback: {
    what: 'L’angle du coude de ton bras avant (le gauche pour un droitier) quand le club est à mi-montée. 180° = bras tendu.',
    why: 'Un bras avant assez long (sans être raide) donne un grand arc de swing, et un retour à la balle plus régulier.',
    low: 'Ton bras avant plie beaucoup au backswing : l’arc du swing raccourcit.',
    high: 'Ton bras avant est plus tendu que chez les joueurs de référence : ce n’est généralement pas un problème s’il reste souple.',
    tipLow: 'Fais des backswings jusqu’à bras parallèle au sol en gardant le bras avant « long » sans le raidir, puis tourne les épaules pour finir la montée.',
    tipHigh: 'Garde de la souplesse dans les bras : serre le grip moins fort (environ 4 sur 10).',
  },
  hip_slide_impact: {
    what: 'De combien ton bassin s’est déplacé vers la cible entre l’adresse et l’impact.',
    why: 'Le bassin doit avancer un peu vers la cible en descente pour transférer le poids. Trop peu, tu restes en arrière ; beaucoup trop, le haut du corps suit et le club arrive en retard.',
  },
  head_move_impact: {
    what: 'De combien ta tête a bougé sur le côté entre l’adresse et l’impact.',
    why: 'Une tête qui reste à peu près à la même place à l’impact aide à toucher la balle au même endroit à chaque coup.',
  },
  hands_ahead_impact: {
    what: 'Où sont tes mains à l’impact par rapport à leur position à l’adresse. Positif = devant, côté cible.',
    why: 'Avec les fers, des mains légèrement devant la balle à l’impact font descendre le club sur la balle : contact plus net, balle plus compressée.',
    low: 'Tes mains arrivent derrière leur position d’adresse : le club « dépasse » les mains, ce qui donne des coups gratte ou topés.',
    high: 'Tes mains sont bien en avant à l’impact.',
    tipLow: 'Exercice du sac d’impact (ou d’une serviette pliée) : arrive avec les mains devant la tête de club et garde la position 2 secondes. Ensuite, demi-swings avec la même sensation.',
    tipHigh: 'Continue : vérifie juste que la face de club ne reste pas ouverte (balle qui part à droite pour un droitier).',
  },
  shoulder_tilt_impact: {
    what: 'L’inclinaison de la ligne des épaules au moment de l’impact (vu de face).',
    why: 'À l’impact, l’épaule arrière est plus basse qu’à l’adresse : c’est le signe d’un bon transfert et d’une rotation autour de la colonne.',
    low: 'Tes épaules sont moins inclinées que chez les joueurs de référence à l’impact.',
    high: 'Tes épaules sont plus inclinées que chez les joueurs de référence à l’impact : tu restes peut-être trop en arrière.',
    tipLow: 'En descente, laisse l’épaule arrière descendre et passer sous le menton.',
    tipHigh: 'En descente, transfère le poids sur le pied avant avant de tourner les épaules.',
  },
  lead_arm_impact: {
    what: 'L’angle du coude de ton bras avant à l’impact. 180° = bras tendu.',
    why: 'Un bras avant étendu à l’impact garde le rayon du swing constant : la tête de club arrive à la même hauteur à chaque coup.',
    low: 'Ton bras avant plie à l’impact (« chicken wing ») : le club remonte et la balle est souvent topée ou partie à droite.',
    high: 'Ton bras avant est bien étendu à l’impact.',
    tipLow: 'Demi-swings en gardant les deux bras longs jusqu’après l’impact, comme pour pousser le club vers la cible.',
    tipHigh: 'Continue comme ça.',
  },
  finish_balance: {
    what: 'Où est ton bassin au finish par rapport à ton pied avant. Proche de 0 = au-dessus du pied avant.',
    why: 'Un finish en équilibre sur le pied avant montre que le poids a bien été transféré pendant le swing.',
    low: 'Ton bassin reste en arrière du pied avant au finish : le poids n’est pas passé devant.',
    high: 'Ton bassin dépasse ton pied avant au finish.',
    tipLow: 'Finis chaque swing en équilibre sur le pied avant, talon arrière décollé, et tiens la position 3 secondes.',
    tipHigh: 'Finis ton swing en tournant plutôt qu’en glissant vers la cible.',
  },
  spine_angle_address: {
    what: 'De combien ton buste est penché vers la balle à l’adresse, vu de derrière.',
    why: 'Cet angle est la base de ta posture : c’est autour de lui que tu tournes. Il dépend de la hauteur de la caméra, donc compare-le surtout à tes propres swings.',
  },
  trail_knee_address: {
    what: 'L’angle de ton genou arrière à l’adresse (180° = jambe tendue).',
    why: 'Une légère flexion des genoux à l’adresse donne une posture athlétique, prête à tourner.',
    low: 'Tes genoux sont plus fléchis que chez les joueurs de référence : posture un peu « assise ».',
    high: 'Tes jambes sont plus tendues que chez les joueurs de référence : posture raide.',
    tipLow: 'Fléchis un peu moins les genoux : le poids doit rester sur l’avant des pieds, pas sur les talons.',
    tipHigh: 'Débloque un peu les genoux, comme pour un saut sur place.',
  },
  head_height_top: {
    what: 'De combien ta tête monte ou descend entre l’adresse et le haut du swing, vu de derrière. Négatif = elle descend.',
    why: 'Une tête à hauteur à peu près constante garde le point bas du swing au même endroit.',
  },
  hand_path_downswing: {
    what: 'En début de descente, tes mains passent-elles plus loin de ton corps qu’à la montée ? Positif = oui.',
    why: 'Quand les mains partent vers la balle en début de descente (« over-the-top »), le club arrive de l’extérieur : c’est la cause classique du slice.',
    low: 'Tes mains redescendent plus près du corps qu’à la montée : chemin de l’intérieur, c’est ce qu’on cherche.',
    high: 'Tes mains partent vers la balle en début de descente : tendance « over-the-top ».',
    tipLow: 'Continue. Si la balle part à gauche (droitier), surveille la face de club.',
    tipHigh: 'Pump drill : monte au sommet, redescends les mains jusqu’à la hanche arrière en laissant le coude arrière revenir près du corps, 3 fois, puis frappe.',
  },
  spine_angle_change_impact: {
    what: 'De combien l’inclinaison de ton buste a changé entre l’adresse et l’impact, vu de derrière. Négatif = tu te redresses.',
    why: 'Garder ton angle de buste jusqu’à l’impact permet au club de revenir à la balle sans compensation des mains.',
    low: 'Ton buste se redresse avant l’impact : perte de posture, souvent liée au bassin qui avance vers la balle.',
    high: 'Ton buste plonge vers la balle à l’impact.',
    tipLow: 'Chaise (ou sac) juste derrière les fesses à l’adresse : swings lents en gardant le contact jusqu’après l’impact.',
    tipHigh: 'Garde la poitrine à la même hauteur : swings à 50 % en poussant le sol avec les jambes.',
  },
  hip_toward_ball_impact: {
    what: 'De combien ta hanche arrière avance vers la balle entre l’adresse et l’impact, vu de derrière. Positif = vers la balle.',
    why: 'Si le bassin avance vers la balle (« early extension »), il n’y a plus de place pour les bras : contact irrégulier, gratte, top ou shank.',
    low: 'Ton bassin recule à l’impact.',
    high: 'Ton bassin avance vers la balle à l’impact : c’est l’« early extension ».',
    tipLow: 'Rien d’alarmant en soi : vérifie que ta tête reste à la même hauteur.',
    tipHigh: 'Chaise (ou sac) juste derrière les fesses à l’adresse : swings lents en gardant les fesses en contact jusqu’après l’impact.',
  },
  head_height_impact: {
    what: 'De combien ta tête monte ou descend entre l’adresse et l’impact, vu de derrière. Négatif = elle descend.',
    why: 'Si la tête change de hauteur, le point bas du swing bouge avec elle : gratte si elle descend, top si elle monte.',
    low: 'Ta tête descend vers la balle à l’impact.',
    high: 'Ta tête se relève avant l’impact.',
    tipLow: 'Garde les jambes actives et pousse le sol en descente : swings à 50 % en gardant la tête à la même hauteur.',
    tipHigh: 'Garde la poitrine vers la balle jusqu’après l’impact, avec l’exercice de la chaise derrière les fesses.',
  },
};

const f = (v, d) => Number(v).toFixed(d);

/**
 * Fiche d'une mesure comparée : { what, why, unit, verdict, tip }.
 * verdict : une phrase sur TON cas ; tip : quoi travailler (seulement si hors plage).
 */
export function explainMetric(m) {
  const e = EXPLAIN[m.id] || {};
  const unit = UNIT_HELP[m.unit] || '';
  const r = m.refRange;
  let verdict = '', tip = '';
  const val = m.unit === ':1' ? `${f(m.value, m.decimals)}:1` : `${f(m.value, m.decimals)} ${m.unit}`;
  if (m.status === 'low') {
    verdict = 'Mesure peu fiable sur cette vidéo : un des points du corps utilisés était caché ou flou. Elle n’est pas prise en compte dans le score.';
  } else if (!r) {
    verdict = `Tu es à ${val}. On n’a pas encore de repère fiable pour cette mesure : elle sert à suivre ta progression d’un swing à l’autre.`;
  } else {
    const zone = r.heuristic
      ? (r.lo != null && r.hi != null ? `entre ${f(r.lo, m.decimals)} et ${f(r.hi, m.decimals)}` : r.lo != null ? `au-dessus de ${f(r.lo, m.decimals)}` : `en dessous de ${f(r.hi, m.decimals)}`)
      : `entre ${f(r.p10, m.decimals)} et ${f(r.p90, m.decimals)}`;
    const who = r.heuristic ? 'La zone visée (repère estimé, à confirmer)' : 'Chez les joueurs de référence, c’est';
    if (m.status === 'ok') verdict = m.beyond ? `Tu es à ${val}. ${who} ${zone} : tu dépasses, mais du bon côté, ce n’est pas un défaut.` : `Tu es à ${val}. ${who} ${zone} : c’est bon.`;
    else {
      const side = m.side < 0 ? 'low' : 'high';
      verdict = `Tu es à ${val}. ${who} ${zone}. ${e[side] || ''}`.trim();
      tip = e[side === 'low' ? 'tipLow' : 'tipHigh'] || '';
    }
  }
  return { what: e.what || '', why: e.why || '', unit, verdict, tip };
}
