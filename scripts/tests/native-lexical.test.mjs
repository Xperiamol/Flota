import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { indexField } from '../../electron/services/retrieval/lexical.js'

const addonPath = fileURLToPath(new URL('../../electron/native/flota_core.node', import.meta.url))
const skip = existsSync(addonPath) ? false : 'Native addon is missing. Run npm run build:native.'
const require = createRequire(import.meta.url)
const native = skip ? null : require(addonPath)
const fixture = JSON.parse(readFileSync(new URL('retrieval-golden.json', import.meta.url), 'utf8'))

function* strings(input) {
  if (typeof input === 'string') yield input
  else if (input && typeof input === 'object') {
    for (const value of Object.values(input)) yield* strings(value)
  }
}

function compare(actual, expected, input) {
  if (actual !== expected) {
    const codePoints = Array.from(input, char => 'U+' + char.codePointAt(0).toString(16).toUpperCase())
    assert.equal(actual, expected, codePoints.join(' ') || '(empty string)')
  }
}

function compareBatch(inputs) {
  const outputs = native.indexFields(inputs)
  assert.equal(outputs.length, inputs.length)
  inputs.forEach((input, i) => compare(outputs[i], indexField(input), input))
}

test('native retrieval tokenizer matches the golden fixtures', { skip }, () => {
  const inputs = Object.values(fixture).filter(Array.isArray).flatMap(cases =>
    cases.flatMap(({ input, text }) => [...strings(input), ...strings(text)]))
  inputs.push('', 'a\u0000b', 'a\ud800b', 'a\udfffb', 'a\ud800\udc00b')
  compareBatch(inputs)
  for (const input of inputs) compare(native.indexField(input), indexField(input), input)
})

test('native retrieval tokenizer matches every scalar through U+3FFFF and every Hangul syllable', { skip }, () => {
  let batch = []
  for (let cp = 0; cp <= 0x3ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue
    const char = String.fromCodePoint(cp)
    batch.push('a' + char + '中' + char + '.b')
    if (cp >= 0xac00 && cp <= 0xd7a3) {
      batch.push(char, '\u0315\u0300' + char + '\u0315\u0300')
    }
    if (batch.length >= 1024) {
      compareBatch(batch)
      batch = []
    }
  }
  compareBatch(batch)
})

test('native retrieval tokenizer matches 20,000 seeded mixed strings', { skip }, () => {
  const ranges = [
    [0x4e00, 0x9fff], [0x20000, 0x2a6df], [0x41, 0x7a], [0x00c0, 0x024f],
    [0x0300, 0x036f], [0x1100, 0x11ff], [0xff00, 0xffef], [0x1f300, 0x1f9ff],
    [0xd800, 0xdfff], [0x2000, 0x200b], [0, 0x7f]
  ]
  const special = Array.from('._-\r\n \t\u00a0\u1680\u202f\u205f\u3000각')
  let seed = 0x45b0f1a
  function random(max) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % max
  }
  for (let batch = 0; batch < 20; batch++) {
    const inputs = Array.from({ length: 1000 }, () => {
      let input = ''
      const length = random(80)
      for (let i = 0; i < length; i++) {
        const range = ranges[random(ranges.length + 2)]
        if (range) {
          const [start, end] = range
          input += String.fromCodePoint(start + random(end - start + 1))
        } else {
          input += special[random(special.length)]
        }
      }
      return input
    })
    compareBatch(inputs)
  }
})
