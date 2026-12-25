# Stimuler — Clean-Room Reverse-Engineering Teardown

> **What this is:** an outside-in product and architecture analysis of the Stimuler
> English-speaking app, based **only** on its public App Store listing and general
> knowledge of how speech-AI products are built. No app binary was decompiled, no
> proprietary code, assets, branding, or model internals were accessed or copied.
> Statements from the listing are labelled **(listing)** or **(vendor claim)**;
> everything about internals is labelled **(inference)**.
>
> Public source: https://apps.apple.com/in/app/stimuler-english-speaking-app/id1627501632?platform=mac
> (checked 18 Dec 2026)
>
> The companion MVP in this folder, **Speak60**, is an original implementation of
> the same *core loop* (speak 60 seconds → get scored feedback), built to learn
> from the product idea — not a copy of Stimuler.

---

## 1. Product snapshot (public facts)

| Item | Detail |
|---|---|
| Category | Education — AI English-speaking practice (listing) |
| Core promise | Record a 60-second speech, get feedback on pronunciation, fluency, vocabulary and an IELTS band score in under ~20–30 seconds (listing) |
| Other features | Live video IELTS mock tests with an AI interviewer; 100+ speaking topics; AI chat and AI voice calls; streaks (listing) |
| AI split | Pronunciation scoring/feedback on Stimuler's own models; AI chat + voice calls powered by OpenAI (listing) |
| Scale claims | 12M+ users, 200+ countries, 4.8/5 rating (vendor claims — treat as marketing figures, not independently verified) |
| Pricing (India) | Free tier; premium from ₹199/month, ₹999/year, with higher tiers also shown (₹399/mo, ₹1,999/yr) (listing) |
| Team claims | Built by IITians, a World Public Speaking Champion, IELTS 8.5 achievers (vendor claim) |

## 2. The core loop (why the product works)

1. **Pick a topic** — low friction; no lesson plan to complete first.
2. **Speak for 60 seconds** — short enough to do daily, long enough to measure.
3. **Instant scored feedback** — pronunciation, fluency, vocabulary + one headline
   number (IELTS band) that makes progress feel measurable.
4. **Repeat / streak** — daily habit loop; the band score is the retention hook.
5. **Upsell** — free attempts create the habit; premium unlocks depth (more
   feedback, mocks, calls) at a price below a single hour of human tutoring.

The insight worth stealing (as a product pattern, not code): **one short,
repeatable speaking rep + one simple score** beats a long course for daily
engagement.

## 3. Feature map

| Feature | User value | Likely implementation (inference) |
|---|---|---|
| 60-second speech + feedback | Daily speaking rep with measurable score | Record audio → STT + pronunciation model → scoring → feedback screen |
| IELTS band estimate | Exam relevance; a goal to chase | Calibrated mapping from sub-scores to band scale |
| 100+ topics | Never stuck on what to say | Curated topic/cue-card database, categorised by IELTS part/theme |
| Live video IELTS mock | Simulates real exam pressure | Real-time voice agent (STT → LLM interviewer → TTS) + avatar/video layer |
| AI chat / voice calls | Free conversation practice | LLM tutor (OpenAI per listing) + STT/TTS pipeline |
| Streaks / buddy streaks | Habit + social accountability | Daily-activity tracking, notifications |
| Premium subscription | Monetisation | StoreKit/Play Billing, entitlement checks server-side |

## 4. Likely system architecture (inference)

```
┌──────────────────────────── Mobile client ────────────────────────────┐
│  Topic picker → Recorder (mic, timer, waveform) → Feedback UI          │
│  Chat UI / voice-call UI / video-mock UI                               │
└──────────────┬──────────────────────────────────────┬─────────────────┘
               │ audio upload (compressed)             │ chat / call stream
               ▼                                       ▼
┌──────────────────────────── Backend API ──────────────────────────────┐
│  Auth · user profile · attempts history · streaks · subscriptions     │
│  Topic service · feedback orchestration · rate limits / quotas        │
└───┬───────────────┬──────────────────┬──────────────────┬─────────────┘
    ▼               ▼                  ▼                  ▼
 Speech-to-text  Pronunciation     LLM feedback /     Text-to-speech
 (transcript,    scoring model     tutor chat         (tutor voice,
  word timings,  (phoneme-level    (OpenAI per        interviewer
  confidence)     accuracy)         listing)           voice)
```

### Data flow for one 60-second attempt (inference)

1. Client records audio, shows timer/waveform, uploads the clip (likely
   compressed, e.g. AAC/Opus) with the topic ID.
2. Backend runs **speech-to-text** → transcript with word-level timestamps and
   confidence.
3. In parallel, a **pronunciation assessment model** compares the audio against
   expected phonemes → accuracy/fluency/prosody sub-scores. The listing says
   this runs on Stimuler's own models, refined on millions of user speeches
   (vendor claim) — that dataset is their real moat.
4. Transcript + metrics go to an **LLM** (or templated logic) to produce
   human-readable feedback: corrections, better vocabulary, example sentences.
5. Sub-scores are mapped to an **IELTS-style band**; attempt, scores and audio
   reference are stored for history/progress charts.
6. Result returns to the client — listing claims under 20–30 seconds end to end,
   which implies the pipeline steps run in parallel and models are kept small/
   fast, or hosted close to users.

### Voice call / video mock (inference)

A streaming loop: mic audio → streaming STT → LLM (interviewer persona, IELTS
question script) → streaming TTS → speaker, with turn-taking/barge-in handling.
The "video" layer is likely an animated avatar driven by the TTS audio. Latency
budget is the hard part: each hop must stay in the low hundreds of milliseconds
for conversation to feel natural.

## 5. Scoring dimensions — and how each could be computed

IELTS Speaking is officially judged on fluency & coherence, lexical resource
(vocabulary), grammatical range & accuracy, and pronunciation. A product like
this has to approximate each from audio + transcript:

| Dimension | Signals available | How it could be computed (inference) |
|---|---|---|
| **Fluency** | Words/minute, pause count/length, filler words ("um", "like"), repetitions, self-corrections | From STT word timestamps: speaking rate, mean pause duration, filler rate. Fast + few long pauses = higher score |
| **Coherence** | Discourse markers ("however", "for example"), sentence structure, topic relevance | LLM or classifier over transcript; connector diversity, logical ordering |
| **Vocabulary** | Unique-word ratio, rare/advanced word usage, collocations, repetition | Lexical diversity metrics + word-frequency lists (e.g. CEFR levels) + LLM judgement |
| **Grammar** | Sentence complexity, error rate | Grammar-checking model / LLM over transcript; clause variety (conditionals, relative clauses) |
| **Pronunciation** | Phoneme accuracy, stress, intonation, intelligibility | Dedicated acoustic model comparing produced phonemes to reference — **the hard, proprietary part**; needs labelled speech data across accents |
| **Band score** | All of the above | Weighted combination calibrated against human-rated samples so the number feels credible |

**Key honesty point:** without their training data, nobody outside Stimuler
knows exactly how their scores are weighted or calibrated. Any clone's band is
an estimate, and should be labelled as such (Speak60 does this).

## 6. Business model (listing + inference)

- **Freemium:** free daily practice builds the habit and the dataset; premium
  (₹199/mo, ₹999/yr entry tiers in India) unlocks unlimited/deeper feedback,
  mocks and calls. Priced far below human tutoring — the pitch is "pocket
  mentor" (listing).
- **Data flywheel (inference):** every free speech improves the pronunciation
  model across accents, which improves scores, which retains users. This is
  why the free tier can be generous.
- **Exam wedge:** IELTS candidates have a deadline and a target band — high
  willingness to pay compared with casual learners.

## 7. What is proprietary/hard vs buildable with public APIs

### Hard / proprietary (their moat)
- Pronunciation model trained on millions of speeches across accents (vendor claim).
- Score calibration that users trust enough to pay for.
- Low-latency voice/video interviewer that feels like a real examiner.
- Distribution: 12M+ claimed users, app-store ranking, brand.

### Buildable today with public APIs (inference)
- Recording + timer + topic system — plain client code.
- STT with word timestamps — Whisper / Deepgram / Azure / Google Speech.
- Pronunciation assessment — Azure Pronunciation Assessment and similar APIs
  return phoneme-level scores off the shelf.
- Feedback text, corrections, vocabulary suggestions — any LLM API.
- Tutor chat / voice — LLM + TTS (the listing itself says OpenAI powers this part).
- Band estimate — your own weighted mapping of sub-scores (heuristic).
- History, streaks, subscriptions — standard backend + store billing.

**Conclusion:** the *loop* is very buildable; the *score quality and dataset*
are the defensible parts. A portfolio MVP should prove the loop end to end and
be honest about scoring limits.

## 8. Honest limits of this teardown

- Based only on the public listing; no binary analysis, no API probing, no
  account creation. Internal architecture above is reasoned inference, not fact.
- Vendor numbers (users, rating, feedback speed) are marketing claims.
- Score internals, model architectures and training data are unknown.

## 9. Build roadmap (how Speak60 grows up)

### MVP (built here — `index.html` / `app.js` / `styles.css`)
Original mobile-app-style web app, **Speak60**, mirroring the functional flow
(not the branding, design assets or text):
- Home screen with daily-goal ring, day streak, best/average band.
- Topic library: 18 original IELTS-style cue cards with category filters + shuffle.
- Recording screen: 60-second countdown ring, animated waveform, live
  transcript via Web Speech API, type/paste fallback.
- Feedback screen: estimated IELTS-style band + pronunciation (proxy —
  recognition confidence), fluency, vocabulary and grammar sub-scores,
  detailed metrics, 3 metric-driven tips.
- AI Tutor screen: local rule-based IELTS Part 1 conversation practice,
  structured so an LLM API can replace it.
- Progress screen: recent-band chart + attempt history in `localStorage`.

### v2 — real speech pipeline
- Record audio (MediaRecorder) → backend (Node/Express) → Whisper/Deepgram STT
  with word timestamps → true pause/fluency metrics.
- Azure Pronunciation Assessment (or similar) for real pronunciation scores.
- LLM feedback: corrected sentences, vocabulary upgrades, model answer.

### v3 — product
- Auth + database (Postgres/Supabase), progress charts, streaks.
- AI voice tutor (streaming STT → LLM → TTS) and IELTS mock mode.
- Deploy (Vercel + API host), subscriptions only if it becomes a real product.
