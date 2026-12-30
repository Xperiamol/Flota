// 主窗口顶栏整条是拖动区，只有真正的按钮能点。放进顶栏的独立组件，触发元素必须是按钮。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = name => fs.readFileSync(new URL(`../../src/components/${name}`, import.meta.url), 'utf8')

test('顶栏里的同步状态和 AI 入口用按钮打开', () => {
  assert.match(read('layout/TitleBar.jsx'), /:is\(button, \[role="button"\]/)
  for (const file of ['sync/SyncStatusIndicator.jsx', 'layout/TitleBarAIButton.jsx']) {
    const source = read(file)
    const triggers = [...source.matchAll(/<(\w+)(\s+(?:(?!<\w)[\s\S])*?onClick=\{(?:\(e\) => setAnchorEl|\(\) => setOpen\(!open))/g)]
    assert.ok(triggers.length > 0, file)
    for (const [, tag, props] of triggers) {
      assert.ok(/Button$/.test(tag) || /component="button"/.test(props), `${file} 的 <${tag}> 点不到`)
    }
  }
})
