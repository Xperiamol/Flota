import { tr } from '../../utils/tr.ts'
import type { SxProps, Theme } from '@mui/material'
import React, { useState, useRef, useCallback } from 'react'
import { IconButton, Tooltip } from '@mui/material'
import { Mic as MicIcon, Stop as StopIcon } from '../common/AppIcons'
import { blobToWav } from '../../utils/audioCodec'
import { notifyError } from '../../utils/notify'
import { useReleaseBlocker } from '../../utils/releaseGuard'

interface AudioRecordButtonProps {
  onAudioInsert?: (audioPath: string) => void
  onTranscription?: (text: string, audioPath?: string) => void
  disabled?: boolean
  sx?: SxProps<Theme>
}

const AudioRecordButton = ({ onAudioInsert, onTranscription, disabled = false, sx }: AudioRecordButtonProps) => {
  const [isRecording, setIsRecording] = useState(false)
  const [sttBusy, setSttBusy] = useState(false)
  useReleaseBlocker(isRecording || sttBusy)
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])
  const streamRef = useRef(null)

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000 }
      })
      streamRef.current = stream

      let mimeType = 'audio/ogg;codecs=opus'
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = 'audio/webm;codecs=opus'
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = ''

      const opts = mimeType ? { mimeType, audioBitsPerSecond: 48000 } : { audioBitsPerSecond: 48000 }
      const recorder = new MediaRecorder(stream, opts)
      chunksRef.current = []

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        streamRef.current = null

        const mime = recorder.mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: mime })
        if (blob.size === 0) return

        const ext = mime.includes('ogg') ? 'ogg' : 'webm'
        const fileName = `rec_${Date.now()}.${ext}`

        try {
          const buffer = await blob.arrayBuffer()
          const result = await window.electronAPI.audio.saveFromBuffer(
            Array.from(new Uint8Array(buffer)), fileName
          )
          if (!result.success) return
          const audioPath = result.data

          // 先插入音频节点
          onAudioInsert?.(audioPath)

          // 自动转文字
          if (window.electronAPI?.stt?.transcribe && onTranscription) {
            setSttBusy(true)
            try {
              const config = await window.electronAPI.stt.getConfig()
              if (!config?.data?.enabled) return
              const sttArg = ext === 'webm' || config.data.provider === 'offline' ? await blobToWav(blob) : audioPath
              const sttResult = await window.electronAPI.stt.transcribe(sttArg)
              if (sttResult?.success && sttResult?.data?.text) {
                try {
                  const detail = await window.electronAPI.audio.saveTranscript(audioPath, sttResult.data)
                  window.dispatchEvent(new CustomEvent('flota-transcript', { detail }))
                } catch { notifyError(tr('时间点保存失败，已保留转写正文')) }
                onTranscription(sttResult.data.text, audioPath)
              } else if (!sttResult?.success) notifyError(sttResult?.error || tr('转文字失败，录音已保留，可稍后重试'))
            } catch (e) {
              console.error('自动转文字失败:', e)
              notifyError(tr('转文字失败，录音已保留，可稍后重试'))
            } finally {
              setSttBusy(false)
            }
          }
        } catch (error) {
          console.error('保存录音失败:', error)
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start(250)
      setIsRecording(true)
    } catch (error) {
      console.error('启动录音失败:', error)
    }
  }, [onAudioInsert, onTranscription])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    setIsRecording(false)
  }, [])

  return (
    <>
      <Tooltip title={sttBusy ? tr('转文字中…') : isRecording ? tr('点击停止') : tr('录音')}>
        <span>
          <IconButton
            size="small"
            onClick={isRecording ? stopRecording : startRecording}
            disabled={disabled || sttBusy}
            sx={{
              ...sx,
              overflow: 'hidden',
              // 录音中：红底白色停止键；转写中：主色浅底，呼吸提示
              ...(isRecording && {
                color: '#fff',
                bgcolor: 'error.main',
                '&:hover': { bgcolor: 'error.main', opacity: 0.88 },
              }),
              ...(sttBusy && {
                color: 'primary.main',
                bgcolor: 'action.selected',
                animation: 'flota-stt-pulse 1.4s ease-in-out infinite',
                '@keyframes flota-stt-pulse': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.5 } },
              }),
            }}
          >
            {sttBusy ? <MicIcon fontSize="small" /> : isRecording ? <StopIcon fontSize="small" /> : <MicIcon fontSize="small" />}
          </IconButton>
        </span>
      </Tooltip>
      <style>{`
        @keyframes fluid-flow {
          0% { background-position: 0% 50%; }
          100% { background-position: 200% 50%; }
        }
      `}</style>
    </>
  )
}

export default AudioRecordButton
