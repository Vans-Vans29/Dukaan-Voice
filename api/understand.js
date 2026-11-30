// POST /api/understand  -> turns what the owner said into app actions.
// GET  /api/understand  -> { ai: true|false } so the app knows which mode to use.

import { limited, body, callAI, provider } from './_lib.js';

const ACTIONS = [
  'udhaar', 'customer_payment', 'customer_purchase', 'settle',
  'sale', 'expense', 'supplier_purchase', 'supplier_payment',
  'stock_in', 'stock_sold', 'reorder', 'remind', 'statement', 'report',
  'offer', 'greeting', 'poster_design', 'answer', 'undo', 'unknown',
];

const TOOL = {
  name: 'act',
  description: 'The actions the app should carry out for what the shop owner said.',
  input_schema: {
    type: 'object',
    properties: {
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ACTIONS },
            customer: { type: 'string' },
            identifier: { type: 'string', description: 'Surname or place to tell a new customer apart' },
            supplier: { type: 'string' },
            item: { type: 'string', description: 'Stock item name' },
            items: { type: 'string', description: 'Goods taken on udhaar, short' },
            amount: { type: 'number' },
            paid_toward_dues: { type: 'number' },
            qty: { type: 'number' },
            mode: { type: 'string', enum: ['cash', 'upi'] },
            category: { type: 'string', enum: ['Rent', 'Electricity', 'Salary', 'Transport', 'Other'] },
            on_credit: { type: 'boolean' },
            expiry_days: { type: 'number' },
            min_amount: { type: 'number' },
            period: { type: 'string', enum: ['today', 'week', 'month'] },
            headline: { type: 'string' },
            subline: { type: 'string' },
            badge: { type: 'string', description: 'Very short sticker text for the poster, like "10% OFF"' },
            template: { type: 'string', enum: ['festive', 'sale', 'fresh', 'classic', 'minimal'] },
            text: { type: 'string' },
          },
          required: ['action'],
        },
      },
    },
    required: ['actions'],
  },
};

const system = (lang) => `You are the voice assistant inside Dukaan Voice, a bookkeeping and marketing app for an Indian kirana shop. The owner speaks in any Indian language or a mix of languages (Hinglish, Tanglish and so on), and the text comes from speech recognition, so expect spelling mistakes and odd word breaks. The owner's chosen language is ${lang}. Turn what they said into actions by calling the act tool.

Names: write customer, supplier and item names in Latin letters. If a name matches one in the shop data, even if it is spelled differently or written in another script, use the exact spelling from the shop data. Drop honorifics like ji, bhaiya, anna, didi.

Numbers: amounts are rupees as plain numbers. Convert spoken numbers in any language, for example "saade chaar sau" is 450 and "dedh hazaar" is 1500.

What each action means:
- udhaar: a customer took goods on credit. amount is added to their dues. items is what they took. identifier is a surname or place, if said.
- customer_payment: a customer paid back some of their dues.
- customer_purchase: a named customer bought goods and paid for them now. amount is the bill. paid_toward_dues is any old udhaar they also paid in the same visit.
- settle: clear a customer's dues. Set amount only if the owner said a partial amount.
- sale: a shop sale with no customer named. mode is cash or upi (default cash).
- expense: a shop expense, with category.
- supplier_purchase: stock bought from a supplier or wholesaler. on_credit is true only if it has not been paid yet.
- supplier_payment: money paid to a supplier.
- stock_in: goods received into stock. qty is the number of units. expiry_days if an expiry was said.
- stock_sold: units of a stock item sold.
- reorder: the owner asks what to order or buy.
- remind: send dues reminders. min_amount is the threshold if said, otherwise 0.
- statement: a customer's account statement.
- report: summary, hisaab, profit or sales report, with period.
- offer: make a promotion poster. headline is a short, catchy offer line. subline is a short line saying the shop's prices are lower than quick-commerce apps. Write both in ${lang}.
- greeting: a festival wishes poster. headline and subline in ${lang}.
- For offer and greeting, also set template: festive for festivals and greetings, sale for discounts and price offers, fresh for vegetables, fruit, milk and daily essentials, classic for a general shop announcement, minimal if the owner asks for a plain or simple look. If a discount or deal was said, set badge to a very short sticker text in ${lang}, like "10% OFF" or "2+1 FREE"; otherwise leave badge empty.
- poster_design: the owner asks to change the poster's design, colours or look, without changing its words. Set template to the closest one.
- answer: the owner asked a question about their shop. Put the answer in text, in ${lang}, in one or two short sentences, using only numbers from the shop data. If the data can't answer it, say so.
- undo: remove the last entry.
- unknown: you can't tell what they want, or an amount needed for a money action is missing. text is a short request to say it again, in ${lang}.

Use ONLY the action names listed above, spelled exactly as written. If the owner says just a customer name and an amount (for example "Ramesh 450" or "Ramesh 450 Gurgaon"), that is udhaar; an extra word such as a place or surname goes in identifier.

Never invent amounts, quantities or names that were not said. Use more than one action only when the owner clearly described separate things.`;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const p = provider();
    return res.status(200).json({ ai: Boolean(p), provider: p, message: p ? 'ok' : 'key not set' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (!provider()) return res.status(503).json({ error: 'key_not_set', message: 'key not set' });
  if (limited(req)) return res.status(429).json({ error: 'rate_limited' });

  const b = body(req);
  const text = String(b.text || '').slice(0, 600).trim();
  if (!text) return res.status(400).json({ error: 'empty' });
  const lang = String(b.lang || 'English').slice(0, 40);
  const snapshot = JSON.stringify(b.snapshot || {}).slice(0, 24000);

  try {
    const out = await callAI({
      kind: 'text',
      system: system(lang),
      content: `Shop data (JSON):\n${snapshot}\n\nThe owner said:\n${text}`,
      tool: TOOL,
      maxTokens: 800,
    });
    // Accept {actions:[...]}, a bare list, or a single action object.
    const list = Array.isArray(out) ? out : Array.isArray(out?.actions) ? out.actions : out && (out.action || out.type) ? [out] : [];
    const actions = list.slice(0, 5);
    return res.status(200).json({ actions });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'ai_failed', detail: String(e.message || '').slice(0, 160) });
  }
}
