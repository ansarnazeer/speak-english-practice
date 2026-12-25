# Speak60 — 60-Second English Speaking Practice

An original, mobile-app-style web app for daily English speaking practice:
pick a topic, speak for 60 seconds, and get instant feedback with an
estimated IELTS-style band and sub-scores for pronunciation, fluency,
vocabulary and grammar.

Built as a clean-room study of how speaking-practice apps work (see
[REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md) for the product/architecture
teardown based only on public listing information). All code, topics, design
and branding in this repo are original.

## Run it

No build step, no dependencies. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 in Chrome or Edge (best speech-recognition
support) and allow microphone access when asked.

> Opening `index.html` directly as a file also works for typing/pasting a
> transcript, but browsers usually require `http://localhost` or HTTPS for
> microphone access.

## Features

- **Home screen** — daily goal ring (3 speeches/day), day streak, total
  speeches, best/average band.
- **Topic library** — 18 original IELTS Part 2-style cue cards across
  Education, Technology, Career, Lifestyle, Society, People, Travel and
  Entertainment, with category filters and shuffle.
- **Recording screen** — 60-second countdown ring, animated waveform, live
  transcript via the Web Speech API (accent selectable: India/US/UK), with a
  type-or-paste fallback when speech recognition is unavailable.
- **Instant feedback** — overall estimated IELTS band plus pronunciation,
  fluency, vocabulary and grammar sub-scores, detailed metrics (words,
  speaking time, words/minute, filler words, unique words, vocabulary
  diversity, sentences, repeated words, connectors) and 3 concrete,
  metric-driven improvement tips.
- **AI Tutor screen** — IELTS Part 1-style conversation practice with a local
  rule-based tutor that gives feedback on length, fillers and linking words,
  then asks the next question. Designed so `tutorReply()` can be swapped for
  a real LLM API call.
- **Progress screen** — best/average band, streak, bar chart of recent bands,
  and full attempt history. History is stored in `localStorage`
  (date, topic, band, WPM, word count); nothing leaves the device.

## How scoring works

All scoring is a transparent heuristic over the transcript — see
`analyzeTranscript()` in `app.js`:

| Score | Computed from |
|---|---|
| Fluency | Words/minute (110–160 is the sweet spot) minus a filler-word penalty |
| Vocabulary | Unique/total word diversity + longer-word ratio, scaled by answer length |
| Grammar | Sentence-length health, connector use, sentence count, fragments, repetition |
| Coherence (internal) | Sentence structure + linking words ("however", "for example", …) |
| Pronunciation | **Proxy only:** browser speech-recognition confidence when recording; otherwise derived from fluency/vocabulary/coherence |
| Band | Weighted overall score mapped to 3.5–8.5, rounded to the nearest 0.5, capped for very short answers |

## Honest limits

- **Pronunciation is not acoustically measured** in this MVP. There is no
  phoneme-level analysis; the sub-score is a labelled proxy.
- **The band is a rough heuristic estimate**, not an official IELTS score and
  not calibrated against human examiners.
- Browser speech recognition support varies: Chrome/Edge work well, Safari is
  limited, Firefox generally lacks it — the typing fallback covers those cases.
- Recognition accuracy depends on accent, mic quality and background noise;
  transcript errors flow into the scores.
- History is per-browser `localStorage` only — no account, no sync.

## Tests

```bash
node --check app.js
node test/scoring.test.js
```

The test suite sanity-checks tokenisation, filler counting, sub-score ranges,
band caps for short answers, the pronunciation-confidence proxy and the tutor
reply, using a strong and a weak sample transcript.

## Next steps to production

1. **Real STT:** record audio with `MediaRecorder`, send to a Node/Express API,
   transcribe with Whisper/Deepgram (word timestamps → true pause/fluency metrics).
2. **Real pronunciation:** Azure Pronunciation Assessment (or similar) for
   phoneme-level accuracy, stress and prosody scores.
3. **LLM feedback:** corrected sentences, vocabulary upgrades, a model answer,
   and a fully conversational AI tutor / IELTS mock interviewer
   (streaming STT → LLM → TTS).
4. **Accounts + data:** auth, Postgres/Supabase for attempts and streaks,
   progress charts across devices.
5. **Deploy:** static front end on Vercel; API on a small Node host; HTTPS
   everywhere (required for mic access).

## Interview pitch (30 seconds)

> "Speak60 is a speaking-practice app I built after reverse-engineering how
> products like Stimuler work from their public listing. The core loop is:
> pick an IELTS-style topic, speak for 60 seconds, get instant scored
> feedback. I implemented the whole thing in vanilla JavaScript — Web Speech
> API for live transcription, a heuristic scoring engine for fluency,
> vocabulary, grammar and an estimated band, streaks and history in
> localStorage, plus a rule-based tutor chat. I was careful to label what the
> MVP can't do — pronunciation is a proxy, not acoustic measurement — and I
> documented the production path: Whisper for transcription, a pronunciation
> API, and an LLM for feedback."

Likely questions:

- **How does your scoring work?** → Walk through the table above; mention the
  length scaling for vocabulary diversity and band caps for short answers.
- **Why vanilla JS instead of React?** → Zero build step, instant to run and
  demo; the scoring engine is pure functions, so it ports to React/backend
  unchanged and is unit-testable in Node.
- **How would you measure pronunciation for real?** → Phoneme-level assessment
  API (e.g. Azure) comparing produced vs expected phonemes; that's the
  proprietary-data moat in the original product.
- **What breaks first at scale?** → Speech recognition moves server-side
  (cost/latency), history needs auth + a database, and score calibration
  needs human-rated samples.
- **What did you learn from the teardown?** → The loop (short rep + one score
  + streak) is the product; the dataset behind pronunciation scoring is the
  moat. Buildable loop, hard calibration.

## License

MIT — see [LICENSE](LICENSE).
