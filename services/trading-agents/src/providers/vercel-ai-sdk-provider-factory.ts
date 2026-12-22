/**
 * Vercel AI SDK Provider Factory
 *
 * This module provides LLM provider implementations using the Vercel AI SDK
 * for LM Studio and Ollama integration, avoiding direct HTTP calls.
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createOllama } from 'ollama-ai-provider-v2';
import { generateText } from 'ai';
import { LanguageModel } from 'ai';
import { LLMProvider } from '../types/config';
import { resolveLLMProviderConfig } from '../utils/llm-provider-utils';
import { createLogger } from '../utils/enhanced-logger';
import { sharedModels } from '../config/agent-models';

const logger = createLogger('system', 'VercelAISDKProviderFactory');

/**
 * Configuration for Vercel AI SDK providers
 */
export interface VercelAISDKConfig {
  provider: LLMProvider;
  model: string;
  temperature?: number;
  maxTokens?: number;
  apiKey?: string;
  baseURL?: string;
}

/**
 * Factory for creating Vercel AI SDK language model instances
 */
export class VercelAISDKProviderFactory {
  /**
   * Create a Vercel AI SDK language model instance
   */
  public static createModel(config: VercelAISDKConfig): LanguageModel {
    switch (config.provider) {
      case 'local_lmstudio':
      case 'remote_lmstudio':
        return this.createLMStudioModel(config);
      case 'ollama':
        return this.createOllamaModel(config);
      default:
        throw new Error(`Vercel AI SDK does not support provider: ${config.provider}`);
    }
  }

  /**
   * Create LM Studio model using OpenAI-compatible provider
   */
  private static createLMStudioModel(config: VercelAISDKConfig): LanguageModel {
    // Resolve provider configuration from environment variables
    const providerConfig = resolveLLMProviderConfig(config.provider);

    const baseURL = config.baseURL || providerConfig.baseUrl;
    const apiKey = config.apiKey || providerConfig.apiKey;

    logger.info('createLMStudioModel', 'Creating LM Studio model with Vercel AI SDK', {
      provider: config.provider,
      model: config.model,
      baseURL
    });

    return createOpenAICompatible({
      name: 'lm-studio',
      apiKey,
      baseURL
    })(config.model);
  }

  /**
   * Create Ollama model using Ollama provider
   */
  private static createOllamaModel(config: VercelAISDKConfig): LanguageModel {
    // Resolve provider configuration from environment variables
    const providerConfig = resolveLLMProviderConfig(config.provider);

    const baseURL = config.baseURL || providerConfig.baseUrl;

    logger.info('createOllamaModel', 'Creating Ollama model with Vercel AI SDK', {
      model: config.model,
      baseURL
    });

    // The default `ollama` instance ignores baseURL (always its own address), so build one explicitly.
    // Ollama's native API lives under /api.
    const apiBase = baseURL ? baseURL.replace(/\/+$/, '').replace(/\/v1$/, '') + '/api' : undefined;
    return createOllama(apiBase ? { baseURL: apiBase } : {})(config.model);
  }

  /**
   * Test connection to a Vercel AI SDK provider
   */
  public static async testConnection(config: VercelAISDKConfig): Promise<boolean> {
    try {
      const model = this.createModel(config);

      // Use Vercel AI SDK's generateText for a simple test
      const { text } = await generateText({
        model,
        prompt: 'Hello, this is a connection test. Please respond with "OK".'
      });

      const success = text.toLowerCase().includes('ok') || text.length > 0;
      logger.info('testConnection', 'Connection test result', {
        provider: config.provider,
        model: config.model,
        success
      });

      return success;
    } catch (error) {
      logger.error('testConnection', 'Connection test failed', {
        provider: config.provider,
        model: config.model,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return false;
    }
  }

  /**
   * The model to use when none is named: the configured fast model
   */
  public static getDefaultModel(provider: LLMProvider): string {
    switch (provider) {
      case 'local_lmstudio':
      case 'remote_lmstudio':
        return sharedModels().quick;
      case 'ollama':
        return sharedModels().quick;
      default:
        throw new Error(`No default model defined for provider: ${provider}`);
    }
  }

  /**
   * Get supported providers
   */
  public static getSupportedProviders(): LLMProvider[] {
    return ['local_lmstudio', 'remote_lmstudio', 'ollama'];
  }

  /**
   * Check if a provider is supported by Vercel AI SDK
   */
  public static isProviderSupported(provider: LLMProvider): boolean {
    return this.getSupportedProviders().includes(provider);
  }
}