/**
 * 各家官方接口现在可用的模型，第一个是默认值。
 * 核对来源：各家官方文档的模型列表（2027-01-01）。手机端 AIService.kt 里有同一份。
 */
const PROVIDER_MODELS: Record<string, string[]> = {
  openai: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.1-terra', 'gpt-6-luna'],
  deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
  qwen: ['qwen3.7-plus', 'qwen4-max', 'qwen3.8-flash'],
  anthropic: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5'],
};

// DeepSeek 在 2026-07-24 停用了这些名字，沿用会直接报错
const RETIRED_MODELS: Record<string, Record<string, string>> = {
  deepseek: { 'deepseek-chat': 'deepseek-flash', 'deepseek-coder': 'deepseek-flash', 'deepseek-reasoner': 'deepseek-flash' },
};

const DEFAULT_MODEL = PROVIDER_MODELS.openai[0];

/** 存下来的模型名已被官方停用时换成接替的那个；自定义接口的名字原样保留 */
const currentModel = (provider: string, model: string) => RETIRED_MODELS[provider]?.[model] || model;

export = { PROVIDER_MODELS, DEFAULT_MODEL, currentModel };
