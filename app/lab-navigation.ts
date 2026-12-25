import {
  buildings,
  dwelling,
  residentsOf,
  type BuildingId,
  type Locale,
} from './city-data';
import {
  hasDeparted,
  memberRecords,
  pageDay,
  personContentId,
  getRecord,
  researchRecords,
} from './lab-records';
import type { PersonRecord } from './content-schema';
export type ContentId = string;
export type BrowseMode = 'city' | 'reading';
export const destinations = [
  'town-hall',
  'people',
  'airport',
  'research-studio',
  'city-archive',
  'corner-park',
];
/** The reading page's chapters, in order: the airport's (Departures) comes right after People. */
export const readingChapters = [
  'town-hall',
  'people',
  'airport',
  'research-studio',
  'city-archive',
  'corner-park',
  'lius-gate',
];
/**
 * Places with a City file of their own but no chapter on the reading page, each with the chapter
 * that hosts it: the sky island, the tropic island and the cuy island, the town's neighbours, are
 * filed under About (the Town Hall's), whose Neighbours cards are their reading addresses. A hosted
 * place lights its host's chip in the masthead in City mode, and a reading address for it reads its
 * host chapter; City mode still faces it from its own bearing (facingChapter).
 */
const HOSTED: Partial<Record<BuildingId, ContentId>> = {
  'sky-island': 'town-hall',
  'tropic-island': 'town-hall',
  'cuy-island': 'town-hall',
};
/** The chapter that hosts an address's place, if it is a hosted one. */
const hostOf = (id: ContentId) => HOSTED[id.replace(/^place:/, '') as BuildingId];
/**
 * The mode a place picked on the model opens in: the mode it was picked in, but a hosted place (a
 * neighbour island) opens its City file from the reading page too. It has no chapter of its own, so
 * on the page the pick would only scroll to its host chapter.
 */
export const modeForPick = (mode: BrowseMode, id: ContentId): BrowseMode =>
  mode === 'reading' && hostOf(id) ? 'city' : mode;
const card = (p: PersonRecord) => ({
  ...p,
  id: personContentId(p),
  name: p.title,
  category: p.role,
});
/** The People chapter on `today` (the page's day unless given): the members, in their order. */
export const peopleOn = (today: Date = pageDay) =>
  memberRecords(today).map(card);
/** The People chapter as the page finds it, on the visitor's day when it loaded (pageDay). */
export const people = peopleOn();
/** A member's home (not the residence, which everyone staying there shares). */
const isHome = (id: BuildingId) =>
  !!buildings.find((b) => b.id === id)?.variant;
/**
 * The People chapter's name tags over the roofs on `today` (the page's day unless given): one for
 * each building someone lives in (no tag while no one stays there), naming in the chapter's order
 * a home's first current resident, or everyone staying in the Visiting PhD Residence: first names
 * in English, full names in Chinese.
 */
export function homeTags(locale: Locale, today: Date = pageDay) {
  const members = peopleOn(today);
  return [
    ...new Set(
      members
        .map((p) => p.buildingId)
        .filter((id): id is BuildingId => buildings.some((b) => b.id === id)),
    ),
  ].map((building) => {
    const residents = members.filter((p) => p.buildingId === building);
    return {
      building,
      label: (isHome(building) ? residents.slice(0, 1) : residents)
        // A tag carries a first name in English; in Chinese the full Chinese name, or, for someone
        // whose name is only written in Latin letters, the first name as in English.
        .map((p) => (locale === 'zh' && /[\u3400-\u9fff]/.test(p.name.zh) ? p.name.zh : p.name.en.split(' ')[0]))
        .join(locale === 'zh' ? '、' : ' · '),
    };
  });
}
export const isContentId = (id: string): id is ContentId =>
  ['overview', 'people', 'corner-park', ...buildings.map((b) => b.id)].includes(
    id,
  ) ||
  !!getRecord(id) ||
  (id.startsWith('place:') && buildings.some((b) => b.id === id.slice(6)));
export function titleFor(id: ContentId, locale: Locale) {
  return (
    getRecord(id)?.record.title[locale] ??
    buildings.find((b) => b.id === id.replace(/^place:/, ''))?.name[locale] ??
    (
      {
        overview: { en: 'LIU’S GATE', zh: '刘家门' },
        people: { en: 'People', zh: '成员' },
        'corner-park': {
          en: 'Corner park · Life at the Gate',
          zh: '街角公园 · 师门生活',
        },
      } as Record<string, Record<Locale, string>>
    )[id]?.[locale] ??
    (locale === 'zh' ? '内容已归档或移除' : 'Record unavailable')
  );
}
/**
 * Whether an address is someone who has left Liu’s Gate by `today` (the page's day unless given).
 * Their record keeps the home they lived in as history, but their file is now the airport's: its
 * departures board lists them, and the camera, the chapter and the file's place go there.
 */
export function departedOn(id: ContentId, today: Date = pageDay) {
  const entry = getRecord(id);
  return entry?.kind === 'person' && hasDeparted(entry.record as PersonRecord, today);
}
/**
 * The building a content's file is about on `today` (the page's day unless given). Someone who has
 * left is at the airport: that is decided before their record's buildingId (their old home) is read.
 */
export function buildingForContent(id: ContentId, today: Date = pageDay) {
  if (departedOn(id, today)) return buildings.find((b) => b.id === 'airport');
  const entry = getRecord(id),
    target =
      entry && 'buildingId' in entry.record
        ? entry.record.buildingId
        : id.replace(/^place:/, '');
  return buildings.find((b) => b.id === target);
}
/** Where the camera goes for a content on `today` (the page's day unless given). */
export function sceneTarget(id: ContentId, today: Date = pageDay): {
  building?: BuildingId;
  district?: 'residential' | 'research' | 'waterfront';
  park?: boolean;
} {
  const building = buildingForContent(id, today);
  if (building) return { building: building.id };
  const entry = getRecord(id);
  if (id === 'people' || entry?.kind === 'person')
    return { district: 'residential' };
  if (id === 'corner-park' || entry?.kind === 'event') return { park: true };
  if (entry?.kind === 'output') return { building: 'city-archive' };
  if (entry?.kind === 'note') {
    const projectId =
      'researchId' in entry.record ? entry.record.researchId : null;
    const project = researchRecords.find((p) => p.id === projectId);
    return {
      building: (project?.buildingId as BuildingId) || 'research-studio',
    };
  }
  if (entry?.kind === 'research')
    return {
      building:
        'status' in entry.record && entry.record.status === 'completed'
          ? 'city-archive'
          : 'research-studio',
    };
  return {};
}
/**
 * The place a City file is about on `today` (the page's day unless given), as the camera frames
 * it: a building (the airport for someone who has left), the terrace ('people', for the People
 * chapter and anyone without a home), the corner park (its events too), or null for the whole
 * island. The file's eyebrow and glyph name it.
 */
export function placeFor(
  id: ContentId,
  today: Date = pageDay,
): BuildingId | 'people' | 'corner-park' | null {
  const target = sceneTarget(id, today);
  return target.building ?? (target.park ? 'corner-park' : target.district ? 'people' : null);
}
/**
 * What a building opens on `today` (the page's day unless given): a member's home its first
 * current resident's file (or, with no one in it, its own); any other place its own file, the
 * Visiting PhD Residence's listing whoever lives there.
 */
export function contentForBuilding(id: BuildingId, today: Date = pageDay) {
  if (!isHome(id)) return id;
  const resident = residentsOf(id, today)[0];
  return resident ? personContentId(resident) : 'place:' + id;
}
/**
 * Where a place picked on the model goes, picked in `mode`: the mode to open (modeForPick: the
 * mode it was picked in, but a hosted island opens its City file from the reading page too) and
 * the address its place opens (contentForBuilding). The page sends every pick through it.
 */
export function pickRoute(
  mode: BrowseMode,
  id: BuildingId,
): [BrowseMode, ContentId] {
  const content = contentForBuilding(id);
  return [modeForPick(mode, content), content];
}
/**
 * The City tour on `today` (the page's day unless given): every place in the Directory's order,
 * ending in the corner park.
 */
export const tourOn = (today: Date = pageDay): ContentId[] => [
  ...buildings.map((b) => contentForBuilding(b.id, today)),
  'corner-park',
];
/** The City tour as the page finds it, on the visitor's day when it loaded (pageDay). */
export const tourStops: ContentId[] = tourOn();
/**
 * Fired on window when the app itself has moved to an address (pushState and replaceState
 * fire neither popstate nor hashchange), so what follows the address can read it again.
 */
export const ADDRESS_EVENT = 'gate:address';
export function parseLocation(hash: string): {
  mode: BrowseMode;
  content: ContentId;
} {
  const [prefix, entry] = hash.replace(/^#/, '').split('/');
  if (prefix === 'city' && entry && isContentId(entry))
    return { mode: 'city', content: entry };
  // A reading address to a record since renamed or removed still opens the reading page.
  if (prefix === 'read')
    return {
      mode: 'reading',
      content: entry && isContentId(entry) ? entry : 'overview',
    };
  const legacy: Record<string, ContentId> = {
    about: 'town-hall',
    people: 'people',
    research: 'research-studio',
    publications: 'city-archive',
    'lab-life': 'corner-park',
  };
  if (Object.hasOwn(legacy, prefix))
    return { mode: 'reading', content: legacy[prefix] };
  return { mode: 'city', content: isContentId(prefix) ? prefix : 'overview' };
}
/**
 * The chapter an address belongs to on `today` (the page's day unless given): a member is in
 * People, someone who has left in Departures (the airport's chapter, where the board lists them).
 */
export function chapterFor(id: ContentId, today: Date = pageDay) {
  const entry = getRecord(id);
  if (entry?.kind === 'person') return departedOn(id, today) ? 'airport' : 'people';
  if (entry?.kind === 'event') return 'corner-park';
  if (entry?.kind === 'output') return 'city-archive';
  if (entry?.kind === 'note') return 'research-studio';
  if (entry?.kind === 'research')
    return 'status' in entry.record && entry.record.status === 'completed'
      ? 'city-archive'
      : 'research-studio';
  const place = buildingForContent(id, today);
  return dwelling(place)
    ? 'people'
    : id === 'overview'
      ? 'town-hall'
      : (hostOf(id) ?? id.replace(/^place:/, ''));
}
/**
 * The chapter whose bearing shows a content's place from the front on `today` (the page's day
 * unless given): City mode turns the camera to it. It is the chapter of the building the camera
 * frames, looked up as that place, else the content's own. A founding member's home has their
 * address as its id ('qin-li'), so once they have left, chapterFor of the bare id would be theirs
 * (Departures) and turn the camera to the airport's bearing for the home they left, empty or with
 * someone new in it. A hosted place (a neighbour island) has no chapter but has a bearing of its own,
 * under its own name: never its host chapter's, which faces the Town Hall.
 */
export function facingChapter(id: ContentId, today: Date = pageDay) {
  const building = sceneTarget(id, today).building;
  if (building && HOSTED[building]) return building;
  return chapterFor(building ? 'place:' + building : id, today);
}
/**
 * The reading page's chapter for an address. The hero's overview is a chapter of its own
 * there, not part of About (chapterFor puts it in About for City mode's masthead).
 */
export const readingChapter = (id: ContentId) =>
  id === 'overview' ? 'overview' : chapterFor(id);
/**
 * The reading page's address while `chapter` is under the reading line: the address already
 * shown if it lies in that chapter (a person in People), else the chapter itself. A hosted place
 * (a neighbour island) is never the reading page's address: its host chapter is, so the reading
 * camera frames the chapter's own subject and never the place.
 */
export const readingContent = (id: ContentId, chapter: ContentId) =>
  readingChapter(id) === chapter && !hostOf(id) ? id : chapter;

/**
 * The buildings a content's camera frames on `today` (the page's day unless given). People: every
 * home a member lives in and the Visiting PhD Residence, lived in or not (the chapter's places).
 */
export function selectionForContent(
  id: ContentId,
  today: Date = pageDay,
): BuildingId[] {
  if (id === 'people')
    return [
      ...new Set([
        ...memberRecords(today)
          .map((p) => p.buildingId)
          .filter((id): id is BuildingId => buildings.some((b) => b.id === id)),
        ...buildings.filter((b) => b.model === 'residence').map((b) => b.id),
      ]),
    ];
  const target = sceneTarget(id, today);
  return target.building ? [target.building] : [];
}
