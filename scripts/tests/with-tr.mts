import { stripTypeScriptTypes } from 'node:module'

// 测试把单个源文件当 data: URL 加载：先去掉类型，相对路径的 tr 再换成完整地址
const tr = JSON.stringify(new URL('../../src/utils/tr.ts', import.meta.url).href)
export const withTr = (source) => stripTypeScriptTypes(source).replace(/'[./]+(utils\/)?tr\.ts'/g, tr)
