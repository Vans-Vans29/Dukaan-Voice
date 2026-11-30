# Dukaan Voice

A voice-first assistant for Indian kirana (neighbourhood grocery) store owners. The owner speaks in their own language, or a mix like Hinglish, and the app keeps their books, tracks udhaar (credit), manages stock and makes WhatsApp-ready offer posters, so they can win customers back from quick-commerce apps.

Built for **India Runs on Voice** (Scaler × Wispr Flow), theme: Livelihoods and small business.

## Quick start

```bash
git clone <this repo>
cd dukaan-voice
docker compose up
```

Open **http://localhost:3000**. No `.env` file or key is needed: the app starts, shows its main screen, and everything except the AI layer works. The badge next to the shop name says **"AI: key not set"**, spoken commands are matched by keywords, and photo reading reports "key not set".

### Turn the AI on (optional)

```bash
cp .env.example .env
# edit .env and replace your-gemini-api-key-here with a real key
docker compose up --build
```

A free Gemini key (no card needed) is available at https://aistudio.google.com/apikey. An Anthropic key works too. Placeholder values from `.env.example` are treated as "not set".

### Without Docker

```bash
node server.js          # Node 18 or newer, no npm install needed
```

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | (not set) | Turns AI on using Google Gemini. Used first if both keys are set. |
| `GEMINI_MODEL` | `gemini-flash-latest` | Gemini model for commands and photos |
| `ANTHROPIC_API_KEY` | (not set) | Alternative AI provider (Claude) |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Claude model for spoken commands |
| `ANTHROPIC_PHOTO_MODEL` | `claude-sonnet-5-5` | Claude model for reading photos |
| `GEMINI_FALLBACK_MODELS` | `gemini-flash-lite-latest,gemini-flash-latest` | Models tried in order if the first is busy |
| `AI_TIMEOUT_MS` | `9000` | Give up on each AI attempt after this long |
| `RATE_LIMIT` | `40` | AI calls per visitor per 10 minutes (best effort) |
| `PORT` | `3000` | Port for `server.js` |

The repo contains **no secret keys**. `.env` is git-ignored.

## What you can say

With AI on, any phrasing in any of the 10 supported languages works, for example:

- "Ambasta bhaiya ne aaj 600 ka maal liya, 50 purane udhaar me kaat do" (records a ₹600 purchase and takes ₹50 off his dues)
- "Ramesh ji ko saade chaar sau ka udhaar, atta aur tel"
- "Diwali pe tel aur atta pe 10 percent chhoot, Sunday tak" (makes an offer poster)
- "Remind everyone who owes more than 500"
- "Kya mangwana hai aaj?" (what to reorder)
- "Is mahine ka munafa kitna hua?" (answered from the shop's own data)
- 📷 a photo of a supplier bill, shelf, or handwritten udhaar page

Without a key, keyword mode understands short commands in all 10 languages: a customer name, an amount and a keyword. For example "Ramesh 450 udhaar atta", "Ramesh returned 200" / "रमेश ने 200 वापस किए" / "ரமேஷ் 200 திருப்பி கொடுத்தார்", "Settle Ramesh", "Cash sale 800", "Paid electricity 600", "Diwali offer 10% off on oil", "Received 10 atta", "Sold 5 sugar", "What should I order today?", "Undo". Customer names are matched across scripts (रमेश, ரமேஷ், రమేష్ and ਰਮੇਸ਼ all match Ramesh).

## How it works

- **Voice in:** the browser's speech recognition (Web Speech API) in Hindi, English, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati or Punjabi. Chrome works best.
- **Understanding:** the transcript and a small summary of the shop's data go to `api/understand.js`, which asks the AI (Gemini or Claude) to turn it into structured actions such as udhaar, payment, sale, expense, stock in, offer or answer. The app carries them out and reads the result back aloud.
- **Fallback:** with no key, or if the AI can't be reached, built-in keyword rules take over.
- **Stock in and Sold:** the Stock tab has two sections. *Stock in* takes a photo of a delivered batch (adds quantities and any printed expiry date); *Sold* takes a photo of a sales invoice (reduces stock and records the sale). Both also work by voice, and each keeps a recent log marked 📷 (photo) or 🎤 (voice).
- **Photos:** `api/read-photo.js` reads batches, sales invoices, supplier bills, shelf photos and udhaar pages; results are shown for the owner to approve before anything is saved.
- **Posters:** five designs (Festive, Sale, Fresh, Shop sign, Simple); tap any part to change it by voice; share as an image, save as PNG, print, or send to each customer on WhatsApp.
- **Languages:** choosing a language switches the speech recognition, the read-back voice, generated messages and posters, and the whole interface.
- **Data** stays in the browser (localStorage). No login, no database. Demo data is pre-loaded.

## Deploy a live link (Vercel)

1. Push this repo to GitHub.
2. Import it in Vercel (no build settings needed). Vercel serves `index.html` and runs `api/*.js` as functions.
3. Optional: add `GEMINI_API_KEY` under Project Settings → Environment Variables, then redeploy.

Static hosts such as GitHub Pages can't run the `api/` functions, so they show "key not set".

## Project structure

```
index.html          the whole app (UI, voice, bookkeeping, keyword fallback)
server.js           local/Docker server: serves the app and the API functions
api/understand.js   speech text → actions, via the AI
api/read-photo.js   photo → bill / stock / ledger entries, via the AI
api/_lib.js         AI provider selection (Gemini or Claude), rate limiting
Dockerfile, docker-compose.yml
.env.example        every variable, with placeholder values
```

## Known limits

- Speech recognition quality depends on the browser, device and language. Typing always works as a backup.
- Profit is an estimate (sales minus expenses and stock purchases), not accounting-grade. No GST or invoicing.
- Photo counts from shelves are estimates; the owner confirms before saving.
- Interface translations have not been reviewed by native speakers of every language.
- With AI on, the spoken text, a summary of the shop's data and any photos are sent to the AI provider. On Gemini's free tier, Google may use submitted data to improve its products, so use demo data only.
