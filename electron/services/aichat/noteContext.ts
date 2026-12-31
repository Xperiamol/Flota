import notePrivacyModule = require('../../utils/notePrivacy.mjs')
const { isLockedNote, isLockedContent, vaultPrefix } = notePrivacyModule;

// 上锁或进了回收站的笔记，正文都不能再发给模型
const isHiddenRow = note => Boolean(note && (note.is_deleted || isLockedNote(note)));

function filterNoteContext(context, findById?) {
  if (!context) return context;
  const visible = note => note && !isLockedNote(note) && !isLockedContent(note.excerpt)
    && !(note.id != null && isHiddenRow(findById?.(note.id)));
  const safe = { ...context };
  if (safe.currentNote && !visible(safe.currentNote)) {
    delete safe.currentNote;
    if (safe.location) safe.location = { ...safe.location, noteOpen: false };
  }
  if (Array.isArray(safe.relatedNotes)) safe.relatedNotes = safe.relatedNotes.filter(visible);
  return safe;
}

const noteTools = new Set([
  'search_notes', 'read_note', 'get_current_note', 'read_current_note', 'search_in_current_note',
  'summarize_current_note_section', 'read_note_image', 'read_whiteboard', 'edit_note', 'edit_notes'
]);

function hasLockedNoteHistory(transcript, noteIds, findById) {
  const rows = new Map();
  // missingHides：曾经读到过正文、现在库里没有这一行，说明已从回收站清掉
  const hidden = (id, missingHides = false) => {
    if (id == null) return false;
    const key = String(id);
    if (!rows.has(key)) rows.set(key, findById(id) || null);
    const note = rows.get(key);
    return note ? isHiddenRow(note) : missingHides;
  };
  if (noteIds.some(id => hidden(id))) return true;
  return transcript.some(message => message.content?.some?.(block => {
    if (block.type === 'toolCall' && noteTools.has(block.name)) {
      const { id, note_id, edits } = block.arguments || {};
      return hidden(id) || hidden(note_id) || (Array.isArray(edits) && edits.some(edit => hidden(edit?.id)));
    }
    if (message.role !== 'toolResult' || !noteTools.has(message.toolName) || block.type !== 'text') return false;
    if (block.text.includes(vaultPrefix)) return true;
    // Note IDs precede note text, including in older tool results truncated during persistence.
    const succeeded = !block.text.includes('"success":false');
    return [...block.text.matchAll(/"(?:id|note_id)"\s*:\s*(\d+)/g)].some(match => hidden(match[1], succeeded));
  }));
}

export = { filterNoteContext, hasLockedNoteHistory };
