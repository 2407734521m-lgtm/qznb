// 看图画廊（第 3 批功能件）：dimsemenov/PhotoSwipe（MIT，GitHub 项目）
// 替代手搓的相册查看器——滑动翻页、双指/双击缩放、下滑关闭、键盘左右/Esc、
// 计数与说明都由 PhotoSwipe 承担。本模块只在相册/表白墙等懒加载路由里引用，
// PhotoSwipe 代码进对应路由分块，不进首屏。
import 'photoswipe/style.css';

export type GalleryItem = { src: string; caption?: string | null; alt?: string };

function loadSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise(resolve => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve({ width: 1600, height: 1200 }), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve({ width: img.naturalWidth || 1600, height: img.naturalHeight || 1200 });
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve({ width: 1600, height: 1200 });
    };
    img.src = src;
  });
}

export async function openPhotoGallery(items: GalleryItem[], index = 0): Promise<void> {
  const usable = items.filter(item => item.src);
  if (!usable.length) return;
  const start = Math.max(0, Math.min(index, usable.length - 1));
  const [{ default: PhotoSwipe }, sizes] = await Promise.all([
    import('photoswipe'),
    Promise.all(usable.map(item => loadSize(item.src))),
  ]);
  const pswp = new PhotoSwipe({
    dataSource: usable.map((item, i) => ({
      src: item.src,
      width: sizes[i].width,
      height: sizes[i].height,
      alt: item.alt ?? item.caption ?? '',
      caption: item.caption ?? '',
    })),
    index: start,
    bgOpacity: 0.96,
    showHideAnimationType: 'zoom',
    // 站内中文界面
    closeTitle: '关闭',
    zoomTitle: '缩放',
    arrowPrevTitle: '上一张',
    arrowNextTitle: '下一张',
    errorMsg: '图片加载失败',
  });
  pswp.on('uiRegister', () => {
    pswp.ui?.registerElement({
      name: 'kb3-caption',
      order: 9,
      isButton: false,
      appendTo: 'root',
      html: '',
      onInit: (el, instance) => {
        el.className = 'kb3-pswp-caption';
        const update = () => {
          const data = instance.currSlide?.data as { caption?: string } | undefined;
          el.textContent = data?.caption ?? '';
          el.style.display = data?.caption ? '' : 'none';
        };
        instance.on('change', update);
        update();
      },
    });
  });
  pswp.init();
}
