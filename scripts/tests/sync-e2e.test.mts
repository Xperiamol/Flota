// 云同步端到端：两台"设备"各有独立的 SQLite 数据库和 sync-manifest，经同一个"云端"目录同步。
// 每台设备在单独的 Electron-as-Node 进程里跑 sync-device.cjs，走真实的 NoteService 保存路径和 SyncEngine。
// 运行：npm run test:sync
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const electron = path.join(root, 'node_modules/.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron')
const deviceScript = path.join(root, 'scripts/tests/sync-device.cts')

// SYNC_TEST_NUTSTORE=1（见 sync-nutstore.test.mts）：同一套用例改走真实网络层，云端换成行为与坚果云一致的服务器，每页只列 2 项
const remotes = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flota-nutstore-')), '云端 盘')
let serverUrl = ''
if (process.env.SYNC_TEST_NUTSTORE) {
  fs.mkdirSync(remotes)
  const server = spawn(process.execPath, ['--experimental-strip-types', path.join(root, 'scripts/tests/nutstore-server.mts'), remotes, '2'], { stdio: ['ignore', 'pipe', 'inherit'] })
  serverUrl = await new Promise<string>((resolve) => server.stdout.once('data', (chunk) => resolve(String(chunk).trim())))
  test.after(() => { server.kill(); fs.rmSync(path.dirname(remotes), { recursive: true, force: true }) })
}
let clouds = 0

const createCloud = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-sync-e2e-'))
  const remote = `cloud-${++clouds}`
  if (serverUrl) {
    fs.mkdirSync(path.join(remotes, remote))
    fs.symlinkSync(path.join(remotes, remote), path.join(dir, 'remote'))
  } else fs.mkdirSync(path.join(dir, 'remote'))
  const run = (device, ops) => {
    const home = path.join(dir, device)
    fs.mkdirSync(home, { recursive: true })
    const result = spawnSync(electron, [deviceScript, path.join(dir, 'remote'), JSON.stringify(ops)], {
      env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, ELECTRON_RUN_AS_NODE: '1', ...(serverUrl && { SYNC_TEST_URL: `${serverUrl}/${remote}` }) },
      encoding: 'utf8',
      timeout: 60000,
    })
    const line = (result.stdout || '').split('\n').find(text => text.startsWith('RESULT '))
    if (!line) throw new Error(`设备 ${device} 运行失败:\n${result.stdout}\n${result.stderr}`)
    return JSON.parse(line.slice('RESULT '.length))
  }
  const notesOf = (device) => run(device, [{ op: 'dump' }])[0].notes
  const note = (device, title) => notesOf(device).find(item => item.title === title)
  const sync = (device) => {
    const [result] = run(device, [{ op: 'sync' }])
    assert.equal(result.errors, 0, `${device} 同步出错: ${JSON.stringify(result.errorDetails)}`)
    return result
  }
  const addRemoteAsset = (relativePath, content) => {
    const file = path.join(dir, 'remote', 'Flota', relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  return { run, notesOf, note, sync, addRemoteAsset, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// 笔记的 updated_at 精确到秒；需要"之后"发生的操作要隔开一秒以上
const laterSecond = { op: 'sleep', ms: 1100 }

test('草稿崩溃恢复保留副本，新草稿不被旧保存清除，重复启动不重复恢复', () => {
  const cloud = createCloud()
  try {
    const [result] = cloud.run('A', [{ op: 'create', title: '恢复测试', content: '正式版' }, { op: 'draftChecks', title: '恢复测试' }])
    assert.deepEqual(result, { before: 1, recovered: 1, second: 0, original: '正式版', restored: '更新的未保存输入' })
  } finally { cloud.cleanup() }
})

test('增量扫描缓存不漏同时间戳的直接 SQL 修改及删除，旧快照不会混进新正文', () => {
  const cloud = createCloud()
  try {
    const [result] = cloud.run('A', [{ op: 'create', title: '修订', content: '旧正文' }, { op: 'revisionChecks', title: '修订' }])
    assert.notEqual(result.oldHash, result.newHash)
    assert.equal(result.content, 'same timestamp changed body')
    assert.equal(result.staleError, 'NOTE_CHANGED_DURING_SYNC')
    assert.equal(result.deleted, true)
  } finally { cloud.cleanup() }
})

// 两台设备都同步到同一篇笔记的起点
const startWithSharedNote = (cloud, title, content) => {
  cloud.run('A', [{ op: 'create', title, content }, { op: 'sync' }])
  cloud.sync('B')
  assert.equal(cloud.note('B', title)?.content, content)
}

test('同步途中又改了一篇：只推迟这一篇，其他照传，下一轮补上', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '在改', '一')
    startWithSharedNote(cloud, '没动', '一')
    const [first, second] = cloud.run('A', [laterSecond,
      { op: 'edit', title: '在改', content: '二' }, { op: 'edit', title: '没动', content: '二' },
      { op: 'editDuringNextSync', title: '在改', content: '三' }, { op: 'sync' }, { op: 'sync' }])
    assert.deepEqual([first.uploaded, first.errors], [1, 1])
    assert.deepEqual([second.uploaded, second.errors], [1, 0])
    cloud.sync('B')
    assert.equal(cloud.note('B', '在改').content, '三')
    assert.equal(cloud.note('B', '没动').content, '二')
  } finally { cloud.cleanup() }
})

test('两端都改过的笔记在同步途中又被改：下一轮仍按冲突处理，不会直接盖掉对方', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '冲突', '一')
    cloud.run('B', [{ op: 'edit', title: '冲突', content: '对方写的' }, { op: 'sync' }])
    const [first] = cloud.run('A', [laterSecond, { op: 'edit', title: '冲突', content: '我写的' },
      { op: 'editDuringNextSync', title: '冲突', content: '我又写的' }, { op: 'sync' }])
    assert.equal(first.errors, 1)
    const [, versions] = cloud.run('A', [{ op: 'sync' }, { op: 'versions', title: '冲突' }])
    assert.ok(versions.includes('对方写的'), JSON.stringify(versions))
    assert.ok(versions.includes('我又写的') || cloud.note('A', '冲突').content === '我又写的')
  } finally { cloud.cleanup() }
})

test('云端旧索引回退但正文仍等于已同步版本：修复索引、保留标题，双端再次同步收敛', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '旧索引恢复', '')
    cloud.run('A', [laterSecond, { op: 'edit', title: '旧索引恢复', content: '已成功同步的完整正文' }, { op: 'sync' }])
    cloud.sync('B')
    // 对应真实故障：正文没变，manifest 条目却退回刚创建时的空白版本。
    const result = cloud.run('A', [{ op: 'rollbackRemoteEntry', title: '旧索引恢复' }, { op: 'sync' }])
    assert.equal(result[1].errors, 0)
    assert.equal(result[1].calls.filter(call => call.method.startsWith('upload') && call.path.includes('/notes/')).length, 0)
    assert.equal(cloud.note('A', '旧索引恢复').content, '已成功同步的完整正文')
    cloud.sync('B')
    assert.equal(cloud.note('B', '旧索引恢复').content, '已成功同步的完整正文')
    for (const device of ['A', 'B']) {
      const synced = cloud.sync(device)
      assert.equal(synced.uploaded + synced.downloaded, 0)
    }
  } finally { cloud.cleanup() }
})

test('新建、编辑在两台设备间往返，再次同步没有多余任务', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '往返', '第一版')
    cloud.run('B', [laterSecond, { op: 'edit', title: '往返', content: '第二版（B 改）' }, { op: 'sync' }])
    cloud.sync('A')
    assert.equal(cloud.note('A', '往返').content, '第二版（B 改）')
    // 收敛：两端再同步都不应再上传/下载
    for (const device of ['A', 'B', 'A']) {
      const result = cloud.sync(device)
      assert.equal(result.uploaded + result.downloaded, 0, `${device} 不该再有同步任务: ${JSON.stringify(result)}`)
    }
  } finally { cloud.cleanup() }
})

test('另一台设备改了正文，本机只是无改动的自动保存：拿到新内容，而不是把旧内容推回去', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '会议记录', '旧内容')
    cloud.run('B', [{ op: 'edit', title: '会议记录', content: '手机上补充的新内容' }, { op: 'sync' }])
    // A 晚一秒"碰"了一下这篇笔记（切换笔记、失焦时的保存），updated_at 比 B 的编辑新
    cloud.run('A', [laterSecond, { op: 'touch', title: '会议记录' }, { op: 'sync' }])
    assert.equal(cloud.note('A', '会议记录').content, '手机上补充的新内容')
    cloud.sync('B')
    assert.equal(cloud.note('B', '会议记录').content, '手机上补充的新内容')
  } finally { cloud.cleanup() }
})

test('本机时钟偏快：没改过的笔记照样接收另一台设备的新编辑', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '时钟', '原文')
    // A 上这篇笔记的修改时间被记在一小时后（时钟偏快时保存过）
    cloud.run('A', [{ op: 'shiftClock', title: '时钟', seconds: 3600 }])
    cloud.run('B', [{ op: 'edit', title: '时钟', content: 'B 的新编辑' }, { op: 'sync' }])
    cloud.sync('A')
    assert.equal(cloud.note('A', '时钟').content, 'B 的新编辑')
  } finally { cloud.cleanup() }
})

test('本机只改了置顶/标题，另一台改了正文：正文和置顶都保留', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '计划', '原计划')
    cloud.run('B', [{ op: 'edit', title: '计划', content: '新计划' }, { op: 'sync' }])
    cloud.run('A', [laterSecond, { op: 'pin', title: '计划' }, { op: 'sync' }, { op: 'sync' }])
    const onA = cloud.note('A', '计划')
    assert.equal(onA.content, '新计划')
    assert.equal(onA.is_pinned, 1)
    cloud.sync('B')
    const onB = cloud.note('B', '计划')
    assert.equal(onB.content, '新计划')
    assert.equal(onB.is_pinned, 1)
  } finally { cloud.cleanup() }
})

test('另一台只改了标题和置顶，本机改了正文：正文、新标题和置顶都保留', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '草稿', '旧正文')
    cloud.run('B', [{ op: 'rename', title: '草稿', to: '定稿' }, { op: 'pin', title: '定稿' }, { op: 'sync' }])
    cloud.run('A', [laterSecond, { op: 'edit', title: '草稿', content: '电脑上写的新正文' }, { op: 'sync' }, { op: 'sync' }])
    const onA = cloud.note('A', '定稿')
    assert.equal(onA?.content, '电脑上写的新正文')
    assert.equal(onA.is_pinned, 1)
    cloud.sync('B')
    const onB = cloud.note('B', '定稿')
    assert.equal(onB?.content, '电脑上写的新正文')
    assert.equal(onB.is_pinned, 1)
  } finally { cloud.cleanup() }
})

test('两台设备都改了正文：较晚的编辑胜出，两端收敛一致', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '冲突', '起点')
    cloud.run('A', [{ op: 'edit', title: '冲突', content: 'A 的版本' }])
    cloud.run('B', [laterSecond, { op: 'edit', title: '冲突', content: 'B 更晚的版本' }, { op: 'sync' }])
    cloud.sync('A')
    cloud.sync('B')
    assert.equal(cloud.note('A', '冲突').content, 'B 更晚的版本')
    assert.equal(cloud.note('B', '冲突').content, 'B 更晚的版本')
    for (const device of ['A', 'B']) {
      const result = cloud.sync(device)
      assert.equal(result.uploaded + result.downloaded, 0, `${device} 冲突后仍在来回同步: ${JSON.stringify(result)}`)
    }
  } finally { cloud.cleanup() }
})

test('删除同步到另一台；在另一台从回收站恢复后，恢复也同步回来', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '可恢复', '内容还在')
    cloud.run('A', [{ op: 'delete', title: '可恢复' }, { op: 'sync' }])
    cloud.sync('B')
    assert.equal(cloud.note('B', '可恢复').is_deleted, 1)
    cloud.run('B', [laterSecond, { op: 'restore', title: '可恢复' }, { op: 'sync' }, { op: 'sync' }])
    assert.equal(cloud.note('B', '可恢复').is_deleted, 0, '恢复后下一次同步又被删掉了')
    cloud.sync('A')
    const onA = cloud.note('A', '可恢复')
    assert.equal(onA.is_deleted, 0)
    assert.equal(onA.content, '内容还在')
  } finally { cloud.cleanup() }
})

test('删除后没等同步就清空回收站：笔记不会被同步复活，另一台也删掉', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '要彻底删的', '不要了')
    cloud.run('A', [{ op: 'delete', title: '要彻底删的' }, { op: 'purge', title: '要彻底删的' }, { op: 'sync' }, { op: 'sync' }])
    assert.equal(cloud.note('A', '要彻底删的'), undefined, '永久删除的笔记被同步下载回来了')
    cloud.sync('B')
    assert.notEqual(cloud.note('B', '要彻底删的')?.is_deleted, 0, '另一台设备上还在')
  } finally { cloud.cleanup() }
})

test('永久删除时另一台恰好改了它：保留另一台的新内容', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '有人在改', '旧')
    cloud.run('B', [{ op: 'edit', title: '有人在改', content: 'B 刚写的' }, { op: 'sync' }])
    cloud.run('A', [{ op: 'delete', title: '有人在改' }, { op: 'purge', title: '有人在改' }, { op: 'sync' }])
    assert.equal(cloud.note('A', '有人在改')?.content, 'B 刚写的')
  } finally { cloud.cleanup() }
})

test('某篇笔记下载失败：下次同步补下载，不会被当成删除推到其他设备', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '下载会失败', content: '重要内容' }, { op: 'create', title: '正常', content: '普通' }, { op: 'sync' }])
    const [first] = cloud.run('B', [{ op: 'failDownloadOf', title: '下载会失败' }, { op: 'sync' }])
    assert.ok(first.errors >= 1, '应当有一篇下载失败')
    assert.equal(cloud.note('B', '下载会失败'), undefined)
    cloud.sync('B')
    assert.equal(cloud.note('B', '下载会失败')?.content, '重要内容', '网络恢复后没有补下载')
    cloud.sync('A')
    assert.equal(cloud.note('A', '下载会失败')?.is_deleted, 0, '另一台设备上的笔记被删掉了')
  } finally { cloud.cleanup() }
})

test('另一台的修改这次下载失败：下次补下载，不会把本机旧内容推回去', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '更新会失败', '旧内容')
    cloud.run('A', [{ op: 'edit', title: '更新会失败', content: 'A 的新内容' }, { op: 'sync' }])
    const [first] = cloud.run('B', [{ op: 'failDownloadOf', title: '更新会失败' }, { op: 'sync' }])
    assert.ok(first.errors >= 1, '应当有一篇下载失败')
    assert.equal(cloud.note('B', '更新会失败').content, '旧内容')
    cloud.sync('B')
    assert.equal(cloud.note('B', '更新会失败').content, 'A 的新内容', '网络恢复后没有补下载')
    cloud.sync('A')
    assert.equal(cloud.note('A', '更新会失败').content, 'A 的新内容', 'A 的修改被 B 的旧内容覆盖了')
  } finally { cloud.cleanup() }
})

test('各种正文经同步逐字节保留（双链、HTML、公式、CRLF、行尾空格、emoji）', () => {
  const cloud = createCloud()
  try {
    const samples = {
      双链: '[[B]] 与 [[B|别名]]，![[图]] 和 [[B#章节]]\n- [ ] 待办 [[C]]',
      乱码样例: 'function () { [native code] } 是 JS 笔记里的正常文字',
      格式: '==高亮== ++下划线++ <span style="color:#ef4444">红</span> **粗** *斜* ~~删~~ `code`',
      公式: '$E=mc^2$\n\n$$\n\\frac{1}{2}\n$$',
      空白: 'CRLF 行\r\n行尾空格   \n\t制表符\n\n\n\n多个空行',
      转义: '\\[\\[不是双链\\]\\] \\* 星号 &lt;div&gt; a < b',
      表情: '😀👨‍👩‍👧 中文，標點；𠮷',
    }
    cloud.run('A', [...Object.entries(samples).map(([title, content]) => ({ op: 'create', title, content })), { op: 'sync' }])
    cloud.sync('B')
    for (const [title, content] of Object.entries(samples)) {
      assert.equal(cloud.note('B', title)?.content, content, `「${title}」同步后内容变了`)
    }
    // 回传一轮也不变
    cloud.run('B', [laterSecond, { op: 'edit', title: '双链', content: samples.双链 + '\n追加' }, { op: 'sync' }])
    cloud.sync('A')
    assert.equal(cloud.note('A', '双链').content, samples.双链 + '\n追加')
    assert.equal(cloud.note('A', '空白').content, samples.空白)
  } finally { cloud.cleanup() }
})

test('画布笔记和改标题同步过去', () => {
  const cloud = createCloud()
  try {
    const board = JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: 'r1', type: 'rectangle', x: 1, y: 2, width: 30, height: 40 }], appState: {} })
    cloud.run('A', [{ op: 'create', title: '画布', content: board, noteType: 'whiteboard' }, { op: 'create', title: '旧标题', content: '正文' }, { op: 'sync' }])
    cloud.sync('B')
    const onB = cloud.note('B', '画布')
    assert.equal(onB.note_type, 'whiteboard')
    assert.deepEqual(JSON.parse(onB.content), JSON.parse(board))
    cloud.run('A', [laterSecond, { op: 'rename', title: '旧标题', to: '新标题' }, { op: 'sync' }])
    cloud.sync('B')
    assert.equal(cloud.note('B', '新标题')?.content, '正文')
    assert.equal(cloud.note('B', '旧标题'), undefined)
  } finally { cloud.cleanup() }
})


test('提交中断后另一台设备新增笔记，恢复不能抹掉新索引', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '基线', 'v1')
    const [failure] = cloud.run('A', [
      { op: 'edit', title: '基线', content: 'v2' },
      { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' },
    ])
    assert.match(failure.error, /模拟上传中断/)
    cloud.run('B', [{ op: 'create', title: '中断期间新增', content: '不能丢' }, { op: 'sync' }])
    cloud.sync('A')
    cloud.sync('C')
    assert.equal(cloud.note('C', '中断期间新增')?.content, '不能丢')
    assert.equal(cloud.note('C', '基线')?.content, 'v2')
  } finally { cloud.cleanup() }
})

test('提交中断且云端未变：重启后恢复并收敛', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '恢复', '旧内容')
    cloud.run('A', [{ op: 'edit', title: '恢复', content: '新内容' },
      { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' }])
    cloud.sync('A')
    cloud.sync('B')
    assert.equal(cloud.note('B', '恢复')?.content, '新内容')
    assert.equal(cloud.sync('A').uploaded, 0)
  } finally { cloud.cleanup() }
})

test('待办已上传但索引提交中断且索引丢失：恢复索引并继续同步', () => {
  const cloud = createCloud()
  try {
    const title = '已删除的画布'
    const scene = scrollX => JSON.stringify({ elements: [], fileMap: {}, appState: { scrollX, scrollY: 0 } })
    cloud.run('A', [{ op: 'create', title, content: scene(0), noteType: 'whiteboard' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('A', [{ op: 'edit', title, content: scene(42) }, { op: 'delete', title }, { op: 'sync' }])
    const [failure] = cloud.run('A', [{ op: 'createTodo', content: '中断前已上传' },
      { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' }, { op: 'dropManifest' }])
    assert.match(failure.error, /模拟上传中断/)
    assert.equal(cloud.run('A', [{ op: 'readRemoteNote', title }])[0].content, scene(0))
    const result = cloud.sync('A')
    assert.deepEqual(result.calls.filter(call => /^upload|^delete/.test(call.method)).map(call => call.path),
      ['/Flota/manifest.json'])
    cloud.sync('B')
    assert.equal(cloud.note('B', title).is_deleted, 1)
    assert.deepEqual(cloud.run('B', [{ op: 'dumpTodos' }])[0].todos,
      [{ content: '中断前已上传', is_deleted: 0 }])
  } finally { cloud.cleanup() }
})

test('已同步的删除墓碑不校验云端旧正文：索引丢失后仍可恢复', () => {
  const cloud = createCloud()
  try {
    const title = '编辑后删除的笔记'
    cloud.run('A', [{ op: 'create', title, content: 'v1' }, { op: 'sync' }])
    cloud.sync('B')
    // 编辑后未同步就删除：墓碑指纹是 v2，云端正文仍是 v1
    cloud.run('A', [{ op: 'edit', title, content: 'v2' }, { op: 'delete', title }, { op: 'sync' }])
    const [failure] = cloud.run('A', [{ op: 'createTodo', content: '中断前已上传' },
      { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' }, { op: 'dropManifest' }])
    assert.match(failure.error, /模拟上传中断/)
    const result = cloud.sync('A')
    assert.deepEqual(result.calls.filter(call => /^upload|^delete/.test(call.method)).map(call => call.path),
      ['/Flota/manifest.json'])
    cloud.sync('B')
    assert.equal(cloud.note('B', title).is_deleted, 1)
    assert.deepEqual(cloud.run('B', [{ op: 'dumpTodos' }])[0].todos,
      [{ content: '中断前已上传', is_deleted: 0 }])
  } finally { cloud.cleanup() }
})

test('索引丢失且云端正文与待提交快照不同：停止恢复并保留正文', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '共享笔记', '原正文')
    cloud.run('A', [{ op: 'createTodo', content: '中断前已上传' },
      { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' },
      { op: 'corruptRemote', title: '共享笔记', content: '其他设备的新正文' }, { op: 'dropManifest' }])
    const [result, remote] = cloud.run('A', [{ op: 'trySync' }, { op: 'readRemoteNote', title: '共享笔记' }])
    assert.match(result.error, /与待提交快照不同/)
    assert.equal(remote.content, '其他设备的新正文')
  } finally { cloud.cleanup() }
})

test('损坏的画布 JSON 不覆盖本地，修复云端文件后可以重试', () => {
  const cloud = createCloud()
  const initial = JSON.stringify({ elements: [], fileMap: {} })
  const updated = JSON.stringify({ elements: [{ id: 'a', type: 'rectangle' }], fileMap: {} })
  try {
    cloud.run('A', [{ op: 'create', title: '画布', content: initial, noteType: 'whiteboard' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('A', [{ op: 'edit', title: '画布', content: updated }, { op: 'sync' },
      { op: 'corruptRemote', title: '画布', content: '{broken' }])
    const [failed] = cloud.run('B', [{ op: 'sync' }])
    assert.equal(failed.errors, 1)
    assert.equal(cloud.note('B', '画布')?.content, initial)
    cloud.run('A', [{ op: 'corruptRemote', title: '画布', content: updated }])
    cloud.sync('B')
    assert.equal(cloud.note('B', '画布')?.content, updated)
  } finally { cloud.cleanup() }
})


test('网络下载期间保存了新内容，同步不能覆盖这次编辑', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '并发编辑', '原文')
    cloud.run('B', [{ op: 'edit', title: '并发编辑', content: '远端更新' }, { op: 'sync' }])
    const [result] = cloud.run('A', [
      { op: 'editDuringDownload', title: '并发编辑', content: '下载期间的新编辑' }, { op: 'sync' },
    ])
    assert.equal(result.errors, 1)
    assert.equal(result.success, false)
    assert.equal(cloud.note('A', '并发编辑')?.content, '下载期间的新编辑')
  } finally { cloud.cleanup() }
})


test('Markdown 正文被截断但索引未变时不能覆盖本地', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '完整性', '本地已保存')
    cloud.run('B', [{ op: 'edit', title: '完整性', content: '远端完整内容' }, { op: 'sync' },
      { op: 'corruptRemote', title: '完整性', content: '远端完整' }])
    const [result] = cloud.run('A', [{ op: 'sync' }])
    assert.equal(result.errors, 1)
    assert.equal(cloud.note('A', '完整性')?.content, '本地已保存')
    cloud.run('B', [{ op: 'corruptRemote', title: '完整性', content: '远端完整内容' }])
    cloud.sync('A')
    assert.equal(cloud.note('A', '完整性')?.content, '远端完整内容')
  } finally { cloud.cleanup() }
})

test('连续无变更同步只读检查，不创建目录或重写索引', () => {
  const cloud = createCloud()
  try {
    const results = cloud.run('A', [
      { op: 'categories', value: ['notes', 'todos', 'settings', 'widgets'] },
      { op: 'create', title: '性能', content: 'unchanged' }, { op: 'widget' },
      { op: 'sync' }, { op: 'sync' }, { op: 'sync' },
    ])
    const last = results.at(-1)
    console.log('NO_CHANGE_CALLS', JSON.stringify(last.calls))
    assert.equal(last.errors, 0)
    assert.deepEqual(last.calls.filter(c => ['uploadText', 'uploadBinary', 'createDirectory', 'delete'].includes(c.method)), [])
    assert.ok(last.calls.length <= 3, JSON.stringify(last.calls))
    // 重启设备后也只读；新设备仍能下载组件及实例数据。
    const [restarted] = cloud.run('A', [
      { op: 'categories', value: ['notes', 'todos', 'settings', 'widgets'] }, { op: 'sync' },
    ])
    assert.ok(restarted.calls.length <= 3)
    const [download, widgets] = cloud.run('B', [
      { op: 'categories', value: ['notes', 'todos', 'settings', 'widgets'] },
      { op: 'sync' }, { op: 'dumpWidgets' },
    ])
    assert.equal(download.errors, 0)
    assert.equal(widgets.widgets[0].code, '<p>hello</p>')
    assert.equal(widgets.records.length, 1)

  } finally { cloud.cleanup() }
})


test('组件下载失败后的重试不能把旧代码上传覆盖远端', () => {
  const cloud = createCloud()
  const category = { op: 'categories', value: ['notes', 'widgets'] }
  try {
    cloud.run('A', [category, { op: 'widget' }, { op: 'sync' }, { op: 'sync' }])
    cloud.run('B', [category, { op: 'sync' }])
    cloud.run('A', [category, { op: 'editWidget', code: '<p>new version</p>' }, { op: 'sync' }])
    const [failed] = cloud.run('B', [category, { op: 'failPath', path: '/code/' }, { op: 'sync' }])
    assert.equal(failed.errors, 1)
    const [retried, dump] = cloud.run('B', [category, { op: 'sync' }, { op: 'dumpWidgets' }])
    assert.equal(retried.errors, 0)
    assert.equal(dump.widgets[0].code, '<p>new version</p>')
  } finally { cloud.cleanup() }
})

test('新设备首次下载笔记保留置顶元数据', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '置顶新机', content: 'body' }, { op: 'pin', title: '置顶新机' }, { op: 'sync' }])
    cloud.sync('B')
    assert.equal(cloud.note('B', '置顶新机').is_pinned, 1)
  } finally { cloud.cleanup() }
})


test('标签更新失败和待办批量写到一半失败时整批回滚', () => {
  const cloud = createCloud()
  try {
    const [result] = cloud.run('A', [{ op: 'create', title: '事务', content: 'original' }, { op: 'transactionChecks', title: '事务' }])
    assert.equal(result.errors, 3)
    assert.equal(result.created, 0)
    assert.equal(result.content, 'original')
    assert.equal(result.todosCreated, 0)
  } finally { cloud.cleanup() }
})

test('云端索引丢失：没改过的一端拿到云端新正文，两边都改过的都保留', () => {
  const cloud = createCloud()
  try {
    startWithSharedNote(cloud, '缺失索引', 'old')
    cloud.run('A', [{ op: 'create', title: '都改过', content: '起点' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('A', [{ op: 'edit', title: '缺失索引', content: 'new' }, { op: 'edit', title: '都改过', content: '甲改的' }, { op: 'sync' }, { op: 'dropManifest' }])
    const [result, remote] = cloud.run('B', [{ op: 'edit', title: '都改过', content: '乙改的' }, { op: 'conflictChoice', choice: 'both' }, { op: 'sync' }, { op: 'readRemoteNote', title: '缺失索引' }])
    assert.equal(result.errors, 0, JSON.stringify(result.errorDetails))
    assert.equal(remote.content, 'new')
    // 冲突副本是扫描之后才建的，下一轮上传
    cloud.sync('B'); cloud.sync('A')
    for (const device of ['A', 'B']) {
      assert.equal(cloud.note(device, '缺失索引').content, 'new')
      assert.equal(cloud.note(device, '都改过').content, '乙改的')
      assert.equal(cloud.note(device, '都改过 · 云端副本').content, '甲改的')
    }
  } finally { cloud.cleanup() }
})

test('首次同步传到一半被限流：下次从断点接着传，期间改过的也不会卡住', () => {
  const cloud = createCloud()
  try {
    const notes = Array.from({ length: 130 }, (_, i) => ({ op: 'create', title: `笔记${i}`, content: `正文${i}` }))
    const [first] = cloud.run('A', [...notes, { op: 'limitAfter', count: 115 }, { op: 'trySync' }])
    assert.match(first.error, /请求过于频繁/)
    // 正文已经传上去、索引还没登记的那几篇，本机又改了
    const edits = Array.from({ length: 130 }, (_, i) => ({ op: 'edit', title: `笔记${i}`, content: `又改${i}` })).filter((_, i) => i % 10 === 0)
    const [second] = cloud.run('A', [...edits, { op: 'trySync' }])
    assert.ok(second.result.uploaded <= 130 - 100 + edits.length, `不该重传已登记的：${second.result.uploaded}`)
    cloud.run('A', [{ op: 'ageUnknownBodies' }])
    cloud.sync('A'); cloud.sync('B')
    const got = new Map(cloud.notesOf('B').map(note => [note.title, note.content]))
    for (let i = 0; i < 130; i++) assert.equal(got.get(`笔记${i}`), i % 10 === 0 ? `又改${i}` : `正文${i}`)
  } finally { cloud.cleanup() }
})

test('冲突没人处理：只推迟这一篇，也只问一次，其他笔记照常同步', () => {
  const cloud = createCloud()
  try {
    for (const title of ['冲突一', '冲突二']) startWithSharedNote(cloud, title, '起点')
    cloud.sync('A'); cloud.sync('B')
    cloud.run('A', [...['冲突一', '冲突二'].map(title => ({ op: 'edit', title, content: '甲' })), { op: 'sync' }])
    const [result, asked] = cloud.run('B', [...['冲突一', '冲突二'].map(title => ({ op: 'edit', title, content: '乙' })),
      { op: 'create', title: '无关', content: '照传' }, { op: 'conflictTimeout' }, { op: 'sync' }, { op: 'asked' }])
    assert.equal(result.errors, 2)
    assert.equal(asked, 1)
    cloud.sync('A')
    assert.equal(cloud.note('A', '无关').content, '照传')
    assert.equal(cloud.note('A', '冲突一').content, '甲')
    assert.equal(cloud.note('B', '冲突一').content, '乙')
  } finally { cloud.cleanup() }
})

test('图片找不回来不挡文字；已在云端的附件，改正文时不重传', () => {
  const cloud = createCloud()
  try {
    const categories = { op: 'categories', value: ['notes', 'images', 'attachments'] }
    const body = '![](images/lost.png) [文件](attachments/a.pdf)'
    const [first, second] = cloud.run('A', [categories, { op: 'writeAsset', path: 'attachments/a.pdf', text: 'pdf' },
      { op: 'create', title: '甲', content: body }, { op: 'sync' }, laterSecond, { op: 'edit', title: '甲', content: body + '改' }, { op: 'sync' }])
    for (const result of [first, second]) {
      assert.equal(result.errors, 0, JSON.stringify(result.errorDetails))
      assert.equal(result.warnings.length, 1)
    }
    const uploads = result => result.calls.filter(call => call.method === 'uploadBinary' && call.path.includes('attachments')).length
    assert.equal(uploads(first), 1)
    assert.equal(uploads(second), 0)
    cloud.run('B', [{ op: 'sync' }])
    assert.equal(cloud.note('B', '甲').content, body + '改')
  } finally { cloud.cleanup() }
})

test('换服务器后清掉上次同步的记录，同一服务器重新保存则保留', () => {
  const cloud = createCloud()
  try {
    const [{ same, other }] = cloud.run('A', [{ op: 'switchServer' }])
    assert.equal(same.left.length, 2)
    assert.equal(same.lastSyncTime, 123)
    assert.deepEqual(other, { left: [], lastSyncTime: 0 })
  } finally { cloud.cleanup() }
})

test('云端索引丢失且待办两端不同：按逐条时间戳合并后重建索引', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'createTodo', content: 'shared' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('A', [{ op: 'createTodo', content: 'only-A' }, { op: 'sync' }, { op: 'dropManifest' }])
    cloud.run('B', [{ op: 'createTodo', content: 'only-B' }, { op: 'sync' }])
    cloud.sync('A')
    for (const device of ['A', 'B']) {
      const [dump] = cloud.run(device, [{ op: 'dumpTodos' }])
      assert.deepEqual(dump.todos.map(t => t.content), ['only-A', 'only-B', 'shared'], device)
    }
  } finally { cloud.cleanup() }
})

test('两端新增待办合并后均保留，删除依赖墓碑传播', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'createTodo', content: 'shared' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('A', [{ op: 'createTodo', content: 'local-A' }])
    cloud.run('B', [{ op: 'createTodo', content: 'local-B' }, { op: 'sync' }])
    cloud.sync('A')
    cloud.sync('B')
    const [dump] = cloud.run('A', [{ op: 'dumpTodos' }])
    assert.deepEqual(dump.todos.map(t => t.content), ['local-A', 'local-B', 'shared'])
    cloud.run('B', [laterSecond, { op: 'deleteTodo', content: 'shared' }, { op: 'sync' }])
    cloud.sync('A')
    const [deleted] = cloud.run('A', [{ op: 'dumpTodos' }])
    assert.equal(deleted.todos.find(t => t.content === 'shared').is_deleted, 1)
  } finally { cloud.cleanup() }
})

test('云端文件夹被整个删掉：重新上传本机数据，另一台设备的内容不丢', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '甲', content: '来自甲' }, { op: 'createTodo', content: '待办甲' }, { op: 'sync' }])
    cloud.sync('B')
    cloud.run('B', [{ op: 'create', title: '乙', content: '来自乙' }])
    cloud.run('A', [{ op: 'dropCloud' }])
    cloud.sync('A'); cloud.sync('B'); cloud.sync('A')
    for (const device of ['A', 'B']) {
      assert.equal(cloud.note(device, '甲').content, '来自甲')
      assert.equal(cloud.note(device, '乙').content, '来自乙')
      assert.equal(cloud.notesOf(device).filter(note => !note.is_deleted).length, 2)
      assert.deepEqual(cloud.run(device, [{ op: 'dumpTodos' }])[0].todos, [{ content: '待办甲', is_deleted: 0 }])
    }
  } finally { cloud.cleanup() }
})

test('提交索引时失败，用户随后删掉云端文件夹：下次同步恢复正常，不会一直报错', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '甲', content: 'v1' }, { op: 'sync' }])
    const [failure] = cloud.run('A', [{ op: 'edit', title: '甲', content: 'v2' }, { op: 'failUpload', path: 'manifest.json' }, { op: 'trySync' }, { op: 'dropCloud' }])
    assert.match(failure.error, /模拟上传中断/)
    cloud.sync('A'); cloud.sync('B')
    assert.equal(cloud.note('B', '甲').content, 'v2')
  } finally { cloud.cleanup() }
})

test('云端只缺一个子文件夹：写入时自动重建', () => {
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '甲', content: 'v1' }, { op: 'sync' }, { op: 'dropCloud', path: 'images' }, { op: 'dropCloud', path: 'notes' }])
    const [result] = cloud.run('A', [{ op: 'categories', value: ['notes', 'images'] }, { op: 'writeAsset', path: 'images/a.png', text: 'png' },
      { op: 'create', title: '乙', content: '![](images/a.png)' }, { op: 'sync' }])
    assert.equal(result.errors, 0, JSON.stringify(result.errorDetails))
    const [, image] = cloud.run('B', [{ op: 'categories', value: ['notes', 'images'] }, { op: 'trySync' }, { op: 'readAsset', path: 'images/a.png' }])
    assert.equal(image, 'png')
  } finally { cloud.cleanup() }
})

test('同步目录有多级时逐级创建', () => {
  process.env.SYNC_TEST_ROOT = '/我的 资料/备份/Flota/'
  const cloud = createCloud()
  try {
    cloud.run('A', [{ op: 'create', title: '甲', content: 'v1' }, { op: 'sync' }])
    cloud.sync('B')
    assert.equal(cloud.note('B', '甲').content, 'v1')
  } finally { delete process.env.SYNC_TEST_ROOT; cloud.cleanup() }
})

test('空闲与只下载的同步不写云端，新设备首次同步不重写待办', () => {
  const cloud = createCloud()
  const writes = result => result.calls.filter(call => /^upload|^delete/.test(call.method)).map(call => call.path)
  try {
    cloud.run('A', [{ op: 'createTodo', content: 'shared' }, { op: 'create', title: '共享', content: 'v1' }, { op: 'sync' }])
    assert.deepEqual(writes(cloud.sync('B')), ['/Flota/manifest.json'])
    cloud.run('A', [{ op: 'edit', title: '共享', content: 'v2' }, { op: 'sync' }])
    const download = cloud.sync('B')
    assert.equal(download.downloaded, 1)
    assert.deepEqual(writes(download), [])
    assert.deepEqual(writes(cloud.sync('A')), [])
    assert.deepEqual(writes(cloud.sync('B')), [])
  } finally { cloud.cleanup() }
})


test('待办富文本图片跨设备同步，图片清理保留待办独占的引用', () => {
  const cloud = createCloud()
  const categories = { op: 'categories', value: ['notes', 'todos', 'images', 'settings'] }
  const description = '**参考资料**\n\n![设计图](images/task-reference.png)\n\n[项目](app://note/stable-project)'
  try {
    cloud.run('A', [categories, { op: 'writeAsset', path: 'images/task-reference.png', text: 'test-image-bytes' }, { op: 'createTodo', content: '带图任务', description }, { op: 'sync' }])
    const [syncResult, checked] = cloud.run('B', [categories, { op: 'sync' }, { op: 'inspectTodoAssets', path: 'images/task-reference.png', content: '带图任务' }])
    assert.equal(syncResult.errors, 0)
    assert.equal(checked.description, description)
    assert.equal(checked.text, 'test-image-bytes')
    assert.equal(checked.referenced, true)
  } finally { cloud.cleanup() }
})


test('AI 从笔记创建任务并嵌入清单是一个事务，保存失败不留下半成品', () => {
  const cloud = createCloud()
  try {
    const [failed] = cloud.run('A', [{ op: 'create', title: '事务来源', content: '会议行动项' }, { op: 'linkedTodoChecks', title: '事务来源', fail: true }])
    assert.match(failed.error, /injected persistence failure/)
    assert.equal(failed.created, 0)
    assert.equal(failed.noteEvents, 0)
    assert.equal(failed.todoEvents, 0)
    assert.equal(failed.content, failed.beforeContent)
    const [success] = cloud.run('A', [{ op: 'linkedTodoChecks', title: '事务来源' }])
    assert.equal(success.created, 2)
    assert.equal(success.noteEvents, 1)
    assert.equal(success.todoEvents, 1)
    assert.equal(success.result.count, 1)
    assert.match(success.content, /app:\/\/todo-list\/note%2F/)
    assert.ok(success.descriptions.every(text => text.includes('app://note/')))
  } finally { cloud.cleanup() }
})

test('取消冲突不会覆盖任一端，重试保留两份，历史不重复', () => {
  const cloud = createCloud()
  try {
    const title = '冲突选择'
    startWithSharedNote(cloud, title, '起点')
    cloud.run('A', [{ op: 'edit', title, content: '本机' }])
    cloud.run('B', [{ op: 'edit', title, content: '云端' }, { op: 'sync' }])
    cloud.run('A', [{ op: 'conflictChoice', choice: 'cancel' }, { op: 'trySync' }])
    assert.equal(cloud.note('A', title).content, '本机')
    assert.equal(cloud.run('A', [{ op: 'versions', title }])[0].length, 2)
    cloud.run('A', [{ op: 'conflictChoice', choice: 'both' }, { op: 'sync' }])
    assert.equal(cloud.note('A', title + ' · 云端副本').content, '云端')
    assert.deepEqual(cloud.run('A', [{ op: 'versions', title }])[0].sort(), ['本机', '云端'].sort())
    cloud.sync('A')
    cloud.sync('B')
    assert.equal(cloud.note('B', title).content, '本机')
    assert.equal(cloud.note('B', title + ' · 云端副本').content, '云端')
  } finally { cloud.cleanup() }
})

test('持续未知的云端正文先保存为副本，再上传并收敛', () => {
  const cloud = createCloud()
  const title = '未知正文'
  const localBody = '原正文'
  const unknownBody = '别处写的正文'
  const sync = { op: 'sync' }
  const readRemote = { op: 'readRemoteNote', title }
  try {
    startWithSharedNote(cloud, title, localBody)
    const [first, firstRemote, second, secondRemote] = cloud.run('A', [
      { op: 'corruptRemote', title, content: unknownBody },
      { op: 'setTags', title, tags: '新标签' },
      sync, readRemote, sync, readRemote,
    ])
    assert.equal(first.errors, 1)
    assert.equal(firstRemote.content, unknownBody)
    assert.equal(second.errors, 1)
    assert.equal(secondRemote.content, unknownBody)
    const [healed, healedRemote] = cloud.run('A', [{ op: 'ageUnknownBodies' }, sync, readRemote])
    assert.equal(healed.errors, 0)
    assert.equal(healedRemote.content, localBody)
    assert.equal(cloud.note('A', title + ' · 云端副本')?.content, unknownBody)
    cloud.sync('A')
    cloud.sync('B')
    for (const device of ['A', 'B']) {
      const idle = cloud.sync(device)
      assert.deepEqual([idle.uploaded, idle.downloaded, idle.deleted], [0, 0, 0])
      assert.equal(cloud.notesOf(device).filter(note => note.title === title + ' · 云端副本').length, 1)
    }
    assert.deepEqual(cloud.notesOf('A'), cloud.notesOf('B'))
    assert.deepEqual(first.issues.map(({ title, level, kind }) => ({ title, level, kind })), [
      { title, level: 'error', kind: 'notes' },
    ])
  } finally { cloud.cleanup() }
})

test('未知云端正文再次变化后重新计时', () => {
  const cloud = createCloud()
  const title = '变化的未知正文'
  try {
    startWithSharedNote(cloud, title, '原正文')
    const [first, changed, remote] = cloud.run('A', [
      { op: 'corruptRemote', title, content: '首次未知正文' },
      { op: 'setTags', title, tags: '新标签' },
      { op: 'sync' },
      { op: 'ageUnknownBodies' },
      { op: 'corruptRemote', title, content: '另一种正文' },
      { op: 'sync' }, { op: 'readRemoteNote', title },
    ])
    assert.equal(first.errors, 1)
    assert.equal(changed.errors, 1)
    assert.equal(remote.content, '另一种正文')
    assert.equal(cloud.notesOf('A').length, 1)
    const [healed] = cloud.run('A', [{ op: 'ageUnknownBodies' }, { op: 'sync' }])
    assert.equal(healed.errors, 0)
    assert.equal(cloud.note('A', title + ' · 云端副本')?.content, '另一种正文')
  } finally { cloud.cleanup() }
})

test('锁定状态不同的未知云端正文始终保留', () => {
  const cloud = createCloud()
  const title = '上锁笔记'
  try {
    startWithSharedNote(cloud, title, 'FLOTA-LOCK-1:密文')
    const [first, aged, remote] = cloud.run('A', [
      { op: 'corruptRemote', title, content: '云端明文' },
      { op: 'setTags', title, tags: '新标签' },
      { op: 'sync' },
      { op: 'ageUnknownBodies' },
      { op: 'sync' }, { op: 'readRemoteNote', title },
    ])
    assert.equal(first.errors, 1)
    assert.equal(aged.errors, 1)
    assert.equal(remote.content, '云端明文')
    assert.equal(cloud.notesOf('A').length, 1)
  } finally { cloud.cleanup() }
})

test('缺失的云端图片关联笔记并提示，补齐后自动下载', () => {
  const cloud = createCloud()
  const title = '带缺失图片的笔记'
  const imagePath = 'images/missing.png'
  const categories = { op: 'categories', value: ['notes', 'images'] }
  const sync = { op: 'sync' }
  try {
    cloud.run('A', [{ op: 'create', title, content: `![图片](${imagePath})` }, sync])
    const [missing, stillMissing] = cloud.run('B', [categories, sync, sync])
    for (const result of [missing, stillMissing]) {
      assert.equal(result.errors, 0)
      assert.equal(result.success, true)
      assert.equal(result.warnings.length, 1)
      assert.equal(result.calls.filter(call => call.method === 'downloadBinary').length, 1)
      assert.deepEqual(result.issues.map(({ title, level, kind }) => ({ title, level, kind })), [
        { title, level: 'warning', kind: 'images' },
      ])
    }
    cloud.addRemoteAsset(imagePath, 'image bytes')
    const [repaired, image, idle] = cloud.run('B', [categories, sync, { op: 'readAsset', path: imagePath }, sync])
    assert.deepEqual(repaired.warnings, [])
    assert.deepEqual(repaired.issues, [])
    assert.equal(image, 'image bytes')
    assert.equal(idle.calls.filter(call => call.method === 'downloadBinary').length, 0)
  } finally { cloud.cleanup() }
})
