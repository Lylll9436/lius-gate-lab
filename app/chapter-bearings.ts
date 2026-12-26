/**
 * The bearing the gate's chapter is seen from, and with it the airport's and the neighbour islands'
 * own files.
 */
export const GATE_FILE = Math.PI / 4 - 0.18;
/**
 * Reading-mode camera bearings per chapter. The camera sits along (sin b, cos b) from its
 * target and a building's front faces (sin r, cos r), so |b - r| is how far off-front the
 * subject is seen. Each chapter shows its subject's front from 15-50 degrees: a three-quarter
 * view of the doors, porches and bay windows rather than the back wall.
 *
 * (Of the town's plan the page itself needs only these, so they stand apart from it: the plan's own
 * tables are worked out as it loads, with the town, not before the page's first view.)
 */
export const chapterBearings: Record<string, number> = {
  overview: Math.PI / 4,
  'town-hall': 0.9,
  people: 1.9,
  'research-studio': -0.7,
  'city-archive': -0.97,
  // Facing the park's notice board (turned -0.6) rather than its edge.
  'corner-park': -0.35,
  'lius-gate': GATE_FILE,
  // The gate's bearing again (so no new bearing enters the per-bearing checks): the hall's front
  // and its arch are seen 35 degrees off, the island and the causeway's far half whole.
  airport: GATE_FILE,
  // The sky island's own file (City mode only: no reading chapter frames it). The gate's bearing
  // once more, so again no new bearing: the villa's south front is seen 35 degrees off, turned to
  // the camera's left, the side the key light is on.
  'sky-island': GATE_FILE,
  // The tropic island's own file (City mode only, as the sky island's), from the gate's bearing as
  // well: the building's south front 35 degrees off, on the camera's left.
  'tropic-island': GATE_FILE,
  // The cuy island's own file (City mode only, too), from the same bearing.
  'cuy-island': GATE_FILE,
};
