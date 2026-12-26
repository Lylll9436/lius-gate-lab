import { memberRecords, neighbourFor, pageDay } from './lab-records';
import type { NeighbourRecord } from './content-schema';
export type Locale = 'en' | 'zh';
export type BuildingId =
  | 'lius-gate'
  | 'town-hall'
  | 'pengyuan-liu'
  | 'yunlong-liu'
  | 'qin-li'
  | 'visiting-phd'
  | 'sky-island'
  | 'tropic-island'
  | 'cuy-island'
  | 'airport'
  | 'research-studio'
  | 'city-archive';
type Text = Record<Locale, string>;
export type Building = {
  id: BuildingId;
  name: Text;
  short: Text;
  category: Text;
  summary: Text;
  style: Text;
  architecture: Text;
  x: number;
  z: number;
  w: number;
  d: number;
  height: number;
  model: 'gate' | 'hall' | 'tenement' | 'villa' | 'residence' | 'sky' | 'tropic' | 'zoo' | 'airport' | 'studio' | 'archive';
  color: string;
  variant?: 'villa' | 'red-tenement' | 'gabled-house';
  sections: { heading: Text; body: Text }[];
  related: BuildingId[];
  /**
   * A neighbour's place only (content-schema's neighbourPlaces): where it lies, in words, for the
   * heading of its Neighbours card on the reading page ("Neighbours · Above the town"). The same
   * words as its own category, which it shows while no neighbour is published for it.
   */
  where?: Text;
  /** The label over its architecture note, where that is not "About this building": the zoo's is on its grounds before its house. */
  noteLabel?: Text;
};
const t = (en: string, zh: string): Text => ({ en, zh });
const places: Building[] = [
  {
    id: 'lius-gate',
    name: t("LIU'S GATE", '刘家门'),
    short: t("LIU'S GATE", '刘家门'),
    category: t('CENTRAL LANDMARK', '中央地标'),
    summary: t(
      'The gate puts the name Liu’s Gate at the centre of the city, and the avenues to the other districts start here. The four letters of GATE also stand for GeoAI, Analytics, Topology and Environments.',
      '拱门把「刘家门」这个名字放在小城中央，通往各区的大道由此出发。英文名 LIU’S GATE 里的 GATE 四个字母，也分别代表 GeoAI、Analytics（城市分析）、Topology（拓扑结构）与 Environments（城市环境）。',
    ),
    style: t('Sandstone arch', '砂岩拱门'),
    architecture: t(
      'A sandstone arch standing on a reflecting pool, with the plaza and the avenues around it.',
      '立在倒影池上的砂岩拱门，四周是广场与大道。',
    ),
    x: 6,
    z: 6,
    w: 2,
    d: 2,
    height: 6,
    model: 'gate',
    color: '#d7c49e',
    sections: [
      {
        heading: t('Layout', '布局'),
        body: t(
          'The Town Hall (about Liu’s Gate) stands north of the plaza. The row of terrace houses (people) is to the west, the Research Studio to the east, and the Archive and the corner park are by the harbour in the south. A sky island with a red-brick villa floats above the town. A tropical island with a flat-roofed campus building lies off the south shore. An open zoo stands on an island of its own off the east shore. Behind the Town Hall, a lane and a causeway lead to the airport (alumni) on its own island off the north shore.',
          '广场北侧是市政厅（关于刘家门），西侧是联排住宅（成员），东侧是研究工作室，南侧港口旁是档案馆和街角公园。小城上空还漂浮着一座带红砖别墅的天空之岛。南岸外的海上则有一座带平顶校园建筑的热带之岛。东岸外的海上还有一座豚鼠之岛，岛上是一座开放式动物园。市政厅背后，一条小路和一道堤道通往北岸外小岛上的机场（去向）。',
        ),
      },
      {
        heading: t('How to use the site', '使用方式'),
        body: t(
          'Scroll to read the chapters in order, or switch to the city view to click on buildings, follow the tour and look at each building up close.',
          '向下滚动按顺序阅读各章，或切换到小城视图点击建筑、跟随导览、近看每栋建筑。',
        ),
      },
    ],
    related: ['town-hall', 'pengyuan-liu', 'research-studio', 'city-archive'],
  },
  {
    id: 'town-hall',
    name: t('Town Hall', '市政厅'),
    short: t('About', '关于'),
    category: t('ABOUT LIU’S GATE', '关于刘家门'),
    summary: t(
      'Liu’s Gate is a small circle of PhD students supervised by Pengyuan Liu at the University of Glasgow, working on urban analytics, GeoAI and urban digital twins.',
      '刘家门是格拉斯哥大学刘鹏远老师带领的师门，关注城市分析、GeoAI 与城市数字孪生。',
    ),
    style: t('Gothic Revival', '哥特复兴'),
    architecture: t(
      'A sandstone hall with a clock tower. The clock keeps Glasgow time.',
      '带钟楼的砂岩市政厅。钟面显示格拉斯哥当地时间。',
    ),
    x: 4,
    z: 1,
    w: 2,
    d: 3,
    height: 9.5,
    model: 'hall',
    color: '#c8b18a',
    sections: [
      {
        heading: t('Who we are', '我们是谁'),
        body: t(
          'Liu’s Gate is Pengyuan Liu and the PhD students at the University of Glasgow.',
          '刘家门由刘鹏远老师和格拉斯哥大学的博士生们组成。',
        ),
      },
      {
        heading: t('Research focus', '研究方向'),
        body: t(
          'Urban analytics: using spatial data, statistics and computational methods to understand how cities work. Project pages will be added to the Research chapter as work is published.',
          '城市分析：用空间数据、统计与计算方法理解城市的运行。研究项目将随成果发表陆续加入「研究」一章。',
        ),
      },
      {
        heading: t('This site', '关于本站'),
        body: t(
          'The site is organised as a small city. Each chapter corresponds to a building, and completed work moves from the studio to the archive. Those who move on take the causeway behind the Town Hall to the airport, whose departures board shows where each of them went.',
          '本站按一座小城组织：每一章对应一栋建筑，完成的工作从工作室转入档案馆。离开的人沿市政厅背后的堤道去往机场，出发屏上显示每个人去了哪里。',
        ),
      },
    ],
    related: ['pengyuan-liu', 'research-studio'],
  },
  ...(
    [
      {
        id: 'pengyuan-liu',
        name: 'Pengyuan Liu',
        role: t('SUPERVISOR', '导师'),
        summary: t(
          'Supervisor at the University of Glasgow.',
          '格拉斯哥大学，导师。',
        ),
        x: 1,
        z: 5,
        color: '#cfb28a',
        model: 'villa',
      },
      {
        id: 'yunlong-liu',
        name: 'Yunlong Liu',
        role: t('RESEARCH STUDENT', '研究生'),
        summary: t(
          'Research student supervised by Pengyuan Liu at the University of Glasgow.',
          '格拉斯哥大学研究生，导师 Pengyuan Liu。',
        ),
        x: 3,
        z: 5,
        color: '#b66d51',
        model: 'tenement',
      },
      {
        id: 'qin-li',
        name: 'Qin Li',
        role: t('RESEARCH STUDENT', '研究生'),
        summary: t(
          'Research student supervised by Pengyuan Liu at the University of Glasgow.',
          '格拉斯哥大学研究生，导师 Pengyuan Liu。',
        ),
        x: 3,
        z: 8,
        color: '#d5b88b',
        model: 'tenement',
      },
    ] as const
  ).map(
    (p): Building => ({
      id: p.id,
      name: t(p.name, p.name),
      short: t(p.name, p.name),
      category: p.role,
      summary: p.summary,
      style: t(
        p.model === 'villa'
          ? 'Sandstone end terrace'
          : p.id === 'qin-li'
            ? 'Gabled sandstone house'
            : 'Red sandstone terrace',
        p.model === 'villa'
          ? '砂岩联排端户'
          : p.id === 'qin-li'
            ? '山墙砂岩住宅'
            : '红砂岩联排',
      ),
      architecture: t(
        p.model === 'villa'
          ? 'A blonde sandstone terrace with a canted bay window under a stone balustrade, gable windows and a green front door.'
          : p.id === 'qin-li'
            ? 'A pale sandstone house with a front gable, a two-storey canted bay under its own slate roof and a dark red door.'
            : 'A red sandstone terrace with a full-height canted bay window, gable windows and a blue front door.',
        p.model === 'villa'
          ? '浅砂岩联排，带石栏杆斜角凸窗、山墙窗和绿色大门。'
          : p.id === 'qin-li'
            ? '浅色砂岩住宅，带朝街山墙、自带石板屋顶的两层斜角凸窗和深红色大门。'
            : '红砂岩联排，带通高斜角凸窗、山墙窗和蓝色大门。',
      ),
      x: p.x,
      z: p.z,
      w: 1,
      d: 2,
      height: 4.4,
      model: p.model,
      variant:
        p.model === 'villa'
          ? 'villa'
          : p.id === 'qin-li'
            ? 'gabled-house'
            : 'red-tenement',
      color: p.color,
      sections: [
        { heading: t('Role', '身份'), body: p.summary },
        {
          heading: t('Research and publications', '研究与成果'),
          body: t(
            'Research interests, projects and selected publications will be listed here.',
            '研究兴趣、项目与代表性成果将在此列出。',
          ),
        },
      ],
      related: ['town-hall', 'research-studio'] as BuildingId[],
    }),
  ),
  {
    id: 'visiting-phd',
    name: t('Visiting PhD Residence', '访问博士公寓'),
    short: t('Residence', '公寓'),
    // What it holds, as a home's category is its resident's role.
    category: t('VISITING PHD RESEARCHERS', '访问博士生'),
    summary: t(
      'A small modern apartment house at the north end of the terrace, where PhD researchers visiting Liu’s Gate stay.',
      '联排北端的一栋小型现代公寓楼，来访刘家门的博士研究者住在这里。',
    ),
    style: t('Contemporary apartment house', '当代公寓楼'),
    architecture: t(
      'Three storeys in pale limestone: floor-to-ceiling windows in slim bronze frames, a glass balcony, timber fins, a recessed entrance under a timber-lined canopy and a roof terrace with a pergola.',
      '三层浅色石灰石公寓楼：青铜色细框落地窗、玻璃栏板阳台、木质竖向格栅、木饰面雨棚下的内凹入口，以及带花架的屋顶露台。',
    ),
    x: 1,
    z: 2,
    w: 1.2,
    d: 1.2,
    height: 5.2,
    model: 'residence',
    color: '#c2b394',
    sections: [
      {
        heading: t('Visiting researchers', '访问研究者'),
        body: t(
          'The residence is for PhD researchers who come to Liu’s Gate from other universities. Visitors staying here are introduced in the People chapter.',
          '这栋公寓供从其他大学来访刘家门的博士研究者居住。入住的访问者会在「成员」一章中介绍。',
        ),
      },
    ],
    related: ['town-hall', 'research-studio'],
  },
  // The sky island: a place of its own off the north-west headland, floating over the sea. It is
  // no model of the town's (model 'sky': town-build builds it in its own groups and city-scene
  // frames, picks and shades it its own way), has no reading chapter (lab-navigation files it under
  // About) and no Inspect. x, z, w, d and height are its villa's site (plan.sites). Its category and
  // summary here are the island's own, for while no neighbour's record is published for it; while
  // one is (Alison Heppenstall's), buildingsOn names her and her group instead, and its file is
  // hers (lab-content's NeighbourFile). `where` heads her Neighbours card in About.
  {
    id: 'sky-island',
    name: t('Sky Island', '天空之岛'),
    short: t('Sky Island', '天空之岛'),
    category: t('ABOVE THE TOWN', '小城上空'),
    summary: t(
      'A small island that floats above the town, with a red-brick villa on its lawn.',
      '漂浮在小城上空的一座小岛，草坪上立着一栋红砖别墅。',
    ),
    style: t('Red-brick villa', '红砖别墅'),
    architecture: t(
      'A symmetrical red-brick villa of three storeys under a slate roof with three white dormers: its centre bay steps forward with white-framed French doors and black iron balconies, between white stone bands, a cornice and a tall brick chimney at each end, and a raised terrace steps down to a striped lawn. The garden rides on a chunk of earth and rock that tapers to a point, with thin waterfalls spilling from its edge, a round tree and a rock outcrop.',
      '一栋对称的三层红砖别墅，石板屋顶上有三扇白色老虎窗：中央一跨向前凸出，每层都是白框落地门和黑色铁艺阳台，墙上有白色石带和檐口，两端各一根高高的砖烟囱；抬高的露台有台阶通向修出条纹的草坪。整座花园托在一块向下收尖的土石上，细细的瀑布从边缘落下，岛上还有一棵圆冠树和一处岩石。',
    ),
    x: -52,
    z: -23.855,
    w: 6.9,
    d: 6.8,
    height: 8.18,
    model: 'sky',
    color: '#a4452e',
    sections: [],
    related: ['town-hall', 'pengyuan-liu'],
    where: t('Above the town', '小城上空'),
  },
  // The tropic island: a place of its own on the sea off the south shore, a neighbour's as the sky
  // island is (no reading chapter: lab-navigation files it under About), but a model of the town's
  // like the airport's hall (model 'tropic': its building, after SDE4 at NUS, stands on an island
  // of its own, its model's root at the island's middle). x, z, w, d and height are its site's
  // (plan.sites: the box about the island's middle that holds its waterline, and its building's top,
  // TROPIC_BUILDING.top), typed out here so the reading page need not load the plan: check-town
  // holds them to the site.
  // Its category and summary are the island's own, for while no neighbour's record is published for it; while one
  // is (Filip Biljecki's), buildingsOn names him and his group instead, and its file is his
  // (lab-content's NeighbourFile). `where` heads his Neighbours card in About.
  {
    id: 'tropic-island',
    name: t('Tropic Island', '热带之岛'),
    short: t('Tropic Island', '热带之岛'),
    category: t('OFF THE SOUTH SHORE', '南岸外海上'),
    summary: t(
      'A small tropical island on the sea off the south shore, with a campus building under one wide flat roof among palms and rain trees.',
      '南岸外海面上的一座热带小岛，棕榈与雨树之间立着一栋校园建筑，上面是一整片宽大的平屋顶。',
    ),
    style: t('Tropical campus building', '热带校园建筑'),
    architecture: t(
      'Modelled on SDE4 at the National University of Singapore: one thin flat roof, dark underneath and laid with solar panels on top, floats over the whole building and sails out over the south front as a tall portico on very slender white round columns. Under it, glazed storeys stand back behind terraces with glass rails, up to a planted terrace open under the roof; an open straight stair climbs the front, and a screen of champagne vertical fins closes each end. Around it are a lawn, rain trees, palms and a sandy beach.',
      '原型是新加坡国立大学的 SDE4：一片薄薄的平屋顶，底面深色、顶上铺着太阳能板，浮在整栋楼上方，并在南面挑出成高高的柱廊，由一排极细的白色圆柱托着。屋顶下，玻璃楼层退在装着玻璃栏板的露台后面，最上面是向屋顶下敞开、种着绿植的露台；一道敞开的直跑楼梯沿正面爬升，楼的两端各有一面香槟色竖向格栅。四周是草坪、雨树、棕榈和沙滩。',
    ),
    x: 19.5,
    z: 51,
    w: 27.5,
    d: 23.36,
    height: 6.9,
    model: 'tropic',
    color: '#cbb790',
    sections: [],
    related: ['town-hall', 'pengyuan-liu'],
    where: t('Off the south shore', '南岸外海上'),
  },
  // The cuy island: a place of its own on the sea off the east shore, a neighbour's as the other two
  // are (no reading chapter: lab-navigation files it under About), and a model of the town's as the
  // tropic island's building is (model 'zoo': an open zoo, its model's root at the island's middle).
  // x, z, w, d and height are its site's (plan.sites), typed out here so the reading page need not
  // load the plan: check-town holds them to the site. Its category and summary are the island's own,
  // for while no neighbour's record is published for it; while one is (Matias Quintana's), buildingsOn
  // names him and his group instead, and its file is his (lab-content's NeighbourFile). `where` heads
  // his Neighbours card in About. Its copy counts nothing but its three landscapes: how many houses or
  // animals stand there is the model's to change (check-content).
  {
    id: 'cuy-island',
    name: t('Cuy Island', '豚鼠之岛'),
    short: t('Cuy Island', '豚鼠之岛'),
    category: t('OFF THE EAST SHORE', '东岸外海上'),
    summary: t(
      'A small island on the sea off the east shore, laid out as an open zoo: three landscapes of Peru, and a town of their own for the guinea pigs.',
      '东岸外海面上的一座小岛，也是一座开放式动物园：岛上有秘鲁的三种风光，还有一座豚鼠自己的小镇。',
    ),
    style: t('Open zoo', '开放式动物园'),
    architecture: t(
      'An open zoo, where water, low stone walls and planting take the place of cages. A round plaza opens onto three landscapes of Peru: the coast (costa), a desert with cactus and a pool for penguins; the highland (sierra), with alpacas grazing above its terraces; and the rainforest (selva), with macaws under tall trees. The guinea pigs (cuy in Spanish) have a little town of their own on the terraces, its houses roofed in clay tile and thatch, and a narrow timber bridge over the moat that takes them home. The zoo’s house, adobe walls on a stone base with clay-tiled roofs and blue woodwork, stands beside the plaza.',
      '一座开放式动物园：不设笼子，用水面、矮石墙和植物把动物与游人隔开。圆形广场连着秘鲁的三种风光：有仙人掌和企鹅水池的荒漠海岸（costa）、羊驼吃草的梯田高地（sierra），以及大树下有金刚鹦鹉的雨林（selva）。豚鼠（西班牙语叫 cuy）在梯田上有一座自己的小镇，小屋顶上铺着陶瓦或茅草，一座窄窄的木桥跨过水道，送它们回家。动物园的小楼立在广场边：石砌基座上是土坯墙，上面盖着陶瓦屋顶，门窗漆成蓝色。',
    ),
    x: 56,
    z: 12.5,
    w: 26.51,
    d: 23.04,
    height: 5,
    model: 'zoo',
    color: '#c79f7c',
    sections: [],
    related: ['town-hall', 'pengyuan-liu'],
    where: t('Off the east shore', '东岸外海上'),
    noteLabel: t('About this zoo', '这座动物园'),
  },
  {
    id: 'airport',
    name: t('Airport', '机场'),
    short: t('Alumni', '去向'),
    category: t('ALUMNI · DEPARTURES', '出发与去向'),
    summary: t(
      'An airport on a small island of its own off the north shore, joined to the town by a causeway. Its departures board shows where people from Liu’s Gate went next, and when they set off.',
      '北岸外一座人工小岛上的机场，由一条堤道与小城相连。出发大屏显示从刘家门走出去的人去了哪里、何时启程。',
    ),
    style: t('Island airport', '离岛机场'),
    architecture: t(
      'A cream departures hall under a green barrel roof, its arch open to the causeway, beside a slim control tower, with a runway, a taxiway and an apron on an island of its own.',
      '奶油色的出发大厅，绿色筒形拱顶，拱门正对堤道；旁边是细高的塔台，岛上还有跑道、滑行道和停机坪。',
    ),
    x: 1.6,
    z: -47.6,
    w: 6.6,
    d: 3.8,
    height: 7,
    model: 'airport',
    color: '#a9b7a3',
    sections: [],
    related: ['visiting-phd', 'town-hall'],
  },
  {
    id: 'research-studio',
    name: t('Research Studio', '研究工作室'),
    short: t('Research', '研究'),
    category: t('CURRENT RESEARCH', '进行中的研究'),
    summary: t(
      'Current research projects at Liu’s Gate: their questions, methods, data and people.',
      '刘家门进行中的项目：研究问题、方法、数据与参与成员。',
    ),
    style: t('Contemporary campus', '当代校园建筑'),
    architecture: t(
      'A glass studio with a green roof and solar panels, next to a reserved plot for future projects.',
      '带种植屋面和太阳能板的玻璃工作室，旁边是为后续项目预留的地块。',
    ),
    x: 10,
    z: 2,
    w: 2,
    d: 2,
    height: 5,
    model: 'studio',
    color: '#799c9b',
    sections: [
      {
        heading: t('Projects', '项目'),
        body: t(
          'Liu’s Gate started recently, and its PhD projects are just getting under way. Each project will be introduced here as its work is published. Until then, the People chapter says what each member works on.',
          '刘家门成立不久，同学们的博士课题刚刚起步，每个课题都会在成果发表后在这里介绍。在此之前，可以在「成员」一章了解每位成员的研究方向。',
        ),
      },
    ],
    related: ['yunlong-liu', 'qin-li', 'city-archive'],
  },
  {
    id: 'city-archive',
    name: t('City Archive', '城市档案馆'),
    short: t('Publications', '成果'),
    category: t('PUBLICATIONS & RESOURCES', '成果与资源'),
    summary: t(
      'Completed projects, publications, datasets and software from Liu’s Gate.',
      '刘家门已完成的项目、论文、数据集与软件。',
    ),
    style: t('Industrial heritage', '工业遗产改造'),
    architecture: t(
      'A red-brick warehouse with a sawtooth roof, by the harbour.',
      '港口旁的红砖仓库，锯齿形屋顶。',
    ),
    x: 10,
    z: 8,
    w: 2,
    d: 2,
    height: 4.2,
    model: 'archive',
    color: '#a96046',
    sections: [
      {
        heading: t('Publications', '论文'),
        body: t(
          'Papers from Liu’s Gate will be listed here as they are published, with links to read them and to any code or data.',
          '刘家门的论文发表后会陆续在这里列出，并附论文以及代码或数据的链接。',
        ),
      },
      {
        heading: t('Open resources', '开放资源'),
        body: t(
          'Datasets and software released by Liu’s Gate will be listed here with their licences and links.',
          '刘家门发布的数据集与软件将在此列出，并附许可证与链接。',
        ),
      },
    ],
    related: ['research-studio', 'town-hall'],
  },
];
/**
 * The people who live in a building on `today` (the page's day unless given): the members whose
 * buildingId names it, in their order. Someone who has left keeps the home on their record as
 * history but no longer lives there. A home has one resident (two only while a newcomer moves in
 * ahead of a departure); the Visiting PhD Residence any number, none included.
 */
export const residentsOf = (id: BuildingId, today: Date = pageDay) =>
  memberRecords(today).filter((p) => p.buildingId === id);
/** Where people live: the members' homes and the Visiting PhD Residence (the People chapter's places). */
export const dwelling = (b: Building | undefined) => !!b && (!!b.variant || b.model === 'residence');
/**
 * The category of a place a neighbour's record is published for: their name and their group's, as
 * a home's is its resident's role ("ALISON HEPPENSTALL · UIA" / "Alison Heppenstall · UIA",
 * "FILIP BILJECKI · UAL" / "Filip Biljecki · UAL", "MATIAS QUINTANA · CUY LAB" / "Matias Quintana ·
 * CUY Lab"). Both names stay in Latin script in Chinese, as their records write them.
 */
const neighbourCategory = (n: NeighbourRecord): Text => ({
  en: `${n.title.en} · ${n.group.name.en}`.toUpperCase(),
  zh: `${n.title.zh} · ${n.group.name.zh}`,
});
/**
 * The places on `today` (the page's day unless given). Building slots are independent of their
 * occupants: a home takes the name and file of its first current resident, and reads as an
 * unoccupied terrace house once its resident has left, until someone moves in. The residence
 * keeps its own and lists its residents (lab-content). A neighbour's island (the sky island, the
 * tropic island, the cuy island) keeps its name, and its category names the neighbour published for
 * it (their file is lab-content's NeighbourFile); with none, it is the island's own (ABOVE THE TOWN,
 * OFF THE SOUTH SHORE, OFF THE EAST SHORE), with its own summary.
 */
export function buildingsOn(today: Date = pageDay): Building[] {
  return places.map((building) => {
    const neighbour = neighbourFor(building.id);
    if (neighbour) return { ...building, category: neighbourCategory(neighbour) };
    if (!building.variant) return building;
    const resident = residentsOf(building.id, today)[0];
    return resident
      ? {
          ...building,
          name: resident.title,
          short: resident.title,
          category: resident.role,
          summary: resident.summary,
          sections: resident.sections,
        }
      : {
          ...building,
          name: t('Terrace house', '联排住宅'),
          short: t('Home', '住宅'),
          category: t('THE TERRACE', '联排住宅'),
          summary: t(
            'A home in the terrace row, currently unoccupied.',
            '联排中的一户住宅，目前无人居住。',
          ),
          sections: [],
        };
  });
}
/** The places as the page finds them, on the visitor's day when it loaded (pageDay). */
export const buildings: Building[] = buildingsOn();
