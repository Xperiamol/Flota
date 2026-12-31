import { tr } from '../../../utils/tr.ts'
import TaskItem from '@tiptap/extension-task-item'
import type { TaskItemOptions } from '@tiptap/extension-task-item'
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { createTodo, deleteTodo, fetchTodos, updateTodo } from '../../../api/todoAPI'
import { findTodoByReference, refreshTodoReferences, retainTodoReferences, todoReferenceStore } from '../../../hooks/useTodoReferences'
import { getTodoCompletionState, isTodoOverdue, shortDueLabel as dueLabel } from '../../../utils/todoDisplayUtils'
import { referenceLink } from '../../../utils/todoReferences'
import { linkedTaskLabel, todoReferenceFromHref } from '../../../utils/linkedTasks'
import { setLinkedTodo } from '../../../utils/linkedToggle'
import { trackEditorSave } from '../../../utils/editorSaveRegistry'
import { notifyError, notifyWithAction } from '../../../utils/notify'

/**
 * 任务列表的一项，可以「加入待办」变成关联任务（attrs.todoRef = 待办的 sync_id）。
 *
 * - 外观和普通任务一样，只在行尾多一个小标记（截止时间、象限色点）
 * - 勾选状态以待办为准：两边勾哪边都同步
 * - 在笔记里改这一行的文字，等于给待办改名（停顿后再写入）；待办在别处改了名，打开笔记时这一行跟着更新
 * - 删掉这一行只是取消关联，待办保留；提示条上可以顺手把待办也删掉
 *
 * Markdown 里存成 `- [ ] [文字](app://todo/<sync_id>)`；旧版单独一行的待办链接读进来也变成关联任务。
 */

const QUADRANT_COLORS = { both: '#f44336', important: '#ff9800', urgent: '#2196f3' }
const SYNC_META = 'linkedTaskSync'
const RENAME_DELAY = 800

export interface LinkedTaskItemOptions extends TaskItemOptions {
  linking: boolean
  getSourceNote: () => any
}

declare module '@tiptap/core' {
  interface EditorEvents {
    'linked-task-menu': { pos: number; reference: string; todo: any; x: number; y: number }
  }
  interface Commands<ReturnType> {
    linkedTaskItem: { unlinkTask: (pos: number) => ReturnType }
  }
}

const quadrantColor = (todo: any) => {
  const important = Boolean(todo?.is_important)
  const urgent = Boolean(todo?.is_urgent)
  if (important && urgent) return QUADRANT_COLORS.both
  if (important) return QUADRANT_COLORS.important
  if (urgent) return QUADRANT_COLORS.urgent
  return ''
}

const firstText = (node: ProseMirrorNode | null | undefined) => (node?.firstChild?.textContent || '').replace(/\u200B/g, '').trim()

/** 文档里所有关联任务：引用 → { pos, node, text } */
const collectLinked = (doc: ProseMirrorNode) => {
  const linked = new Map<string, { pos: number; node: ProseMirrorNode; text: string }>()
  doc.descendants((node, pos) => {
    if (node.type.name === 'taskItem' && node.attrs.todoRef) linked.set(node.attrs.todoRef, { pos, node, text: firstText(node) })
  })
  return linked
}

const setTaskAttrs = (editor: Editor, pos: number, attrs: Record<string, any>, { history = true } = {}) => editor.chain().command(({ tr }) => {
  const node = tr.doc.nodeAt(pos)
  if (!node || node.type.name !== 'taskItem') return false
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
  if (!history) tr.setMeta('addToHistory', false).setMeta(SYNC_META, true)
  return true
}).run()

/** 把一项任务建成待办并关联；返回是否成功 */
export async function promoteTask(editor: Editor, pos: number, sourceNote?: any) {
  const node = editor.state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'taskItem' || node.attrs.todoRef) return false
  const text = firstText(node)
  if (!text) return false
  const todo = await createTodo({ content: text.slice(0, 200), description: sourceNote ? referenceLink('note', sourceNote) : '' })
  const reference = todo?.sync_id || todo?.id
  if (reference == null) throw new Error(tr('待办没有建成'))
  if (node.attrs.checked && todo?.id != null) await setLinkedTodo(todo.id, true)
  // 建待办期间这一项可能挪了位置：按原节点找回来
  let target = pos
  if (editor.state.doc.nodeAt(pos) !== node) {
    target = -1
    editor.state.doc.descendants((child, childPos) => { if (target < 0 && child === node) target = childPos })
  }
  if (target < 0) return false
  setTaskAttrs(editor, target, { todoRef: String(reference) })
  refreshTodoReferences()
  return true
}

export const LinkedTaskItem = TaskItem.extend<LinkedTaskItemOptions, any>({
  addOptions() {
    return {
      ...this.parent?.(),
      nested: true,
      // 关闭时只是普通任务列表（待办描述里的编辑器不再嵌套待办）
      linking: true,
      /** @type {() => object | null} 当前笔记，新建的待办会关联回它 */
      getSourceNote: () => null,
    }
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      todoRef: {
        default: null,
        keepOnSplit: false,
        parseHTML: (element) => element.getAttribute('data-todo-ref') || null,
        renderHTML: (attributes) => (attributes.todoRef ? { 'data-todo-ref': attributes.todoRef } : {}),
      },
    }
  },

  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          const reference = node.attrs.todoRef
          if (!reference) {
            state.write(`${node.attrs.checked ? '[x]' : '[ ]'} `)
            state.renderContent(node)
            return
          }
          // 勾选状态以待办为准，正文里写的是保存时的快照
          const todo = findTodoByReference(todoReferenceStore.getState().todos, reference)
          const checked = todo ? getTodoCompletionState(todo).completed : node.attrs.checked
          state.write(`${checked ? '[x]' : '[ ]'} ${linkedTaskLabel(firstText(node), reference)}`)
          if (node.firstChild) state.closeBlock(node.firstChild)
          node.forEach((child, _offset, index) => { if (index > 0) state.render(child, node, index) })
        },
        parse: {
          updateDOM(element) {
            // tiptap-markdown 自带的处理：markdown-it 输出的任务项 → taskItem
            element.querySelectorAll('.task-list-item').forEach((item) => {
              const input = item.querySelector('input')
              item.setAttribute('data-type', 'taskItem')
              if (input) {
                item.setAttribute('data-checked', input.checked)
                input.remove()
              }
            })
            // 文字恰好是一个待办链接的任务 → 关联任务，链接拆成纯文字
            element.querySelectorAll('li[data-type="taskItem"]').forEach((item) => {
              const holder = item.firstElementChild?.tagName === 'P' ? item.firstElementChild : item
              const inline = [...holder.childNodes].filter((child) => !(child.nodeType === 1 && /^(UL|OL)$/.test(child.tagName)))
              const meaningful = inline.filter((child) => !(child.nodeType === 3 && !child.textContent.trim()))
              if (meaningful.length !== 1 || meaningful[0].nodeName !== 'A') return
              const reference = todoReferenceFromHref(meaningful[0].getAttribute('href'))
              if (!reference) return
              item.setAttribute('data-todo-ref', reference)
              meaningful[0].replaceWith(document.createTextNode(meaningful[0].textContent))
            })
            // 旧版：单独成段的待办链接（以前显示成卡片）→ 一项关联任务
            element.querySelectorAll('p').forEach((paragraph) => {
              const children = [...paragraph.childNodes].filter((child) => !(child.nodeType === 3 && !child.textContent.trim()))
              if (children.length !== 1 || children[0].nodeName !== 'A') return
              const reference = todoReferenceFromHref(children[0].getAttribute('href'))
              if (!reference) return
              const todo = findTodoByReference(todoReferenceStore.getState().todos, reference)
              const list = document.createElement('ul')
              list.setAttribute('data-type', 'taskList')
              list.setAttribute('data-tight', 'true')
              const item = document.createElement('li')
              item.setAttribute('data-type', 'taskItem')
              item.setAttribute('data-checked', String(Boolean(todo && getTodoCompletionState(todo).completed)))
              item.setAttribute('data-todo-ref', reference)
              const text = document.createElement('p')
              text.textContent = children[0].textContent
              item.append(text)
              list.append(item)
              paragraph.replaceWith(list)
            })
          },
        },
      },
    }
  },

  addNodeView() {
    const createParentView = this.parent?.()
    const options = this.options
    return (props) => {
      const view = createParentView(props)
      const { editor, getPos } = props
      let node = props.node
      const item = view.dom
      const checkbox = item.querySelector<HTMLInputElement>('input[type="checkbox"]')
      const meta = document.createElement('span')
      meta.className = 'flota-task-meta'
      meta.contentEditable = 'false'
      item.append(meta)

      let release = null
      let unsubscribe = null
      let busy = false
      let completionRevision = 0

      const position = () => (typeof getPos === 'function' ? getPos() : null)
      const currentTodo = () => (node.attrs.todoRef ? findTodoByReference(todoReferenceStore.getState().todos, node.attrs.todoRef) : null)

      const button = (label: string, className: string, onClick: (event: any) => void, title?: string) => {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = className
        element.textContent = label
        if (title) element.title = title
        element.addEventListener('mousedown', (event) => event.preventDefault())
        element.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          onClick(event)
        })
        return element
      }

      const openMenu = (event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        editor.emit('linked-task-menu', { pos: position(), reference: node.attrs.todoRef, todo: currentTodo(), x: rect.left, y: rect.bottom + 4 })
      }

      const render = () => {
        const reference = node.attrs.todoRef
        item.classList.toggle('is-linked', Boolean(reference))
        meta.replaceChildren()
        if (!reference) {
          checkbox.disabled = false
          if (options.linking && editor.isEditable && firstText(node)) {
            meta.append(button(tr('加入待办'), 'flota-task-promote', async () => {
              if (busy) return
              busy = true
              try {
                const pos = position()
                if (typeof pos === 'number') await promoteTask(editor, pos, options.getSourceNote?.())
              } catch (error) {
                notifyError(tr('加入待办失败：{0}', error?.message || tr('未知原因')))
              } finally { busy = false }
            }, tr('建成待办，之后勾选和改名两边同步')))
          }
          return
        }

        const { loading } = todoReferenceStore.getState()
        const todo = currentTodo()
        if (!todo) {
          if (loading) return
          item.classList.add('is-missing')
          meta.append(button(tr('待办已删除'), 'flota-task-badge is-missing', openMenu))
          return
        }
        item.classList.remove('is-missing')
        const { completed: done, disabled } = getTodoCompletionState(todo)
        checkbox.checked = done
        item.dataset.checked = String(done)
        checkbox.disabled = !editor.isEditable || disabled

        const badge = button('', 'flota-task-badge', openMenu, tr('已同步到待办 · 点击查看'))
        const color = quadrantColor(todo)
        if (color) {
          const dot = document.createElement('span')
          dot.className = 'flota-task-dot'
          dot.style.backgroundColor = color
          badge.append(dot)
        }
        const due = done ? '' : dueLabel(todo)
        if (due) {
          const text = document.createElement('span')
          text.textContent = due
          if (isTodoOverdue(todo)) text.className = 'is-overdue'
          badge.append(text)
        }
        const icon = document.createElement('span')
        icon.className = 'flota-task-link-icon'
        icon.setAttribute('aria-hidden', 'true')
        badge.append(icon)
        badge.setAttribute('aria-label', tr('待办「{0}」{1}', todo.content, due ? tr('，{0}到期', due) : ''))
        meta.append(badge)
      }

      const attach = () => {
        if (node.attrs.todoRef && !release) {
          release = retainTodoReferences()
          unsubscribe = todoReferenceStore.subscribe(render)
        } else if (!node.attrs.todoRef && release) {
          unsubscribe?.(); release(); release = null; unsubscribe = null
        }
      }

      // 关联任务的勾选改走待办：在捕获阶段拦下，tiptap 自己的处理（改 attrs.checked）就不会执行
      const onChange = async (event) => {
        if (event.target !== checkbox || !node.attrs.todoRef) return
        event.stopPropagation()
        const desired = checkbox.checked
        const todo = currentTodo()
        if (!todo || !editor.isEditable) { checkbox.checked = !desired; return }
        const revision = ++completionRevision
        try {
          const updated = await setLinkedTodo(todo.id, desired)
          if (!updated) return
          await refreshTodoReferences()
          if (editor.isDestroyed || revision !== completionRevision || currentTodo()?.id !== todo.id) return
          // 正文里的快照也跟着改，撤销时回到原来的状态
          const pos = position()
          if (typeof pos === 'number') setTaskAttrs(editor, pos, { checked: getTodoCompletionState(updated).completed })
          render()
        } catch (error) {
          await refreshTodoReferences()
          if (!editor.isDestroyed && revision === completionRevision) render()
          notifyError(error?.message || tr('操作失败'))
        }
      }
      item.addEventListener('change', onChange, true)

      attach()
      render()

      const parentUpdate = view.update
      view.update = (updatedNode, ...rest) => {
        if (!parentUpdate(updatedNode, ...rest)) return false
        const textChanged = Boolean(firstText(updatedNode)) !== Boolean(firstText(node))
        const linkChanged = Boolean(updatedNode.attrs.todoRef) !== Boolean(node.attrs.todoRef)
        node = updatedNode
        attach()
        // 普通任务打字时只在「有没有文字」变化时刷新「加入待办」按钮
        if (node.attrs.todoRef || linkChanged || textChanged) render()
        return true
      }
      // 行尾标记是不可编辑的装饰，不让 ProseMirror 把对它的改动当成内容变化
      // 勾选框、行尾标记都在 contentDOM 外面，对它们的改动（disabled、按钮重建）不是内容变化
      view.ignoreMutation = (mutation) => mutation.type !== 'selection' && !view.contentDOM.contains(mutation.target)
      view.stopEvent = (event) => meta.contains(event.target as globalThis.Node)
      const parentDestroy = view.destroy
      view.destroy = () => {
        parentDestroy?.()
        item.removeEventListener('change', onChange, true)
        unsubscribe?.()
        release?.()
      }
      return view
    }
  },

  onCreate() {
    if (!this.options.linking) return
    const editor = this.editor
    // 已经同步过的文字：只有这一行真的被改过才写回待办，避免把笔记里的旧快照写回去
    this.storage.seenText = new Map([...collectLinked(editor.state.doc)].map(([reference, entry]) => [reference, entry.text]))
    this.storage.renameTimer = null
    this.storage.pendingRenames = new Map()
    this.storage.renameWrites = new Map()
    this.storage.flushRenames = () => {
      const { todos, loading } = todoReferenceStore.getState()
      this.storage.pendingRenames.forEach((text, reference) => {
        const todo = findTodoByReference(todos, reference)
        if (!todo && !loading) return
        let write = this.storage.renameWrites.get(reference)
        if (write?.promise && write.text === text) return
        if (!write?.promise && text === this.storage.seenText.get(reference)) {
          this.storage.pendingRenames.delete(reference)
          return
        }
        if (!write) {
          write = {}
          this.storage.renameWrites.set(reference, write)
        }
        const save = async () => {
          const target = todo || findTodoByReference(await fetchTodos({ includeCompleted: true }), reference)
          if (!target) return false
          await updateTodo(target.id, { content: text.slice(0, 200) })
          return true
        }
        const promise = (write.promise ? write.promise.then(save, save) : save()).then((saved) => {
          if (!saved) return
          this.storage.seenText.set(reference, text)
          if (this.storage.pendingRenames.get(reference) === text) this.storage.pendingRenames.delete(reference)
          void refreshTodoReferences()
        })
        write.text = text
        write.promise = promise
        // 退出和同步要等它写完；写不成已经提示过，不能因为一个待办名字一直关不掉窗口
        trackEditorSave(write, promise.catch(() => {}))
        const clearWrite = () => { if (write.promise === promise) write.promise = null }
        promise.then(clearWrite, (error) => {
          clearWrite()
          notifyError(tr('待办改名没成功：{0}', error?.message || tr('未知原因')))
        })
      })
    }
    this.storage.pendingRemoval = new Set()
    this.storage.watch = () => {
      if (this.storage.release) return
      this.storage.release = retainTodoReferences()
      this.storage.unsubscribe = todoReferenceStore.subscribe(() => this.storage.pullRenames())
    }
    // 待办在别处改了名：笔记里这一行跟着改（不进撤销栈）
    this.storage.pullRenames = () => {
      if (editor.isDestroyed || !editor.isEditable) return
      const { todos } = todoReferenceStore.getState()
      const updates = []
      collectLinked(editor.state.doc).forEach((entry, reference) => {
        const todo = findTodoByReference(todos, reference)
        if (!todo?.content || todo.content === entry.text) return
        // 笔记里改过、还没写回待办的，以笔记为准
        if (this.storage.pendingRenames.has(reference) || this.storage.renameWrites.get(reference)?.promise ||
          entry.text !== this.storage.seenText.get(reference)) return
        // 正在改的这一行先不动，改完会写回待办
        const { from } = editor.state.selection
        if (editor.isFocused && from > entry.pos && from < entry.pos + entry.node.nodeSize) return
        updates.push({ entry, text: todo.content, reference })
      })
      if (!updates.length) return
      editor.chain().command(({ tr }) => {
        updates.sort((a, b) => b.entry.pos - a.entry.pos).forEach(({ entry, text }) => {
          const paragraph = entry.node.firstChild
          if (!paragraph) return
          const start = entry.pos + 2
          tr.replaceWith(start, start + paragraph.content.size, editor.schema.text(text))
        })
        tr.setMeta('addToHistory', false).setMeta(SYNC_META, true)
        return true
      }).run()
      updates.forEach(({ reference, text }) => this.storage.seenText.set(reference, text))
    }
    // 只有笔记里有关联任务时才加载待办
    if (this.storage.seenText.size) this.storage.watch()
  },

  onTransaction({ transaction }) {
    if (!this.options.linking || !transaction.docChanged || !this.storage.seenText) return
    const editor = this.editor
    const before = collectLinked(transaction.before)
    const after = collectLinked(transaction.doc)
    const fromSync = transaction.getMeta(SYNC_META)
    // 整篇替换（切换笔记、云端同步）不算用户删除
    const wholeDoc = transaction.steps.some((step) => (step as any).from === 0 && (step as any).to >= transaction.before.content.size)
    if (after.size) this.storage.watch?.()
    if (fromSync || wholeDoc || transaction.getMeta('preventUpdate')) {
      after.forEach((entry, reference) => {
        if (!this.storage.pendingRenames.has(reference)) this.storage.seenText.set(reference, entry.text)
      })
      return
    }

    // 捕获改名，销毁时可以冲刷最后一次编辑，即使计时器还未运行。
    after.forEach((entry, reference) => {
      if (!this.storage.seenText.has(reference)) this.storage.seenText.set(reference, entry.text)
      else if (entry.text !== before.get(reference)?.text) {
        if (entry.text) this.storage.pendingRenames.set(reference, entry.text)
        else this.storage.pendingRenames.delete(reference)
      }
    })
    clearTimeout(this.storage.renameTimer)
    this.storage.renameTimer = setTimeout(this.storage.flushRenames, RENAME_DELAY)

    // 删掉了关联任务：待办保留，提示条上可以一起删掉
    const removed = [...before.keys()].filter((reference) => !after.has(reference))
    if (!removed.length) return
    removed.forEach((reference) => {
      this.storage.pendingRenames.delete(reference)
      this.storage.pendingRemoval.add(reference)
    })
    clearTimeout(this.storage.removalTimer)
    this.storage.removalTimer = setTimeout(() => {
      if (editor.isDestroyed) return
      const still = collectLinked(editor.state.doc)
      const { todos } = todoReferenceStore.getState()
      const gone = [...this.storage.pendingRemoval].filter((reference) => !still.has(reference))
        .map((reference) => findTodoByReference(todos, reference)).filter(Boolean)
      this.storage.pendingRemoval.clear()
      if (!gone.length) return
      const label = gone.length === 1 ? tr('「{0}」', gone[0].content) : tr('{0} 条任务', gone.length)
      notifyWithAction(tr('已从笔记移除{0}，待办仍保留', label), {
        label: tr('同时删除待办'),
        onClick: async () => {
          try {
            for (const todo of gone) await deleteTodo(todo.id)
            refreshTodoReferences()
          } catch (error) {
            notifyError(tr('删除待办失败：{0}', error?.message || tr('未知原因')))
          }
        },
      }, 'info')
    }, 400)
  },

  onDestroy() {
    clearTimeout(this.storage.renameTimer)
    this.storage.flushRenames?.()
    clearTimeout(this.storage.removalTimer)
    this.storage.unsubscribe?.()
    this.storage.release?.()
  },

  addCommands() {
    return {
      ...this.parent?.(),
      /** 取消关联：变回普通任务，待办保留 */
      unlinkTask: (pos) => ({ tr, state, dispatch }) => {
        const node = state.doc.nodeAt(pos)
        if (!node || node.type.name !== 'taskItem' || !node.attrs.todoRef) return false
        if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, todoRef: null })
        return true
      },
    }
  },
})

/** 把文档里还没关联的未完成任务都建成待办；返回建了几条 */
export async function promoteAllTasks(editor: Editor, sourceNote?: any) {
  const pending: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'taskItem' && !node.attrs.todoRef && !node.attrs.checked && firstText(node)) pending.push(pos)
  })
  let created = 0
  // 从后往前：前面的改动不会让后面记下的位置失效
  for (const pos of pending.reverse()) {
    if (await promoteTask(editor, pos, sourceNote)) created += 1
  }
  return created
}

export default LinkedTaskItem
