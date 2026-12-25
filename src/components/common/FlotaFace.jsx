import { useEffect, useRef, useState } from 'react'
import { Box } from '@mui/material'
import { keyframes } from '@mui/system'

// 只有眼睛和嘴，坐标以 24×24 为准（与手机端 FlotaFace.kt 用同一组数）。
// 眼睛是一段拱形：eye 为 0 时两脚并拢，看着是竖着的一点；张开就是笑眼，中间过程始终对称。
const CALM = { eye: 0, foot: 1.3, bend: -5.2, mouth: 1.7, smile: 1.5, mouthAlpha: 1, x: 0, y: 0, tilt: 0 }
const ARCHED = { eye: 1.7, foot: 0.7, bend: -3.2 }
const MOODS = {
  calm: CALM,
  attentive: { ...CALM, foot: 1.6, bend: -6.4, mouth: 1.5, smile: 1.1, x: 1.3 },
  thinking: { ...CALM, mouth: 1, smile: 0, mouthAlpha: 0, y: -1.8 },
  happy: { ...CALM, ...ARCHED, mouth: 2.2, smile: 2.6 },
  curious: { ...CALM, foot: 1.6, bend: -6.4, mouth: 0.4, smile: 0, x: 0.8, y: -0.4, tilt: 12 },
  wink: { ...CALM, mouth: 2, smile: 2.2, tilt: -10, wink: true },
  surprised: { ...CALM, foot: 2, bend: -8, mouth: 0.3, smile: 0, y: -0.6 },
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

const REACTIONS = ['happy', 'wink', 'surprised']
const HOPS = {
  happy: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'translateY(-32%) scale(0.94, 1.08)' }, { transform: 'scale(1.08, 0.92)' }, { transform: 'none' }],
  wink: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(3deg)' }, { transform: 'none' }],
  surprised: [{ transform: 'scale(1.14, 0.82)' }, { transform: 'translateY(-14%) scale(1.1)' }, { transform: 'scale(0.97)' }, { transform: 'none' }],
  whirl: [{ transform: 'none' }, { transform: 'rotate(720deg)' }],
}

/** 戳一下的反应：每次不同；连着戳几下会转晕，再笑出来 */
function usePoke(ref) {
  const [mood, setMood] = useState(null)
  const poke = useRef({ count: 0, streak: 0, last: 0, timer: 0 }).current
  useEffect(() => () => clearTimeout(poke.timer), [poke])
  const settle = (next, delay) => {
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
export default function FlotaFace({ mood: usual = 'calm', size = 28, playful = false, sx }) {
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
  const mouth = arc(12 + face.x - face.mouth, mouthY, 12 + face.x + face.mouth, mouthY, face.smile)
  const eyeMotion = mood === 'thinking' ? `${wander} 900ms ease-in-out infinite alternate`
    : face.eye === 0 ? `${blink} 5.5s linear infinite` : 'none'
  return (
    <Box
      component="svg" ref={ref} viewBox="0 0 24 24" aria-hidden="true" onClick={playful ? react : undefined}
      sx={(theme) => ({
        width: size, height: size, flexShrink: 0, borderRadius: '50%', fill: 'none',
        color: 'primary.main', bgcolor: `color-mix(in srgb, ${theme.palette.primary.main} 14%, transparent)`,
        stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', cursor: playful ? 'pointer' : undefined,
        '& path, & g': { transition: 'd 260ms ease-out, opacity 180ms ease-out, transform 260ms ease-out' },
        '@media (prefers-reduced-motion: no-preference)': { '& .eyes': { animation: eyeMotion } },
        ...sx,
      })}
    >
      <g style={{ transform: `rotate(${face.tilt}deg)`, transformOrigin: '12px 12px' }}>
        <g className="eyes" style={{ transformOrigin: `12px ${eyeY}px` }}>
          {eyes.map((d, index) => <path key={index} style={{ d: `path("${d}")` }} strokeWidth={2} />)}
        </g>
        <path style={{ d: `path("${mouth}")`, opacity: face.mouthAlpha }} strokeWidth={1.5} />
      </g>
    </Box>
  )
}
