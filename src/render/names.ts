/** Invented place names for cities, chosen from the city's id (render/HUD only). */
const NAMES = [
  'Aldmere', 'Brackwater', 'Calvenna', 'Dunmarrow', 'Eastholm', 'Fennick', 'Galloway Cross', 'Harrowgate', 'Iselby', 'Jarrow Ford',
  'Kestrel Hill', 'Lindqvist', 'Marrowdeep', 'Northwatch', 'Oakhaven', 'Penhallow', 'Quillon', 'Redbank', 'Saltmarsh', 'Thornbury',
  'Umberlee', 'Varrow', 'Westerly', 'Yarnfield', 'Ashcombe', 'Bellmoor', 'Corrin Vale', 'Drystone', 'Emberwick', 'Fallowmere',
  'Greywold', 'Hollin', 'Ivybridge', 'Kingsferry', 'Lowmarsh', 'Millbrook', 'Nettlecombe', 'Orrin', 'Pellucid', 'Rookhurst',
  'Silverrun', 'Tamsin', 'Underhill', 'Vexley', 'Whitcombe', 'Yewdale',
];

export function cityName(id: number): string {
  return NAMES[(id * 7919 + 13) % NAMES.length] ?? 'City';
}

/** A city's name in this world: in a campaign battle the defended city is the province itself. */
export function placeName(world: { battle: { city: number; place: string } | null }, id: number): string {
  return world.battle?.city === id ? world.battle.place : cityName(id);
}
