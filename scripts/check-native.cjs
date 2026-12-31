const assert = require('node:assert/strict')
const addon = require('../electron/services/nativeCore')

for (const name of ['indexField', 'indexFields', 'chunkNote', 'normalizeText', 'buildQuery', 'chunkRange', 'zipWrite', 'zipList', 'zipExtract', 'decideSync', 'assetReferences', 'storeDataUrl', 'readCsvNotes', 'parseObsidianNotes', 'summarizeCanvas', 'UnusedImageScan', 'indexNotes', 'noteHash', 'noteHashes', 'matchesNoteHash', 'rankMemories', 'findDuplicateMemory', 'quantizeVector', 'VectorIndex', 'pptxToMarkdown', 'odfToMarkdown', 'spreadsheetToMarkdown', 'nextRepeatDueDate', 'mergeTodoLists']) {
  assert.equal(typeof addon[name], 'function', name)
}
for (const [name, value] of Object.entries(addon)) {
  assert.equal(typeof value, name === 'RULE_VERSION' ? 'number' : 'function', name)
}
console.log('Native core exports loaded in Electron')
