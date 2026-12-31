import { tr } from '../../utils/tr.ts'
import type { CSSProperties } from 'react'
import type { Editor } from '@tiptap/core'
import { useTheme } from '@mui/material/styles'
import { glassSx } from '../../styles/materials'
import { createTodo } from '../../api/todoAPI'
import React, { useEffect, useRef, useState, useMemo } from 'react'
import { PlayArrowRounded, PauseRounded, MoreHorizRounded, NotesRounded } from '@mui/icons-material'
import { urlToWav } from '../../utils/audioCodec'
import './RecordingPlayer.css'

const clock = (t: number) => [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':')
let playing: HTMLAudioElement | null | undefined
interface RecordingPlayerProps {
  src: string
  originalSrc?: string
  selected?: boolean
  editor?: Editor | null
  getPos?: () => number
  nodeSize?: number
  onContextMenu?: (event: any) => void
  showAudioTranscription?: boolean
  previewTheme?: any
}

export default function RecordingPlayer({ src, originalSrc, selected, editor, getPos, nodeSize, onContextMenu, showAudioTranscription = true, previewTheme }: RecordingPlayerProps) {
  const theme = useTheme()
  const material = previewTheme || theme
  const audio = useRef<HTMLAudioElement>()
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(0)
  const [active, setActive] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [doc, setDoc] = useState<any>(null)
  const [expanded, expand] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const [tab, choose] = useState(tr('全文'))
  const [saved, mark] = useState<Record<number, boolean>>({})
  const groups = useMemo(() => {
    const cues = doc?.segments || []
    return {
      全文: cues,
      要点: cues.filter(s => /结论|决定|重点|关键|确认|总结|最终|计划|风险|decision|summary|important/i.test(s.text)).slice(0,8),
      待办: cues.filter(s => /需要|记得|待办|跟进|提交|安排|截止|提醒|负责|完成|todo|follow up|deadline/i.test(s.text))
    }
  }, [doc])
  async function addTask(cue: any) {
    mark(prev => ({...prev,[cue.startMs]:true}))
    try {
      await createTodo({content:cue.text,description:tr('原声 ') + clock(cue.startMs/1000) + tr('\n\n![录音](') + path + ')'})
    } catch {
      mark(prev => ({...prev,[cue.startMs]:false}))
      report(tr('添加待办失败'))
    }
  }
  const [error, report] = useState('')
  const path = (originalSrc || src).replace(/^app:\/\//, '')
  const api = window.electronAPI
  const local = /^audio\/[\w.-]+$/.test(path)
  useEffect(() => {
    const a = audio.current
    let live = true
    const load = () => local && showAudioTranscription && api?.audio?.getTranscript?.(path).then(d => {
      if (live && d) setDoc(prev => prev?.revision >= d.revision ? prev : d)
    }).catch(() => {})
    load()
    const unsubscribe = api?.sync?.onSyncComplete?.(load)
    const refresh = e => {
      if (showAudioTranscription && e.detail?.audio === path) setDoc(e.detail)
    }
    window.addEventListener('flota-transcript', refresh)
    return () => {
      unsubscribe?.()
      window.removeEventListener('flota-transcript', refresh)
      live = false
      a.pause()
      if (playing === a) playing = null
    }
  }, [path, showAudioTranscription])
  function play(start?: number) {
    const a = audio.current
    if (playing && playing !== a) playing.pause()
    playing = a
    if (start != null) { a.currentTime = start; setTime(start) }
    report('')
    a.play().catch(e => { if (e.name !== 'AbortError') report(tr('无法播放，请检查音频是否已同步')) })
  }
  async function transcribe() {
    setBusy(true)
    report('')
    try {
      const config = await api.stt.getConfig()
      const arg = /\.webm$/i.test(path) || config?.data?.provider === 'offline' ? await urlToWav(src) : path
      const result = await api.stt.transcribe(arg)
      if (!result?.success || !result.data?.text?.trim()) throw Error()
      const detail = await api.audio.saveTranscript(path, result.data)
      choose(tr('全文'))
      mark({})
      setDoc(detail)
      window.dispatchEvent(new CustomEvent('flota-transcript', { detail }))
      expand(true)
    } catch { report(tr('转写失败，请检查语音转文字设置和本地音频')) }
    finally { setBusy(false) }
  }
  const insert = () => editor.chain().focus().insertContentAt(getPos() + nodeSize,
    { type: 'paragraph', content: [{ type: 'text', text: doc.text }] }).run()
  return <div className="fl-recording" style={{...glassSx(material, 'card', {radius:'lg'}), '--accent':material.palette.primary.main} as CSSProperties} contentEditable={false} data-selected={!!selected} onContextMenu={onContextMenu}
    onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <audio ref={audio} src={src} preload="metadata" onPlay={() => setActive(true)} onPause={() => setActive(false)}
      onEnded={() => { audio.current.currentTime = 0; setActive(false) }}
      onTimeUpdate={e => setTime((e.target as HTMLAudioElement).currentTime)}
      onDurationChange={e => { if (Number.isFinite((e.target as HTMLAudioElement).duration)) setLength((e.target as HTMLAudioElement).duration) }}
      onLoadedMetadata={({target:a}: { target: any }) => {
        if (!Number.isFinite(a.duration)) {
          a.addEventListener('seeked', () => { a.currentTime = 0 }, { once:true })
          a.currentTime = 1e10
        }
      }}/>
    <button className="fl-play" aria-label={active ? tr('暂停') : tr('播放')} onClick={() => active ? audio.current.pause() : play()}>
      {active ? <PauseRounded/> : <PlayArrowRounded/>}
    </button>
    <div className="fl-track">
      <input aria-label={tr('播放进度')} type="range" min="0" max={length} step="0.01" value={time}
        style={{'--progress': (length ? time / length * 100 : 0) + '%'} as CSSProperties}
        onChange={e => { audio.current.currentTime = Number(e.target.value); setTime(Number(e.target.value)) }}/>
      <span>{clock(time)}</span><span>{length ? clock(length) : '–:––'}</span>
    </div>
    <div className="fl-more" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false) }}
      onKeyDown={e => { if (e.key === 'Escape') setMenu(false) }}>
      <button aria-label={tr('更多操作')} aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizRounded/></button>
      {menu && <div className="fl-options" style={glassSx(material, 'popover', {radius:'md'})} onClick={() => setMenu(false)}>
        <button onClick={() => active ? audio.current.pause() : play()}>{active ? tr('暂停') : tr('播放')}</button>
        {local && showAudioTranscription && <button disabled={busy} onClick={transcribe}>{doc ? tr('重新转写') : tr('转为文字')}</button>}
        {doc && <button onClick={() => navigator.clipboard.writeText(doc.text)}>{tr('复制转写文字')}</button>}
        {onContextMenu && <button onClick={e => { setMenu(false); onContextMenu(e) }}>{tr('文件操作')}</button>}
      </div>}
    </div>
    {local && showAudioTranscription && <button className="fl-transcribe" disabled={busy} onClick={() => doc ? expand(!expanded) : transcribe()}>
      <NotesRounded fontSize="small"/>{busy ? tr('转写中…') : doc ? expanded ? tr('收起转写') : tr('查看转写') : tr('转为文字')}
    </button>}
    <button aria-label={tr('播放速度')} style={{gridColumn:3}} onClick={() => {
      const rates = [1,1.25,1.5,2,0.75]
      audio.current.playbackRate = rates[(rates.indexOf(speed)+1)%rates.length]
      setSpeed(audio.current.playbackRate)
    }}>{speed}×</button>
    {error && <div role="status">{error}</div>}
    {expanded && doc && <div className="fl-cues">
      {(groups.要点.length || groups.待办.length) > 0 && <div>
        {Object.keys(groups).filter(k => groups[k].length).map(k =>
          <button key={k} aria-pressed={k === tab} onClick={() => choose(k)}>{k}</button>)}
      </div>}
      {doc.segments.length ? (groups[tab].length ? groups[tab] : groups.全文).map((s,i) => <div key={i} style={{display:'flex'}}>
        <button onClick={() => play(s.startMs/1000)}
        aria-current={time*1000 >= s.startMs && time*1000 < s.endMs}>
        <span>{clock(s.startMs/1000)}</span>{s.text}</button>
        {tab === '待办' && <button aria-label={tr('添加待办')} disabled={saved[s.startMs]} onClick={() => addTask(s)}>{saved[s.startMs] ? '✓' : '＋'}</button>}
      </div>) : doc.text}
      <button onClick={() => navigator.clipboard.writeText(doc.text)}>{tr('复制')}</button>
      {editor && <button onClick={insert}>{tr('插入正文')}</button>}
    </div>}
  </div>
}
