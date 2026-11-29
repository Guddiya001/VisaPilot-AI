import { config } from '@visapilot/config';
import type { IProvider } from './base.ts';
import { AIProviderType } from './base.ts';
import { OllamaProvider } from './ollama.ts';
import { GroqProvider } from './groq.ts';
import { GeminiProvider } from './gemini.ts';
import { AgentRouterProvider } from './agentrouter.ts';

let providerInstance: IProvider | null = null;

export function getAIProvider(): IProvider {
  if (providerInstance) {
    return providerInstance;
  }

  const providerType = config.AI_PROVIDER;

  switch (providerType) {
    case AIProviderType.GROQ:
      providerInstance = new GroqProvider();
      break;
    case AIProviderType.GEMINI:
      providerInstance = new GeminiProvider();
      break;
    case AIProviderType.AGENTROUTER:
      providerInstance = new AgentRouterProvider();
      break;
    case AIProviderType.LOCAL:
    default:
      providerInstance = new OllamaProvider();
      break;
  }

  console.log(`[AI Provider] Initialized: ${providerInstance.name} (${providerType})`);
  return providerInstance;
}

export function resetAIProvider(): void {
  providerInstance = null;
}

export type { IProvider } from './base.ts';
export { AIProviderType } from './base.ts';

