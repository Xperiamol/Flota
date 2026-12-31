const assert = require('node:assert/strict');
const path = require('node:path');
const { getInstance } = require('../../electron/dao/DatabaseManager');
const NoteService = require('../../electron/services/NoteService');
const TodoDAO = require('../../electron/dao/TodoDAO');
const AIChatService = require('../../electron/services/aichat');
const { createActionJournal } = require('../../electron/services/aichat/actionJournal');

async function main() {
  const manager = getInstance();
  await manager.initialize(path.join(process.env.HOME, 'action-journal.sqlite'));
  const noteService = new NoteService();
  const { noteDAO } = noteService;
  const todoDAO = new TodoDAO();
  const db = noteDAO.getDB();
  const chat = new AIChatService({}, noteDAO, todoDAO, null);
  chat.setActionJournalNoteService(noteService);

  const journal = createActionJournal({ getDb: () => db, noteService, todoDAO });
  journal.install();
  journal.install();
  assert.equal(journal.begin('update_memory'), null);

  let nextAction = 0;
  const execute = async (name, args, overrides?) => {
    const actionId = `action-${++nextAction}`;
    const response = await chat.executePendingAction(actionId, overrides, { name, args });
    assert.equal(response.success, true, JSON.stringify(response));
    return { actionId, result: response.result };
  };
  const run = async (...args: [any, any, any?]) => {
    const { actionId, result } = await execute(...args);
    assert.equal(result.actionId, actionId);
    assert.equal(result.undoable, true);
    return result;
  };
  const undo = ({ actionId }) => assert.deepEqual(chat.undoAction(actionId), { success: true });
  const createNote = (args = {}) => noteDAO.create({ title: '原始标题', content: '原始正文', ...args });
  const noteFields = ({ title, content, tags, category }) => ({ title, content, tags, category });

  const noteEvents = [];
  noteService.on('note-updated', note => noteEvents.push(['updated', note.id]));
  noteService.on('note-deleted', ({ id }) => noteEvents.push(['deleted', id]));
  let todoBroadcasts = 0;
  chat.setTodosChangedListener(() => { todoBroadcasts++; });

  const createdNote = await run('create_note', { title: '新笔记', content: '新正文' });
  undo(createdNote);
  assert.equal(noteDAO.findByIdIncludeDeleted(createdNote.id).is_deleted, 1);
  assert.deepEqual(noteEvents.pop(), ['deleted', createdNote.id]);
  assert.deepEqual(chat.undoAction(createdNote.actionId), { success: true, already: true });

  const saved = await run('save_document', { title: '文档', content: '文档正文' });
  undo(saved);
  assert.equal(noteDAO.findByIdIncludeDeleted(saved.noteId).is_deleted, 1);

  const note = createNote();
  const edited = await run('edit_note', { id: note.id, title: '修改', content: '修改正文', tags: '标签', category: '分类' });
  undo(edited);
  assert.deepEqual(noteFields(noteDAO.findById(note.id)), noteFields(note));
  assert.deepEqual(noteEvents.pop(), ['updated', note.id]);

  const excluded = createNote();
  const mixed = await run('edit_notes', { edits: [{ id: excluded.id, title: '不执行' }] }, { edits: [
    { id: note.id, title: '批量修改' }, { id: excluded.id }, { id: -1, title: '不存在' }
  ] });
  assert.equal(mixed.succeeded, 1);
  assert.equal(mixed.failed, 2);
  noteDAO.update(excluded.id, { title: '用户修改失败项' });
  undo(mixed);
  assert.deepEqual(noteFields(noteDAO.findById(note.id)), noteFields(note));
  assert.equal(noteDAO.findById(excluded.id).title, '用户修改失败项');

  const noChange = await execute('edit_note', { id: note.id, title: note.title });
  assert.equal(noChange.result.undoable, undefined);

  const singleTodo = await run('create_todo', {
    content: '待办', source_note_id: note.sync_id, embed_in_note: true, subtasks: [{ content: '子待办' }]
  });
  assert.match(noteDAO.findById(note.id).content, /app:\/\/todo-list\//);
  undo(singleTodo);
  assert.deepEqual(noteFields(noteDAO.findById(note.id)), noteFields(note));
  assert.equal(todoBroadcasts, 2);
  const assertTrashed = (todo) => {
    for (const { id } of [todo, ...todo.subtasks]) {
      assert.equal(todoDAO.findByIdIncludeDeleted(id).is_deleted, 1);
    }
  };
  assertTrashed(singleTodo);

  const batch = await run('create_todos', {
    todos: [{ content: '第一项' }, { content: '第二项', subtasks: [{ content: '子任务' }] }],
    source_note_id: note.id, embed_in_note: true
  });
  undo(batch);
  batch.todos.forEach(assertTrashed);
  assert.deepEqual(noteFields(noteDAO.findById(note.id)), noteFields(note));

  const rollback = await run('create_todos', { todos: [{ content: '事务甲' }, { content: '事务乙' }] });
  const softDelete = todoDAO.softDelete;
  todoDAO.softDelete = function (id) {
    if (id === rollback.todos[1].id) throw new Error('模拟回收站写入失败');
    return softDelete.call(this, id);
  };
  try {
    assert.match(chat.undoAction(rollback.actionId).error, /模拟回收站写入失败/);
    for (const { id } of rollback.todos) assert.equal(todoDAO.findById(id).is_deleted, 0);
  } finally {
    todoDAO.softDelete = softDelete;
  }
  undo(rollback);

  const conflict = await run('edit_notes', { edits: [
    { id: note.id, title: '必须保留' }, { id: excluded.id, title: 'AI 标题' }
  ] });
  noteDAO.update(excluded.id, { content: '用户新正文' });
  const conflictState = [note.id, excluded.id].map(id => noteDAO.findById(id));
  assert.match(chat.undoAction(conflict.actionId).error, new RegExp(`笔记 #${excluded.id}.*修改`));
  assert.deepEqual([note.id, excluded.id].map(id => noteDAO.findById(id)), conflictState);

  const todoConflict = await run('create_todo', { content: '父待办', subtasks: [{ content: '原子待办' }] });
  const child = todoConflict.subtasks[0];
  todoDAO.update(child.id, { is_completed: 1 });
  assert.match(chat.undoAction(todoConflict.actionId).error, new RegExp(`待办 #${child.id}.*修改`));
  assert.equal(todoDAO.findById(todoConflict.id).is_deleted, 0);
  assert.equal(todoDAO.findById(child.id).is_completed, 1);
  todoDAO.update(child.id, { is_completed: 0 });
  const newChild = todoDAO.create({ content: '用户新增子待办', parent_todo_id: todoConflict.sync_id });
  assert.match(chat.undoAction(todoConflict.actionId).error, /已添加子待办/);
  assert.equal(todoDAO.findById(newChild.id).is_deleted, 0);

  const privateNote = createNote({ content: '旧明文' });
  const privateEdit = await run('edit_note', { id: privateNote.id, content: '新明文' });
  const savedEntries = db.prepare('SELECT before, after, purged FROM ai_action_journal_entries WHERE target_id = ? AND kind = ?');
  assert.match(savedEntries.get(privateNote.id, 'note').before, /旧明文/);
  noteDAO.update(privateNote.id, { content: 'FLOTA-LOCK-1:fixture' });
  assert.deepEqual(savedEntries.all(privateNote.id, 'note'), [{ before: null, after: null, purged: 1 }]);
  assert.match(chat.undoAction(privateEdit.actionId).error, /已上锁/);

  const deleted = await run('create_note', { title: '待永久删除', content: '将清除' });
  noteDAO.softDelete(deleted.id);
  noteDAO.hardDelete(deleted.id);
  assert.deepEqual(savedEntries.all(deleted.id, 'note'), [{ before: null, after: null, purged: 1 }]);
  assert.match(chat.undoAction(deleted.actionId).error, /已删除/);

  chat._actionJournal.commit = () => { throw new Error('模拟写入失败'); };
  const unjournaled = await execute('create_note', { title: '仍可创建', content: '成功' });
  assert.equal(unjournaled.result.undoable, undefined);
  assert.equal(noteDAO.findById(unjournaled.result.id).title, '仍可创建');

  console.log('RESULT action journal passed');
}

main().catch(error => console.error('ERROR', error.stack));
