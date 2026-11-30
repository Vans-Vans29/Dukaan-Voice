// Shared helpers for the serverless functions (Vercel) and server.js (Docker).
// Files starting with "_" are not exposed as routes on Vercel.
//
// AI provider: whichever key is set. Gemini is checked first, then Anthropic.
// Empty values and placeholders like "your-gemini-key-here" count as "not set".

const real = (v) => {
  const s = String(v || '').trim();
  return s && !/^your[-_]|here$|^changeme$|^xxx/i.test(s) ? s : '';
};

export function provider() {
  if (real(process.env.GEMINI_API_KEY)) return 'gemini';
  if (real(process.env.ANTHROPIC_API_KEY)) return 'anthropic';
  return null;
}

const hits = new Map();

// Best-effort per-visitor limit (default 40 calls per 10 minutes).
export function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const max = Number(process.env.RATE_LIMIT || 40);
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= max) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}

export function body(req) {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body || '{}'); } catch { return {}; }
  }
  return req.body || {};
}

// Converts our JSON schema into the schema format Gemini expects.
function toGemini(schema) {
  const out = {};
  if (schema.type) out.type = schema.type.toUpperCase();
  if (schema.enum) out.enum = schema.enum;
  if (schema.description) out.description = schema.description;
  if (schema.properties) {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) out.properties[k] = toGemini(v);
  }
  if (schema.items) out.items = toGemini(schema.items);
  if (schema.required) out.required = schema.required;
  return out;
}

// content: a string, or an array of { type:'text', text } / { type:'image', media_type, data }.
// Returns an object matching tool.input_schema.
export async function callAI({ kind, system, content, tool, maxTokens = 1024 }) {
  const p = provider();
  if (!p) throw Object.assign(new Error('key not set'), { status: 503 });
  const parts = typeof content === 'string' ? [{ type: 'text', text: content }] : content;

  if (p === 'gemini') {
    // Models to try, in order. If one is busy (429/500/503) or too slow, the next is tried.
    const first = process.env.GEMINI_MODEL || 'gemini-flash-latest';
    const models = [first, ...String(process.env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest,gemini-flash-latest')
      .split(',').map((m) => m.trim()).filter((m) => m && m !== first)];
    const schema = toGemini(tool.input_schema);
    const userParts = parts.map((x) => x.type === 'image'
      ? { inlineData: { mimeType: x.media_type, data: x.data } }
      : { text: x.text });
    // Request variants, from fastest to most compatible. Gemini models differ in which
    // settings they accept; on a 400 "invalid argument" the next variant is tried.
    const variants = [
      { thinkingOff: true, useSchema: true },
      { thinkingOff: false, useSchema: true },
      { thinkingOff: false, useSchema: false },
    ];
    const send = (model, v) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 9000)),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': real(process.env.GEMINI_API_KEY) },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: v.useSchema ? system
          : `${system}\n\nReply with ONLY a JSON object that matches this JSON schema, with no other text:\n${JSON.stringify(tool.input_schema)}` }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: {
          responseMimeType: 'application/json',
          ...(v.useSchema ? { responseSchema: schema } : {}),
          maxOutputTokens: maxTokens,
          temperature: 0.2,
          ...(v.thinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    });
    let lastErr;
    for (const model of models) {
      for (const v of variants) {
        let r;
        try {
          r = await send(model, v);
        } catch (e) {
          if (e.name === 'TimeoutError' || e.name === 'AbortError') {
            lastErr = Object.assign(new Error(`Gemini took too long to answer (${model})`), { status: 504 });
            break; // too slow: try the next model
          }
          throw e;
        }
        if (r.ok) {
          const d = await r.json();
          const text = (d.candidates?.[0]?.content?.parts || []).filter((x) => !x.thought).map((x) => x.text || '').join('');
          try {
            return JSON.parse(text.replace(/```json|```/g, '').trim());
          } catch {
            lastErr = new Error(`Gemini returned no structured output (${model})`);
            continue; // try a more compatible variant
          }
        }
        const t = await r.text();
        lastErr = Object.assign(new Error(`Gemini API ${r.status} (${model}): ${t.slice(0, 300)}`), { status: r.status });
        console.error(lastErr.message);
        if (r.status === 400) continue; // setting not accepted: try the next variant
        if ([429, 500, 503].includes(r.status)) break; // busy: try the next model
        throw lastErr; // 401/403/404: key or model problem, retrying won't help
      }
    }
    throw lastErr || new Error('Gemini is busy. Try again in a minute.');
  }

  // Anthropic
  const model = kind === 'photo'
    ? process.env.ANTHROPIC_PHOTO_MODEL || 'claude-sonnet-5-5'
    : process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 12000)),
    headers: {
      'content-type': 'application/json',
      'x-api-key': real(process.env.ANTHROPIC_API_KEY),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{
        role: 'user',
        content: parts.map((x) => x.type === 'image'
          ? { type: 'image', source: { type: 'base64', media_type: x.media_type, data: x.data } }
          : { type: 'text', text: x.text }),
      }],
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    throw Object.assign(new Error(`Anthropic API ${r.status}: ${t.slice(0, 300)}`), { status: r.status });
  }
  const data = await r.json();
  const block = (data.content || []).find((b) => b.type === 'tool_use');
  if (!block) throw new Error('No structured output in the reply');
  return block.input;
}
