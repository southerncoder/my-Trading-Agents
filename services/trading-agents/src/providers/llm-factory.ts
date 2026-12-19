import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { AgentLLMConfig } from '../types/agent-config';
import { LLMProvider } from '../types/config';
import { sharedModels } from '../config/agent-models';

/**
 * Factory for creating LLM instances based on agent configuration
 */
export class LLMProviderFactory {
  /**
   * Create an LLM instance for a specific agent
   */
  public static createLLM(config: AgentLLMConfig): BaseChatModel {
    if (!config.model) throw new Error('No model is set. See sharedModels() in src/config/agent-models.ts for the settings.');
    switch (config.provider) {
      case 'openai':
        return this.createOpenAILLM(config);
      case 'anthropic':
        return this.createAnthropicLLM(config);
      case 'google':
        return this.createGoogleLLM(config);
      case 'remote_lmstudio':
        return this.createLMStudioLLM(config);
      case 'ollama':
        return this.createOllamaLLM(config);
      case 'openrouter':
        return this.createOpenRouterLLM(config);
      default:
        throw new Error(`Unsupported LLM provider: ${config.provider}`);
    }
  }

  /**
   * Create OpenAI LLM instance with best practices
   * 
   * Follows OpenAI SDK best practices:
   * - Automatic retry logic for transient failures
   * - Configurable timeout for requests
   * - Proper base URL configuration
   * - Comprehensive error handling
   * 
   * @see https://github.com/openai/openai-node for official SDK documentation
   */
  private static createOpenAILLM(config: AgentLLMConfig): ChatOpenAI {
    if (!config.apiKey) {
      throw new Error(
        'OpenAI API key is required. ' +
        'Set OPENAI_API_KEY environment variable or provide apiKey in configuration. ' +
        'Get your API key from https://platform.openai.com/api-keys'
      );
    }

    // Build OpenAI configuration with best practices
    const openAIConfig: any = {
      modelName: config.model,
      openAIApiKey: config.apiKey,
      // Default to 2 retries for transient failures (network issues, rate limits)
      maxRetries: 2,
      // Default timeout of 60 seconds for API requests
      timeout: config.timeout || Number(process.env.LLM_TIMEOUT_MS) || 60000
    };

    // Configure temperature (0.0 to 2.0, default 1.0)
    if (config.temperature !== undefined) {
      openAIConfig.temperature = Math.max(0, Math.min(2, config.temperature));
    }

    // Configure max tokens (output limit)
    if (config.maxTokens !== undefined) {
      openAIConfig.maxTokens = config.maxTokens;
    }

    // Configure base URL (for proxies or OpenAI-compatible endpoints)
    // Defaults to https://api.openai.com/v1 if not specified
    if (config.baseUrl) {
      openAIConfig.configuration = { 
        baseURL: config.baseUrl,
        // Support proxy configuration via fetchOptions if needed
        // Example: fetchOptions: { dispatcher: new undici.ProxyAgent('http://proxy:8080') }
      };
    }

    return new ChatOpenAI(openAIConfig);
  }

  /**
   * Create Anthropic LLM instance
   */
  private static createAnthropicLLM(config: AgentLLMConfig): ChatAnthropic {
    if (!config.apiKey) {
      throw new Error('Anthropic API key is required');
    }

    const anthropicConfig: any = {
      model: config.model,
      anthropicApiKey: config.apiKey
    };

    if (config.temperature !== undefined) {
      anthropicConfig.temperature = config.temperature;
    }
    if (config.maxTokens !== undefined) {
      anthropicConfig.maxTokens = config.maxTokens;
    }
    if (config.baseUrl) {
      anthropicConfig.clientOptions = { baseURL: config.baseUrl };
    }

    return new ChatAnthropic(anthropicConfig);
  }

  /**
   * Create Google Generative AI LLM instance
   */
  private static createGoogleLLM(config: AgentLLMConfig): ChatGoogleGenerativeAI {
    if (!config.apiKey) {
      throw new Error('Google API key is required');
    }

    const googleConfig: any = {
      modelName: config.model,
      apiKey: config.apiKey
    };

    if (config.temperature !== undefined) {
      googleConfig.temperature = config.temperature;
    }
    if (config.maxTokens !== undefined) {
      googleConfig.maxOutputTokens = config.maxTokens;
    }

    return new ChatGoogleGenerativeAI(googleConfig);
  }

  /**
   * Create LM Studio LLM instance (OpenAI-compatible local server)
   */
  private static createLMStudioLLM(config: AgentLLMConfig): ChatOpenAI {
    const baseUrl = config.baseUrl || process.env.REMOTE_LM_STUDIO_BASE_URL;

    if (!baseUrl) {
      throw new Error('REMOTE_LM_STUDIO_BASE_URL environment variable is required for LM Studio provider');
    }

    const lmStudioConfig: any = {
      modelName: config.model,
      openAIApiKey: 'not-needed', // LM Studio doesn't require API key
      configuration: { baseURL: baseUrl }
    };

    if (config.temperature !== undefined) {
      lmStudioConfig.temperature = config.temperature;
    }
    if (config.maxTokens !== undefined) {
      lmStudioConfig.maxTokens = config.maxTokens;
    }
    if (config.timeout !== undefined) {
      lmStudioConfig.timeout = config.timeout;
    }

    return new ChatOpenAI(lmStudioConfig);
  }

  /**
   * Create Ollama LLM instance (local inference server)
   */
  private static createOllamaLLM(config: AgentLLMConfig): ChatOpenAI {
    const baseUrl = config.baseUrl || process.env.OLLAMA_BASE_URL;

    if (!baseUrl) {
      throw new Error('OLLAMA_BASE_URL environment variable is required for Ollama provider');
    }

    const ollamaConfig: any = {
      modelName: config.model,
      openAIApiKey: 'not-needed', // Ollama doesn't require API key
      configuration: { baseURL: baseUrl }
    };

    if (config.temperature !== undefined) {
      ollamaConfig.temperature = config.temperature;
    }
    if (config.maxTokens !== undefined) {
      ollamaConfig.maxTokens = config.maxTokens;
    }
    if (config.timeout !== undefined) {
      ollamaConfig.timeout = config.timeout;
    }

    return new ChatOpenAI(ollamaConfig);
  }

  /**
   * Create OpenRouter LLM instance (unified API)
   */
  private static createOpenRouterLLM(config: AgentLLMConfig): ChatOpenAI {
    if (!config.apiKey) {
      throw new Error('OpenRouter API key is required');
    }

    const openRouterConfig: any = {
      modelName: config.model,
      openAIApiKey: config.apiKey,
      configuration: { baseURL: 'https://openrouter.ai/api/v1' }
    };

    if (config.temperature !== undefined) {
      openRouterConfig.temperature = config.temperature;
    }
    if (config.maxTokens !== undefined) {
      openRouterConfig.maxTokens = config.maxTokens;
    }
    if (config.timeout !== undefined) {
      openRouterConfig.timeout = config.timeout;
    }

    return new ChatOpenAI(openRouterConfig);
  }

  /**
   * Test connection to a provider
   */
  public static async testConnection(config: AgentLLMConfig): Promise<boolean> {
    try {
      const llm = this.createLLM(config);
      
      // Send a simple test message
      await llm.invoke([{ role: 'user', content: 'Hello' }]);
      
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * The model to use when none is named: the configured fast model, whatever the provider
   */
  public static getDefaultModel(_provider: LLMProvider): string {
    return sharedModels().quick;
  }
}
