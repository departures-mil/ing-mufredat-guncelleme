'use strict';

module.exports = async function translate(request, transport = fetch) {
  const languages = ['tr', 'en', 'ar'];
  const { text, from, to } = request;
  if (typeof text !== 'string' || !text.trim() || text.length > 16000 ||
      !languages.includes(to) || ![...languages, 'auto'].includes(from)) throw new Error('veri');
  const model = 'qwen3.5-9b';
  const response = await transport('http://127.0.0.1:18234/v1/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(150000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, chat_template_kwargs: { enable_thinking: false }, temperature: 0.1, max_tokens: 4096, messages: [
      { role: 'system', content: 'Translate from ' + from + ' into ' + to + '. Return only the translation.' },
      { role: 'user', content: text }
    ] })
  });
  if (!response.ok) throw new Error('model');
  const data = await response.json();
  const value = data.choices?.[0]?.message?.content;
  if (data.model !== model || typeof value !== 'string' || !value.trim() || value.trim() === text.trim()) throw new Error('ceviri');
  return { model, text: value.trim() };
};

