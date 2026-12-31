import notePrivacyModule = require('./notePrivacy.mjs')
const { redactLockedNoteLinks, unlockedNoteSql } = notePrivacyModule;

function redactTodoDescription(description, dao) {
  let lookup;
  return redactLockedNoteLinks(description, id => {
    lookup ||= (dao?.getDB?.() || dao)?.prepare?.(`SELECT NOT (${unlockedNoteSql}) AS locked
      FROM notes WHERE sync_id = ? OR id = ? ORDER BY (sync_id = ?) DESC LIMIT 1`);
    return Boolean(lookup?.get(id, id, id)?.locked);
  });
}

function redactTodo(todo, dao) {
  if (!todo) return todo;
  const description = redactTodoDescription(todo.description, dao);
  return description === todo.description ? todo : { ...todo, description };
}

export = { redactTodo, redactTodoDescription };
