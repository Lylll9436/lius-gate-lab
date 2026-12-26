import { useEffect, useRef, type RefObject } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  ChevronUp,
  CloudRain,
  Layers,
  List,
  Maximize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Route,
  Sun,
  SunMoon,
  X,
} from 'lucide-react';
import { buildings, type Building, type BuildingId, type Locale } from './city-data';
import { districts, type DistrictId } from './city-districts';
import {
  homeTags,
  people,
  placeFor,
  sceneTarget,
  titleFor,
  tourStops,
  type BrowseMode,
  type ContentId,
} from './lab-navigation';
import type { HoverTarget } from './city-scene';
import type { SkyState } from './glasgow-sun';
import { LabContent, PlaceGlyph, glyphFor } from './lab-content';
import { onReadingPage } from './site-chrome';
import { skyCaption, type SkyMode } from './use-sky';

export type StageController = {
  locale: Locale;
  mode: BrowseMode;
  content: ContentId;
  /** Counts the city's picks: each one opens its place's file anew. */
  pick: number;
  building?: Building;
  ready: boolean;
  error: boolean;
  hovered: HoverTarget;
  sky: SkyState;
  skyMode: SkyMode;
  rain: boolean;
  inspect: boolean;
  /** The open file's island did not load: the town stands without it. */
  missing: boolean;
  tour: number;
  plan: boolean;
  /** Plan view: the district in focus, or null for all four alike. */
  district: DistrictId | null;
  paused: boolean;
  panelOpen: boolean;
  /** Phones: the file shows in full, not just its title and actions. */
  sheetFull: boolean;
  directory: boolean;
  zoom: (factor: number) => void;
  rotate: () => void;
  reset: () => void;
  cycleSky: () => void;
  toggleRain: () => void;
  togglePlan: () => void;
  togglePause: () => void;
  inspectBuilding: () => void;
  exitInspection: () => void;
  tourStop: (index: number) => void;
  closeTour: () => void;
  togglePanel: () => void;
  toggleSheet: () => void;
  toggleDirectory: () => void;
  select: (id: BuildingId) => void;
  openPark: () => void;
  navigate: (mode: BrowseMode, content: ContentId) => void;
  focusDistrict: (id: DistrictId) => void;
  /** Ring a place on the model while its Directory row is pointed at or focused. */
  accent: (id: HoverTarget) => void;
};

/** The map's name for a screen reader, to which its canvas is one image (city-scene). */
const MAP_LABEL = {
  en: 'LIU’S GATE: a small city standing for Liu’s Gate. Every chapter is readable on the page.',
  zh: '刘家门：一座代表师门的小城。每一章都可以在页面上阅读。',
};

export function CityStage({
  mount,
  ctl,
}: {
  mount: RefObject<HTMLDivElement | null>;
  ctl: StageController;
}) {
  const { locale } = ctl,
    zh = locale === 'zh',
    tr = (en: string, cn: string) => (zh ? cn : en),
    explore = ctl.mode === 'city',
    b = ctl.building;
  const hoveredBuilding = buildings.find((item) => item.id === ctl.hovered);
  // The canvas comes with the town, named in English: it takes the page's language.
  useEffect(() => {
    mount.current?.querySelector('canvas')?.setAttribute('aria-label', MAP_LABEL[locale]);
  }, [mount, ctl.ready, locale]);
  // The tour moves focus to Next as it starts, and back to its own button once it ends.
  const touring = explore && ctl.tour >= 0,
    wasTouring = useRef(touring),
    tourButton = useRef<HTMLButtonElement>(null),
    nextButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (touring && !wasTouring.current) nextButton.current?.focus();
    else if (!touring && wasTouring.current) {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost) tourButton.current?.focus();
    }
    wasTouring.current = touring;
  }, [touring]);
  // Closing the Directory from inside it (Escape, its X) gives the focus back to its button.
  const directoryOpen = explore && ctl.directory,
    wasDirectory = useRef(directoryOpen),
    directoryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!directoryOpen && wasDirectory.current) {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost) directoryButton.current?.focus();
    }
    wasDirectory.current = directoryOpen;
  }, [directoryOpen]);
  // Inspect takes the focus to its way back (its own button is disabled under it), and leaving
  // it from that way back (the button, Escape) gives the focus back to Inspect (Load again by then,
  // where the island did not come after all).
  const inspecting = explore && ctl.inspect,
    wasInspecting = useRef(inspecting),
    backButton = useRef<HTMLButtonElement>(null),
    inspectButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (inspecting && !wasInspecting.current) backButton.current?.focus();
    else if (!inspecting && wasInspecting.current) {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost) inspectButton.current?.focus();
    }
    wasInspecting.current = inspecting;
  }, [inspecting]);
  const lastStop = tourStops.length - 1,
    onPark = !b && !!sceneTarget(ctl.content).park,
    place = placeFor(ctl.content),
    placeBuilding = buildings.find((item) => item.id === place);
  const caption = hoveredBuilding
    ? `${hoveredBuilding.name[locale]} · ${hoveredBuilding.category[locale]}`
    : ctl.hovered === 'corner-park'
      ? tr('Corner park · Life at the Gate', '街角公园 · 师门生活')
      : null;
  return (
    <div
      className={[
        'city-stage',
        explore ? 'is-explore' : 'is-reading',
        ctl.inspect && 'is-inspecting',
        // Which floating panels are up, so the phone layouts can keep them apart.
        explore && (ctl.panelOpen || ctl.directory) && 'has-side',
        // The file itself, so the wide layout can keep the tour bar clear of it.
        explore && ctl.panelOpen && 'has-file',
        explore && ctl.tour >= 0 && 'is-touring',
        explore && ctl.plan && 'has-plan',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={tr('Interactive city of Liu’s Gate', '刘家门的交互小城')}
    >
      <div ref={mount} className="world" />
      {/* While the town is built. If it cannot be, the pulse stops; in City mode the page's own
          alert says so, since there is nothing below to read there. */}
      {!ctl.ready && !(ctl.error && explore) && (
        <output className="stage-loading">
          {!ctl.error && <span className="loading-dot" aria-hidden="true" />}
          {ctl.error
            ? tr(
                'The city could not load. Everything is still readable below.',
                '城市暂时无法加载，内容仍可在下方阅读。',
              )
            : tr('Building the city…', '正在建造小城…')}
        </output>
      )}
      <div className="map-labels">
        {buildings.map((item) => {
          // The airport and the neighbours' islands stand in no district: their labels end at their
          // category. Each name carries its place's glyph, as in the Directory (the sky island's is a
          // cloud, the tropic island's a palm, the cuy island's a paw print).
          const district = districts.find((d) => d.buildings.includes(item.id));
          return (
            <div
              key={item.id}
              data-building-label={item.id}
              className="building-hover-label"
              style={{ visibility: 'hidden' }}
              aria-hidden="true"
            >
              <strong>
                <PlaceGlyph kind={glyphFor(item.id)} size={14} />
                {item.name[locale]}
              </strong>
              <span>
                {item.category[locale]}
                {district ? ` · ${district.name[locale]}` : null}
              </span>
            </div>
          );
        })}
        <div
          data-building-label="corner-park"
          className="building-hover-label"
          style={{ visibility: 'hidden' }}
          aria-hidden="true"
        >
          <strong>
            <PlaceGlyph kind="park" size={14} />
            {tr('Corner park', '街角公园')}
          </strong>
          <span>{tr('Life at the Gate · Harbour', '师门生活 · 港口')}</span>
        </div>
        {/* The People chapter's name tags over the roofs of the homes and the residence, placed
            by the city: one a building, naming whoever lives there. In English first names; in
            Chinese full names, two or three characters each. */}
        {homeTags(locale).map(({ building, label }) => (
          <span
            key={building}
            data-home-tag={building}
            className="home-tag"
            aria-hidden="true"
          >
            {label}
          </span>
        ))}
      </div>

      {/* Top-left: where you are, what you point at, what the sky is doing. */}
      <div className="stage-caption">
        {/* The sky chip keeps Glasgow time, so it stays out of the live region: read aloud, its
            clock would interrupt every minute. The sky button names the mode instead. */}
        <span className="sky-chip">
          <i aria-hidden="true" />
          {skyCaption(ctl.sky, ctl.skyMode, locale)}
        </span>
        {/* The place under the pointer is announced here; in City mode its own floating label names it
            beside it, so this chip is for screen readers only there (globals.css, data-pointed). */}
        <div className="caption-live" aria-live="polite">
          {caption && (
            <span className="hover-chip" data-pointed>
              {caption}
            </span>
          )}
          {ctl.inspect && b && (
            <span className="hover-chip">
              {b.name[locale]} · {tr('Architecture study', '建筑模型')}
            </span>
          )}
        </div>
      </div>

      {/* The sky and camera bars; on phones in City mode they share one row. */}
      <div className="hud-row">
        {/* Bottom-left: weather and time. */}
        <div className="hud hud-sky" aria-label={tr('Sky', '天空')}>
          <button
            onClick={ctl.cycleSky}
            aria-label={
              ctl.skyMode === 'auto'
                ? tr('Day and night: auto, Glasgow time', '昼夜：自动，格拉斯哥时间')
                : ctl.skyMode === 'day'
                  ? tr('Day and night: day', '昼夜：白天')
                  : tr('Day and night: night', '昼夜：夜晚')
            }
            title={tr('Follows Glasgow time unless you override it', '默认跟随格拉斯哥时间')}
          >
            {ctl.skyMode === 'auto' ? (
              <SunMoon size={15} />
            ) : ctl.skyMode === 'day' ? (
              <Sun size={15} />
            ) : (
              <Moon size={15} />
            )}
          </button>
          <button
            onClick={ctl.toggleRain}
            aria-pressed={ctl.rain}
            aria-label={tr('Glasgow rain', '格拉斯哥的雨')}
            title={tr('It is Glasgow. Let it rain.', '这里是格拉斯哥，下点雨吧。')}
          >
            <CloudRain size={15} />
          </button>
          <button
            onClick={ctl.togglePause}
            aria-pressed={ctl.paused}
            aria-label={ctl.paused ? tr('Resume', '继续') : tr('Pause', '暂停')}
          >
            {ctl.paused ? <Play size={14} /> : <Pause size={14} />}
          </button>
          {/* Plan view tints the model, so it waits for the town, as the tour does. */}
          {explore && (
            <button
              onClick={ctl.togglePlan}
              disabled={!ctl.ready}
              aria-pressed={ctl.plan}
              data-plan-toggle
              aria-label={tr('Plan view', '规划视图')}
              title={tr('The town’s four districts', '小城的四个分区')}
            >
              <Layers size={15} />
            </button>
          )}
        </div>
        {/* Bottom-right: camera. City mode on a phone drops the zoom buttons: pinch zooms. */}
        <div className="hud hud-camera" aria-label={tr('Camera', '镜头')}>
          <button className="hud-zoom" onClick={() => ctl.zoom(1.25)} aria-label={tr('Zoom in', '放大')}>
            <Plus size={16} />
          </button>
          <button
            className="hud-zoom"
            onClick={() => ctl.zoom(1 / 1.25)}
            aria-label={tr('Zoom out', '缩小')}
          >
            <Minus size={16} />
          </button>
          <button onClick={ctl.rotate} aria-label={tr('Rotate', '旋转')}>
            <RotateCcw size={15} />
          </button>
          <button onClick={ctl.reset} aria-label={tr('Reset view', '恢复全景')}>
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      {explore && (
        <>
          {/* Explore-only: the tour, the directory and the dossier. */}
          <div className="hud hud-explore">
            <button
              ref={tourButton}
              onClick={() => ctl.tourStop(0)}
              disabled={!ctl.ready}
              aria-pressed={ctl.tour >= 0}
            >
              <Route size={15} />
              {tr('City tour', '城市导览')}
            </button>
            <button
              ref={directoryButton}
              onClick={ctl.toggleDirectory}
              aria-expanded={ctl.directory}
            >
              <List size={15} />
              {tr('Directory', '目录')}
            </button>
            <button onClick={ctl.togglePanel} aria-expanded={ctl.panelOpen} data-open-dossier>
              <BookOpen size={15} />
              {ctl.panelOpen ? tr('Hide file', '收起资料') : tr('Open file', '展开资料')}
            </button>
          </div>

          {/* Plan view's key: each district's colour, name and what is in it. Picking one
              frames it; picking it again shows all four. */}
          {ctl.plan && (
            <section className="plan-legend" aria-label={tr('Districts', '分区')}>
              <div className="plan-legend-list">
                {districts.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => ctl.focusDistrict(d.id)}
                    aria-pressed={ctl.district === d.id}
                    aria-describedby={`district-${d.id}`}
                  >
                    <i style={{ background: d.color }} aria-hidden="true" />
                    <strong>{d.name[locale]}</strong>
                    {/* Read as the button's description, after its name. */}
                    <small id={`district-${d.id}`} aria-hidden="true">
                      {d.description[locale]}
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {touring && (
            <div className="tour-control">
              <span className="eyebrow">
                {tr('Tour', '导览')} {ctl.tour + 1}/{tourStops.length}
              </span>
              <strong id="tour-stop" aria-live="polite">
                {b ? b.name[locale] : onPark ? tr('Corner park', '街角公园') : titleFor(ctl.content, locale)}
              </strong>
              <div>
                <button
                  onClick={() => {
                    const previous = Math.max(0, ctl.tour - 1);
                    // The first stop has no Previous: keep the focus on the tour.
                    if (previous === 0) nextButton.current?.focus();
                    ctl.tourStop(previous);
                  }}
                  disabled={ctl.tour === 0}
                  aria-label={tr('Previous stop', '上一站')}
                >
                  <ArrowLeft size={15} />
                </button>
                <button
                  ref={nextButton}
                  aria-describedby="tour-stop"
                  onClick={() =>
                    ctl.tour === lastStop ? ctl.closeTour() : ctl.tourStop(ctl.tour + 1)
                  }
                >
                  {ctl.tour === lastStop ? tr('Finish', '结束') : tr('Next', '下一站')}
                  <ArrowRight size={14} />
                </button>
                <button onClick={ctl.closeTour} aria-label={tr('Close tour', '关闭导览')}>
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {ctl.inspect && (
            <div className="inspection-toolbar">
              <button ref={backButton} onClick={ctl.exitInspection}>
                <ArrowLeft size={14} />
                {tr('Back to the city', '返回城市')}
              </button>
            </div>
          )}

          {ctl.directory && (
            <section className="directory" aria-label={tr('All places', '所有地点')}>
              <div className="directory-head">
                <span className="eyebrow">{tr('All places', '所有地点')}</span>
                <button onClick={ctl.toggleDirectory} aria-label={tr('Close', '关闭')}>
                  <X size={14} />
                </button>
              </div>
              {/* Each place with what it holds; pointing at a row rings the place on the model. */}
              {buildings.map((item) => (
                <button
                  key={item.id}
                  className="directory-row"
                  onClick={() => ctl.select(item.id)}
                  aria-current={b?.id === item.id ? 'location' : undefined}
                  onPointerEnter={() => ctl.accent(item.id)}
                  onPointerLeave={() => ctl.accent(null)}
                  onFocus={() => ctl.accent(item.id)}
                  onBlur={() => ctl.accent(null)}
                >
                  <PlaceGlyph kind={glyphFor(item.id)} size={16} />
                  <span className="directory-text">
                    <strong>{item.name[locale]}</strong>{' '}
                    <span>{item.category[locale]}</span>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
              <button
                className="directory-row"
                onClick={ctl.openPark}
                aria-current={onPark ? 'location' : undefined}
                onPointerEnter={() => ctl.accent('corner-park')}
                onPointerLeave={() => ctl.accent(null)}
                onFocus={() => ctl.accent('corner-park')}
                onBlur={() => ctl.accent(null)}
              >
                <PlaceGlyph kind="park" size={16} />
                <span className="directory-text">
                  <strong>{tr('Corner park', '街角公园')}</strong>{' '}
                  <span>{tr('Life at the Gate', '师门生活')}</span>
                </span>
                <ArrowUpRight size={14} />
              </button>
            </section>
          )}

          <aside
            className={`dossier ${ctl.sheetFull ? 'is-full' : 'is-peek'}`}
            hidden={!ctl.panelOpen}
            aria-label={tr('Selected place', '当前地点')}
          >
            <div className="dossier-head">
              {/* The place the camera frames: an event's file is the corner park's. */}
              <span className="eyebrow">
                <PlaceGlyph kind={glyphFor(place ?? ctl.content)} size={14} />
                {placeBuilding
                  ? placeBuilding.category[locale]
                  : place === 'people'
                    ? tr('The terrace', '联排住宅')
                    : place === 'corner-park'
                      ? tr('Harbour', '港口')
                      : tr('Overview', '总览')}
              </span>
              <h2 id="dossier-title" tabIndex={-1}>
                {titleFor(ctl.content, locale)}
              </h2>
              {/* Phones: the whole head is the sheet's handle. */}
              <button
                className="sheet-handle"
                onClick={ctl.toggleSheet}
                aria-expanded={ctl.sheetFull}
                aria-controls="dossier-body"
                aria-label={
                  ctl.sheetFull
                    ? tr('Show less of the file', '收起资料正文')
                    : tr('Show the whole file', '展开完整资料')
                }
              >
                <ChevronUp size={18} aria-hidden="true" />
              </button>
            </div>
            {/* A pick opens its place's file at the top, its folds closed: kept from the file before,
                the body would stay scrolled and unfolded as that one was left. Hidden and shown again,
                or read in the other language, a file stays where the reader left it. */}
            <div className="dossier-body" id="dossier-body" key={ctl.pick}>
              <LabContent
                id={ctl.content}
                locale={locale}
                onOpen={(id) => ctl.navigate('city', id)}
                onHover={ctl.accent}
              />
            </div>
            <div className="dossier-foot">
              {/* A neighbour's island that did not load: there is nothing to inspect, and the same
                  button loads the page again. */}
              {ctl.missing && (
                <output>
                  {tr(
                    'Its model did not load. The rest of the city is here.',
                    '这座岛的模型没有加载成功，城市其余部分不受影响。',
                  )}
                </output>
              )}
              {/* The sky island has no Inspect: its copy would stand on the floor by its rock's tip. */}
              {b && (ctl.missing || b.model !== 'sky') && (
                <button
                  ref={inspectButton}
                  onClick={ctl.missing ? () => window.location.reload() : ctl.inspectBuilding}
                  disabled={!ctl.ready || ctl.inspect}
                >
                  {ctl.missing ? <RefreshCw size={15} /> : <Box size={15} />}
                  {ctl.missing ? tr('Load again', '重新加载') : tr('Inspect building', '查看建筑')}
                </button>
              )}
              {people.some((p) => p.id === ctl.content) && null}
              {onReadingPage(ctl.content) && (
                <button onClick={() => ctl.navigate('reading', ctl.content)}>
                  <BookOpen size={15} />
                  {tr('Read on the page', '在页面中阅读')}
                </button>
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
