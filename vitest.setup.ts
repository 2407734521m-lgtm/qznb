// vitest 全局 setup：补 jsdom / node 环境下缺失的浏览器 API。
// 2026-12-20：GlassSearch（上游 glass-search.tsx:423）在 useEffect 里直接调
// 裸 matchMedia('(prefers-reduced-motion: reduce)')，jsdom 没有实现它，
// 渲染即抛 TypeError: matchMedia is not a function。只补缺失的 API，不改组件行为。
// 带 typeof window 守卫：默认 environment 是 node，setup 会在每个 worker 里跑。
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
