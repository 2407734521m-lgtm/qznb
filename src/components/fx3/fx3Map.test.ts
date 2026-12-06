import { describe, expect, it } from 'vitest';
import {
  AVATAR_CLUSTER_MAX,
  CITY_POINTS,
  MAP_COLS,
  MAP_MASK,
  MAP_ROWS,
  SCHOOL_CITY,
  avatarClusterOffsets,
  buildMapModel,
  cardPlacement,
  dotEntranceDelayMs,
  dotTone,
  gridToPercent,
  isLandCell,
  mapCountLabel,
  mapDots,
  mapMotion,
  markerTitle,
  namesPreview,
  nearestLandDistance,
  normalizeCityName,
  projectLonLat,
  resolveCity,
  resolveMarkerCollisions,
} from './fx3MapHelpers';
import type { MapMemberInput } from './fx3MapHelpers';

function member(id: string, city?: string | null): MapMemberInput {
  return { id, name: `成员${id}`, city };
}

describe('MAP_MASK 点阵轮廓（可辨识的中国形状）', () => {
  it('掩码为 30 行 × 48 列，点数充足', () => {
    expect(MAP_MASK).toHaveLength(MAP_ROWS);
    for (const row of MAP_MASK) expect(row).toHaveLength(MAP_COLS);
    expect(mapDots().length).toBeGreaterThan(600);
  });

  it('关键地貌可辨：渤海湾缺口、辽东半岛、山东半岛、海南、台湾', () => {
    expect(isLandCell(35, 10)).toBe(false);
    expect(isLandCell(36, 10)).toBe(false);
    expect(isLandCell(37, 10)).toBe(true);
    expect(isLandCell(38, 12)).toBe(true);
    expect(isLandCell(28, 26)).toBe(true);
    expect(isLandCell(36, 22)).toBe(true);
  });

  it('四川在西南部内陆、平昌落在陆地上', () => {
    const pingchang = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    expect(isLandCell(pingchang.col, pingchang.row)).toBe(true);
    // 西南部：列在中段、行在下半
    expect(pingchang.col).toBeGreaterThan(20);
    expect(pingchang.col).toBeLessThan(30);
    expect(pingchang.row).toBeGreaterThan(15);
    expect(pingchang.row).toBeLessThan(20);
  });

  it('非法掩码行不产生越界点', () => {
    const dots = mapDots(['##', '#'.repeat(60)]);
    expect(dots.every(dot => dot.col < MAP_COLS && dot.row < MAP_ROWS)).toBe(true);
  });
});

describe('projectLonLat / gridToPercent（投影）', () => {
  it('成都位于平昌西南（列更小、行更大）', () => {
    const chengdu = projectLonLat(104.07, 30.67);
    const pingchang = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    expect(chengdu.col).toBeLessThan(pingchang.col);
    expect(chengdu.row).toBeGreaterThan(pingchang.row);
  });

  it('北京在平昌东北，投影钳制在网格内', () => {
    const beijing = projectLonLat(116.4, 39.9);
    const pingchang = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    expect(beijing.col).toBeGreaterThan(pingchang.col);
    expect(beijing.row).toBeLessThan(pingchang.row);
    expect(projectLonLat(200, 90)).toEqual({ col: MAP_COLS - 1, row: 0 });
    expect(projectLonLat(Number.NaN, Number.NaN).col).toBe(0);
  });

  it('网格转百分比落在 0–100 内', () => {
    const pct = gridToPercent(projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat));
    expect(pct.x).toBeGreaterThan(0);
    expect(pct.x).toBeLessThan(100);
    expect(pct.y).toBeGreaterThan(0);
    expect(pct.y).toBeLessThan(100);
  });

  it('城市表中每座城市都落在陆地点近旁（不打到海里）', () => {
    for (const city of CITY_POINTS) {
      const point = projectLonLat(city.lon, city.lat);
      expect(nearestLandDistance(point), city.city).toBeLessThanOrEqual(1.6);
    }
  });
});

describe('normalizeCityName / resolveCity（城市名归一）', () => {
  it('去掉市/县后缀与空白', () => {
    expect(normalizeCityName('成都市')).toBe('成都');
    expect(normalizeCityName(' 平昌县 ')).toBe('平昌');
    expect(normalizeCityName('')).toBe('');
    expect(normalizeCityName(null)).toBe('');
    expect(normalizeCityName(undefined)).toBe('');
  });

  it('共享地区文字取「·」前段', () => {
    expect(normalizeCityName('平昌县 · 四川省 · 中国')).toBe('平昌');
    expect(resolveCity('平昌县 · 四川省 · 中国')?.city).toBe('平昌');
  });

  it('精确与前缀匹配城市表，表外城市返回 null 不猜位置', () => {
    expect(resolveCity('成都')?.city).toBe('成都');
    expect(resolveCity('巴中市')?.city).toBe('巴中');
    expect(resolveCity('火星')).toBeNull();
    expect(resolveCity('')).toBeNull();
    expect(resolveCity(null)).toBeNull();
  });
});

describe('buildMapModel（成员聚合：无城市数据走学校点簇）', () => {
  it('无城市字段时全体落在平昌学校点簇（当前实况）', () => {
    const model = buildMapModel([member('1'), member('2'), member('3')]);
    expect(model.mode).toBe('school');
    expect(model.markers).toHaveLength(1);
    expect(model.markers[0]?.city).toBe('平昌');
    expect(model.markers[0]?.isSchool).toBe(true);
    expect(model.markers[0]?.members).toHaveLength(3);
    expect(model.unlocated).toHaveLength(0);
    expect(model.total).toBe(3);
  });

  it('空成员时不产生标记', () => {
    const model = buildMapModel([]);
    expect(model.markers).toHaveLength(0);
    expect(model.total).toBe(0);
  });

  it('有城市数据时同城合并计数、学校标记保留、未定位如实计数', () => {
    const model = buildMapModel([
      member('1', '成都市'),
      member('2', '成都'),
      member('3', '平昌县 · 四川省 · 中国'),
      member('4', '火星'),
      member('5'),
    ]);
    expect(model.mode).toBe('cities');
    const chengdu = model.markers.find(marker => marker.city === '成都');
    expect(chengdu?.members).toHaveLength(2);
    const school = model.markers.find(marker => marker.isSchool);
    expect(school?.city).toBe('平昌');
    expect(school?.members).toHaveLength(1);
    expect(model.markers[0]?.isSchool).toBe(true);
    expect(model.unlocated.map(item => item.id)).toEqual(['4', '5']);
  });

  it('城市模式下无人填平昌时学校标记仍在（0 人）', () => {
    const model = buildMapModel([member('1', '北京'), member('2', '上海')]);
    const school = model.markers.find(marker => marker.isSchool);
    expect(school).toBeDefined();
    expect(school?.members).toHaveLength(0);
    expect(model.markers).toHaveLength(3);
  });

  it('巴中与平昌相邻标记经避让后保持最小间距', () => {
    const model = buildMapModel([member('1', '巴中'), member('2', '平昌')]);
    const [a, b] = model.markers;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    if (a && b) {
      expect(Math.hypot(a.col - b.col, a.row - b.row)).toBeGreaterThanOrEqual(1.5 - 1e-9);
    }
  });
});

describe('resolveMarkerCollisions（标记避让）', () => {
  it('相距足够时原样保留', () => {
    const points = [{ col: 5, row: 5 }, { col: 20, row: 20 }];
    expect(resolveMarkerCollisions(points)).toEqual(points);
  });

  it('重合点被推开到最小间距且不出界', () => {
    const placed = resolveMarkerCollisions([{ col: 10, row: 10 }, { col: 10, row: 10 }]);
    const [a, b] = placed;
    expect(a && b && Math.hypot(a.col - b.col, a.row - b.row)).toBeCloseTo(1.5);
    expect(placed.every(point => point.col >= 0 && point.col < MAP_COLS)).toBe(true);
  });
});

describe('文案：mapCountLabel / markerTitle / namesPreview', () => {
  it('人数文案：0 人、正常、达到上限显示 +', () => {
    expect(mapCountLabel(0, false)).toBe('暂无成员');
    expect(mapCountLabel(9, false)).toBe('9 位成员');
    expect(mapCountLabel(30, true)).toBe('30+ 位成员');
    expect(mapCountLabel(Number.NaN, false)).toBe('暂无成员');
  });

  it('标记标题：省 · 市，直辖市不重复', () => {
    expect(markerTitle({ city: '平昌', province: '四川' })).toBe('四川 · 平昌');
    expect(markerTitle({ city: '重庆', province: '重庆' })).toBe('重庆');
  });

  it('名字预览至多 6 个、其余计数', () => {
    const members = Array.from({ length: 9 }, (_, i) => member(String(i + 1)));
    const preview = namesPreview(members);
    expect(preview.names).toHaveLength(6);
    expect(preview.rest).toBe(3);
    expect(namesPreview(members.slice(0, 2))).toEqual({ names: ['成员1', '成员2'], rest: 0 });
  });
});

describe('点簇与动效：avatarClusterOffsets / dotEntranceDelayMs / mapMotion', () => {
  it('头像点簇至多 5 个、延迟递增、位于标记上方', () => {
    const offsets = avatarClusterOffsets(9, false);
    expect(offsets).toHaveLength(AVATAR_CLUSTER_MAX);
    expect(offsets.every(offset => offset.y < 0)).toBe(true);
    expect(offsets[0]?.delayMs).toBe(0);
    expect(offsets[4]?.delayMs).toBe(240);
    expect(avatarClusterOffsets(0, false)).toEqual([]);
    expect(avatarClusterOffsets(1, false)).toEqual([{ x: 0, y: -20, delayMs: 0 }]);
  });

  it('reduced 时点簇更收拢、延迟更短但仍有动画', () => {
    const reduced = avatarClusterOffsets(5, true);
    const normal = avatarClusterOffsets(5, false);
    expect(reduced[2]?.y).toBeGreaterThan(normal[2]?.y ?? 0);
    expect(reduced[4]?.delayMs).toBeLessThan(normal[4]?.delayMs ?? 0);
    expect(reduced[4]?.delayMs).toBeGreaterThan(0);
  });

  it('点阵入场延迟以平昌为中心扩散并封顶', () => {
    const school = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    expect(dotEntranceDelayMs(school.col, school.row, false)).toBe(0);
    expect(dotEntranceDelayMs(40, 5, false)).toBeGreaterThan(dotEntranceDelayMs(30, 15, false));
    expect(dotEntranceDelayMs(47, 0, false)).toBeLessThanOrEqual(720);
    expect(dotEntranceDelayMs(47, 0, true)).toBeLessThan(dotEntranceDelayMs(47, 0, false));
    expect(dotEntranceDelayMs(47, 0, true)).toBeGreaterThan(0);
  });

  it('reduced 动效参数幅度更小但不为零（不整卡静止）', () => {
    const reduced = mapMotion(true);
    const normal = mapMotion(false);
    expect(reduced.pulseScale).toBeGreaterThan(1);
    expect(reduced.pulseScale).toBeLessThan(normal.pulseScale);
    expect(reduced.pulseDurationMs).toBeGreaterThan(normal.pulseDurationMs);
    expect(reduced.dotDurationMs).toBeGreaterThan(0);
    expect(reduced.cardDurationMs).toBeGreaterThan(0);
  });

  it('点阵色调：平昌近旁最深、四川一带点缀、远处为陆地色', () => {
    expect(dotTone(26, 18)).toBe('near');
    expect(dotTone(23, 19)).toBe('sichuan');
    expect(dotTone(40, 5)).toBe('land');
    expect(dotTone(5, 10)).toBe('land');
  });

  it('信息小卡落位：平昌向左上展开、西北角向右下展开', () => {
    const school = projectLonLat(SCHOOL_CITY.lon, SCHOOL_CITY.lat);
    expect(cardPlacement(school.col, school.row)).toEqual({ horizontal: 'left', vertical: 'above' });
    expect(cardPlacement(5, 5)).toEqual({ horizontal: 'left', vertical: 'below' });
    expect(cardPlacement(40, 25)).toEqual({ horizontal: 'right', vertical: 'above' });
  });
});
