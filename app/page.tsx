'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BuildingId, Locale } from './city-data';
import type { DistrictId } from './city-districts';
import {
  ADDRESS_EVENT,
  chapterFor,
  facingChapter,
  pickRoute,
  readingChapter,
  readingContent,
  parseLocation,
  buildingForContent,
  sceneTarget,
  selectionForContent,
  contentForBuilding,
  tourStops,
  type ContentId,
  type BrowseMode,
} from './lab-navigation';
import type { CityAPI, HoverTarget } from './city-scene';
import { useGlasgowSky, effectiveNight, sceneSky, type SkyMode } from './use-sky';
import { Masthead, SiteFooter, chapterMeta, onReadingPage } from './site-chrome';
import { CityStage, type StageController } from './city-stage';
import { Hero, Chapters } from './chapters';
import { chapterBearings } from './chapter-bearings';
import { nextTask } from './next-task';
import { installLiquidGlass } from './liquid-glass';

/**
 * Controls and the news card refract at the rim; the long text panels stay frosted only. The
 * wordmark's glass has no box on desktop, where the lens leaves it alone (under 16 px).
 */
const REFRACTING_GLASS =
  '.hero-news, .masthead-nav, .mode-switch, .lang-switch, .wordmark-glass, .button-ghost, .hud, .sky-chip, .hover-chip, .tour-control, .inspection-toolbar, .plan-legend';

type View = { mode: BrowseMode; content: ContentId };
/** A different bearing for every chapter, each facing its subject's front. */
const bearings = chapterBearings;
const WIDE = '(min-width: 961px)';
/**
 * The city's code (three.js and the town) starts downloading as soon as this module runs,
 * alongside React's first render rather than after it. Still a dynamic import, so it stays
 * out of the first download. (No window: a server render has no city to build.) The town's plan
 * comes first, in a task of its own: it works out its tables as it loads.
 */
const cityScene =
  typeof window === 'undefined'
    ? null
    : import('./town-plan')
        .then(nextTask)
        .then(() => import('./city-scene'));
// A failed download is reported where the city is built; this only keeps it from being
// logged as unhandled before then.
cityScene?.catch(() => {});
/**
 * Reading mode: how long a chapter must stay under the reading line before the camera
 * follows it, so a quick scroll past several chapters turns the camera once, not each time.
 */
const CAMERA_SETTLE_MS = 200;
/** Keys that scroll the page: pressed during a glide, they take the scroll over from it. */
const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);
/** The reading camera's last shot: the whole island once the footer arrives. */
const READ_END = 'end';
/**
 * The page's mark on its own history entries. An entry without it is an address typed into the bar: it
 * fires the same events as Back and Forward, but asks for its place, where they ask for the place the
 * reader left.
 */
const ENTRY = 'gate';
/** The reading page's chapter under the reading line: the hero until About reaches it. */
function chapterAtLine(wide: boolean) {
  const line = window.innerHeight * (wide ? 0.42 : 0.52);
  let current: ContentId = 'overview';
  for (const section of document.querySelectorAll<HTMLElement>(
    '.chapter[data-chapter]',
  )) {
    if (section.getBoundingClientRect().top <= line)
      current = section.dataset.chapter as ContentId;
  }
  return current;
}
/** How the town is placed as the reading page ends. */
function endFrame() {
  const dock = document.querySelector<HTMLElement>('.stage-dock'),
    footer = document.querySelector<HTMLElement>('.site-footer');
  if (!dock || !footer || dock.offsetHeight <= 0) return 0;
  // At the bottom of the page the footer has pushed the sticky stage up by this much,
  // so the island is fitted to the part of the stage still in view.
  const hidden = Math.max(
    0,
    dock.offsetHeight - (window.innerHeight - footer.offsetHeight),
  );
  return hidden / (2 * dock.offsetHeight);
}
/** The bearing that shows a place from the front: its chapter's, as in reading mode. */
const facing = (id: ContentId) => bearings[facingChapter(id)] ?? bearings.overview;
/** City mode's camera for an address, Plan view off: the place from its front, or the island. */
function frameCity(engine: CityAPI, content: ContentId) {
  engine.setPlan(false);
  const destination = sceneTarget(content);
  engine.setYaw(facing(content));
  if (destination.district) engine.focusBuildings(selectionForContent(content));
  else if (destination.park) engine.focusPark();
  else if (destination.building) engine.select(destination.building);
  else engine.overview(true);
}
/**
 * City mode's subject offset, read from where the file and the controls actually are.
 * A side panel moves the subject left (a share of the stage width) to the middle of the
 * space left of the file, with a 16 px gutter. A bottom sheet (phones and tablets), or a
 * phone's own row of sky and camera bars, lifts it (a share of the stage height) to the
 * middle of the band between the masthead and the sheet or bars. `foot` is where that band
 * ends below, the sheet's or the bars' top (a share of the stage height from its top; 1 with
 * neither), for the sun's shadow box. `sheet` says the file is a bottom sheet.
 */
function fileFrame(stage: HTMLElement | null) {
  const none = { shift: 0, drop: 0, foot: 1, sheet: false };
  if (!stage) return none;
  const frame = stage.getBoundingClientRect();
  if (frame.width <= 0 || frame.height <= 0) return none;
  const file = document.querySelector<HTMLElement>('.dossier'),
    box = file && !file.hidden ? file.getBoundingClientRect() : null,
    open = !!box && box.height > 0,
    side = open && box.width < frame.width / 2,
    sheet = open && !side,
    shift = side
      ? Math.min(0.3, Math.max(0, (frame.right - box.left + 16) / (2 * frame.width)))
      : 0;
  let bottom = sheet ? box.top : frame.bottom;
  // The bars only form a row of their own on phones; elsewhere they sit in the corners.
  const row = document.querySelector<HTMLElement>('.hud-row');
  if (row && getComputedStyle(row).display !== 'contents')
    bottom = Math.min(bottom, row.getBoundingClientRect().top);
  if (bottom >= frame.bottom) return { ...none, shift };
  const masthead =
      document.querySelector<HTMLElement>('.masthead')?.getBoundingClientRect()
        .bottom ?? frame.top,
    centre = (Math.max(frame.top, masthead) + bottom) / 2;
  return {
    shift,
    sheet,
    drop: Math.min(
      0,
      Math.max(-0.35, (centre - (frame.top + frame.bottom) / 2) / frame.height),
    ),
    foot: (bottom - frame.top) / frame.height,
  };
}

/**
 * Where the reading page's chapter panels start, as a share of the stage's width from its left
 * (1 when none shows, as in City mode). From 1180 px down they are half the window wide and start
 * at about 46% of it, left of where the reading frame shift alone puts the free space's edge, so the
 * scene fits the airport's island (the widest subject framed beside them) to the room they leave.
 */
function readingEdge(stage: HTMLElement | null) {
  const frame = stage?.getBoundingClientRect(),
    panel = document.querySelector<HTMLElement>('.chapter .panel')?.getBoundingClientRect();
  if (!frame || !panel || frame.width <= 0 || panel.width <= 0) return 1;
  return Math.min(1, Math.max(0.3, (panel.left - frame.left) / frame.width));
}

/**
 * How many chapters the page lays out with its first view: all of them, but on a fresh visit to the
 * bare address, which opens at the top. There they follow one a frame, below the fold, so that no
 * single layout has the whole page's text to measure.
 */
function chaptersAtFirst() {
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return visit?.type === 'navigate' && !window.location.hash && !document.hidden ? 0 : chapterMeta.length;
}

/** `opening`: this page starts from an empty document (pages-entry), where the server's sends all of its text. */
export default function Home({ opening = false }: { opening?: boolean }) {
  const mount = useRef<HTMLDivElement>(null),
    api = useRef<CityAPI | null>(null),
    // While the page scrolls itself to a chapter, the camera heads straight there
    // instead of visiting every chapter the scroll passes on the way.
    scrollLock = useRef<{ chapter: ContentId; until: number } | null>(null),
    viewRef = useRef<View>({ mode: 'reading', content: 'overview' }),
    wideRef = useRef(true),
    nightRef = useRef(0),
    // On a narrow screen the Directory takes the file's place; closing it brings the file back.
    fileBeforeDirectory = useRef(false),
    // The visitor has pressed Pause or Resume: the town keeps their choice once it is built.
    pauseChosen = useRef(false);
  const [locale, setLocale] = useState<Locale>(() =>
    typeof navigator !== 'undefined' && /^zh/i.test(navigator.language)
      ? 'zh'
      : 'en',
  );
  const [view, setView] = useState<View>({
      mode: 'reading',
      content: 'overview',
    }),
    [active, setActive] = useState<ContentId>('overview'),
    // Counts the city's picks, the place already open included: each one frames the camera.
    [pick, setPick] = useState(0),
    // The footer has reached the town: the reading camera pulls back to the whole island.
    [ending, setEnding] = useState(false),
    // The reading camera's shot once the reading position has rested (see CAMERA_SETTLE_MS).
    [settledShot, setSettledShot] = useState<string>('overview'),
    [ready, setReady] = useState(false),
    [error, setError] = useState(false),
    [skyMode, setSkyMode] = useState<SkyMode>('auto'),
    [rain, setRain] = useState(false),
    [paused, setPaused] = useState(false),
    [plan, setPlan] = useState(false),
    // Plan view: the district in focus, or null for all four alike.
    [district, setDistrict] = useState<DistrictId | null>(null),
    [inspect, setInspect] = useState(false),
    // The neighbours' islands whose model did not load.
    [missing, setMissing] = useState<readonly BuildingId[]>([]),
    [tour, setTour] = useState(-1),
    [panelOpen, setPanelOpen] = useState(true),
    // Phones: the file opens as a short sheet (title and actions); this shows all of it.
    [sheetFull, setSheetFull] = useState(false),
    [directory, setDirectory] = useState(false),
    [hovered, setHovered] = useState<HoverTarget>(null),
    [wide, setWide] = useState(true),
    // The chapters laid out so far (chaptersAtFirst): all of them 0.2 s after the first text (0.5 s on a computer four times slower).
    [laid, setLaid] = useState(() => (opening ? chaptersAtFirst() : chapterMeta.length));
  const sky = useGlasgowSky(),
    night = effectiveNight(sky, skyMode);
  const { mode, content } = view,
    explore = mode === 'city',
    zh = locale === 'zh',
    b = buildingForContent(content);
  useEffect(() => installLiquidGlass(REFRACTING_GLASS), []);
  useEffect(() => {
    if (laid >= chapterMeta.length) return;
    // (A timer beside the frame, for a tab put away meanwhile, which draws none.)
    let done = false;
    const next = (all: boolean) => {
        if (done) return;
        done = true;
        setLaid((count) => (all ? chapterMeta.length : count + 1));
      },
      frame = requestAnimationFrame(() => next(false)),
      timer = window.setTimeout(() => next(true), 500);
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [laid]);
  // (A key pressed before that finds the page whole: End goes to the end of it, not of what is there.)
  useEffect(() => {
    const whole = () => setLaid(chapterMeta.length);
    window.addEventListener('keydown', whole);
    return () => window.removeEventListener('keydown', whole);
  }, []);
  useEffect(() => {
    viewRef.current = view;
    wideRef.current = wide;
    nightRef.current = night;
  }, [view, wide, night]);

  function applyView(next: View, keepTour = false) {
    setView(next);
    // (Wherever it goes, the page is whole when it gets there.)
    if (next.mode === 'city' || next.content !== 'overview') setLaid(chapterMeta.length);
    setInspect(false);
    setPlan(false);
    setDirectory(false);
    fileBeforeDirectory.current = false;
    if (!keepTour) setTour(-1);
    // Every place picked in the city opens its file, even if the file was hidden; on a
    // phone it opens short, so the place itself stays in view above it. The camera frames it
    // again even if it is the place already open: that also brings the town back from Inspect,
    // which this pick has just ended.
    if (next.mode === 'city') {
      setPanelOpen(true);
      setSheetFull(false);
      setPick((count) => count + 1);
    }
  }
  /** The file and the Directory: side by side on wide screens, one at a time otherwise. */
  function togglePanel() {
    const next = !panelOpen;
    setPanelOpen(next);
    setSheetFull(false);
    if (next && !wide) {
      setDirectory(false);
      fileBeforeDirectory.current = false;
    }
  }
  function closeDirectory() {
    setDirectory(false);
    if (fileBeforeDirectory.current) {
      setPanelOpen(true);
      setSheetFull(false);
    }
    fileBeforeDirectory.current = false;
  }
  function toggleDirectory() {
    if (directory) return closeDirectory();
    // The Directory and Plan view's key are two ways through the town: one at a time. Inspect
    // ends too, as it does for Plan view: the Directory would cover its way back.
    if (plan) setPlan(false);
    if (inspect) exitInspection();
    setDirectory(true);
    if (!wide) {
      fileBeforeDirectory.current = panelOpen;
      setPanelOpen(false);
    }
  }
  /** Scroll the reading page to a chapter or card, and send the camera straight there.
   *  `instant` jumps without the smooth glide (a page opened at an address); `restored` is
   *  Back/Forward, where the browser has already put the page back where the reader left it. */
  const scrollToContent = useCallback(
    (id: ContentId, instant = false, restored = false) => {
      const chapter = readingChapter(id);
      // The lock holds until the scroll starts (the first frames can be seconds late
      // while the town is built), then for as long as a smooth scroll may take.
      const lock = { chapter, until: Infinity };
      scrollLock.current = lock;
      setActive(chapter);
      setEnding(false);
      // A chosen chapter needs no settling: without this, coming back from the city would
      // first turn the camera toward the last chapter read, then back.
      setSettledShot(chapter);
      // Two frames: the story must be laid out again if explore mode was just left.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          // Put back inside the chapter asked for, the reader stays where they were: a
          // glide on to the chapter's top would only follow the browser's own cut there.
          if (restored && chapterAtLine(wideRef.current) === chapter) {
            if (scrollLock.current === lock) scrollLock.current = null;
            return;
          }
          lock.until = performance.now() + 2500;
          const target =
            document.getElementById(`read-${id}`) ??
            document.getElementById(`read-${chapterFor(id)}`);
          // 'instant', not 'auto': the page's CSS scroll-behavior is smooth.
          const behavior: ScrollBehavior =
            instant ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 'instant'
              : 'smooth';
          if (id === 'overview') window.scrollTo({ top: 0, behavior });
          else target?.scrollIntoView({ behavior, block: 'start' });
          target
            ?.querySelector<HTMLElement>('h2,h3')
            ?.focus({ preventScroll: true });
        }),
      );
    },
    [],
  );
  function navigate(
    nextMode: BrowseMode,
    asked: ContentId,
    options: { keepTour?: boolean; replace?: boolean } = {},
  ) {
    // A chapter the page has no section for yet reads from the top.
    const nextContent =
      nextMode === 'reading' && !onReadingPage(asked) ? 'overview' : asked;
    applyView({ mode: nextMode, content: nextContent }, options.keepTour);
    if (nextMode === 'reading') scrollToContent(nextContent);
    const hash = `#${nextMode === 'city' ? 'city' : 'read'}/${nextContent}`;
    // The tour's first step is always one entry, even from its first stop, so Back ends it there.
    if (window.location.hash !== hash || options.keepTour) {
      if (options.replace) window.history.replaceState(ENTRY, '', hash);
      else {
        // A bare address does not name the chapter being read: name it on the entry being
        // left, so Back returns there rather than to the top of the page.
        if (
          !window.location.hash &&
          viewRef.current.mode === 'reading' &&
          active !== 'overview'
        )
          window.history.replaceState(ENTRY, '', `#read/${active}`);
        window.history.pushState(ENTRY, '', hash);
      }
    }
    // A person's card opens its profile when a link lands on it, as a loaded address does.
    window.dispatchEvent(new Event(ADDRESS_EVENT));
  }
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  });
  // Stable handlers keep the chapter DOM from re-rendering on every hover or scroll.
  const goRead = useCallback(
    (id: ContentId) => navigateRef.current('reading', id),
    [],
  );
  const goCity = useCallback(
    (id: ContentId) => navigateRef.current('city', id),
    [],
  );
  const goExplore = useCallback(
    () => navigateRef.current('city', 'overview'),
    [],
  );
  const startReading = useCallback(
    () => navigateRef.current('reading', 'town-hall'),
    [],
  );
  const visitHome = useCallback((id: BuildingId) => {
    api.current?.select(id);
    api.current?.setFrameShift(wideRef.current ? 0.21 : 0);
  }, []);
  const accentPlace = useCallback(
    (id: HoverTarget) => api.current?.setAccent(id),
    [],
  );
  const select = (id: BuildingId) =>
    navigate(viewRef.current.mode, contentForBuilding(id));
  const openPark = () => navigate(viewRef.current.mode, 'corner-park');
  /** The tour: its first stop is one step in the history, the rest replace it, so Back
   *  leaves the tour for wherever it started. */
  function tourStop(index: number) {
    const touring = tour >= 0;
    setTour(index);
    navigate('city', tourStops[index], { keepTour: true, replace: touring });
  }
  function togglePlan() {
    if (plan) return setPlan(false);
    setInspect(false);
    // Plan view shows the whole town: it ends a tour, and takes the Directory's place.
    setTour(-1);
    if (directory) closeDirectory();
    setPlan(true);
    setDistrict(null);
    api.current?.setPlan(true);
  }
  function focusDistrict(id: DistrictId) {
    // Picking the district in focus again shows all four.
    const next = district === id ? null : id;
    setDistrict(next);
    api.current?.focusDistrict(next);
  }
  function inspectBuilding() {
    if (!b) return;
    setInspect(true);
    // (A phone's file pulled up to read in full lies over the building.)
    setSheetFull(false);
    setPlan(false);
    setDirectory(false);
    fileBeforeDirectory.current = false;
    api.current?.setPlan(false);
    api.current?.enter(b.id);
  }
  function exitInspection() {
    setInspect(false);
    if (b) api.current?.select(b.id);
  }

  // Address bar → view. An empty address opens the reading page at the top.
  // The scroll starts right here, not in a later effect that could fire on some
  // unrelated change: a page opened at an address jumps straight to it, a bare
  // address is left where it is, and Back/Forward keep the place the browser puts
  // the page back to when it is in their chapter, or else glide to the chapter. An
  // address typed into the bar is gone to as a link is, from within its chapter too.
  useEffect(() => {
    let disposed = false,
      synced = '';
    const sync = (first: boolean) => {
      if (disposed) return;
      synced = window.location.href;
      const hash = window.location.hash,
        typed = window.history.state !== ENTRY;
      if (typed) window.history.replaceState(ENTRY, '');
      const asked = hash
          ? parseLocation(hash)
          : { mode: 'reading' as const, content: 'overview' },
        // A reading address to a chapter the page has no section for yet reads from the top.
        next =
          asked.mode === 'reading' && !onReadingPage(asked.content)
            ? { mode: 'reading' as const, content: 'overview' }
            : asked;
      applyView(next);
      if (next.mode === 'reading' && (hash || !first))
        scrollToContent(next.content, first, !first && !typed);
    };
    const onHistory = () => sync(false);
    // Back/Forward to another fragment fires popstate and then hashchange: the second is the
    // same address again. (Only popstate comes for the tour's entries, which share a hash.)
    const onHashChange = () => {
      if (window.location.href !== synced) sync(false);
    };
    void Promise.resolve().then(() => sync(true));
    window.addEventListener('popstate', onHistory);
    window.addEventListener('hashchange', onHashChange);
    const media = window.matchMedia(WIDE),
      onMedia = () => setWide(media.matches);
    onMedia();
    media.addEventListener('change', onMedia);
    return () => {
      disposed = true;
      window.removeEventListener('popstate', onHistory);
      window.removeEventListener('hashchange', onHashChange);
      media.removeEventListener('change', onMedia);
    };
  }, [scrollToContent]);

  // The city loads once and stays mounted across both modes. Its code is already on the way
  // (see cityScene); the town is built a phase at a time, so the page stays responsive.
  useEffect(() => {
    if (!cityScene) return;
    let disposed = false;
    cityScene
      .then(({ createCity }) =>
        disposed || !mount.current
          ? null
          : createCity(
              mount.current,
              // A place picked on the model opens in the mode it was picked in; the neighbours'
              // islands, which have no chapter, open their City files from the reading page too (pickRoute).
              (id) => navigateRef.current(...pickRoute(viewRef.current.mode, id)),
              () => navigateRef.current(viewRef.current.mode, 'corner-park'),
              {
                onHover: (id) => setHovered(id),
                // A GPU context lost for good leaves an empty stage: say so, as for a failed load.
                onLost: (lost) => setError(lost),
                // An island that did not load says so in its file, and has nothing to inspect.
                onMissing: (id) => {
                  if (disposed) return;
                  setMissing((ids) => [...ids, id]);
                  if (buildingForContent(viewRef.current.content)?.id === id) setInspect(false);
                },
                // What the town's first frame will show: the sky, and City mode's islands or not.
                night: () => nightRef.current,
                neighbours: () => viewRef.current.mode === 'city',
              },
            ),
      )
      .then((city) => {
        if (!city) return;
        // Left while the town was going up: nothing will show it.
        if (disposed) return city.dispose();
        api.current = city;
        city.setDrift(true);
        setReady(true);
        // Still now, if the visitor prefers reduced motion; a Pause pressed while the town
        // was going up stands.
        if (!pauseChosen.current)
          setPaused(
            window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          );
      })
      .catch((error) => {
        console.error(error);
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      api.current?.dispose();
      api.current = null;
    };
  }, []);

  // City mode hands the canvas every gesture; reading mode leaves scrolling to the page. (A layout
  // effect, as the next one is: both are over before anything the same render lets the visitor press
  // can be pressed. Run a moment after it, as the town comes, they framed the open place over an
  // Inspect or a Plan view just asked for, which ended it in the town and not on the page.)
  useLayoutEffect(() => {
    api.current?.setCityMode(explore);
  }, [explore, ready]);
  // Explore mode: the address decides what the camera looks at. A pick turns the camera
  // (the shortest way) to its subject's front; the bare city is the whole island. A pick of
  // the place already open frames it again (it may have been panned away, or a second click
  // stopped the glide), and leaves Inspect.
  const titledPick = useRef('');
  useLayoutEffect(() => {
    const engine = api.current;
    if (mode !== 'city') return;
    if (engine) frameCity(engine, content);
    const picked = `${pick} ${content}`;
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
      // Focus goes to the file once per pick: the town becoming ready only frames the place,
      // and leaves the focus wherever the visitor has taken it meanwhile.
      if (titledPick.current === picked) return;
      titledPick.current = picked;
      // The tour keeps focus on its own buttons, so Next stays under the finger; the stop's
      // name is announced from the tour bar instead.
      if (document.activeElement?.closest('.tour-control')) return;
      document.getElementById('dossier-title')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, content, ready, pick]);
  // The model follows Plan view's key: whatever turns Plan view off (its button, the Directory,
  // a pick, the tour, Inspect, reading mode, Back) takes the tints away, and in the city the
  // camera goes back to the open place, as a pick would frame it.
  const planShown = useRef(false);
  useEffect(() => {
    const was = planShown.current,
      engine = api.current;
    planShown.current = plan;
    if (plan || !was || !engine) return;
    engine.setPlan(false);
    if (mode === 'city' && !inspect) frameCity(engine, content);
  }, [plan, mode, content, inspect]);
  // A Directory row rings its place while pointed at; nothing stays ringed once it closes.
  useEffect(() => {
    if (!directory) api.current?.setAccent(null);
  }, [directory]);
  // A screen that narrows with both open (a tablet turned upright) keeps the Directory and
  // puts the file away, as opening the Directory there would; closing it brings the file back.
  useEffect(() => {
    if (!directory || !panelOpen) return;
    const media = window.matchMedia(WIDE),
      narrowed = () => {
        if (media.matches) return;
        fileBeforeDirectory.current = true;
        setPanelOpen(false);
      };
    media.addEventListener('change', narrowed);
    return () => media.removeEventListener('change', narrowed);
  }, [directory, panelOpen]);
  // Explore mode: the subject moves out from under the file, wherever the file is: left of a
  // side panel, above a phone's sheet. A sheet pulled up to read in full, or the Directory
  // standing in for the file on a narrow screen, leaves the camera where the file put it.
  useEffect(() => {
    if (mode !== 'city') return;
    const place = () => {
      const at = fileFrame(mount.current);
      if ((at.sheet && sheetFull) || (directory && !wide)) return;
      api.current?.setFrameShift(at.shift, at.drop, 1, at.foot);
    };
    place();
    const file = document.querySelector<HTMLElement>('.dossier'),
      watch = new ResizeObserver(place);
    if (file) watch.observe(file);
    window.addEventListener('resize', place);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [mode, panelOpen, sheetFull, directory, wide, ready]);

  // Reading mode: the chapter under the reading line drives the camera.
  useEffect(() => {
    if (mode !== 'reading') return;
    let raf = 0,
      expiry = 0;
    const pick = () => {
      raf = 0;
      const current = chapterAtLine(wide);
      const lock = scrollLock.current;
      if (lock) {
        const now = performance.now();
        if (now < lock.until && current !== lock.chapter) {
          // Looked at again as the lock runs out: a glide stopped short of its chapter (by the
          // scrollbar, say) sends no more scroll events to do it.
          if (lock.until !== Infinity) {
            window.clearTimeout(expiry);
            expiry = window.setTimeout(onScroll, lock.until - now + 20);
          }
          return;
        }
        scrollLock.current = null;
      }
      setActive((previous) => (previous === current ? previous : current));
      // The read-through ends on the whole island once the footer comes into view. (Even at
      // the bottom of the page the footer stays below the reading line on most screens, so
      // its arrival is the cue: the reader is then on the last chapter's closing lines.)
      // More than a pixel of it: the last chapter is at least a screen tall, and opened at
      // its top (a fraction of a pixel off, as the cards above it leave it) the footer can
      // sit a fraction of a pixel inside the window with only that chapter on screen.
      const footer = document.querySelector<HTMLElement>('.site-footer');
      setEnding(
        !!footer && footer.getBoundingClientRect().top < window.innerHeight - 1,
      );
      // Keep a deeper address (a person) while their chapter is the active one.
      // The address is checked now, not in the state update below: React may run
      // that later, after a click has already put a new address in the bar.
      const shown = window.location.hash
        ? parseLocation(window.location.hash)
        : null;
      if (
        shown?.mode === 'reading' &&
        readingChapter(shown.content) !== current
      )
        window.history.replaceState(ENTRY, '', `#read/${current}`);
      setView((previous) => {
        if (previous.mode !== 'reading') return previous;
        const next = readingContent(previous.content, current);
        return next === previous.content ? previous : { ...previous, content: next };
      });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(pick);
    };
    // The reader taking over (a wheel, a drag, a scroll key) stops a glide where it is: the
    // lock ends with it, so the page follows what is under the reading line from there.
    const takeOver = (event: Event) => {
      const lock = scrollLock.current;
      if (!lock || lock.until === Infinity) return;
      if (event instanceof KeyboardEvent && !SCROLL_KEYS.has(event.key)) return;
      scrollLock.current = null;
      onScroll();
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('wheel', takeOver, { passive: true });
    window.addEventListener('touchmove', takeOver, { passive: true });
    window.addEventListener('keydown', takeOver);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('wheel', takeOver);
      window.removeEventListener('touchmove', takeOver);
      window.removeEventListener('keydown', takeOver);
      window.clearTimeout(expiry);
      if (raf) cancelAnimationFrame(raf);
    };
    // (`laid`: a chapter that comes in under the reading line is the one being read.)
  }, [mode, wide, laid]);
  // The masthead follows the active chapter at once; the camera waits until the reading
  // position has rested on a chapter, so a flick through the page turns it once.
  const shot = ending ? READ_END : active;
  useEffect(() => {
    if (shot === settledShot) return;
    const timer = window.setTimeout(
      () => setSettledShot(shot),
      CAMERA_SETTLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [shot, settledShot]);
  // The shot the reading camera last framed (and on what screen). The address follows the
  // reading line at once but the camera only once it settles, so for a moment the address is
  // already in the next chapter: the camera then keeps its shot rather than fit the chapter
  // being left again. The footer's whole island does not depend on the address at all.
  const framedShot = useRef<string | null>(null);
  useEffect(() => {
    const engine = api.current;
    if (mode !== 'reading' || !engine) {
      framedShot.current = null;
      return;
    }
    const framed = `${settledShot} ${wide}`,
      focusContent = readingContent(content, settledShot);
    if (
      framedShot.current === framed &&
      (settledShot === READ_END || focusContent !== content)
    )
      return;
    framedShot.current = framed;
    if (settledShot === READ_END) {
      // Beside the last chapter's panel, in the part of the stage the footer leaves in view.
      engine.setFrameShift(wide ? 0.21 : 0, endFrame());
      engine.overview(true);
      return;
    }
    const chapter = settledShot;
    engine.setYaw(bearings[chapter] ?? Math.PI / 4);
    if (chapter === 'overview') {
      engine.reset();
      engine.setYaw(bearings.overview);
      engine.setFrameShift(wide ? -0.06 : 0);
      return;
    }
    engine.setFrameShift(wide ? 0.21 : 0, 0, wide ? readingEdge(mount.current) : 1);
    const destination = sceneTarget(focusContent);
    if (destination.district)
      engine.focusBuildings(selectionForContent(focusContent));
    else if (destination.park) engine.focusPark();
    else if (destination.building) engine.select(destination.building);
    else engine.reset();
  }, [settledShot, mode, ready, wide, content]);
  // A window resized while a chapter is framed beside its panel (not the opening view, nor the
  // footer's whole island) tells the scene where the panel now starts: across 1180 px it jumps
  // from 52% of the width to 46%.
  useEffect(() => {
    const engine = api.current;
    if (mode !== 'reading' || !wide || !engine || settledShot === READ_END || settledShot === 'overview') return;
    let edge = readingEdge(mount.current);
    const refit = () => {
      const next = readingEdge(mount.current);
      if (Math.abs(next - edge) < 0.002) return;
      edge = next;
      engine.setFrameShift(0.21, 0, edge);
    };
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [settledShot, mode, ready, wide]);
  // The whole island is fitted to the part of the stage the footer leaves in view, so a window
  // made shorter (or a footer that grows) while it shows fits it again; the shot stays.
  useEffect(() => {
    const engine = api.current;
    if (mode !== 'reading' || settledShot !== READ_END || !engine) return;
    let drop = endFrame();
    const refit = () => {
      const next = endFrame();
      if (Math.abs(next - drop) < 0.002) return;
      drop = next;
      engine.setFrameShift(wide ? 0.21 : 0, drop);
    };
    const footer = document.querySelector<HTMLElement>('.site-footer'),
      watch = new ResizeObserver(refit);
    if (footer) watch.observe(footer);
    window.addEventListener('resize', refit);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', refit);
    };
  }, [settledShot, mode, ready, wide]);

  // The People chapter names the three homes on the model while its camera is on them.
  useEffect(() => {
    api.current?.setHomeTags(mode === 'reading' && settledShot === 'people');
  }, [mode, settledShot, ready]);

  // The sky, the weather, the clock and the theme. Manual Day lights the town with a fixed
  // daytime sun, never the real one setting. The windows keep Glasgow's real clock in every
  // mode, so Manual night at 14:00 shows the evening and at 03:00 the deep night.
  useEffect(() => {
    api.current?.setSky({ ...sceneSky(sky, skyMode), hours: sky.hours });
    document.documentElement.dataset.theme = night > 0.55 ? 'night' : 'day';
  }, [sky, skyMode, night, ready]);
  useEffect(() => {
    api.current?.setRain(rain);
  }, [rain, ready]);
  useEffect(() => {
    api.current?.setPaused(paused);
  }, [paused, ready]);
  // The motion preference switched while the page is open: the town is paused or let go with it,
  // as at load, unless the visitor has pressed Pause or Play themselves.
  useEffect(() => {
    if (!ready) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)'),
      follow = (event: MediaQueryListEvent) => {
        if (!pauseChosen.current) setPaused(event.matches);
      };
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [ready]);
  // The tab names the chapter being read (in the city, the open place's chapter).
  const titleChapter = explore
    ? content === 'overview'
      ? 'overview'
      : chapterFor(content)
    : active;
  useEffect(() => {
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    const site = zh ? '刘家门' : 'LIU’S GATE',
      chapter = chapterMeta.find((c) => c.id === titleChapter);
    // The About chapter's title already names the group, so it uses its short label.
    document.title = chapter
      ? `${(chapter.id === 'town-hall' ? chapter.label : chapter.title)[locale]} · ${site}`
      : `${site} · ${zh ? '格拉斯哥大学' : 'University of Glasgow'}`;
  }, [zh, locale, titleChapter]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || mode !== 'city') return;
      if (inspect && b) {
        setInspect(false);
        api.current?.select(b.id);
      } else if (directory) closeDirectory();
      // Plan view and the tour lie over the town: Escape ends them before it touches the file.
      else if (plan) {
        setPlan(false);
        document
          .querySelector<HTMLButtonElement>('[data-plan-toggle]')
          ?.focus();
      } else if (tour >= 0) setTour(-1);
      else if (sheetFull) setSheetFull(false);
      else if (panelOpen) {
        setPanelOpen(false);
        document
          .querySelector<HTMLButtonElement>('[data-open-dossier]')
          ?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mode, inspect, b, panelOpen, sheetFull, directory, plan, tour]);

  const ctl: StageController = {
    locale,
    mode,
    content,
    pick,
    building: b,
    ready,
    error,
    hovered,
    sky,
    skyMode,
    rain,
    inspect,
    missing: !!b && missing.includes(b.id),
    tour,
    plan,
    district,
    paused,
    panelOpen,
    sheetFull,
    directory,
    zoom: (f) => api.current?.zoom(f),
    rotate: () => api.current?.rotate(),
    // Camera only: in the city the open file stays open. In Plan view the whole island shows
    // all four districts alike again, so the key never holds one the camera has left.
    reset: () => {
      if (!explore) return api.current?.reset();
      if (!plan) return api.current?.overview();
      setDistrict(null);
      api.current?.focusDistrict(null);
    },
    cycleSky: () =>
      setSkyMode((m) => (m === 'auto' ? 'day' : m === 'day' ? 'night' : 'auto')),
    toggleRain: () => setRain((v) => !v),
    togglePlan,
    togglePause: () => {
      pauseChosen.current = true;
      setPaused((v) => !v);
    },
    inspectBuilding,
    exitInspection,
    tourStop,
    closeTour: () => setTour(-1),
    togglePanel,
    toggleSheet: () => setSheetFull((v) => !v),
    toggleDirectory,
    select,
    openPark,
    navigate: (m, c) => navigate(m, c),
    focusDistrict,
    accent: accentPlace,
  };

  return (
    <div className={`site ${explore ? 'mode-explore' : 'mode-reading'}`}>
      <a
        className="skip-link"
        href="#read/town-hall"
        onClick={(e) => {
          e.preventDefault();
          navigate('reading', 'town-hall');
        }}
      >
        {zh ? '跳过地图，直接阅读' : 'Skip the map and read'}
      </a>
      <Masthead
        locale={locale}
        mode={mode}
        active={explore ? chapterFor(content) : active}
        onNavigate={goRead}
        onToggleMode={() =>
          navigate(
            explore ? 'reading' : 'city',
            explore ? chapterFor(content) : content,
          )
        }
        onToggleLocale={() => setLocale(zh ? 'en' : 'zh')}
      />
      {error && explore && (
        <p className="scene-fallback" role="alert">
          {zh
            ? '城市暂时无法加载，全部资料仍可在阅读模式中访问。'
            : 'The city could not load. Everything is still available in reading mode.'}
        </p>
      )}
      <div className="scroll-story">
        <div className="stage-dock">
          <CityStage mount={mount} ctl={ctl} />
        </div>
        {/* (As tall as it will be, near enough, until the chapters are in: the scrollbar is there from the first.) */}
        <div className="story" style={laid < chapterMeta.length ? { minHeight: '800vh' } : undefined}>
          <Hero
            locale={locale}
            sky={sky}
            skyMode={skyMode}
            onExplore={goExplore}
            onRead={startReading}
            onOpen={goRead}
          />
          <Chapters
            laid={laid}
            locale={locale}
            onOpen={goRead}
            onVisit={visitHome}
            onHoverBuilding={accentPlace}
            onExplore={goCity}
          />
        </div>
      </div>
      {laid >= chapterMeta.length && <SiteFooter locale={locale} onNavigate={(m, c) => navigate(m, c)} />}
    </div>
  );
}
