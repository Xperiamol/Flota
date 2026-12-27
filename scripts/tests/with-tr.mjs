// 测试把单个源文件当 data: URL 加载，相对路径的 tr.mjs 要换成完整地址
const tr = JSON.stringify(new URL('../../src/utils/tr.mjs', import.meta.url).href)
export const withTr = (source) => source.replace(/'[./]+(utils\/)?tr\.mjs'/g, tr)
