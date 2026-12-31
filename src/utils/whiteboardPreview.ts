interface PreviewNoteLike {
  id?: string | number
  sync_id?: string
  syncId?: string
  updated_at?: string | number
  updatedAt?: string | number
}

export const getWhiteboardPreviewKey = (noteLike: PreviewNoteLike | null | undefined) => {
  const raw = noteLike?.sync_id || noteLike?.syncId || noteLike?.id || ''
  const key = String(raw).trim()
  return key || ''
}

export const getWhiteboardPreviewUrl = (noteLike: PreviewNoteLike | null | undefined, fallbackTime?: string | number) => {
  const previewKey = getWhiteboardPreviewKey(noteLike)
  if (!previewKey) return ''
  const stamp = encodeURIComponent(String(
    noteLike?.updated_at ||
    noteLike?.updatedAt ||
    fallbackTime ||
    Date.now()
  ))
  return `app://images/whiteboard-preview/${previewKey}.png?t=${stamp}`
}
