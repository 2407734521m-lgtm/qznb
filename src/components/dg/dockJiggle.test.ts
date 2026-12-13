import { describe, expect, it } from 'vitest';

import {
  DEFAULT_DOCK_ORDER,
  DOCK_DRAG_MOUSE_START_PX,
  DOCK_DRAG_TOUCH_CANCEL_PX,
  DOCK_DRAG_TOUCH_HOLD_MS,
  DOCK_JIGGLE_STORAGE_KEY,
  clampDragCenterX,
  dropIndexForX,
  jigglePhaseFor,
  loadDockOrder,
  moveDockTab,
  parseDockOrder,
  resolveDockOrder,
  saveDockOrder,
} from './dockJiggle';

const KNOWN = ['/home', '/explore', '/friends', '/me'];

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    _map: map,
  };
}

describe('resolveDockOrder（顺序合法化）', () => {
  it('空/坏输入回默认顺序', () => {
    expect(resolveDockOrder(null, KNOWN)).toEqual(KNOWN);
    expect(resolveDockOrder(undefined, KNOWN)).toEqual(KNOWN);
    expect(resolveDockOrder('not-an-array', KNOWN)).toEqual(KNOWN);
    expect(resolveDockOrder([], KNOWN)).toEqual(KNOWN);
  });

  it('只留已知栏、去重、缺的按默认顺序补到后面', () => {
    expect(resolveDockOrder(['/me', '/home'], KNOWN)).toEqual(['/me', '/home', '/explore', '/friends']);
    expect(resolveDockOrder(['/me', '/me', '/nope', '/home'], KNOWN)).toEqual(['/me', '/home', '/explore', '/friends']);
  });

  it('完整顺序原样通过，不改原数组', () => {
    const order = ['/friends', '/me', '/home', '/explore'];
    expect(resolveDockOrder(order, KNOWN)).toEqual(order);
    expect(order).toEqual(['/friends', '/me', '/home', '/explore']);
  });
});

describe('parseDockOrder（存的字符串）', () => {
  it('null 与坏 JSON 回默认顺序', () => {
    expect(parseDockOrder(null, KNOWN)).toEqual(KNOWN);
    expect(parseDockOrder('', KNOWN)).toEqual(KNOWN);
    expect(parseDockOrder('{bad', KNOWN)).toEqual(KNOWN);
  });

  it('合法 JSON 按 resolve 规则走', () => {
    expect(parseDockOrder('["/me","/home"]', KNOWN)).toEqual(['/me', '/home', '/explore', '/friends']);
    expect(parseDockOrder(JSON.stringify(DEFAULT_DOCK_ORDER), KNOWN)).toEqual(DEFAULT_DOCK_ORDER);
  });
});

describe('loadDockOrder / saveDockOrder（本机存取）', () => {
  it('空库读默认顺序，存了再读是存的顺序', () => {
    const storage = fakeStorage();
    expect(loadDockOrder(KNOWN, storage)).toEqual(KNOWN);
    saveDockOrder(['/me', '/friends', '/home', '/explore'], storage);
    expect(loadDockOrder(KNOWN, storage)).toEqual(['/me', '/friends', '/home', '/explore']);
    expect(storage._map.get(DOCK_JIGGLE_STORAGE_KEY)).toBe('["/me","/friends","/home","/explore"]');
  });

  it('库里是坏串，读默认顺序、不抛错', () => {
    const storage = fakeStorage({ [DOCK_JIGGLE_STORAGE_KEY]: '{bad' });
    expect(loadDockOrder(KNOWN, storage)).toEqual(KNOWN);
  });

  it('storage 不可用时不抛错（隐私模式等）', () => {
    const throwing = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(loadDockOrder(KNOWN, throwing)).toEqual(KNOWN);
    expect(() => saveDockOrder(KNOWN, throwing)).not.toThrow();
    expect(loadDockOrder(KNOWN, null)).toEqual(KNOWN);
    expect(() => saveDockOrder(KNOWN, null)).not.toThrow();
  });
});

describe('moveDockTab（换位）', () => {
  it('首栏挪到末尾、末栏挪到首位', () => {
    expect(moveDockTab(KNOWN, 0, 3)).toEqual(['/explore', '/friends', '/me', '/home']);
    expect(moveDockTab(KNOWN, 3, 0)).toEqual(['/me', '/home', '/explore', '/friends']);
  });

  it('相邻两栏互换', () => {
    expect(moveDockTab(KNOWN, 1, 2)).toEqual(['/home', '/friends', '/explore', '/me']);
  });

  it('原地与越界不动、返回新数组、不改原数组', () => {
    expect(moveDockTab(KNOWN, 1, 1)).toEqual(KNOWN);
    expect(moveDockTab(KNOWN, -1, 2)).toEqual(KNOWN);
    expect(moveDockTab(KNOWN, 0, 9)).toEqual(KNOWN);
    expect(moveDockTab(KNOWN, 1, 1)).not.toBe(KNOWN);
    expect(KNOWN).toEqual(['/home', '/explore', '/friends', '/me']);
  });
});

describe('jigglePhaseFor（抖动相位）', () => {
  it('同一栏每次结果相同', () => {
    expect(jigglePhaseFor('/home')).toEqual(jigglePhaseFor('/home'));
  });

  it('4 栏相位全不同（不同步抖动），幅度 2°、时长 240–312ms、延迟 -450–0ms', () => {
    const phases = KNOWN.map((id) => jigglePhaseFor(id));
    const keys = new Set(phases.map((p) => `${p.durationMs}/${p.delayMs}`));
    expect(keys.size).toBe(4);
    for (const p of phases) {
      expect(p.angleDeg).toBe(2);
      expect(p.durationMs).toBeGreaterThanOrEqual(240);
      expect(p.durationMs).toBeLessThanOrEqual(312);
      expect(p.delayMs).toBeLessThanOrEqual(0);
      expect(p.delayMs).toBeGreaterThanOrEqual(-450);
    }
  });
});

describe('domvybe 按压判定常量', () => {
  it('鼠标 6px 起拖、手指静按 320ms 起拖、320ms 前横移超 8px 取消', () => {
    expect(DOCK_DRAG_MOUSE_START_PX).toBe(6);
    expect(DOCK_DRAG_TOUCH_HOLD_MS).toBe(320);
    expect(DOCK_DRAG_TOUCH_CANCEL_PX).toBe(8);
  });
});

describe('dropIndexForX（按静止位置算落点，不靠速度）', () => {
  // 四个槽位静止中心 60/150/240/330。
  const slots = [60, 150, 240, 330];
  it('离哪个槽中心最近就落哪个槽（过中点才算进下一槽）', () => {
    expect(dropIndexForX(60, slots)).toBe(0);
    expect(dropIndexForX(100, slots)).toBe(0);
    expect(dropIndexForX(200, slots)).toBe(2);
    expect(dropIndexForX(230, slots)).toBe(2);
    expect(dropIndexForX(300, slots)).toBe(3);
    expect(dropIndexForX(330, slots)).toBe(3);
  });
  it('正好压在两槽中点上落左槽（确定性，不抖）', () => {
    expect(dropIndexForX(105, slots)).toBe(0);
    expect(dropIndexForX(195, slots)).toBe(1);
  });
  it('停住不动也算得出落点（速度为零不是问题）', () => {
    expect(dropIndexForX(260, slots)).toBe(2);
  });
});

describe('clampDragCenterX（拖不出 Dock 边缘）', () => {
  it('夹在两端栏中心之间', () => {
    expect(clampDragCenterX(60, 60, 330)).toBe(60);
    expect(clampDragCenterX(330, 60, 330)).toBe(330);
    expect(clampDragCenterX(10, 60, 330)).toBe(60);
    expect(clampDragCenterX(500, 60, 330)).toBe(330);
    expect(clampDragCenterX(200, 60, 330)).toBe(200);
  });
});
