import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import records from '../../electron/services/recordings.js'

const fixture = {version:1,audio:'audio/123.m4a',revision:'1700000000000-00000000-0000-4000-8000-000000000000',text:'周会。明天提交报告。',segments:[
  {startMs:0,endMs:1560,text:'周会。'},{startMs:2010,endMs:4300,text:'明天提交报告。'}
]}
test('mobile transcript roundtrip, newer revision and idempotent DAV sync',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'flota-voice-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  fs.mkdirSync(path.join(root,'audio'))
  fs.writeFileSync(path.join(root,fixture.audio),'')
  const remote = new Map([['/Flota/recordings-v1/123.m4a.'+fixture.revision+'.json',fixture]])
  const dav={exists:async()=>true,list:async()=>[...remote.keys()].map(href=>({href})),
    uploadJson:async(k,v)=>remote.set(k,v),downloadJson:async k=>remote.get(k)}
  const a=records.createStore(root), content='![录音](audio/123.m4a)'
  assert.deepEqual(await a.sync(dav,'/Flota/',[content]),{uploaded:0,downloaded:1})
  assert.deepEqual(a.forNote(content),[fixture])
  const next=a.save('app://audio/123.m4a',fixture)
  assert.equal((await a.sync(dav,'/Flota',[content])).uploaded,1)
  assert.deepEqual(await a.sync(dav,'/Flota',[content]),{uploaded:0,downloaded:0})
  assert.deepEqual(records.createStore(root).read('123.m4a'),next)
  assert.equal(next.segments[1].startMs,2010)
})
test('reject traversal, mismatched media and invalid timestamps',()=>{
  assert.deepEqual(records.references('![a](audio/../test.wav) ![b](https://a/audio/x.mp3)'),[])
  assert.throws(()=>records.validate('abc.wav',fixture))
  assert.throws(()=>records.validate('123.m4a',{...fixture,segments:fixture.segments.toReversed()}))
})
