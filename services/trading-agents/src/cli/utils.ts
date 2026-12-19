import { input, select, checkbox } from '@inquirer/prompts';
import { AnalystType, AnalystOption, DepthOption, ProviderOption } from './types';
import { listModels } from './model-list';
import { configuredModel } from '../config/agent-models';

export const ANALYST_ORDER: AnalystOption[] = [
  { display: "Market Analyst", value: AnalystType.MARKET },
  { display: "Social Media Analyst", value: AnalystType.SOCIAL },
  { display: "News Analyst", value: AnalystType.NEWS },
  { display: "Fundamentals Analyst", value: AnalystType.FUNDAMENTALS }
];

export const DEPTH_OPTIONS: DepthOption[] = [
  { display: "Shallow - Quick research, few debate and strategy discussion rounds", value: 1 },
  { display: "Medium - Middle ground, moderate debate rounds and strategy discussion", value: 3 },
  { display: "Deep - Comprehensive research, in depth debate and strategy discussion", value: 5 }
];

export const PROVIDER_OPTIONS: ProviderOption[] = [
  { display: "OpenAI", url: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1" },
  { display: "Anthropic", url: process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com/" },
  { display: "Google", url: process.env.GOOGLE_BASE_URL || "https://generativelanguage.googleapis.com/v1" },
  { display: "LM Studio", url: process.env.REMOTE_LM_STUDIO_BASE_URL || "http://your-lm-studio-server:1234/v1" },
  { display: "Openrouter", url: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1" },
  { display: "Ollama", url: (process.env.OLLAMA_BASE_URL || "http://localhost:11434") + "/v1" }
];

export async function getTicker(): Promise<string> {
  const ticker = await input({
    message: 'Enter the ticker symbol to analyze:',
    default: 'SPY',
    validate: (input: string) => {
      if (input.trim().length === 0) {
        return 'Please enter a valid ticker symbol.';
      }
      return true;
    }
  });
  
  return ticker.trim().toUpperCase();
}

export async function getAnalysisDate(): Promise<string> {
  const defaultDate = new Date().toISOString().split('T')[0]!;
  
  const date = await input({
    message: 'Enter the analysis date (YYYY-MM-DD):',
    default: defaultDate,
    validate: (input: string): string | boolean => {
      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      if (!dateRegex.test(input)) {
        return 'Please enter a valid date in YYYY-MM-DD format.';
      }
      
      try {
        const date = new Date(input);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        if (date > today) {
          return 'Analysis date cannot be in the future.';
        }
        
        return true;
      } catch {
        return 'Please enter a valid date in YYYY-MM-DD format.';
      }
    }
  });
  
  return date.trim();
}

export async function selectAnalysts(): Promise<AnalystType[]> {
  const analysts = await checkbox({
    message: 'Select Your [Analysts Team]:',
    choices: ANALYST_ORDER.map(option => ({
      name: option.display,
      value: option.value
    }))
  });
  
  if (analysts.length === 0) {
    throw new Error('You must select at least one analyst.');
  }
  
  return analysts;
}

export async function selectResearchDepth(): Promise<number> {
  const depth = await select({
    message: 'Select Your [Research Depth]:',
    choices: DEPTH_OPTIONS.map(option => ({
      name: option.display,
      value: option.value
    }))
  });
  
  return depth;
}

export async function selectLLMProvider(): Promise<{ provider: string; url: string }> {
  const providerChoice = await select({
    message: 'Select your LLM Provider:',
    choices: PROVIDER_OPTIONS.map(option => ({
      name: `${option.display} - ${option.url}`,
      value: { provider: option.display, url: option.url }
    }))
  });
  
  console.log(`You selected: ${providerChoice.provider}\tURL: ${providerChoice.url}`);
  return providerChoice;
}

async function selectModel(message: string, provider: string, url: string, configured: string): Promise<string> {
  const models = await listModels(provider, url);
  return select({
    message,
    pageSize: 15,
    choices: models.map((id) => ({ name: id, value: id })),
    ...(models.includes(configured) ? { default: configured } : {})
  });
}

export function selectShallowThinkingAgent(provider: string, url: string): Promise<string> {
  return selectModel('Select Your [Quick-Thinking LLM Engine]:', provider, url, configuredModel('quick'));
}

export function selectDeepThinkingAgent(provider: string, url: string): Promise<string> {
  return selectModel('Select Your [Deep-Thinking LLM Engine]:', provider, url, configuredModel('deep'));
}
