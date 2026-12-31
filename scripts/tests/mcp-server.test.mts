// 按应用生成的启动命令真的拉起一次 MCP 服务，用官方客户端走完握手、列工具、读写
// FLOTA_MCP_APP=<打包后的 Flota 可执行文件> 时测打包产物
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const require = createRequire(import.meta.url)
const { mcpLaunchConfig } = require('../../electron/services/mcpLaunch.js')
const root = fileURLToPath(new URL('../..', import.meta.url))
const packaged = process.env.FLOTA_MCP_APP
const execPath: string = packaged || require('electron')
const appPath = packaged ? path.join(path.dirname(packaged), process.platform === 'darwin' ? '../Resources' : 'resources', 'app.asar') : root

const connect = async (userData: string) => {
  const { command, args, env } = mcpLaunchConfig({ execPath, appPath, userData })
  const transport = new StdioClientTransport({ command, args, env, stderr: 'pipe' })
  let log = ''
  transport.stderr?.on('data', (chunk) => { log += chunk })
  const problems: Error[] = []
  const client = new Client({ name: 'test', version: '1' })
  client.onerror = (error) => problems.push(error)
  await client.connect(transport).catch((error) => { throw new Error(`${error.message}\n${log}`) })
  return { client, problems }
}
const call = async (client: Client, name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean, content: { text: string }[] }
  assert.ok(!result.isError, `${name}: ${result.content[0]?.text}`)
  return result.content[0].text
}

test('stdio 服务能连上、列出工具并读写笔记和待办', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flota mcp 测试-'))
  let client: Client | undefined
  try {
    fs.mkdirSync(path.join(userData, 'database'))
    fs.writeFileSync(path.join(userData, 'database/flota.db'), '')
    const connected = await connect(userData)
    client = connected.client
    const names = (await client.listTools()).tools.map((tool) => tool.name)
    assert.ok(names.includes('create_note') && names.includes('create_todo'), names.join())
    await call(client, 'create_note', { title: 'MCP 笔记', content: '正文甲乙' })
    await call(client, 'create_todo', { content: 'MCP 待办' })
    assert.match(await call(client, 'search_notes', { keyword: '甲乙' }), /MCP 笔记/)
    assert.deepEqual(connected.problems, [], '标准输出里混进了协议以外的内容')
  } finally {
    await client?.close()
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10 })
  }
})

test('没有数据库时直接退出，不凭空建库', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-mcp-'))
  await assert.rejects(connect(userData))
  assert.deepEqual(fs.readdirSync(userData), [])
  fs.rmSync(userData, { recursive: true, maxRetries: 10 })
})

test('AppImage 用文件本身的路径启动，不写临时挂载目录', () => {
  const { command, args } = mcpLaunchConfig({ execPath: '/tmp/.mount_x/flota', appPath: '/tmp/.mount_x/resources/app.asar', userData: '/u', appImage: '/home/a/Flota.AppImage' })
  assert.equal(command, '/home/a/Flota.AppImage')
  assert.ok(!args.join().includes('.mount_'))
})
