// 液态玻璃演示页：上游 bilalgursen/liquid-glass（MIT）的 22 个组件，一页全部可交互。
// 组件源码原样放在 src/components/liquid-glass/，本页只写演示用法与本地静态数据，
// 不接任何后端、不读用户数据。WebGL 重效果：每组演示只在滚动进入视口附近时才挂载，
// 离开视口即卸载，不许 22 个 WebGL 面同时全开。
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AlarmClockIcon,
  ArchiveIcon,
  ArrowLeft02Icon,
  ArrowUp02Icon,
  BellOffIcon,
  Clock01Icon,
  Delete02Icon,
  Download01Icon,
  EllipsisIcon,
  Flag02Icon,
  Folder01Icon,
  FolderInputIcon,
  HeartIcon,
  LayoutGridIcon,
  Mail01Icon,
  MailOpenIcon,
  MoonIcon,
  Notification01Icon,
  PencilIcon,
  RotateCcwIcon,
  Share08Icon,
  SunriseIcon,
  Tag01Icon,
  UsersIcon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { createDateInputController } from '@ui-sdk/react/date-input';
import BackButton from '../components/BackButton';
import { useAuth } from '../auth';
import LargeTitleBar from '../components/LargeTitleBar';
import {
  GlassActionButton,
  GlassBadge,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassCard,
  GlassCounter,
  GlassSlideToConfirm,
  GlassStyles,
  GlassTabs,
} from '../components/liquid-glass';
import {
  GlassAccordion,
  GlassAccordionClose,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionList,
  GlassAccordionNext,
  GlassAccordionPrevious,
  GlassAccordionTrigger,
} from '../components/liquid-glass/glass-accordion';
import {
  GlassCarousel,
  GlassCarouselControls,
  GlassCarouselIndicators,
  GlassCarouselItem,
  GlassCarouselPlay,
  GlassCarouselSlides,
} from '../components/liquid-glass/glass-carousel';
import { GlassDateReel } from '../components/liquid-glass/glass-date-reel';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from '../components/liquid-glass/glass-dialog';
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from '../components/liquid-glass/glass-dropdown-menu';
import { GlassInput } from '../components/liquid-glass/glass-input';
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from '../components/liquid-glass/glass-menu';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '../components/liquid-glass/glass-popover';
import { GlassSearch, type GlassSearchLayer } from '../components/liquid-glass/glass-search';
import { GlassSelect } from '../components/liquid-glass/glass-select';
import { createToaster, GlassToaster } from '../components/liquid-glass/glass-toast';
import { Checkbox } from '../components/liquid-glass/controls/Checkbox';
import { RangeSlider } from '../components/liquid-glass/controls/RangeSlider';
import { Switch } from '../components/liquid-glass/controls/Switch';
import '../components/liquid-glass/liquid-glass-utils.css';
import './LiquidGlass.css';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 滚动进入视口附近才挂载、离开即卸载：22 个 WebGL 面不同时全开。 */
function LazySection({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '500px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="lg-lazy">
      {inView ? children : <div className="lg-lazy-ph" aria-hidden="true" />}
    </div>
  );
}

function Demo({ index, name, en, desc, children }: { index: number; name: string; en: string; desc: string; children: ReactNode }) {
  return (
    <section className="lg-demo" aria-label={name}>
      <header className="lg-demo-head">
        <span className="lg-demo-no">{String(index).padStart(2, '0')}</span>
        <div>
          <h2 className="lg-demo-title">{name} <span className="lg-demo-en">{en}</span></h2>
          <p className="lg-demo-desc">{desc}</p>
        </div>
      </header>
      <LazySection>
        <div className="lg-stage">
          <span className="lg-blob lg-blob-a" aria-hidden="true" />
          <span className="lg-blob lg-blob-b" aria-hidden="true" />
          <span className="lg-blob lg-blob-c" aria-hidden="true" />
          <div className="lg-stage-inner">{children}</div>
        </div>
      </LazySection>
    </section>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const atDays = (days: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return isoLocal(d);
};

function ButtonDemo() {
  return (
    <div className="lg-row">
      <GlassButton size="sm">小按钮</GlassButton>
      <GlassButton>点我试试</GlassButton>
      <GlassButton size="lg" material="tinted" className="lg-tint-blue">发布动态</GlassButton>
      <GlassButton size="lg" material="tinted" className="lg-tint-rose">表白</GlassButton>
    </div>
  );
}

function ActionButtonDemo() {
  const [run, setRun] = useState(0);
  return (
    <div className="lg-col">
      <GlassActionButton
        resetKey={run}
        size="lg"
        material="tinted"
        className="lg-tint-blue"
        pendingLabel="发布中"
        successLabel="已发布"
        onAction={() => wait(1400)}
      >
        发布到班级动态
      </GlassActionButton>
      <button type="button" className="lg-link" onClick={() => setRun((n) => n + 1)}>
        <HugeiconsIcon icon={RotateCcwIcon} className="lg-ico-sm" /> 再来一次
      </button>
    </div>
  );
}

const TAB_DISTANCE = { week: 8.4, month: 52.1, term: 214 };
function TabsDemo() {
  const [range, setRange] = useState<keyof typeof TAB_DISTANCE>('month');
  return (
    <div className="lg-col">
      <p className="lg-big">
        <GlassCounter value={TAB_DISTANCE[range]} locales="en-US" />
        <span className="lg-big-unit">km</span>
      </p>
      <p className="lg-note">这{range === 'week' ? '周' : range === 'month' ? '月' : '学期'}的运动距离</p>
      <GlassTabs
        aria-label="范围"
        size="lg"
        value={range}
        onValueChange={(v) => setRange(v as keyof typeof TAB_DISTANCE)}
        options={[
          { value: 'week', label: '本周' },
          { value: 'month', label: '本月' },
          { value: 'term', label: '本学期' },
        ]}
      />
    </div>
  );
}

function BadgeDemo() {
  const [month, setMonth] = useState('十二月');
  useEffect(() => {
    setMonth(new Intl.DateTimeFormat('zh-CN', { month: 'long' }).format(new Date()));
  }, []);
  return (
    <div className="lg-card-mini">
      <p className="lg-card-mini-title">{month}</p>
      <p className="lg-note">滑块、开关与复选框，现在都是液态玻璃。</p>
      <GlassBadge className="lg-badge-corner lg-tint-orange">新</GlassBadge>
    </div>
  );
}

function SlideToConfirmDemo() {
  const [done, setDone] = useState(false);
  return (
    <div className="lg-col">
      <GlassSlideToConfirm
        className="lg-slide"
        size="xl"
        pendingLabel="报名中"
        successLabel="已报名"
        resetAfter={2600}
        onConfirm={async () => {
          await wait(1200);
          setDone(true);
        }}
      >
        滑动确认报名
      </GlassSlideToConfirm>
      <p className="lg-note">{done ? '报名成功，周五见。' : '滑到头才算确认，不会误触。'}</p>
    </div>
  );
}

const CARD_COLOURS = ['#0a84ff', '#ff6b3d', '#30d158', '#ff375f', '#ffd60a', '#bf5af2'];
function CardRow({ shift, seconds, reverse = false }: { shift: number; seconds: number; reverse?: boolean }) {
  const pills = [...CARD_COLOURS, ...CARD_COLOURS].map((_, i) => CARD_COLOURS[(i + shift) % CARD_COLOURS.length]);
  return (
    <div
      data-glass-marquee
      className="lg-marquee"
      style={{ '--glass-marquee-duration': `${seconds}s`, animationDirection: reverse ? 'reverse' : undefined } as CSSProperties}
    >
      {[0, 1].map((half) => (
        <div key={half} className="lg-marquee-half">
          {pills.map((colour, i) => (
            <span key={i} className="lg-marquee-pill" style={{ background: colour }} />
          ))}
        </div>
      ))}
    </div>
  );
}

function CardDemo() {
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  return (
    <div className="lg-card-stage">
      <div aria-hidden className="lg-card-rows">
        <CardRow shift={0} seconds={40} />
        <CardRow shift={3} seconds={48} reverse />
      </div>
      <GlassCard live className="lg-weather-card">
        <div>
          <p className="lg-weather-city">平昌 <HugeiconsIcon icon={ArrowLeft02Icon} className="lg-ico-sm" /></p>
          <p className="lg-weather-temp">16°</p>
        </div>
        <div className="lg-weather-foot">
          <p>多云</p>
          <p className="lg-dim">最高 19° 最低 15°</p>
        </div>
      </GlassCard>
      <GlassCard live className="lg-day-card">
        <div className="lg-day-head">
          <p>{today ? today.toLocaleDateString('zh-CN', { weekday: 'long' }) : '今天'}</p>
          <p className="lg-day-num">{today?.getDate()}</p>
        </div>
        <ul className="lg-day-list">
          <li><span className="lg-dot" style={{ background: '#0a84ff' }} /><span><b>设计评审</b><i>10:00 · 教室</i></span></li>
          <li><span className="lg-dot" style={{ background: '#ff6b3d' }} /><span><b>班会</b><i>14:30 · 教室</i></span></li>
        </ul>
      </GlassCard>
    </div>
  );
}

function ButtonGroupDemo() {
  return (
    <GlassButtonGroup aria-label="消息操作">
      <GlassButtonGroup>
        <GlassButtonGroupItem reveal="返回">
          <HugeiconsIcon icon={ArrowLeft02Icon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
      <GlassButtonGroup>
        <GlassButtonGroupItem reveal="归档">
          <HugeiconsIcon icon={ArchiveIcon} />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem reveal="举报">
          <HugeiconsIcon icon={Flag02Icon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
      <GlassButtonGroup material="clear">
        <GlassButtonGroupItem reveal="稍后提醒">
          <HugeiconsIcon icon={Clock01Icon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
      <GlassMenu>
        <GlassButtonGroup>
          <GlassMenuTrigger asChild>
            <GlassButtonGroupItem aria-label="更多" className="lg-px-0">
              <HugeiconsIcon icon={EllipsisIcon} />
            </GlassButtonGroupItem>
          </GlassMenuTrigger>
        </GlassButtonGroup>
        <GlassMenuContent align="end">
          <GlassMenuItem>
            <HugeiconsIcon icon={MailOpenIcon} /> 标为已读
          </GlassMenuItem>
          <GlassMenuItem>
            <HugeiconsIcon icon={Tag01Icon} /> 加标签
          </GlassMenuItem>
          <GlassMenuItem>
            <HugeiconsIcon icon={BellOffIcon} /> 免打扰
          </GlassMenuItem>
          <GlassMenuSeparator />
          <GlassMenuItem destructive>
            <HugeiconsIcon icon={Delete02Icon} /> 删除
          </GlassMenuItem>
        </GlassMenuContent>
      </GlassMenu>
    </GlassButtonGroup>
  );
}

function SliderDemo() {
  const [value, setValue] = useState(62);
  return (
    <div className="lg-col-wide">
      <p className="lg-big"><GlassCounter value={value} /> <span className="lg-big-unit">%</span></p>
      <RangeSlider value={value} onChange={setValue} min={0} max={100} label="音量" showValue />
      <p className="lg-note">按住滑块：玻璃拇指会张开成放大镜。</p>
    </div>
  );
}

function SwitchDemo() {
  const [on, setOn] = useState(true);
  const [night, setNight] = useState(false);
  const [quiet, setQuiet] = useState(false);
  return (
    <div className="lg-col-wide">
      <div className={night ? 'lg-night on' : 'lg-night'}>
        <p>{night ? '夜晚模式' : '白天模式'}</p>
        <Switch checked={night} onChange={setNight} label="昼夜切换" size="lg" />
      </div>
      <Switch checked={on} onChange={setOn} label="新消息通知" description="有人@我时提醒我" />
      <Switch checked={quiet} onChange={setQuiet} label="上课免打扰" color="#30d158" />
    </div>
  );
}

function CheckboxDemo() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  const [c, setC] = useState(false);
  return (
    <div className="lg-col">
      <Checkbox checked={a} onChange={setA} label="参加周五班会" />
      <Checkbox checked={b} onChange={setB} label="带相机拍合影" color="#ff6b3d" />
      <Checkbox checked={c} onChange={setC} label="报名运动会接力" shape="circle" />
    </div>
  );
}

const DELIVERY_OPTIONS = [
  { value: 'standard', label: '普通报名' },
  { value: 'express', label: '加急审核' },
  { value: 'same-day', label: '当天截止' },
  { value: 'pickup', label: '现场报名（已结束）', disabled: true },
];

function SelectDemo() {
  const [value, setValue] = useState<string | null>(null);
  return (
    <div className="lg-col">
      <GlassSelect label="报名方式" placeholder="选一种方式" options={DELIVERY_OPTIONS} value={value} onValueChange={setValue} />
      <p className="lg-note">{value ? `已选：${DELIVERY_OPTIONS.find((o) => o.value === value)?.label}` : '点开看看：列表会从按钮里胀出来。'}</p>
    </div>
  );
}

function DropdownMenuDemo() {
  return (
    <GlassDropdownMenu>
      <GlassDropdownMenuTrigger>班级操作</GlassDropdownMenuTrigger>
      <GlassDropdownMenuContent>
        <GlassDropdownMenuItem>发公告</GlassDropdownMenuItem>
        <GlassDropdownMenuItem>新建活动</GlassDropdownMenuItem>
        <GlassDropdownMenuItem>导出名单</GlassDropdownMenuItem>
        <GlassDropdownMenuSeparator />
        <GlassDropdownMenuItem>设置</GlassDropdownMenuItem>
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  );
}

const REMIND_TIMES = [
  { id: 'hour', label: '一小时后', icon: AlarmClockIcon },
  { id: 'tonight', label: '今晚 8 点', icon: MoonIcon },
  { id: 'tomorrow', label: '明天早上', icon: SunriseIcon },
];

function PopoverDemo() {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <GlassPopover>
      <GlassPopoverTrigger>
        <HugeiconsIcon icon={AlarmClockIcon} />
        {REMIND_TIMES.find((t) => t.id === picked)?.label ?? '提醒我'}
      </GlassPopoverTrigger>
      <GlassPopoverContent>
        <GlassPopoverTitle>提醒我</GlassPopoverTitle>
        <GlassPopoverDescription>只提醒一次，之后不再打扰。</GlassPopoverDescription>
        <div className="lg-col-tight">
          {REMIND_TIMES.map(({ id, label, icon }) => (
            <GlassPopoverClose key={id} className="lg-justify-start" onClick={() => setPicked(id)}>
              <HugeiconsIcon icon={icon} />
              {label}
            </GlassPopoverClose>
          ))}
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );
}

function MenuDemo() {
  return (
    <GlassMenu>
      <GlassMenuTrigger aria-label="更多" className="lg-w-12">
        <HugeiconsIcon icon={EllipsisIcon} />
      </GlassMenuTrigger>
      <GlassMenuContent align="center">
        <GlassMenuItem>
          <HugeiconsIcon icon={HeartIcon} /> 收藏
        </GlassMenuItem>
        <GlassMenuItem>
          <HugeiconsIcon icon={Share08Icon} /> 分享
        </GlassMenuItem>
        <GlassMenuItem>
          <HugeiconsIcon icon={Download01Icon} /> 保存图片
        </GlassMenuItem>
        <GlassMenuSub>
          <GlassMenuSubTrigger>
            <HugeiconsIcon icon={FolderInputIcon} /> 移到
          </GlassMenuSubTrigger>
          <GlassMenuSubContent>
            <GlassMenuItem>收藏夹</GlassMenuItem>
            <GlassMenuItem>归档</GlassMenuItem>
            <GlassMenuItem>新建分组…</GlassMenuItem>
          </GlassMenuSubContent>
        </GlassMenuSub>
        <GlassMenuSeparator />
        <GlassMenuItem destructive>
          <HugeiconsIcon icon={Delete02Icon} /> 删除
        </GlassMenuItem>
      </GlassMenuContent>
    </GlassMenu>
  );
}

const SEARCH_LAYERS: GlassSearchLayer[] = [
  {
    value: 'apps',
    label: '功能',
    icon: <HugeiconsIcon icon={LayoutGridIcon} />,
    items: [
      { value: 'calendar', label: '日程', keywords: ['活动'] },
      { value: 'notes', label: '表白墙' },
      { value: 'music', label: '歌声墙', keywords: ['音乐'] },
      { value: 'album', label: '相册' },
    ],
  },
  {
    value: 'people',
    label: '成员',
    icon: <HugeiconsIcon icon={UsersIcon} />,
    items: [
      { value: 'qianzhi', label: '千栀', description: '超管' },
      { value: 'qian', label: '千', description: '超管' },
      { value: 'classmate', label: '同班同学', description: '13 班' },
    ],
  },
  {
    value: 'files',
    label: '文件',
    icon: <HugeiconsIcon icon={Folder01Icon} />,
    search: (query, signal) =>
      new Promise((resolve) => {
        const names = ['班会记录.md', '运动会名单.xlsx', '合影原图.zip', '黑板报草稿.pdf'];
        const id = setTimeout(
          () => resolve(names.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ value: n, label: n, description: '班级文件' }))),
          500,
        );
        signal.addEventListener('abort', () => clearTimeout(id));
      }),
  },
  {
    value: 'actions',
    label: '操作',
    icon: <HugeiconsIcon icon={ZapIcon} />,
    items: [
      { value: 'new-post', label: '发一条动态', keywords: ['发布'] },
      { value: 'new-event', label: '新建活动', keywords: ['创建'] },
      { value: 'quiet', label: '开启免打扰', keywords: ['安静'] },
    ],
  },
];

function SearchDemo() {
  const [picked, setPicked] = useState('');
  return (
    <div className="lg-col-wide">
      <GlassSearch
        label="站内搜索"
        placeholder="搜索动态"
        layers={SEARCH_LAYERS}
        onAction={(item) => setPicked(`${item.label}（${item.description ?? '已选'}）`)}
      />
      <p className="lg-note">{picked ? `选了：${picked}` : '空着等两秒，四个图层会像水滴一样冒出来。'}</p>
    </div>
  );
}

function InputDemo() {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  return (
    <div className="lg-col-wide">
      <GlassInput
        value={email}
        onValueChange={setEmail}
        placeholder="QQ 邮箱"
        start={<HugeiconsIcon icon={Mail01Icon} />}
        clearLabel="清空"
        aria-label="QQ 邮箱"
      />
      <GlassInput
        value={name}
        onValueChange={setName}
        placeholder="昵称"
        end=".班"
        clearLabel="清空"
        aria-label="昵称"
      />
      <p className="lg-note">{email || name ? '有字时，清空按钮会像水滴一样从末端脱开。' : '输点字试试清空按钮。'}</p>
    </div>
  );
}

function DialogDemo() {
  const [name, setName] = useState('小陈');
  return (
    <GlassDialog>
      <GlassDialogTrigger size="lg" icon={<HugeiconsIcon icon={PencilIcon} />} iconPosition="start">
        {name}
      </GlassDialogTrigger>
      <GlassDialogContent>
        <GlassDialogTitle>改昵称</GlassDialogTitle>
        <GlassDialogDescription>全班都会看到你的新昵称。</GlassDialogDescription>
        <form
          method="dialog"
          className="lg-form"
          onSubmit={(event) => setName(String(new FormData(event.currentTarget).get('name')).trim() || name)}
        >
          <input name="name" aria-label="昵称" defaultValue={name} required autoComplete="off" className="lg-dialog-input" />
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose type="submit" variant="solid">保存</GlassDialogClose>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}

const RULES = [
  { value: 'respect', title: '互相尊重', text: '不发人身攻击、不公开别人隐私，有不同意见好好说。' },
  { value: 'real', title: '真实友善', text: '表白墙可以匿名，但内容要真实、不造谣、不带节奏。' },
  { value: 'share', title: '分享快乐', text: '好听的歌、好看的照片、有意思的事，都可以贴出来。' },
  { value: 'help', title: '互相帮忙', text: '作业卡住了、活动缺人手，在群里喊一声就有人应。' },
];

function AccordionDemo() {
  return (
    <GlassAccordion className="lg-accordion">
      <div className="lg-accordion-nav">
        <GlassAccordionPrevious aria-label="上一条" />
        <GlassAccordionNext aria-label="下一条" />
      </div>
      <GlassAccordionList aria-label="班级公约">
        {RULES.map((rule) => (
          <GlassAccordionItem key={rule.value} value={rule.value}>
            <GlassAccordionTrigger>{rule.title}</GlassAccordionTrigger>
            <GlassAccordionContent>
              <p><span className="lg-strong">{rule.title}。</span> {rule.text}</p>
            </GlassAccordionContent>
          </GlassAccordionItem>
        ))}
      </GlassAccordionList>
      <GlassAccordionClose aria-label="收起" className="lg-accordion-close" />
    </GlassAccordion>
  );
}

const TOAST_NEWS = [
  { title: '活动已创建', description: '周五班会 · 14:30', action: '撤销' },
  { title: '消息已发送', description: '发给全班同学', action: '撤销' },
  { title: '新成员加入', description: '欢迎加入 13 班', action: '看看' },
];

function ToastDemo() {
  const [toaster] = useState(() => createToaster());
  const count = useRef(0);
  useEffect(() => () => void toaster.dismiss(), [toaster]);
  const notify = () => {
    const news = TOAST_NEWS[count.current++ % TOAST_NEWS.length];
    toaster(news.title, { description: news.description, action: { label: news.action } });
  };
  return (
    <div className="lg-col">
      <GlassButton size="lg" icon={<HugeiconsIcon icon={Notification01Icon} />} iconPosition="start" onClick={notify}>
        发一条通知
      </GlassButton>
      <GlassToaster toaster={toaster} title="通知" />
      <p className="lg-note">点一下，右上角会冒出玻璃通知；多点几次会叠起来。</p>
    </div>
  );
}

function DateReelDemo() {
  const label = useRef(`datereel-${Math.random().toString(36).slice(2)}`).current;
  const [send] = useState(createDateInputController);
  const [value, setValue] = useState<string | null>(null);
  // 点按激活守卫：上游转盘会截获滚轮与触摸（wheel 一律 preventDefault），
  // 默认不接手，页面正常滚动；点一下转盘区后再拨动。
  const [reelActive, setReelActive] = useState(false);
  const when = value ? new Date(value) : null;
  return (
    <div className="lg-col">
      <span id={label} className="lg-sr-only">活动时间</span>
      <div className="lg-reel-guard">
        <GlassDateReel aria-labelledby={label} controller={send} defaultValue={atDays(1)} minuteStep={5} onValueChange={setValue} />
        {!reelActive && (
          <button type="button" className="lg-reel-guard-veil" onClick={() => setReelActive(true)} aria-label="点按激活日期转盘">
            <span className="lg-reel-guard-hint">点一下激活转盘</span>
          </button>
        )}
      </div>
      <div className="lg-row">
        <GlassButton size="sm" material="tinted" className="lg-tint-orange" onClick={() => send.setValue(atDays(0, new Date().getHours() + 1))}>
          一小时后
        </GlassButton>
        <GlassButton size="sm" onClick={() => send.setValue(atDays(1))}>明天 9:00</GlassButton>
        <GlassButton size="sm" material="tinted" className="lg-tint-purple" onClick={() => send.setValue(atDays(7))}>下周今天</GlassButton>
      </div>
      <p aria-live="polite" className="lg-note">
        {when ? when.toLocaleString('zh-CN', { weekday: 'long', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
      </p>
    </div>
  );
}

const CAROUSEL_SLIDES = [
  { wall: '#F6EDDC', table: '#EADCC2', plate: '#FBF7EC', title: '春游', note: '油菜花田边' },
  { wall: '#B5302F', table: '#9E2828', plate: '#CC4A45', title: '运动会', note: '接力最后一棒' },
  { wall: '#CFE5EE', table: '#B9D5E1', plate: '#E8F3F7', title: '海边', note: '暑假合影' },
  { wall: '#26262A', table: '#1B1B1D', plate: '#3A3A3F', title: '晚自习', note: '台灯下的教室' },
  { wall: '#F4D58D', table: '#E8C26E', plate: '#FAE6B4', title: '秋游', note: '银杏大道' },
];

function CarouselDemo() {
  return (
    <GlassCarousel aria-label="班级瞬间" interval={3000} defaultPage={1} slideSize="min(72vw, 300px)">
      <GlassCarouselSlides bend>
        {CAROUSEL_SLIDES.map((slide) => (
          <GlassCarouselItem key={slide.title}>
            <article className="lg-slide-card">
              <div className="lg-slide-art" style={{ background: slide.wall }}>
                <span className="lg-slide-table" style={{ background: slide.table }} />
                <span className="lg-slide-plate" style={{ background: slide.plate }} />
                <span className="lg-slide-sun" />
              </div>
              <h4 className="lg-slide-title">{slide.title}</h4>
              <p className="lg-slide-note">{slide.note}</p>
            </article>
          </GlassCarouselItem>
        ))}
      </GlassCarouselSlides>
      <GlassCarouselControls className="lg-carousel-controls">
        <GlassCarouselPlay />
        <GlassCarouselIndicators />
      </GlassCarouselControls>
    </GlassCarousel>
  );
}

const SWEEP_GREEN = ['#009646', '#35ba00', '#8ceb5a', '#c4ff78'];

function SweepDemo() {
  const [paid, setPaid] = useState(false);
  const [order, setOrder] = useState(0);
  return (
    <div className="lg-col">
      <p className="lg-big">{paid ? '已报名' : '班费 ¥48.00'}</p>
      <GlassActionButton
        resetKey={order}
        size="lg"
        material="tinted"
        className="lg-tint-dark"
        pendingLabel="提交中"
        successLabel="已报名"
        onAction={() => new Promise((done) => setTimeout(done, 600))}
        icon={<HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />}
        sweep={{ from: 'center', colors: SWEEP_GREEN, change: () => setPaid(true) }}
      >
        交班费
      </GlassActionButton>
      <p className="lg-note">
        {paid ? (
          <button type="button" className="lg-link" onClick={() => { setPaid(false); setOrder((n) => n + 1); }}>
            回到缴费页
          </button>
        ) : (
          '成功后一道绿波会扫过整页，页面随之翻过去。'
        )}
      </p>
    </div>
  );
}

const SECTIONS: { name: string; en: string; desc: string; demo: () => ReactNode }[] = [
  { name: '按钮', en: 'GlassButton', desc: '按下去会鼓起来，松开弹回；透过玻璃能看到后面的颜色在弯曲。', demo: () => <ButtonDemo /> },
  { name: '动作按钮', en: 'GlassActionButton', desc: '点一下箭头水滴融进按钮，异步完成后再变回文字。', demo: () => <ActionButtonDemo /> },
  { name: '分段切换', en: 'GlassTabs', desc: '选中的那一段会像放大镜一样滑过去，数字跟着滚动。', demo: () => <TabsDemo /> },
  { name: '徽章', en: 'GlassBadge', desc: '一个字稳稳贴在玻璃里，适合贴在卡片角上当“新”标记；字太长放不下时才会流动。', demo: () => <BadgeDemo /> },
  { name: '滑动确认', en: 'GlassSlideToConfirm', desc: '把玻璃滑块拖到头才确认，重要操作不会误触。', demo: () => <SlideToConfirmDemo /> },
  { name: '玻璃卡片', en: 'GlassCard', desc: '卡片边缘会折弯后面滑过的颜色条，像真玻璃一样。', demo: () => <CardDemo /> },
  { name: '按钮组', en: 'GlassButtonGroup', desc: '几个操作共用一块玻璃，图标悬停时才露出文字。', demo: () => <ButtonGroupDemo /> },
  { name: '滑杆', en: 'RangeSlider', desc: '拖动时玻璃拇指张开成放大镜，数值跟着滚动。', demo: () => <SliderDemo /> },
  { name: '开关', en: 'Switch', desc: '拨过去时旋钮胀成一颗透明透镜；第一个能切换昼夜。', demo: () => <SwitchDemo /> },
  { name: '复选框', en: 'Checkbox', desc: '玻璃盖子下的勾，点一下盖子会鼓起来再落下。', demo: () => <CheckboxDemo /> },
  { name: '下拉选择', en: 'GlassSelect', desc: '列表从按钮里胀出来，中间像脖子一样拉长再弹回。', demo: () => <SelectDemo /> },
  { name: '下拉菜单', en: 'GlassDropdownMenu', desc: '一整组操作从触发器里胀出来，共用一块玻璃。', demo: () => <DropdownMenuDemo /> },
  { name: '气泡浮层', en: 'GlassPopover', desc: '按钮在原地展开成浮层，选完再折回按钮里。', demo: () => <PopoverDemo /> },
  { name: '菜单', en: 'GlassMenu', desc: '带子菜单、分组与危险项的完整菜单，玻璃从按钮里长出来。', demo: () => <MenuDemo /> },
  { name: '搜索', en: 'GlassSearch', desc: '同时在多个图层里找；空着等一会儿，图层会像水滴一样冒出来。', demo: () => <SearchDemo /> },
  { name: '输入框', en: 'GlassInput', desc: '磨砂玻璃输入框；有字时清空按钮像水滴一样从末端脱开。', demo: () => <InputDemo /> },
  { name: '弹窗', en: 'GlassDialog', desc: '整页变暗，一块磨砂玻璃升起来；回车保存、Esc 关闭。', demo: () => <DialogDemo /> },
  { name: '手风琴', en: 'GlassAccordion', desc: '点一个药丸，它长成卡片，其他的给它让地方。', demo: () => <AccordionDemo /> },
  { name: '通知', en: 'GlassToaster', desc: '玻璃通知从右上角冒出来，叠在最新的后面，点开是一张列表。', demo: () => <ToastDemo /> },
  { name: '日期转盘', en: 'GlassDateReel', desc: '拨动滚轮选日期时间，拨过头会像皮筋一样弹回来。', demo: () => <DateReelDemo /> },
  { name: '轮播', en: 'GlassCarousel', desc: '拖一拖、划一划，中间那张最大最亮，两边的小一点暗一点。', demo: () => <CarouselDemo /> },
  { name: '扫页转场', en: 'sweepPage', desc: '成功后一道彩色波浪扫过整页，页面在波浪后面翻过去。', demo: () => <SweepDemo /> },
];

export default function LiquidGlass() {
  const { guest } = useAuth();
  return (
    <div className="lg-page">
      <GlassStyles />
      <BackButton fallback={guest ? '/home' : '/explore'} />
      <LargeTitleBar
        title="液态玻璃"
        subtitle="22 个 WebGL 液态玻璃组件，点一点试试。"
        eyebrow="LIQUID GLASS"
        headerClassName="lg-heading"
      />
      <p className="lg-intro">
        来源：GitHub 项目 bilalgursen/liquid-glass（MIT 许可证），源码原样放在 src/components/liquid-glass/。
        演示只用本地静态数据，不连后端。玻璃很吃性能，每组只在滑到附近时才渲染，滑走就卸载。
      </p>
      <div className="lg-list">
        {SECTIONS.map((section, i) => (
          <Demo key={section.en} index={i + 1} name={section.name} en={section.en} desc={section.desc}>
            {section.demo()}
          </Demo>
        ))}
      </div>
      <p className="lg-foot">网页版独有：这是 React + WebGL 组件，原生 App 版做不了，也不上 App。</p>
    </div>
  );
}
