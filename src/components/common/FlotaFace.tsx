import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Box } from '@mui/material'
import { keyframes } from '@mui/system'

// 坐标以 24×24 为准（与手机端 FlotaFace.kt 用同一组数），换表情时每条线都变形过去。
// 眼睛是一段拱形：eye 为 0 时两脚并拢，看着是竖着的一点；张开就是笑眼，中间过程始终对称。
// open 是嘴张开多少；slope 大于 0 时眉头抬起（发愁）；extra 是脸旁边的小点缀。
const CALM = {
  eye: 0, foot: 1.3, bend: -5.2, mouth: 1.7, smile: 1.5, open: 0, mouthAlpha: 1, x: 0, y: 0, tilt: 0,
  brow: 0, browY: 0, slope: 0, blush: 0,
}
const ARCHED = { eye: 1.7, foot: 0.7, bend: -3.2 }
const ALERT = { foot: 1.6, bend: -6.4 }
const MOODS = {
  calm: CALM,
  attentive: { ...CALM, mouth: 1.7, smile: 1.4, x: 1.3, brow: 1, browY: 0.3 },
  thinking: { ...CALM, mouth: 1, smile: 0, mouthAlpha: 0, y: -1.8 },
  happy: { ...CALM, ...ARCHED, mouth: 2.2, smile: 2.6, blush: 1 },
  curious: { ...CALM, ...ALERT, mouth: 0.4, smile: 0, x: 0.8, y: -0.4, tilt: 12, brow: 1, browY: -0.8, extra: 'question' },
  wink: { ...CALM, mouth: 2, smile: 2.2, tilt: -10, wink: true, blush: 0.6, extra: 'spark' },
  surprised: { ...CALM, foot: 2, bend: -8, mouth: 1, smile: -1.4, open: 3.6, y: -0.6, brow: 1, browY: -1.2 },
  worried: { ...CALM, mouth: 1.5, smile: -1.5, y: 0.4, brow: 1, slope: 0.8, extra: 'sweat' },
  sorry: { ...CALM, eye: 1.5, foot: 0, bend: 1.3, mouth: 1.6, smile: -1.6, y: 0.5, brow: 1, slope: 0.9 },
  proud: { ...CALM, ...ARCHED, mouth: 2.5, smile: 2.4, tilt: -6, blush: 1, extra: 'spark' },
  cheer: { ...CALM, ...ARCHED, mouth: 2.5, smile: 0.4, open: 5, y: -0.8, blush: 1, extra: 'stars' },
  love: { ...CALM, ...ARCHED, mouth: 2, smile: 2.4, tilt: 6, blush: 1, extra: 'heart' },
  sleepy: { ...CALM, eye: 1.6, foot: 0, bend: 1.6, mouth: 0.8, smile: 0.5, y: 0.8, tilt: 5, extra: 'zzz' },
}

// 点缀压在脸的右上角。颜色各有所指，不跟主题色走
const STAR = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`
const EXTRAS = {
  spark: { fill: '#eba72c', d: STAR(21, 4, 3.6) },
  stars: { fill: '#eba72c', d: STAR(21, 3.6, 3.4) + STAR(2.6, 6.4, 2.4) },
  heart: { fill: '#ea6377', d: 'M21 7.4C18.4 5.6 17.6 4.4 17.6 3.1A1.75 1.75 0 0 1 21 2.4A1.75 1.75 0 0 1 24.4 3.1C24.4 4.4 23.6 5.6 21 7.4Z' },
  sweat: { fill: '#4a9fe0', d: 'M20.6 2.2C22 4.3 22.6 5.3 22.6 6.3A2 2 0 0 1 18.6 6.3C18.6 5.3 19.2 4.3 20.6 2.2Z' },
  question: { line: true, d: 'M19.6 2.4A1.7 1.7 0 1 1 21.3 4.3V5.2M21.3 7.4V7.5' },
  zzz: { line: true, d: 'M17.4 4H20L17.4 7.2H20M21 0.4H23.2L21 3H23.2' },
}

const arc = (x0, y0, x1, y1, bend) => `M${x0} ${y0}Q${(x0 + x1) / 2} ${(y0 + y1) / 2 + bend} ${x1} ${y1}`

const wander = keyframes`
  from { transform: translateX(-1.6px); }
  to { transform: translateX(1.6px); }
`
const blink = keyframes`
  0%, 96%, 100% { transform: scaleY(1); }
  98% { transform: scaleY(0.05); }
`
const pop = keyframes`
  0% { transform: scale(0); opacity: 0; }
  60% { transform: scale(1.25); opacity: 1; }
  100% { transform: scale(1); }
`
const drift = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-1.4px); }
`

const REACTIONS = ['happy', 'wink', 'surprised', 'love', 'cheer']
const HOPS = {
  happy: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'translateY(-32%) scale(0.94, 1.08)' }, { transform: 'scale(1.08, 0.92)' }, { transform: 'none' }],
  wink: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(3deg)' }, { transform: 'none' }],
  surprised: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'translateY(-14%) scale(1.1)' }, { transform: 'scale(0.97)' }, { transform: 'none' }],
  love: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'scale(1.16)' }, { transform: 'scale(0.98)' }, { transform: 'scale(1.08)' }, { transform: 'none' }],
  cheer: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'translateY(-34%) rotate(-8deg)' }, { transform: 'translateY(0) scale(1.08, 0.92)' }, { transform: 'translateY(-16%) rotate(8deg)' }, { transform: 'none' }],
  whirl: [{ transform: 'none' }, { transform: 'rotate(720deg)' }],
}

/** 戳一下的反应：每次不同；连着戳几下会转晕，再笑出来 */
function usePoke(ref: RefObject<Element | null>) {
  const [mood, setMood] = useState(null)
  const poke = useRef({ count: 0, streak: 0, last: 0, timer: 0 as unknown as ReturnType<typeof setTimeout> }).current
  useEffect(() => () => clearTimeout(poke.timer), [poke])
  const settle = (next: () => void, delay: number) => {
    clearTimeout(poke.timer)
    poke.timer = setTimeout(next, delay)
  }
  const react = () => {
    const now = Date.now()
    poke.streak = now - poke.last < 700 ? poke.streak + 1 : 1
    poke.last = now
    const dizzy = poke.streak >= 4
    const reaction = dizzy ? 'surprised' : REACTIONS[poke.count++ % REACTIONS.length]
    setMood(reaction)
    ref.current?.getAnimations().forEach((animation) => animation.cancel())
    ref.current?.animate(HOPS[dizzy ? 'whirl' : reaction], { duration: dizzy ? 760 : 520, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
    if (dizzy) {
      poke.streak = 0
      settle(() => { setMood('happy'); settle(() => setMood(null), 1100) }, 760)
    } else settle(() => setMood(null), 1100)
  }
  return [mood, react]
}

/** Flota 的表情；换表情时线条直接变形过去。playful 时点它会有反应。 */
interface FlotaFaceProps {
  mood?: keyof typeof MOODS
  size?: number
  playful?: boolean
  sx?: object
}

export default function FlotaFace({ mood: usual = 'calm', size = 28, playful = false, sx }: FlotaFaceProps) {
  const ref = useRef(null)
  const [reaction, react] = usePoke(ref)
  const mood = reaction || usual
  const face = MOODS[mood]
  const eyeY = 10.8 + face.y
  const mouthY = 15.6 + face.y / 2
  const eyes = [-1, 1].map((side) => {
    const x = 12 + side * 3.6 + face.x
    const { eye, foot, bend } = side === 1 && face.wink ? ARCHED : face
    return arc(x - eye, eyeY + foot, x + eye, eyeY + foot, bend)
  })
  const brows = [-1, 1].map((side) => {
    const x = 12 + side * 3.9 + face.x
    const y = eyeY - 4.1 + face.browY
    return arc(x - side * 1.4, y - face.slope, x + side * 1.4, y + face.slope, -0.7)
  })
  const [left, right] = [12 + face.x - face.mouth, 12 + face.x + face.mouth]
  // 上下唇各一条弧，闭着时重合成一条线
  const mouth = `M${left} ${mouthY}Q${12 + face.x} ${mouthY + face.smile} ${right} ${mouthY}Q${12 + face.x} ${mouthY + face.smile + face.open} ${left} ${mouthY}Z`
  const extra = EXTRAS[face.extra]
  const eyeMotion = mood === 'thinking' ? `${wander} 900ms ease-in-out infinite alternate`
    : face.eye === 0 ? `${blink} 5.5s linear infinite` : 'none'
  return (
    <Box
      component="svg" ref={ref} viewBox="0 0 24 24" aria-hidden="true" onClick={playful ? react : undefined}
      sx={(theme) => ({
        width: size, height: size, flexShrink: 0, borderRadius: '50%', fill: 'none', overflow: 'visible',
        color: 'primary.main', bgcolor: `color-mix(in srgb, ${theme.palette.primary.main} 14%, transparent)`,
        stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', cursor: playful ? 'pointer' : undefined,
        '& path, & g': { transition: 'd 260ms ease-out, opacity 180ms ease-out, transform 260ms ease-out' },
        '@media (prefers-reduced-motion: no-preference)': { '& .eyes': { animation: eyeMotion },
          '& .extra': { animation: `${pop} 320ms cubic-bezier(0.2, 0, 0, 1) both, ${drift} 1.8s 400ms ease-in-out 3` },
        },
        ...sx,
      })}
    >
      <g style={{ transform: `rotate(${face.tilt}deg)`, transformOrigin: '12px 12px' }}>
        <g className="eyes" style={{ transformOrigin: `12px ${eyeY}px` }}>
          {eyes.map((d, index) => <path key={index} style={{ d: `path("${d}")` }} strokeWidth={2} />)}
        </g>
        {brows.map((d, index) => <path key={index} style={{ d: `path("${d}")`, opacity: face.brow }} strokeWidth={1.2} />)}
        {[-1, 1].map((side) => (
          <ellipse key={side} cx={12 + side * 6 + face.x} cy={14.4 + face.y} rx={1.7} ry={1.1} stroke="none" fill="#f0776a"
            style={{ opacity: face.blush * 0.45, transition: 'opacity 260ms ease-out' }} />
        ))}
        <path style={{ d: `path("${mouth}")`, opacity: face.mouthAlpha }} fill="currentColor" strokeWidth={1.5} />
      </g>
      {extra && (
        <path key={face.extra} className="extra" d={extra.d} style={{ transformOrigin: '20.5px 5px' }}
          {...(extra.line ? { strokeWidth: 1.4 } : { fill: extra.fill, stroke: 'none' })} />
      )}
    </Box>
  )
}
