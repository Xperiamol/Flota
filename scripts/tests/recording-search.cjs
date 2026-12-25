// Run via scripts/tests/run-electron-node.cjs for an isolated profile.
const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const NoteDAO = require('../../electron/dao/NoteDAO')
const recordings = require('../../electron/services/recordings')
const fs = require('node:fs')
const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'flota-search-'))
process.on('exit', () => fs.rmSync(dir, {recursive:true, force:true}))
const isolated = recordings.createStore(dir)
recordings.store = () => isolated
const db = new Database(':memory:')
const dao = Object.create(NoteDAO.prototype)
dao.getDB = () => db
db.exec('CREATE TABLE notes(id TEXT, title TEXT,content TEXT,note_type TEXT,tags TEXT, is_deleted INTEGER, is_pinned INTEGER, updated_at TEXT)')
db.prepare('INSERT INTO notes VALUES(?,?,?,?,?,?,?,?)').run('a','语音','![录音](audio/123.m4a)','markdown','',0,0,'')
recordings.store().put('123.m4a',{version:1,audio:'audio/123.m4a',revision:'1700000000000-00000000-0000-4000-8000-000000000000',
  text:'明天提交报告',segments:[{startMs:2010,endMs:4300,text:'明天提交报告'}]})
assert.equal(dao.search('提交')[0].id,'a')
assert.equal(dao.search('不存在').length,0)
assert.equal(dao.findAll({search:'报告'}).notes[0].id,'a')
db.close()
console.log('RESULT recording search OK')
