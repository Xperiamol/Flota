import { tr } from '../../utils/tr.mjs'
import { useEffect, useRef } from 'react';
import { Box, ButtonBase, useTheme } from '@mui/material';
import HideIcon from '@mui/icons-material/VisibilityOffOutlined';
import { useStore } from '../../store/useStore';
import { keepUserChoice } from '../../utils/holiday.mjs';
import { notifyInfo } from '../../utils/notify';

const FALL = 56; // 雪只在输入框上沿这么高的范围里飘，不往正文里铺

// 固定种子：雪的形状每次一样，不会一重绘就跳
const seeded = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const flakeRandom = seeded(25);
const FLAKES = Array.from({ length: 22 }, () => ({
  x: flakeRandom(), radius: 0.7 + flakeRandom() ** 2 * 1.6,
  speed: 0.09 + flakeRandom() * 0.09, phase: flakeRandom(), alpha: 0.45 + flakeRandom() * 0.5,
}));
const driftRandom = seeded(12);
const DRIFT = Array.from({ length: 48 }, driftRandom);

/** 从一个角往里长的霜：角上密，越往里越稀 */
const frost = (seed) => {
  const random = seeded(seed);
  const dots = Array.from({ length: 260 }, () => {
    const reach = random() * random();
    const angle = random() * Math.PI / 2;
    return [Math.cos(angle) * reach * 92, Math.sin(angle) * reach * 46, 0.35 + random() * 0.7, (1 - reach) * (0.25 + random() * 0.6)];
  });
  const branches = [];
  for (let i = 0; i < 9; i++) {
    const angle = (i + random()) / 9 * Math.PI / 2;
    const length = 12 + random() * 22;
    const end = [Math.cos(angle) * length, Math.sin(angle) * length * 0.7];
    branches.push([0, 0, ...end]);
    for (const t of [0.45, 0.7]) {
      for (const turn of [-0.8, 0.8]) {
        const reach = length * 0.22 * (1 - t * 0.5);
        const from = [end[0] * t, end[1] * t];
        branches.push([...from, from[0] + Math.cos(angle + turn) * reach, from[1] + Math.sin(angle + turn) * 0.7 * reach]);
      }
    }
  }
  return { dots, branches };
};
const CORNERS = [frost(3), frost(8)];

function paintFrost(context, { dots, branches }, originX, originY, dirX, dirY, color, alpha) {
  context.fillStyle = color;
  for (const [x, y, radius, strength] of dots) {
    context.globalAlpha = strength * 0.55 * alpha;
    context.beginPath();
    context.arc(originX + x * dirX, originY + y * dirY, radius, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 0.3 * alpha;
  context.strokeStyle = color;
  context.lineWidth = 0.6;
  context.beginPath();
  for (const [x1, y1, x2, y2] of branches) {
    context.moveTo(originX + x1 * dirX, originY + y1 * dirY);
    context.lineTo(originX + x2 * dirX, originY + y2 * dirY);
  }
  context.stroke();
}

function paint(context, width, height, radius, time, dark) {
  const r = Math.min(radius, height / 2);
  // 上沿在 x 处的高度（跟着圆角走）
  const edge = (x) => {
    const dx = x < r ? r - x : x > width - r ? x - (width - r) : 0;
    return r - Math.sqrt(Math.max(0, r * r - dx * dx));
  };
  const ice = dark ? '#D5E2EA' : '#8FA9B8';

  context.save();
  context.beginPath();
  context.roundRect(0, 0, width, height, r);
  context.clip();
  paintFrost(context, CORNERS[0], width, 0, -1, 1, ice, 1);
  paintFrost(context, CORNERS[1], 0, height, 1, -1, ice, 0.8);
  context.restore();

  context.fillStyle = dark ? '#E9EDF0' : '#93A9B6';
  for (const flake of FLAKES) {
    const progress = (time * flake.speed + flake.phase) % 1;
    const x = flake.x * width + Math.sin((progress * 2.5 + flake.phase) * 2 * Math.PI) * 7;
    const y = -FALL + progress * (FALL + edge(Math.max(0, Math.min(width, x))));
    context.globalAlpha = flake.alpha * Math.min(1, progress * 2.2, (1 - progress) * 12);
    context.beginPath();
    context.arc(x, y, flake.radius, 0, Math.PI * 2);
    context.fill();
  }

  // 积雪：二十秒左右积满，厚薄不匀
  const linear = Math.min(1, Math.max(0, time / 20));
  const grown = 0.2 + 0.8 * (1 - (1 - linear) ** 2);
  const bumps = Math.max(8, Math.min(DRIFT.length - 2, Math.round(width / 42)));
  const depth = (x) => {
    const position = x / width * bumps;
    const i = Math.min(bumps, Math.max(0, Math.floor(position)));
    const fraction = Math.min(1, Math.max(0, position - i));
    const t = fraction * fraction * (3 - 2 * fraction);
    const bump = DRIFT[i] + (DRIFT[i + 1] - DRIFT[i]) * t;
    const ends = Math.max(0, Math.min(1, x / (r * 1.4), (width - x) / (r * 1.4)));
    return 8 * grown * (0.3 + 0.7 * bump) * ends;
  };
  const xs = [];
  for (let x = r * 0.25; x < width - r * 0.25; x += 3) xs.push(x);
  if (xs.length < 2) return;
  const top = () => xs.forEach((x, i) => context[i ? 'lineTo' : 'moveTo'](x, edge(x) - depth(x)));
  context.globalAlpha = 1;
  context.fillStyle = dark ? '#E9EDF0' : '#EAF1F5'; // 浅色下带一点冷调，白底上才看得出厚度
  context.beginPath();
  top();
  for (let i = xs.length - 1; i >= 0; i--) context.lineTo(xs[i], edge(xs[i]) + 1);
  context.fill();
  if (!dark) {
    // 只描上沿：连底边一起描会像套了双线框
    context.strokeStyle = '#AEC0CA';
    context.lineWidth = 0.8;
    context.beginPath();
    top();
    context.stroke();
  }
}

function Trim() {
  const dark = useTheme().palette.mode === 'dark';
  const canvasRef = useRef(null);
  const elapsed = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas.parentElement.parentElement; // 输入框本体
    const context = canvas.getContext('2d');
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previous = 0;

    const draw = () => {
      const width = host.offsetWidth;
      const height = host.offsetHeight;
      if (!width || !height) return; // 所在页面没显示
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round((height + FALL) * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round((height + FALL) * scale);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height + FALL}px`;
      }
      context.setTransform(scale, 0, 0, scale, 0, FALL * scale);
      context.clearRect(0, -FALL, width, height + FALL);
      paint(context, width, height, parseFloat(getComputedStyle(host).borderTopLeftRadius) || 0,
        media.matches ? 60 : elapsed.current, dark);
    };
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      if (previous && now - previous < 32) return; // 30 帧足够
      if (host.offsetWidth) elapsed.current += previous ? Math.min(0.1, (now - previous) / 1000) : 0;
      previous = now;
      draw();
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (media.matches) draw(); else frame = requestAnimationFrame(tick);
    };
    const resize = new ResizeObserver(draw);
    resize.observe(host);
    media.addEventListener('change', restart);
    restart();
    return () => { cancelAnimationFrame(frame); resize.disconnect(); media.removeEventListener('change', restart); };
  }, [dark]);

  const dismiss = async () => {
    try {
      await window.electronAPI?.settings?.set('christmasMode', false);
    } catch (error) {
      console.error('关闭圣诞模式失败:', error);
    }
    keepUserChoice();
    useStore.getState().setChristmasMode(false);
    notifyInfo(tr('圣诞装饰已收起，可以在设置里重新打开'));
  };

  return (
    <Box data-winter-trim sx={{ position: 'absolute', inset: -1, pointerEvents: 'none', '@media print': { display: 'none' } }}>
      <Box component="canvas" ref={canvasRef} aria-hidden="true" sx={{ position: 'absolute', left: 0, top: -FALL }} />
      <ButtonBase aria-label={tr('收起圣诞装饰')} title={tr('收起圣诞装饰')} onClick={dismiss}
        sx={{
          position: 'absolute', top: -23, right: 4, width: 20, height: 20, borderRadius: '50%', pointerEvents: 'auto',
          bgcolor: 'background.paper', border: 1, borderColor: 'divider', color: 'text.secondary',
          '&:hover': { color: 'text.primary' },
          // 平时不露出来：输入框自己常有一个 ×，两个叠在一起分不清点哪个。
          // 悬停或键盘聚焦到输入框时才出现；延迟隐藏，鼠标才来得及移上来。
          opacity: 0, transition: 'opacity 150ms ease 600ms',
          '*:hover > [data-winter-trim] > &, *:focus-within > [data-winter-trim] > &': { opacity: 1, transitionDelay: '0ms' },
        }}>
        <HideIcon sx={{ fontSize: 12 }} />
      </ButtonBase>
    </Box>
  );
}

/** 圣诞装饰只挂在输入框上：放进 position: relative 的输入框里作为直接子元素 */
export default function WinterTrim() {
  return useStore((state) => state.christmasMode) ? <Trim /> : null;
}
