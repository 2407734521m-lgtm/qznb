/**
 * fx3 批次4 班级地图（158 WorldMap）纯函数助手：点阵地图数据 / 城市投影 /
 * 成员城市聚合 / 点簇布局 / 入场节奏。全部无副作用，供单测与组件共用；
 * 不触碰数据请求与权限逻辑。
 *
 * 成员城市数据实查结论（2026-12-06）：
 * - member_directory 只返回 id / display_name / username / avatar_path /
 *   personality / signature，没有城市/地区字段；
 * - profiles 表也没有城市字段；
 * - member_presence.location 是成员自愿共享的地区文字，只经
 *   get_my_shared_region 返回本人数据，没有向他人开放的聚合接口，
 *   本页也不新增请求去读它。
 * 因此当前成员数据没有可用的城市级位置，地图走「学校点簇」模式：
 * 成员统一落在学校所在地平昌的主标记旁。聚合逻辑仍按城市实现，
 * 将来数据带城市字段时自动切换为按城市打点，未填写者如实计入
 * 「未填写地区」，绝不编造任何成员的所在地。
 */

/* ---------------- 点阵地图：48×30 网格，手工简化中国轮廓 ---------------- */

/** 网格列数（经度方向）。 */
export const MAP_COLS = 48;
/** 网格行数（纬度方向）。 */
export const MAP_ROWS = 30;

/** 投影范围：经度 73–135、纬度 17–54（中国全境，含海南与台湾）。 */
export const MAP_LON_MIN = 73;
export const MAP_LON_MAX = 135;
export const MAP_LAT_MIN = 17;
export const MAP_LAT_MAX = 54;

/**
 * 点阵掩码：每行 48 个字符，'#' 为陆地点、'.' 为空白。
 * 手工简化轮廓（不求测绘精度）：东北、华北、西北、青藏高原、四川盆地、
 * 东南沿海、山东半岛、渤海湾缺口、海南与台湾岛均可辨认。
 * 四川位于西南部内陆，平昌在四川东北部。
 */
export const MAP_MASK: readonly string[] = [
  '.......................................#########',
  '....................................############',
  '..................................##############',
  '..........####................##################',
  '........#######............####################.',
  '......###########.......######################..',
  '.....#############.....#######################..',
  '....##############.....######################...',
  '...################...######################....',
  '..##################.####################.......',
  '..#################################..##.........',
  '..#################################..##.........',
  '..#####################################.........',
  '..#####################################.........',
  '..####################################..........',
  '..####################################..........',
  '...###################################..........',
  '....##################################..........',
  '.....#################################..........',
  '......###############################...........',
  '.......#############################............',
  '.................###################............',
  '..................#################.##..........',
  '..................#################.##..........',
  '...................################.#...........',
  '....................###...########..............',
  '...........................###..................',
  '...........................###..................',
  '............................#...................',
  '................................................',
];

export interface MapDot {
  col: number;
  row: number;
}

/** 掩码展开为点坐标列表（行优先）。非法行按空白处理，保证点位不出界。 */
export function mapDots(mask: readonly string[] = MAP_MASK): MapDot[] {
  const dots: MapDot[] = [];
  mask.forEach((line, row) => {
    if (row >= MAP_ROWS) return;
    for (let col = 0; col < Math.min(line.length, MAP_COLS); col += 1) {
      if (line[col] === '#') dots.push({ col, row });
    }
  });
  return dots;
}

export interface GridPoint {
  col: number;
  row: number;
}

/** 经纬度投影到网格坐标（等距圆柱简化投影；结果可为小数，标记点用）。 */
export function projectLonLat(lon: number, lat: number): GridPoint {
  const safeLon = Number.isFinite(lon) ? lon : MAP_LON_MIN;
  const safeLat = Number.isFinite(lat) ? lat : MAP_LAT_MIN;
  const col = ((safeLon - MAP_LON_MIN) / (MAP_LON_MAX - MAP_LON_MIN)) * (MAP_COLS - 1);
  const row = ((MAP_LAT_MAX - safeLat) / (MAP_LAT_MAX - MAP_LAT_MIN)) * (MAP_ROWS - 1);
  return {
    col: Math.min(Math.max(col, 0), MAP_COLS - 1),
    row: Math.min(Math.max(row, 0), MAP_ROWS - 1),
  };
}

/** 网格坐标换算为舞台百分比（标记点绝对定位用）。 */
export function gridToPercent(point: GridPoint): { x: number; y: number } {
  return {
    x: ((point.col + 0.5) / MAP_COLS) * 100,
    y: ((point.row + 0.5) / MAP_ROWS) * 100,
  };
}

/** 点是否落在陆地掩码上（取最近格）。 */
export function isLandCell(col: number, row: number, mask: readonly string[] = MAP_MASK): boolean {
  const c = Math.round(col);
  const r = Math.round(row);
  if (r < 0 || r >= mask.length || c < 0 || c >= MAP_COLS) return false;
  return mask[r]?.[c] === '#';
}

/** 点到最近陆地点的距离（格）；无陆地时返回 Infinity。用于校验城市点位不落海里。 */
export function nearestLandDistance(point: GridPoint, mask: readonly string[] = MAP_MASK): number {
  let best = Number.POSITIVE_INFINITY;
  for (const dot of mapDots(mask)) {
    const d = Math.hypot(dot.col - point.col, dot.row - point.row);
    if (d < best) best = d;
  }
  return best;
}

/* ---------------- 城市表（城市级公开坐标，只到城市、不精确到人） ---------------- */

export interface CityPoint {
  /** 城市名（聚合键） */
  city: string;
  /** 省/自治区/直辖市（标签展示用） */
  province: string;
  lon: number;
  lat: number;
}

/** 学校所在地：四川省平昌中学（公开事实），班级地图主标记。 */
export const SCHOOL_CITY: CityPoint = { city: '平昌', province: '四川', lon: 107.0, lat: 31.6 };

/**
 * 可打点的城市表：只收城市级中心坐标（公开地理常识），
 * 成员数据出现表外城市时不猜位置，计入「未填写地区」一侧的未定位数。
 */
export const CITY_POINTS: readonly CityPoint[] = [
  SCHOOL_CITY,
  { city: '成都', province: '四川', lon: 104.07, lat: 30.67 },
  { city: '巴中', province: '四川', lon: 106.75, lat: 31.87 },
  { city: '达州', province: '四川', lon: 107.47, lat: 31.21 },
  { city: '南充', province: '四川', lon: 106.11, lat: 30.84 },
  { city: '绵阳', province: '四川', lon: 104.68, lat: 31.47 },
  { city: '广元', province: '四川', lon: 105.84, lat: 32.44 },
  { city: '德阳', province: '四川', lon: 104.4, lat: 31.13 },
  { city: '乐山', province: '四川', lon: 103.77, lat: 29.55 },
  { city: '宜宾', province: '四川', lon: 104.64, lat: 28.75 },
  { city: '泸州', province: '四川', lon: 105.44, lat: 28.87 },
  { city: '重庆', province: '重庆', lon: 106.55, lat: 29.56 },
  { city: '西安', province: '陕西', lon: 108.94, lat: 34.34 },
  { city: '兰州', province: '甘肃', lon: 103.83, lat: 36.06 },
  { city: '昆明', province: '云南', lon: 102.71, lat: 25.04 },
  { city: '贵阳', province: '贵州', lon: 106.63, lat: 26.65 },
  { city: '武汉', province: '湖北', lon: 114.3, lat: 30.59 },
  { city: '长沙', province: '湖南', lon: 112.94, lat: 28.23 },
  { city: '郑州', province: '河南', lon: 113.63, lat: 34.75 },
  { city: '北京', province: '北京', lon: 116.4, lat: 39.9 },
  { city: '天津', province: '天津', lon: 117.2, lat: 39.13 },
  { city: '上海', province: '上海', lon: 121.47, lat: 31.23 },
  { city: '南京', province: '江苏', lon: 118.8, lat: 32.06 },
  { city: '杭州', province: '浙江', lon: 120.21, lat: 30.25 },
  { city: '广州', province: '广东', lon: 113.26, lat: 23.13 },
  { city: '深圳', province: '广东', lon: 114.06, lat: 22.55 },
  { city: '沈阳', province: '辽宁', lon: 123.43, lat: 41.81 },
  { city: '大连', province: '辽宁', lon: 121.61, lat: 38.91 },
  { city: '哈尔滨', province: '黑龙江', lon: 126.53, lat: 45.8 },
  { city: '长春', province: '吉林', lon: 125.32, lat: 43.89 },
  { city: '乌鲁木齐', province: '新疆', lon: 87.62, lat: 43.83 },
  { city: '拉萨', province: '西藏', lon: 91.1, lat: 29.65 },
  { city: '呼和浩特', province: '内蒙古', lon: 111.75, lat: 40.84 },
  { city: '太原', province: '山西', lon: 112.55, lat: 37.87 },
  { city: '石家庄', province: '河北', lon: 114.51, lat: 38.04 },
  { city: '济南', province: '山东', lon: 117.12, lat: 36.65 },
  { city: '青岛', province: '山东', lon: 120.38, lat: 36.07 },
  { city: '合肥', province: '安徽', lon: 117.28, lat: 31.86 },
  { city: '福州', province: '福建', lon: 119.3, lat: 26.08 },
  { city: '厦门', province: '福建', lon: 118.09, lat: 24.48 },
  { city: '南昌', province: '江西', lon: 115.86, lat: 28.68 },
  { city: '海口', province: '海南', lon: 110.32, lat: 20.03 },
  { city: '银川', province: '宁夏', lon: 106.23, lat: 38.49 },
  { city: '西宁', province: '青海', lon: 101.78, lat: 36.62 },
];

/**
 * 城市名归一：去空白、取「·」前段（共享地区文字形如「平昌县 · 四川省 · 中国」），
 * 去掉末尾的「市/县」。归一后仍无法对应城市表的，返回归一结果本身由调用方判未定位。
 */
export function normalizeCityName(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const head = raw.split(/[·・]/)[0] ?? '';
  return head.replace(/\s+/g, '').replace(/(市|县)$/, '');
}

/** 按城市名查城市表：先精确匹配归一名，再按前缀匹配（如「平昌县城」→平昌）。查不到返回 null。 */
export function resolveCity(raw: string | null | undefined): CityPoint | null {
  const name = normalizeCityName(raw);
  if (!name) return null;
  const exact = CITY_POINTS.find(entry => entry.city === name);
  if (exact) return exact;
  const prefixed = CITY_POINTS.find(entry => name.startsWith(entry.city));
  return prefixed ?? null;
}

/* ---------------- 成员聚合 ---------------- */

export interface MapMemberInput {
  id: string;
  name: string;
  /** 已签名的头像 URL（调用方批量签名后传入） */
  avatarUrl?: string;
  /** 城市级位置（可选；当前 member_directory 无此字段，缺省即未填写） */
  city?: string | null;
}

export interface MapMarker {
  city: string;
  province: string;
  /** 投影后的网格坐标（经碰撞避让后） */
  col: number;
  row: number;
  members: MapMemberInput[];
  /** 学校主标记（平昌） */
  isSchool: boolean;
}

export interface MapModel {
  /** school：无成员城市数据，全体落在学校点簇；cities：按城市聚合打点 */
  mode: 'school' | 'cities';
  markers: MapMarker[];
  /** 有城市数据但无法定位 / 未填写城市的成员（cities 模式下不打点、只计数说明） */
  unlocated: MapMemberInput[];
  total: number;
}

/** 标记碰撞最小间距（格）：两点太近时后置点沿远离方向挪开，避免标记叠死。 */
export const MARKER_MIN_GAP = 1.5;

/**
 * 标记碰撞避让：按传入顺序（学校优先、人数多者优先）逐个落点，
 * 与已落点距离小于最小间距时沿远离方向推到间距处；位置仍钳制在网格内。
 */
export function resolveMarkerCollisions(points: GridPoint[], minGap: number = MARKER_MIN_GAP): GridPoint[] {
  const gap = Number.isFinite(minGap) && minGap > 0 ? minGap : MARKER_MIN_GAP;
  const placed: GridPoint[] = [];
  for (const point of points) {
    let { col, row } = point;
    for (const other of placed) {
      const dx = col - other.col;
      const dy = row - other.row;
      const dist = Math.hypot(dx, dy);
      if (dist >= gap) continue;
      if (dist < 0.001) {
        col = other.col + gap;
        row = other.row;
      } else {
        col = other.col + (dx / dist) * gap;
        row = other.row + (dy / dist) * gap;
      }
    }
    placed.push({
      col: Math.min(Math.max(col, 0), MAP_COLS - 1),
      row: Math.min(Math.max(row, 0), MAP_ROWS - 1),
    });
  }
  return placed;
}

/**
 * 构建地图模型：
 * - 没有任何成员能定位到城市表（含当前无城市字段的实况）→ school 模式，
 *   全体成员落在平昌学校点簇，文案如实说明「成员们都在平昌」指学校所在地；
 * - 有成员能定位 → cities 模式，同城合并计数；学校标记始终保留（可能 0 人）；
 *   未填写或表外城市的成员计入 unlocated，不编造位置。
 * 标记排序：学校第一，其余按人数降序、城市名升序，保证避让与图例顺序稳定。
 */
export function buildMapModel(members: MapMemberInput[]): MapModel {
  const list = Array.isArray(members) ? members.filter(member => member && typeof member.id === 'string') : [];
  const byCity = new Map<string, { point: CityPoint; members: MapMemberInput[] }>();
  const unlocated: MapMemberInput[] = [];
  for (const member of list) {
    const city = resolveCity(member.city);
    if (!city) {
      unlocated.push(member);
      continue;
    }
    const bucket = byCity.get(city.city) ?? { point: city, members: [] };
    bucket.members.push(member);
    byCity.set(city.city, bucket);
  }

  if (byCity.size === 0) {
    const school = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    return {
      mode: 'school',
      markers: list.length === 0 ? [] : [{
        city: SCHOOL_CITY.city,
        province: SCHOOL_CITY.province,
        col: school.col,
        row: school.row,
        members: list,
        isSchool: true,
      }],
      unlocated: [],
      total: list.length,
    };
  }

  const buckets = [...byCity.values()];
  if (!byCity.has(SCHOOL_CITY.city)) {
    buckets.push({ point: SCHOOL_CITY, members: [] });
  }
  buckets.sort((a, b) => {
    const aSchool = a.point.city === SCHOOL_CITY.city ? 0 : 1;
    const bSchool = b.point.city === SCHOOL_CITY.city ? 0 : 1;
    if (aSchool !== bSchool) return aSchool - bSchool;
    if (b.members.length !== a.members.length) return b.members.length - a.members.length;
    return a.point.city.localeCompare(b.point.city, 'zh-Hans-CN');
  });
  const projected = buckets.map(bucket => projectLonLat(bucket.point.lon, bucket.point.lat));
  const placed = resolveMarkerCollisions(projected);
  return {
    mode: 'cities',
    markers: buckets.map((bucket, index) => ({
      city: bucket.point.city,
      province: bucket.point.province,
      col: placed[index]?.col ?? projected[index]?.col ?? 0,
      row: placed[index]?.row ?? projected[index]?.row ?? 0,
      members: bucket.members,
      isSchool: bucket.point.city === SCHOOL_CITY.city,
    })),
    unlocated,
    total: list.length,
  };
}

/* ---------------- 文案与预览 ---------------- */

/** 人数文案：达到目录拉取上限时显示「N+」，不把已加载数冒充总数。 */
export function mapCountLabel(count: number, capped: boolean): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n <= 0) return '暂无成员';
  return capped ? `${n}+ 位成员` : `${n} 位成员`;
}

/** 标记标题：直辖市与城市同名时只写城市，其余写「省 · 市」。 */
export function markerTitle(marker: Pick<MapMarker, 'city' | 'province'>): string {
  return marker.province === marker.city ? marker.city : `${marker.province} · ${marker.city}`;
}

export interface NamesPreview {
  names: string[];
  rest: number;
}

/** 名字预览：至多展示 max 个名字，其余以 rest 计数（「等 N 位」）。 */
export function namesPreview(members: MapMemberInput[], max: number = 6): NamesPreview {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : 6;
  const names = members.slice(0, limit).map(member => member.name || '班级成员');
  return { names, rest: Math.max(0, members.length - names.length) };
}

/* ---------------- 点簇与动效参数 ---------------- */

/** 头像点簇至多展示的头像数（超出以 +N 徽标呈现）。 */
export const AVATAR_CLUSTER_MAX = 5;

export interface AvatarOffset {
  /** 相对标记中心的横向偏移 px */
  x: number;
  /** 相对标记中心的纵向偏移 px */
  y: number;
  /** 入场延迟 ms */
  delayMs: number;
}

/**
 * 头像点簇布局：头像沿标记上方弧线排开（半径 20px），逐个延迟入场；
 * reduced-motion 时弧线更收拢、延迟更短，但仍有动画。
 */
export function avatarClusterOffsets(count: number, reduced: boolean): AvatarOffset[] {
  const n = Number.isFinite(count) ? Math.min(Math.max(Math.floor(count), 0), AVATAR_CLUSTER_MAX) : 0;
  if (n === 0) return [];
  const radius = reduced ? 15 : 20;
  const step = reduced ? 30 : 60;
  const startDeg = -150;
  const endDeg = -30;
  return Array.from({ length: n }, (_, index) => {
    const angleDeg = n === 1 ? -90 : startDeg + ((endDeg - startDeg) * index) / (n - 1);
    const angle = (angleDeg * Math.PI) / 180;
    return {
      x: Math.round(Math.cos(angle) * radius),
      y: Math.round(Math.sin(angle) * radius),
      delayMs: index * step,
    };
  });
}

/**
 * 点阵入场延迟：以平昌为中心向外扩散的波纹 stagger（距离越远越晚），
 * 封顶避免整图等太久；reduced-motion 时波纹更快更短。
 */
export function dotEntranceDelayMs(col: number, row: number, reduced: boolean): number {
  const center = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
  const dist = Math.hypot(col - center.col, row - center.row);
  const perCell = reduced ? 6 : 14;
  const cap = reduced ? 260 : 720;
  return Math.min(Math.round(dist * perCell), cap);
}

export type DotTone = 'land' | 'sichuan' | 'near';

/**
 * 点阵色调：四川盆地一带用柔和莓红点缀、平昌近旁再深一档，
 * 让视线自然落到学校所在地；其余陆地点用浅灰蓝。
 */
export function dotTone(col: number, row: number): DotTone {
  const school = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
  if (Math.hypot(col - school.col, row - school.row) <= 1.6) return 'near';
  const dx = (col - 22.5) / 5.2;
  const dy = (row - 19) / 3.4;
  if (dx * dx + dy * dy <= 1) return 'sichuan';
  return 'land';
}

export interface MapMotion {
  /** 主标记脉冲扩散倍数 */
  pulseScale: number;
  /** 脉冲周期 ms */
  pulseDurationMs: number;
  /** 点阵单点入场时长 ms */
  dotDurationMs: number;
  /** 标记入场时长 ms */
  markerDurationMs: number;
  /** 信息小卡入场时长 ms */
  cardDurationMs: number;
}

/** 地图动效参数：reduced-motion 只减弱幅度与速度，不整卡静止。 */
export function mapMotion(reduced: boolean): MapMotion {
  if (reduced) {
    return { pulseScale: 1.7, pulseDurationMs: 3400, dotDurationMs: 240, markerDurationMs: 200, cardDurationMs: 160 };
  }
  return { pulseScale: 2.6, pulseDurationMs: 2400, dotDurationMs: 420, markerDurationMs: 320, cardDurationMs: 220 };
}

export interface CardPlacement {
  horizontal: 'left' | 'right';
  vertical: 'above' | 'below';
}

/**
 * 信息小卡落位：标记靠右时卡片向左展开、靠下时卡片向上展开，
 * 避免小卡溢出舞台；平昌（中部偏右下）得到「向左 + 向上」。
 */
export function cardPlacement(col: number, row: number): CardPlacement {
  return {
    horizontal: col >= MAP_COLS * 0.58 ? 'right' : 'left',
    vertical: row >= MAP_ROWS * 0.52 ? 'above' : 'below',
  };
}
