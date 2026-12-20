// Standaard progressieladders. Elk doel is een kleine boom: een stap kan
// meerdere voorwaarden hebben (requires). Alles is later aan te passen in de app.
//
// type: 'reps' (herhalingen) of 'hold' (houdtijd in seconden)
// target: richtwaarde om naar toe te werken (sets x reps / seconden)
// perSide: true als de waarde per been/arm geldt

export const DEFAULT_SKILLS = [
  {
    id: 'hspu',
    name: 'Handstand push-up',
    emoji: '🤸',
    steps: [
      { id: 'hspu-wallplank', name: 'Wall plank (voeten tegen muur)', type: 'hold', sets: 3, target: 30, requires: [] },
      { id: 'hspu-pike', name: 'Pike push-up', type: 'reps', sets: 3, target: 10, requires: [] },
      { id: 'hspu-c2w', name: 'Chest-to-wall handstand', type: 'hold', sets: 3, target: 45, requires: ['hspu-wallplank'] },
      { id: 'hspu-elevpike', name: 'Elevated pike push-up', type: 'reps', sets: 3, target: 10, requires: ['hspu-pike'] },
      { id: 'hspu-kickup', name: 'Kick-up naar handstand', type: 'reps', sets: 3, target: 5, requires: ['hspu-c2w'], notes: 'Gecontroleerd opkomen zonder muur, kort balanceren.' },
      { id: 'hspu-free', name: 'Vrije handstand', type: 'hold', sets: 3, target: 20, requires: ['hspu-kickup'] },
      { id: 'hspu-neg', name: 'Wall HSPU negatives', type: 'reps', sets: 3, target: 5, requires: ['hspu-c2w', 'hspu-elevpike'], notes: '3–5 seconden zakken.' },
      { id: 'hspu-partial', name: 'Wall HSPU (halve range)', type: 'reps', sets: 3, target: 6, requires: ['hspu-neg'] },
      { id: 'hspu-wall', name: 'Wall HSPU (volledige range)', type: 'reps', sets: 3, target: 5, requires: ['hspu-partial'] },
      { id: 'hspu-goal', name: 'Vrije handstand push-up', type: 'reps', sets: 1, target: 3, requires: ['hspu-wall', 'hspu-free'], goal: true },
    ],
  },
  {
    id: 'mu',
    name: 'Muscle-up',
    emoji: '💪',
    steps: [
      { id: 'mu-pullup', name: 'Pull-up', type: 'reps', sets: 3, target: 8, requires: [] },
      { id: 'mu-dip', name: 'Dips (parallel bars)', type: 'reps', sets: 3, target: 10, requires: [] },
      { id: 'mu-c2b', name: 'Chest-to-bar pull-up', type: 'reps', sets: 3, target: 6, requires: ['mu-pullup'] },
      { id: 'mu-sbdip', name: 'Straight bar dip', type: 'reps', sets: 3, target: 8, requires: ['mu-dip'] },
      { id: 'mu-explosive', name: 'Explosieve pull-up (tot heup)', type: 'reps', sets: 3, target: 5, requires: ['mu-c2b'] },
      { id: 'mu-transition', name: 'Transitie op lage stang', type: 'reps', sets: 3, target: 5, requires: ['mu-sbdip'], notes: 'Voeten op de grond, oefen de overgang boven de stang.' },
      { id: 'mu-neg', name: 'Muscle-up negatives', type: 'reps', sets: 3, target: 3, requires: ['mu-explosive', 'mu-transition'] },
      { id: 'mu-banded', name: 'Muscle-up met band', type: 'reps', sets: 3, target: 3, requires: ['mu-neg'] },
      { id: 'mu-goal', name: 'Strikte muscle-up', type: 'reps', sets: 1, target: 3, requires: ['mu-banded'], goal: true },
    ],
  },
  {
    id: 'lsit',
    name: 'L-sit',
    emoji: '🪑',
    steps: [
      { id: 'lsit-support', name: 'Support hold', type: 'hold', sets: 3, target: 30, requires: [] },
      { id: 'lsit-compress', name: 'Zittende beenheffers (compressie)', type: 'reps', sets: 3, target: 12, requires: [] },
      { id: 'lsit-tuck', name: 'Tuck L-sit', type: 'hold', sets: 3, target: 20, requires: ['lsit-support'] },
      { id: 'lsit-oneleg', name: 'Eén-been L-sit', type: 'hold', sets: 3, target: 15, perSide: true, requires: ['lsit-tuck', 'lsit-compress'] },
      { id: 'lsit-goal', name: 'L-sit', type: 'hold', sets: 3, target: 15, requires: ['lsit-oneleg'], goal: true },
    ],
  },
  {
    id: 'pistol',
    name: 'Pistol squat',
    emoji: '🦵',
    steps: [
      { id: 'pistol-deep', name: 'Diepe squat', type: 'reps', sets: 3, target: 20, requires: [] },
      { id: 'pistol-box', name: 'Box pistol (naar bank)', type: 'reps', sets: 3, target: 8, perSide: true, requires: ['pistol-deep'] },
      { id: 'pistol-assist', name: 'Pistol met steun (paal/TRX)', type: 'reps', sets: 3, target: 8, perSide: true, requires: ['pistol-box'] },
      { id: 'pistol-neg', name: 'Pistol negatives', type: 'reps', sets: 3, target: 5, perSide: true, requires: ['pistol-assist'] },
      { id: 'pistol-goal', name: 'Pistol squat', type: 'reps', sets: 3, target: 5, perSide: true, requires: ['pistol-neg'], goal: true },
    ],
  },
];

export const ASSIST_OPTIONS = [
  'Geen',
  'Lichte band',
  'Medium band',
  'Zware band',
  'Voetsteun',
  'Muur / spotter',
];
