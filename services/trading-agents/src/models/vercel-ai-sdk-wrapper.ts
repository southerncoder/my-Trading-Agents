/**
 * LangChain-compatible wrapper for Vercel AI SDK LanguageModel
 *
 * This wrapper allows Vercel AI SDK models to be used as LangChain BaseChatModel instances,
 * enabling seamless integration with existing LangChain workflows.
 */

import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { BaseMessage, AIMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatResult } from '@langchain/core/outputs';
import { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { LanguageModel } from 'ai';
import { generateText } from 'ai';
import { VercelAISDKProviderFactory } from '../providers/vercel-ai-sdk-provider-factory';
import { createLogger } from '../utils/enhanced-logger';
import { recordLlmCall } from '../observability/llm-usage';

const logger = createLogger('system', 'VercelAISDKLangChainWrapper');

/**
 * Configuration for the Vercel AI SDK LangChain wrapper
 */
export interface VercelAISDKWrapperConfig {
  provider: 'local_lmstudio' | 'remote_lmstudio' | 'ollama';
  model: string;
  temperature?: number;
  maxTokens?: number;
  apiKey?: string;
  baseURL?: string;
}

/**
 * LangChain-compatible wrapper for Vercel AI SDK models
 */
export class VercelAISDKLangChainWrapper extends BaseChatModel {
  private vercelModel: LanguageModel;
  private config: VercelAISDKWrapperConfig;

  constructor(config: VercelAISDKWrapperConfig) {
    super({});
    this.config = config;
    this.vercelModel = VercelAISDKProviderFactory.createModel(config);
  }

  get lc_secrets(): { [key: string]: string } | undefined {
    return {};
  }

  get lc_aliases(): { [key: string]: string } | undefined {
    return {};
  }

  _llmType(): string {
    return 'vercel-ai-sdk';
  }

  /**
   * Convert LangChain messages to Vercel AI SDK message format
   */
  private convertMessages(messages: BaseMessage[]): Array<{ role: 'user' | 'assistant' | 'system'; content: string }> {
    return messages.map(message => {
      if (message instanceof HumanMessage) {
        return { role: 'user' as const, content: message.content as string };
      } else if (message instanceof AIMessage) {
        return { role: 'assistant' as const, content: message.content as string };
      } else if (message instanceof SystemMessage) {
        return { role: 'system' as const, content: message.content as string };
      } else {
        // Default to user role for unknown message types
        return { role: 'user' as const, content: message.content as string };
      }
    });
  }

  /**
   * Generate chat completion using Vercel AI SDK
   */
  async _generate(
    messages: BaseMessage[],
    _options?: this['ParsedCallOptions'],
    _runManager?: CallbackManagerForLLMRun
  ): Promise<ChatResult> {
    const started = Date.now();
    const who = { provider: this.config.provider, model: this.config.model };
    try {
      logger.debug('_generate', 'Converting messages for Vercel AI SDK', {
        messageCount: messages.length,
        provider: this.config.provider,
        model: this.config.model
      });

      const converted = this.convertMessages(messages);
      // AI SDK 7 rejects system messages inside `messages`; they go in the `system` option instead.
      const system = converted
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n');
      const vercelMessages = converted.filter((m) => m.role !== 'system') as Array<{ role: 'user' | 'assistant'; content: string }>;

      // Use Vercel AI SDK's generateText function
      const { text, usage, response } = await generateText({
        model: this.vercelModel,
        ...(system ? { system } : {}),
        messages: vercelMessages,
        include: { responseBody: true }, // for the cached-token count below
        ...(this.config.maxTokens === undefined ? {} : { maxOutputTokens: this.config.maxTokens }),
        // Ollama reads the temperature only from its own options, below.
        ...(this.config.provider !== 'ollama' && this.config.temperature !== undefined ? { temperature: this.config.temperature } : {}),
        // Reasoning models otherwise spend the token budget thinking; opt in with OLLAMA_THINK=true
        ...(this.config.provider === 'ollama'
          ? {
              providerOptions: {
                ollama: {
                  think: process.env.OLLAMA_THINK === 'true',
                  // Without num_ctx Ollama may load the model's full context window (262k) and spill to CPU
                  options: {
                    num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 16384,
                    ...(this.config.maxTokens === undefined ? {} : { num_predict: this.config.maxTokens }),
                    ...(this.config.temperature === undefined ? {} : { temperature: this.config.temperature })
                  }
                }
              }
            }
          : {})
      });

      logger.debug('_generate', 'Generated response from Vercel AI SDK', {
        responseLength: text.length,
        provider: this.config.provider
      });

      const inputTokens = usage?.inputTokens ?? null;
      const outputTokens = usage?.outputTokens ?? null;
      // The Ollama provider package drops this field, so read it from the raw answer; null when the server did not say.
      const cached = (response?.body as { prompt_eval_cached_count?: unknown } | undefined)?.prompt_eval_cached_count;
      recordLlmCall({
        input_tokens: inputTokens, output_tokens: outputTokens, cached_tokens: typeof cached === 'number' ? cached : null,
        ms: Date.now() - started, ok: true
      }, who);

      const aiMessage = new AIMessage(text);

      return {
        generations: [{
          text: text,
          message: aiMessage
        }],
        llmOutput: {
          tokenUsage: {
            promptTokens: inputTokens ?? 0,
            completionTokens: outputTokens ?? 0,
            totalTokens: (inputTokens ?? 0) + (outputTokens ?? 0)
          }
        }
      };
    } catch (error) {
      recordLlmCall({ input_tokens: null, output_tokens: null, ms: Date.now() - started, ok: false }, who);
      logger.error('_generate', 'Error generating response with Vercel AI SDK', {
        error: error instanceof Error ? error.message : 'Unknown error',
        provider: this.config.provider,
        model: this.config.model
      });
      throw error;
    }
  }

  /**
   * Get identifying parameters for the model
   */
  _modelType(): string {
    return `${this.config.provider}-${this.config.model}`;
  }

  /**
   * Get the model name
   */
  get modelName(): string {
    return this.config.model;
  }

  /**
   * Get the provider name
   */
  get provider(): string {
    return this.config.provider;
  }
}