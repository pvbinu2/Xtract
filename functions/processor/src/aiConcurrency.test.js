const test = require('node:test');
const assert = require('node:assert/strict');

test('model classification can reuse an already held LLM gate after configuration changes', { timeout: 1000 }, async () => {
  const filename = require.resolve('./configurationCache');
  const original = require.cache[filename];
  let mode = 'rag';
  require.cache[filename] = {
    id: filename, filename, loaded: true,
    exports: { getConfiguration: async () => ({ classificationMode: mode, llmClassificationConcurrency: 1 }) },
  };
  delete require.cache[require.resolve('./aiConcurrency')];
  try {
    const { withClassificationConcurrency, withLlmClassificationConcurrency } = require('./aiConcurrency');
    const handler = withClassificationConcurrency(async () => {
      mode = 'vector';
      return withLlmClassificationConcurrency(async () => 'completed')();
    });

    assert.equal(await handler(), 'completed');
  } finally {
    if (original) require.cache[filename] = original;
    else delete require.cache[filename];
    delete require.cache[require.resolve('./aiConcurrency')];
  }
});

test('Auto vector work can proceed while an LLM fallback holds the model gate', { timeout: 1000 }, async () => {
  const filename = require.resolve('./configurationCache');
  const original = require.cache[filename];
  require.cache[filename] = {
    id: filename, filename, loaded: true,
    exports: { getConfiguration: async () => ({
      classificationMode: 'auto', vectorClassificationConcurrency: 2, llmClassificationConcurrency: 1,
    }) },
  };
  delete require.cache[require.resolve('./aiConcurrency')];
  try {
    const { withClassificationConcurrency, withLlmClassificationConcurrency } = require('./aiConcurrency');
    let release;
    let entered;
    const holding = new Promise((resolve) => { release = resolve; });
    const started = new Promise((resolve) => { entered = resolve; });
    const fallback = withClassificationConcurrency(() => withLlmClassificationConcurrency(async () => {
      entered();
      await holding;
      return 'fallback';
    })());
    const pending = fallback();
    await started;
    assert.equal(await withClassificationConcurrency(async () => 'vector')(), 'vector');
    release();
    assert.equal(await pending, 'fallback');
  } finally {
    if (original) require.cache[filename] = original;
    else delete require.cache[filename];
    delete require.cache[require.resolve('./aiConcurrency')];
  }
});
