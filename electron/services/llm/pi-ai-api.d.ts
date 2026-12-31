// node10 解析不读 package.json 的 exports，这里把两个子路径指到实际的声明文件
declare module '@earendil-works/pi-ai/api/openai-completions' {
  export * from '@earendil-works/pi-ai/dist/api/openai-completions';
}
declare module '@earendil-works/pi-ai/api/anthropic-messages' {
  export * from '@earendil-works/pi-ai/dist/api/anthropic-messages';
}
