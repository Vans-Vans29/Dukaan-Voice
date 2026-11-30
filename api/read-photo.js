// POST /api/read-photo  { media_type, data(base64) }
// Reads a supplier bill, a shelf/stock photo or a handwritten udhaar page.

import { limited, body, callAI, provider } from './_lib.js';

const TOOL = {
  name: 'photo',
  description: 'What was read from the photo.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['bill', 'stock', 'ledger', 'other'] },
      supplier: { type: 'string' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, qty: { type: 'number' }, amount: { type: 'number' } },
          required: ['name'],
        },
      },
      people: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, amount: { type: 'number' } },
          required: ['name'],
        },
      },
    },
    required: ['kind'],
  },
};

const SYSTEM = 'You read photos for an Indian kirana shop owner. The photo is a supplier bill, a photo of shelves or stock, or a handwritten udhaar (credit) ledger page, possibly in an Indian language. For a bill, list every line item with quantity and line amount, plus the supplier name. For a stock photo, list each visible product with an estimated count. For a ledger page, list each person with the amount they owe in people. Write names in Latin letters. Use plain numbers. Leave out anything you cannot read and never invent items. If it is none of these, use kind "other".';

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (!provider()) return res.status(503).json({ error: 'key_not_set', message: 'key not set' });
  if (limited(req)) return res.status(429).json({ error: 'rate_limited' });

  const b = body(req);
  const media_type = TYPES.includes(b.media_type) ? b.media_type : null;
  const data = typeof b.data === 'string' ? b.data : '';
  if (!media_type || !data || data.length > 4_000_000) return res.status(400).json({ error: 'bad_image' });

  try {
    const out = await callAI({
      kind: 'photo',
      system: SYSTEM,
      content: [
        { type: 'image', media_type, data },
        { type: 'text', text: 'Read this photo.' },
      ],
      tool: TOOL,
      maxTokens: 1500,
    });
    return res.status(200).json(out);
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'ai_failed' });
  }
}
