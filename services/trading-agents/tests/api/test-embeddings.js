import { requiredEnv } from '../required-env.js';
/**
 * Test embedding creation with LM Studio
 */

async function testEmbeddings() {
  console.log('🧮 Testing Embedding Creation...\n');
  
  try {
    const response = await fetch(`${requiredEnv('REMOTE_LM_STUDIO_BASE_URL')}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer demo-key'
      },
      body: JSON.stringify({
        model: 'text-embedding-your-model',
        input: 'Apple Inc. stock entity'
      })
    });
    
    console.log('Response status:', response.status);
    const responseText = await response.text();
    console.log('Response:', responseText.substring(0, 200) + '...');
    
    if (response.ok) {
      console.log('✅ Embeddings working!');
    } else {
      console.log('❌ Embedding failed');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

testEmbeddings();