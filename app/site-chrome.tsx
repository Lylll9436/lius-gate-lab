import { ArrowUpRight, Map, BookOpen, Mail } from 'lucide-react';
import type { Locale } from './city-data';
import { readingChapter, type BrowseMode, type ContentId } from './lab-navigation';
import { GateMark } from './lab-content';
import { joinUsMailto, supervisorEmail } from './lab-records';

export type ChapterMeta = {
  id: ContentId;
  label: { en: string; zh: string };
  title: { en: string; zh: string };
  place: { en: string; zh: string };
};

export const chapterMeta: ChapterMeta[] = [
  {
    id: 'town-hall',
    label: { en: 'About', zh: '关于' },
    title: { en: 'About Liu’s Gate', zh: '关于刘家门' },
    place: { en: 'Town Hall · Civic quarter', zh: '市政厅 · 公共文化区' },
  },
  {
    id: 'people',
    label: { en: 'People', zh: '成员' },
    title: { en: 'People', zh: '成员' },
    place: { en: 'Terrace row · Homes', zh: '联排住宅 · 住宅区' },
  },
  // Where the people who have left went: the airport's departures board, right after People.
  {
    id: 'airport',
    label: { en: 'Alumni', zh: '去向' },
    title: { en: 'Departures', zh: '出发与去向' },
    place: { en: 'Airport · Off the north shore', zh: '机场 · 北岸离岛' },
  },
  {
    id: 'research-studio',
    label: { en: 'Research', zh: '研究' },
    title: { en: 'Research', zh: '研究' },
    place: { en: 'Research Studio · Research campus', zh: '研究工作室 · 研究园区' },
  },
  {
    id: 'city-archive',
    label: { en: 'Publications', zh: '成果' },
    title: { en: 'Publications and resources', zh: '成果与资源' },
    place: { en: 'City Archive · Harbour', zh: '城市档案馆 · 港口' },
  },
  {
    id: 'corner-park',
    label: { en: 'Life', zh: '生活' },
    title: { en: 'Life at the Gate', zh: '师门生活' },
    place: { en: 'Corner park · Harbour', zh: '街角公园 · 港口' },
  },
  {
    id: 'lius-gate',
    label: { en: 'This site', zh: '本站' },
    title: { en: 'About this site', zh: '关于本站' },
    place: { en: 'LIU’S GATE · Plaza', zh: '刘家门 · 中央广场' },
  },
];

/**
 * Whether the reading page has a section for an address's chapter. A place can be filed under a
 * chapter (lab-navigation's readingChapters) before that chapter is written, as the airport was
 * until its Departures chapter: a reading address there opens the page at its top rather than
 * leave the camera on the place behind the hero, and its City file offers no "Read on the page".
 */
export const onReadingPage = (id: ContentId) => {
  const chapter = readingChapter(id);
  return chapter === 'overview' || chapterMeta.some((c) => c.id === chapter);
};

export function Masthead({
  locale,
  mode,
  active,
  onNavigate,
  onToggleMode,
  onToggleLocale,
}: {
  locale: Locale;
  mode: BrowseMode;
  active: ContentId;
  onNavigate: (id: ContentId) => void;
  onToggleMode: () => void;
  onToggleLocale: () => void;
}) {
  const zh = locale === 'zh';
  const explore = mode === 'city';
  // The mode button names the view it goes to (so it has no pressed state of its own to read out).
  const otherView = explore ? (zh ? '阅读视图' : 'Reading view') : zh ? '小城视图' : 'City view';
  return (
    <header className="masthead">
      <a
        className="wordmark"
        href="#read/overview"
        onClick={(e) => {
          e.preventDefault();
          onNavigate('overview');
        }}
      >
        {/* The glass behind the wordmark: shown on narrow screens only (globals.css). */}
        <span className="wordmark-glass" aria-hidden="true" />
        <GateMark size={26} />
        <span className="wordmark-name">
          {zh ? '刘家门' : 'LIU’S GATE'}
          {/* What GATE stands for (the About this site chapter says so), under the name and left
              out of the link's name, which stays the site's. One line on wide screens, two where
              room is short, none on phones (globals.css), broken after its second word. */}
          <span className="wordmark-motto" aria-hidden="true">
            <span>GeoAI · Analytics</span>
            <span className="wordmark-motto-dot"> · </span>
            <span>Topology · Environments</span>
          </span>
        </span>
      </a>
      <nav className="masthead-nav" aria-label={zh ? '章节' : 'Chapters'}>
        {chapterMeta.map((chapter) => (
          <a
            key={chapter.id}
            href={`#read/${chapter.id}`}
            aria-current={active === chapter.id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(chapter.id);
            }}
          >
            {chapter.label[locale]}
          </a>
        ))}
      </nav>
      <div className="masthead-tools">
        <button
          className={`mode-switch ${explore ? 'is-explore' : ''}`}
          onClick={onToggleMode}
          aria-label={otherView}
        >
          {explore ? <BookOpen size={15} /> : <Map size={15} />}
          {/* Hidden on a phone (globals.css), where the button's label still names it. */}
          <span>{otherView}</span>
        </button>
        <button className="lang-switch" onClick={onToggleLocale}>
          {zh ? 'EN' : '中文'}
        </button>
      </div>
    </header>
  );
}

export function SiteFooter({
  locale,
  onNavigate,
}: {
  locale: Locale;
  onNavigate: (mode: BrowseMode, id: ContentId) => void;
}) {
  const zh = locale === 'zh',
    joinEmail = supervisorEmail(),
    joinHref = joinUsMailto(zh);
  return (
    <footer className="site-footer">
      <div className="footer-brand">
        <GateMark size={22} />
        <div>
          <strong>{zh ? '刘家门' : 'LIU’S GATE'}</strong>
          <span>
            {zh ? '格拉斯哥大学 · 刘鹏远师门' : 'University of Glasgow · Pengyuan Liu and students'}
          </span>
        </div>
      </div>
      <p className="footer-note">
        {zh
          ? '这座小城按格拉斯哥时间作息：天黑了路灯会亮，下雨了海鸥照常飞。'
          : 'The city keeps Glasgow time: the lamps come on at dusk, and the gulls fly whatever the weather.'}
      </p>
      <nav className="footer-links">
        {joinEmail && joinHref && (
          <a
            className="footer-join"
            href={joinHref}
            aria-label={(zh ? '加入我们：发邮件给刘鹏远老师 ' : 'Join us: email Pengyuan Liu at ') + joinEmail}
            title={joinEmail}
          >
            {zh ? '加入我们！' : 'Join us!'}
            <Mail size={13} />
          </a>
        )}
        <button className="link-action" onClick={() => onNavigate('city', 'overview')}>
          {zh ? '小城视图' : 'City view'}
          <ArrowUpRight size={13} />
        </button>
        <a href="https://www.gla.ac.uk/" target="_blank" rel="noopener noreferrer">
          {zh ? '格拉斯哥大学' : 'University of Glasgow'}
          <ArrowUpRight size={13} />
        </a>
        <a
          href="https://github.com/Lylll9436/lius-gate-lab"
          target="_blank"
          rel="noopener noreferrer"
        >
          {zh ? '源代码' : 'Source'}
          <ArrowUpRight size={13} />
        </a>
      </nav>
    </footer>
  );
}
