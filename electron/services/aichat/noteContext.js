const { isLockedNote, isLockedContent, vaultPrefix } = require('../../utils/notePrivacy.mjs');

function filterNoteContext(context, findById) {
  if (!context) return context;
  const visible = note => note && !isLockedNote(note) && !isLockedContent(note.excerpt)
    && !(note.id != null && isLockedNote(findById?.(note.id)));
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
  const checked = new Map();
  const locked = id => {
    if (id == null) return false;
    const key = String(id);
    if (!checked.has(key)) checked.set(key, isLockedNote(findById(id)));
    return checked.get(key);
  };
  if (noteIds.some(locked)) return true;
  return transcript.some(message => message.content?.some?.(block => {
    if (block.type === 'toolCall' && noteTools.has(block.name)) {
      const { id, note_id, edits } = block.arguments || {};
      return locked(id) || locked(note_id) || (Array.isArray(edits) && edits.some(edit => locked(edit?.id)));
    }
    if (message.role !== 'toolResult' || !noteTools.has(message.toolName) || block.type !== 'text') return false;
    if (block.text.includes(vaultPrefix)) return true;
    // Note IDs precede note text, including in older tool results truncated during persistence.
    return [...block.text.matchAll(/"(?:id|note_id)"\s*:\s*(\d+)/g)].some(match => locked(match[1]));
  }));
}

module.exports = { filterNoteContext, hasLockedNoteHistory };
