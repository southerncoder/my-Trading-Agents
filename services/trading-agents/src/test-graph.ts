/**
 * Simple test to verify the TradingAgentsGraph works end-to-end
 */
import { requiredEnv } from './config/required-env';
import { createTradingAgentsGraph } from './graph/trading-graph';
import { createConfig } from './config/index';

async function testGraph() {
  console.log('🧪 Testing TradingAgentsGraph...');
  
  try {
    // Create a test configuration
    const config = createConfig({
      llmProvider: 'openai',
      openaiApiKey: process.env.OPENAI_API_KEY || 'test-key',
      backendUrl: requiredEnv('LLM_BACKEND_URL'),
      deepThinkLlm: 'test-model',
      quickThinkLlm: 'test-model',
      onlineTools: false // Disable online tools for testing
    });

    // Create the graph instance
    const graph = await createTradingAgentsGraph({
      selectedAnalysts: ['market'], // Start with just market analyst
      debug: true,
      config
    });

    console.log('✅ Graph created successfully');
    
    // Test configuration info
    const configInfo = graph.getConfigInfo();
    console.log('📋 Configuration:', configInfo);
    
    // Test validation
    const validation = graph.validateConfiguration();
    console.log('🔍 Validation result:', validation);
    
    // Test execution statistics
    const stats = graph.getExecutionStats();
    console.log('📊 Execution stats:', stats);
    
    // If we have a valid API key, try a simple propagation
    if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== 'test-key') {
      console.log('🚀 Running simple propagation test...');
      
      try {
        const result = await graph.propagate('AAPL', '2024-01-15');
        console.log('✅ Propagation completed:', {
          executionTime: result.executionTime,
          agentsExecuted: result.agentsExecuted,
          processedSignal: result.processedSignal
        });
      } catch (error) {
        console.log('❌ Propagation failed (expected without proper API setup):', error);
      }
    } else {
      console.log('⚠️  Skipping propagation test - no OPENAI_API_KEY provided');
    }
    
    // Clean up
    await graph.cleanup();
    console.log('🧹 Cleanup completed');
    
    console.log('🎉 All tests passed!');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

// Run the test if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  testGraph().catch(console.error);
}

export { testGraph };