require('dotenv').config();
const { getLangConfig } = require('./lang');

const GROK_API_URL = 'https://api.x.ai/v1/chat/completions';

// Model fallback list — tries each in order if previous fails with 403/404
const MODELS = [
  'grok-3-latest',
  'grok-3',
  'grok-2-latest',
  'grok-2',
  'grok-beta',
];

/**
 * Call Grok API with automatic model fallback.
 * @param {string} userMessage
 * @param {string} lang  — 'balochi' | 'urdu'
 * @param {Array}  history — conversation history [{role, content}]
 * @returns {Promise<string>}
 */
async function askGrok(userMessage, lang, history = []) {
  const apiKey = process.env.GROK_API_KEY;
  if (!apiKey) throw new Error('GROK_API_KEY is not set in .env');

  // Sanitize key — strip accidental non-ASCII chars
  const cleanKey = apiKey.replace(/[^\x20-\x7E]/g, '').trim();
  if (!cleanKey) throw new Error('GROK_API_KEY contains invalid characters');

  const cfg = getLangConfig(lang);
  const messages = [
    { role: 'system', content: cfg.systemPrompt },
    ...history,
    { role: 'user', content: userMessage },
  ];

  let lastError = null;

  for (const model of MODELS) {
    try {
      const response = await fetch(GROK_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + cleanKey,
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: 1024,
          temperature: 0.75,
        }),
      });

      // Parse error body for helpful message
      if (!response.ok) {
        let errMsg = `HTTP ${response.status}`;
        try {
          const errBody = await response.json();
          errMsg = errBody?.error?.message || errMsg;
        } catch (_) {}

        // 403 = no permission for this model — try next
        if (response.status === 403 || response.status === 404) {
          console.warn(`[Grok] Model "${model}" returned ${response.status} — trying next model...`);
          lastError = new Error(errMsg);
          continue;
        }

        // 401 = wrong API key — no point retrying other models
        if (response.status === 401) {
          throw new Error(`❌ Invalid API key (401). Check your GROK_API_KEY in .env`);
        }

        // 429 = rate limit
        if (response.status === 429) {
          throw new Error(`⏳ Rate limit hit (429). Wait a moment and try again.`);
        }

        throw new Error(errMsg);
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty response from Grok');

      console.log(`[Grok] ✅ Success with model: ${model}`);
      return text;

    } catch (err) {
      // Only rethrow if not a model-access error
      if (!err.message.includes('403') && !err.message.includes('404')) {
        throw err;
      }
      lastError = err;
      continue;
    }
  }

  // All models failed
  throw new Error(
    `❌ All Grok models returned 403 Forbidden.\n\n` +
    `Fix steps:\n` +
    `1. Go to console.x.ai → API Keys\n` +
    `2. Delete your current key\n` +
    `3. Create a NEW key → select ALL models & ALL endpoints\n` +
    `4. Paste new key in .env as GROK_API_KEY=xai-...\n` +
    `5. Restart bot: npm start`
  );
}

module.exports = { askGrok };
