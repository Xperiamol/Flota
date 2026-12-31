// 画布预览图只给手机端和缩略图用，导出一次要重画整张画布。
// 所以不跟着每次保存走：停手一段时间、或离开画布时才导出，且一次只导出一张。
export const PREVIEW_MAX_EDGE = 2400
export const PREVIEW_IDLE_MS = 8000
// 几千个元素的画布导出一次要接近一秒，等停手更久再做（切走窗口时照样立即补上）
export const PREVIEW_HEAVY_ELEMENTS = 3000
export const previewDelayFor = (elementCount: number) => elementCount > PREVIEW_HEAVY_ELEMENTS ? 45000 : PREVIEW_IDLE_MS

/** 最长边不超过 2400px，小画布仍按 2 倍清晰度。超大画布按原尺寸 2 倍会超过浏览器画布上限而整张失败 */
export const previewDimensions = (width: number, height: number) => {
  const scale = Math.min(2, PREVIEW_MAX_EDGE / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale }
}

export const createPreviewScheduler = ({ render, save, delay = PREVIEW_IDLE_MS }: {
  render: (scene: any) => any
  save: (key: any, data: any) => any
  delay?: number
}) => {
  const jobs = new Map<any, { scene: any; wait: number; timer: ReturnType<typeof setTimeout> }>()
  let chain: Promise<any> = Promise.resolve()

  const run = (key: any) => {
    const job = jobs.get(key)
    if (!job) return chain
    clearTimeout(job.timer)
    jobs.delete(key)
    chain = chain.then(async () => {
      const data = await render(job.scene)
      if (data) await save(key, data)
    }).catch(error => console.warn('[画布] 预览图导出失败:', error))
    return chain
  }

  const arm = (key: any, scene: any, wait = delay) => {
    clearTimeout(jobs.get(key)?.timer)
    jobs.set(key, { scene, wait, timer: setTimeout(() => run(key), wait) })
  }

  return {
    schedule: arm,
    /** 用户又开始画了：把还没开始的导出往后推 */
    postpone: (key: any) => { const job = jobs.get(key); if (job) arm(key, job.scene, job.wait) },
    flushAll: () => { [...jobs.keys()].forEach(run); return chain },
    pending: (key: any) => jobs.has(key),
  }
}
