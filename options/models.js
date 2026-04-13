// Single source of truth for the SiliconFlow language-model shortlist.
// Consumed by both the model dropdown and the latency benchmark UI.
// Kept in sync with the "语言模型" list on https://www.siliconflow.cn/pricing,
// filtered to pure-text (non VL / Omni / OCR / Captioner) models.
window.SF_MODELS = [
  {
    group: 'DeepSeek',
    models: [
      'deepseek-ai/DeepSeek-V3.2',
      'Pro/deepseek-ai/DeepSeek-V3.2',
      'deepseek-ai/DeepSeek-V3.1-Terminus',
      'Pro/deepseek-ai/DeepSeek-V3.1-Terminus',
      'deepseek-ai/DeepSeek-V3',
      'Pro/deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-V2.5',
      'deepseek-ai/DeepSeek-R1',
      'Pro/deepseek-ai/DeepSeek-R1',
      'deepseek-ai/DeepSeek-R1-0528-Qwen3-8B',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-14B',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B'
    ]
  },
  {
    group: 'Qwen',
    models: [
      'Qwen/Qwen3.5-397B-A17B',
      'Qwen/Qwen3.5-122B-A10B',
      'Qwen/Qwen3.5-35B-A3B',
      'Qwen/Qwen3.5-27B',
      'Qwen/Qwen3.5-9B',
      'Qwen/Qwen3.5-4B',
      'Qwen/Qwen3-235B-A22B-Instruct-2507',
      'Qwen/Qwen3-235B-A22B-Thinking-2507',
      'Qwen/Qwen3-Coder-480B-A35B-Instruct',
      'Qwen/Qwen3-Coder-30B-A3B-Instruct',
      'Qwen/Qwen3-30B-A3B-Instruct-2507',
      'Qwen/Qwen3-30B-A3B-Thinking-2507',
      'Qwen/Qwen3-32B',
      'Qwen/Qwen3-14B',
      'Qwen/Qwen3-8B',
      'Qwen/QwQ-32B',
      'Qwen/Qwen2.5-72B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct-128K',
      'Qwen/Qwen2.5-32B-Instruct',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'Qwen/Qwen2.5-14B-Instruct',
      'Qwen/Qwen2.5-7B-Instruct',
      'Pro/Qwen/Qwen2.5-7B-Instruct'
    ]
  },
  {
    group: 'Zhipu GLM',
    models: [
      'Pro/zai-org/GLM-5.1',
      'Pro/zai-org/GLM-5',
      'Pro/zai-org/GLM-4.7',
      'zai-org/GLM-4.6',
      'zai-org/GLM-4.5-Air',
      'THUDM/GLM-4-32B-0414',
      'THUDM/GLM-4-9B-0414',
      'THUDM/GLM-Z1-32B-0414',
      'THUDM/GLM-Z1-9B-0414'
    ]
  },
  {
    group: 'Moonshot Kimi',
    models: [
      'Pro/moonshotai/Kimi-K2.5',
      'Pro/moonshotai/Kimi-K2-Thinking',
      'moonshotai/Kimi-K2-Thinking',
      'Pro/moonshotai/Kimi-K2-Instruct-0905',
      'moonshotai/Kimi-K2-Instruct-0905'
    ]
  },
  {
    group: 'Others',
    models: [
      'Pro/MiniMaxAI/MiniMax-M2.5',
      'stepfun-ai/Step-3.5-Flash',
      'tencent/Hunyuan-A13B-Instruct',
      'tencent/Hunyuan-MT-7B',
      'baidu/ERNIE-4.5-300B-A47B',
      'ByteDance-Seed/Seed-OSS-36B-Instruct',
      'ascend-tribe/pangu-pro-moe',
      'inclusionAI/Ling-flash-2.0',
      'inclusionAI/Ling-mini-2.0',
      'inclusionAI/Ring-flash-2.0',
      'Kwaipilot/KAT-Dev',
      'internlm/internlm2_5-7b-chat'
    ]
  }
];

// Curated shortlist of small / fast instruct models that are a good fit for
// the hover-dictionary use case. Used as the default checkbox preset in the
// latency benchmark panel so "just click Run" produces something useful.
window.SF_RECOMMENDED = [
  'Qwen/Qwen2.5-7B-Instruct',
  'Pro/Qwen/Qwen2.5-7B-Instruct',
  'Qwen/Qwen3-8B',
  'Qwen/Qwen3-14B',
  'Qwen/Qwen2.5-14B-Instruct',
  'Qwen/Qwen3-30B-A3B-Instruct-2507',
  'zai-org/GLM-4.5-Air',
  'THUDM/GLM-4-9B-0414',
  'stepfun-ai/Step-3.5-Flash',
  'inclusionAI/Ling-mini-2.0',
  'inclusionAI/Ling-flash-2.0',
  'internlm/internlm2_5-7b-chat'
];

// Models known to be "thinking" / reasoning variants. They're fine to
// benchmark but we want to warn the user — they cost many seconds and many
// tokens, which makes them a poor choice for an interactive hover tooltip.
window.SF_THINKING_RE = /(R1|QwQ|Thinking|GLM-Z1|Ring-)/i;
