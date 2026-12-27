import assert from 'node:assert/strict'
import test from 'node:test'
import { searchNoteList } from '../../src/store/noteSearch.mjs'

test('keyword results publish immediately and stale related results never append', async () => {
    for (const waitForNotes of [false, true]) {
        let resume
        const deferred = new Promise(resolve => { resume = resolve })
        let current = 'first'
        let notes
        const publications = []
        const publish = (next, ids) => { notes = next; publications.push([next, ids]) }
        const first = searchNoteList('first', {
            isCurrent: () => current === 'first',
            load: async options => options.ids ? deferred : [{ id: 1 }],
            getNotes: () => notes,
            fetchRelated: async () => waitForNotes ? [3] : deferred,
            publish
        })
        await new Promise(resolve => setImmediate(resolve))
        assert.deepEqual(notes, [{ id: 1 }])
        current = 'second'
        await searchNoteList('second', {
            isCurrent: () => current === 'second',
            load: async options => options.ids ? [{ id: 4 }, { id: 5, content: 'FLOTA-LOCK-1:hidden' }] : [{ id: 2 }],
            getNotes: () => notes,
            fetchRelated: async () => [2, 4, 5],
            publish
        })
        resume(waitForNotes ? [{ id: 3 }] : [3])
        await first
        assert.deepEqual(notes, [{ id: 2 }, { id: 4 }])
        assert.deepEqual(publications.at(-1)[1], [4])
        assert.equal(publications.length, 3)
    }
})
