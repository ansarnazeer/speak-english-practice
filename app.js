/*
 * Speak60 — original 60-second English speaking practice app.
 * Built as a clean-room, original implementation of the speaking-practice
 * core loop (topic -> 60s speech -> instant scored feedback -> streaks).
 * No third-party code, branding, assets or text are used.
 *
 * HONEST SCORING NOTE: all scores are transparent heuristics computed from
 * the transcript (and, when available, the browser speech-recognition
 * confidence). Pronunciation is NOT acoustically measured in this MVP —
 * its sub-score is a proxy. The band is an IELTS-style estimate, not an
 * official IELTS score. See README.md for the production upgrade path
 * (Whisper STT + a real pronunciation-assessment API + LLM feedback).
 */
"use strict";

/* ---------------- Topics (original IELTS-style cue cards) ---------------- */
const TOPICS = [
  { title: "Describe a skill you want to learn", category: "Education", points: ["What the skill is", "Why you want to learn it", "How you plan to learn it", "How it would help you"] },
  { title: "Describe a place in your city you enjoy visiting", category: "Lifestyle", points: ["Where it is", "What you do there", "Who you go with", "Why you enjoy it"] },
  { title: "Describe a person who has influenced you", category: "People", points: ["Who the person is", "How you know them", "What they taught you", "Why they influenced you"] },
  { title: "Describe a piece of technology you use every day", category: "Technology", points: ["What it is", "How you use it", "How it changed your routine", "Whether you could live without it"] },
  { title: "Describe a journey you remember well", category: "Travel", points: ["Where you went", "Who you travelled with", "What happened on the way", "Why you remember it"] },
  { title: "Describe a book, film or series you liked", category: "Entertainment", points: ["What it is about", "When you watched or read it", "What you liked most", "Who you would recommend it to"] },
  { title: "Describe a goal you have for the next two years", category: "Career", points: ["What the goal is", "Why it matters to you", "What steps you will take", "What might make it difficult"] },
  { title: "Describe a time you helped someone", category: "People", points: ["Who you helped", "What the problem was", "What you did", "How you felt afterwards"] },
  { title: "Describe your favourite way to spend a free day", category: "Lifestyle", points: ["What you usually do", "Where you go", "Who you spend it with", "Why it relaxes you"] },
  { title: "Describe a change you would like to see in your town", category: "Society", points: ["What the change is", "Why it is needed", "Who would benefit", "How it could happen"] },
  { title: "Describe a subject you enjoyed studying", category: "Education", points: ["What the subject was", "When you studied it", "What made it interesting", "Whether you still use it"] },
  { title: "Describe a meal you can cook or would like to learn", category: "Lifestyle", points: ["What the dish is", "What ingredients it needs", "How it is prepared", "When you would serve it"] },
  { title: "Describe an app or website that is useful for students", category: "Technology", points: ["What it does", "How students use it", "What makes it useful", "Anything you would improve"] },
  { title: "Describe a festival or celebration in your culture", category: "Society", points: ["When it happens", "How people celebrate", "What food or clothes are involved", "What it means to you"] },
  { title: "Describe a job you would like to do in the future", category: "Career", points: ["What the job is", "What skills it needs", "Why it interests you", "How you are preparing for it"] },
  { title: "Describe a time you had to solve a difficult problem", category: "Career", points: ["What the problem was", "What options you considered", "How you solved it", "What you learned"] },
  { title: "Describe how the internet has changed the way people learn", category: "Technology", points: ["How learning was before", "How it is now", "Advantages of the change", "Any disadvantages"] },
  { title: "Describe a healthy habit you follow or want to start", category: "Lifestyle", points: ["What the habit is", "When you do it", "How it helps you", "How you stay consistent"] },
];

/* ---------------- Scoring (pure functions, unit-testable) ---------------- */
const FILLER_PHRASES = ["you know", "i mean", "sort of", "kind of"];
const FILLER_WORDS = ["um", "uh", "er", "erm", "hmm", "actually", "basically", "literally"];
const CONNECTORS = [
  "however", "although", "because", "therefore", "moreover", "furthermore",
  "for example", "for instance", "in addition", "on the other hand",
  "firstly", "secondly", "finally", "in conclusion", "as a result",
  "in my opinion", "personally", "meanwhile", "instead", "especially",
];
const STOPWORDS = new Set(("the a an and or but if then so as at by for from in into of on to with is are was were be been being i you he she it we they my your his her its our their me him them us this that these those there here what when where who how why all any some no not only own same than too very can will just should now").split(" "));

function tokenize(text) {
  return (String(text || "").toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []);
}
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

function countFillers(text, words) {
  const lower = " " + String(text || "").toLowerCase().replace(/[^a-z' ]+/g, " ") + " ";
  const found = {};
  let total = 0;
  for (const phrase of FILLER_PHRASES) {
    const matches = lower.split(" " + phrase + " ").length - 1;
    if (matches > 0) { found[phrase] = matches; total += matches; }
  }
  // "like" only counts as a filler in patterns like ", like," / "was like" is
  // ambiguous, so count it only when surrounded by commas or repeated.
  const likeFillers = (String(text || "").toLowerCase().match(/,\s*like\s*,/g) || []).length;
  if (likeFillers > 0) { found.like = likeFillers; total += likeFillers; }
  for (const w of words) {
    if (FILLER_WORDS.includes(w)) { found[w] = (found[w] || 0) + 1; total += 1; }
  }
  return { total, found };
}

/**
 * Analyse a transcript.
 * options.confidence: average speech-recognition confidence 0-1, if known.
 * Pronunciation sub-score is a PROXY (recognition confidence when available,
 * otherwise derived from fluency/vocabulary) — not acoustic measurement.
 */
function analyzeTranscript(text, durationSec, options) {
  const opts = options || {};
  const words = tokenize(text);
  const wordCount = words.length;
  const seconds = Math.max(1, Number(durationSec) || 60);
  const wpm = wordCount === 0 ? 0 : Math.round(wordCount / (seconds / 60));

  const unique = new Set(words);
  const diversity = wordCount === 0 ? 0 : unique.size / wordCount;
  const longWordRatio = wordCount === 0 ? 0 : words.filter((w) => w.length >= 7).length / wordCount;

  const sentenceLengths = String(text || "")
    .split(/[.!?]+/)
    .map((s) => tokenize(s).length)
    .filter((n) => n > 0);
  const sentenceCount = sentenceLengths.length || (wordCount > 0 ? 1 : 0);
  const avgSentenceLength = sentenceCount === 0 ? 0 : wordCount / sentenceCount;
  const fragments = sentenceLengths.filter((n) => n < 4).length;

  const fillers = countFillers(text, words);
  const fillerRate = wordCount === 0 ? 0 : fillers.total / wordCount;

  const lowerText = " " + String(text || "").toLowerCase() + " ";
  const connectorsUsed = CONNECTORS.filter((c) => lowerText.includes(c));

  const freq = {};
  for (const w of words) {
    if (w.length >= 4 && !STOPWORDS.has(w)) freq[w] = (freq[w] || 0) + 1;
  }
  const repeated = Object.entries(freq)
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  /* Fluency: 110-160 wpm sweet spot, filler penalty. */
  let wpmScore;
  if (wpm === 0) wpmScore = 0;
  else if (wpm < 70) wpmScore = 35 + (wpm / 70) * 25;
  else if (wpm < 110) wpmScore = 60 + ((wpm - 70) / 40) * 35;
  else if (wpm <= 160) wpmScore = 95;
  else if (wpm <= 200) wpmScore = 95 - ((wpm - 160) / 40) * 20;
  else wpmScore = 65;
  const fluency = Math.round(clamp(wpmScore - Math.min(35, fillerRate * 350), 0, 100));

  /* Vocabulary: diversity + longer-word ratio. */
  // Diversity is inflated on very short answers, so scale by length.
  const lengthFactor = clamp(wordCount / 80, 0.35, 1);
  const vocabulary = Math.round(clamp(
    (clamp((diversity / 0.62) * 100, 0, 100) * 0.8 + clamp(longWordRatio / 0.18, 0, 1) * 20) * lengthFactor,
    0, 100));

  /* Coherence: sentence-length health + linking words. */
  let sentenceScore;
  if (avgSentenceLength === 0) sentenceScore = 0;
  else if (avgSentenceLength < 6) sentenceScore = 45;
  else if (avgSentenceLength < 10) sentenceScore = 70;
  else if (avgSentenceLength <= 22) sentenceScore = 92;
  else if (avgSentenceLength <= 30) sentenceScore = 75;
  else sentenceScore = 55;
  const coherence = Math.round(clamp(sentenceScore * 0.85 + Math.min(15, connectorsUsed.length * 4), 0, 100));

  /* Grammar (heuristic): sentence variety, fragments, repetition, connectors. */
  const grammar = Math.round(clamp(
    sentenceScore * 0.55 +
    Math.min(20, connectorsUsed.length * 5) +
    (sentenceCount >= 4 ? 15 : sentenceCount * 3) -
    fragments * 6 -
    Math.min(10, repeated.length * 3),
    0, 100));

  /* Pronunciation (PROXY — see header note). */
  let pronunciation;
  if (typeof opts.confidence === "number" && opts.confidence > 0) {
    pronunciation = Math.round(clamp(35 + opts.confidence * 65 - Math.min(15, fillerRate * 150), 0, 100));
  } else {
    pronunciation = Math.round(clamp(fluency * 0.55 + vocabulary * 0.25 + coherence * 0.2, 0, 100));
  }

  const overall = Math.round(
    pronunciation * 0.25 + fluency * 0.3 + vocabulary * 0.25 + grammar * 0.2);

  let band = 3.5 + (clamp(overall, 0, 100) / 100) * 5; // 0->3.5, 100->8.5
  if (wordCount < 20) band = Math.min(band, 4.5);
  else if (wordCount < 50) band = Math.min(band, 6.0);
  else if (wordCount < 110) band = Math.min(band, 7.5);
  band = clamp(Math.round(band * 2) / 2, 3.5, 8.5);

  return {
    wordCount, seconds, wpm,
    uniqueWords: unique.size,
    diversity: Math.round(diversity * 100) / 100,
    sentenceCount,
    avgSentenceLength: Math.round(avgSentenceLength * 10) / 10,
    fillerCount: fillers.total,
    fillersFound: fillers.found,
    connectorsUsed,
    repeated,
    scores: { pronunciation, fluency, vocabulary, grammar, coherence, overall },
    estimatedBand: band,
    tips: buildTips({ wordCount, wpm, fillerRate, fillerCount: fillers.total, fillersFound: fillers.found, diversity, connectorsUsed, avgSentenceLength, repeated }),
  };
}

function buildTips(m) {
  const tips = [];
  if (m.wordCount < 50) {
    tips.push("Speak for the full minute — aim for 110-150 words. Use the cue-card points in order so you never run out of things to say.");
  }
  if (m.fillerRate > 0.04) {
    const top = Object.entries(m.fillersFound).sort((a, b) => b[1] - a[1])[0];
    tips.push(`Cut filler words — you used ${m.fillerCount} (most often "${top ? top[0] : "um"}"). Pause silently instead; a short pause sounds more fluent than "um".`);
  }
  if (m.wpm > 0 && m.wpm < 90) {
    tips.push(`Your pace was ${m.wpm} words/minute, which is slow for IELTS. Practise speaking in longer chunks without stopping between every few words.`);
  } else if (m.wpm > 175) {
    tips.push(`Your pace was ${m.wpm} words/minute — quite fast. Slow down slightly and stress key words so the examiner can follow you.`);
  }
  if (m.diversity < 0.5 && m.wordCount >= 50) {
    tips.push("Widen your vocabulary: replace repeated simple words (good, very, thing) with precise ones (beneficial, extremely, aspect).");
  }
  if (m.repeated.length > 0) {
    tips.push(`You repeated "${m.repeated[0].word}" ${m.repeated[0].count} times. Prepare 2-3 synonyms for common words before you start.`);
  }
  if (m.connectorsUsed.length < 2) {
    tips.push('Link your ideas with connectors like "however", "for example" and "as a result" — this directly lifts your coherence score.');
  }
  if (m.avgSentenceLength > 26) {
    tips.push("Some sentences were very long. Mix short sentences with longer ones using although/because/which to show grammatical range safely.");
  } else if (m.avgSentenceLength > 0 && m.avgSentenceLength < 8 && m.wordCount >= 50) {
    tips.push("Your sentences were short. Join ideas with because, although and which to show a wider grammatical range.");
  }
  const fallbacks = [
    "Add a personal example for every main point — examples make answers longer, more natural and more coherent.",
    "Record the same topic again tomorrow and compare your band and words/minute — repetition is where fluency improves fastest.",
    'End with a short conclusion sentence ("Overall, ...") so your answer feels complete.',
  ];
  for (const f of fallbacks) {
    if (tips.length >= 3) break;
    tips.push(f);
  }
  return tips.slice(0, 3);
}

/* ---------------- AI tutor (local rule-based practice partner) ----------------
 * Placeholder for a real LLM tutor: swap tutorReply() for an API call to an
 * LLM (see README). Locally it gives metric-based feedback + follow-ups. */
const TUTOR_QUESTIONS = [
  "What do you enjoy most about your studies?",
  "How do you usually spend your weekends?",
  "Do you prefer living in a city or a small town? Why?",
  "What is one technology you cannot live without?",
  "Tell me about a goal you are working towards right now.",
  "How has your hometown changed in the last few years?",
  "What kind of job would you like to do in the future, and why?",
  "Do you think online learning is better than classroom learning?",
];
function tutorReply(userText, turn) {
  const words = tokenize(userText);
  const fillers = countFillers(userText, words);
  const next = TUTOR_QUESTIONS[turn % TUTOR_QUESTIONS.length];
  let feedback;
  if (words.length < 12) {
    feedback = "Good start — now expand that into 2-3 sentences. Add a reason (because...) and an example (for example...).";
  } else if (fillers.total >= 3) {
    feedback = `Nice, detailed answer (${words.length} words). Watch the filler words though — I counted ${fillers.total}. Try pausing instead of saying "um".`;
  } else if (!CONNECTORS.some((c) => userText.toLowerCase().includes(c))) {
    feedback = `Good answer (${words.length} words). To sound more advanced, add a connector like "however" or "as a result" next time.`;
  } else {
    feedback = `Great — ${words.length} words, clear structure and good linking words. That is exactly the style examiners reward.`;
  }
  return `${feedback}\n\nNext question: ${next}`;
}

/* ---------------- Browser UI (skipped under Node) ---------------- */
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const els = {
    screens: document.querySelectorAll(".screen"),
    navBtns: document.querySelectorAll(".navBtn"),
    streakChip: $("streakChip"), homeStats: $("homeStats"), goalRing: $("goalRing"),
    goalText: $("goalText"), categoryRow: $("categoryRow"), topicGrid: $("topicGrid"),
    startPracticeBtn: $("startPracticeBtn"),
    practiceTopic: $("practiceTopic"), practiceCategory: $("practiceCategory"),
    practicePoints: $("practicePoints"), shuffleBtn: $("shuffleBtn"),
    timerText: $("timerText"), timerRing: $("timerRing"), waveform: $("waveform"),
    micBtn: $("micBtn"), stopBtn: $("stopBtn"), status: $("status"),
    transcript: $("transcript"), durationInput: $("durationInput"),
    accentSelect: $("accentSelect"), analyzeBtn: $("analyzeBtn"), micNote: $("micNote"),
    feedbackBody: $("feedbackBody"), againBtn: $("againBtn"), homeBtn: $("homeBtn"),
    chatBox: $("chatBox"), chatInput: $("chatInput"), chatSendBtn: $("chatSendBtn"),
    progressStats: $("progressStats"), chart: $("chart"), historyList: $("historyList"),
    clearHistoryBtn: $("clearHistoryBtn"),
  };

  const TOTAL = 60;
  const RING_C = 2 * Math.PI * 84;
  let topicIndex = Math.floor(Math.random() * TOPICS.length);
  let activeCategory = "All";
  let recognition = null;
  let timerId = null;
  let waveId = null;
  let startedAt = null;
  let remaining = TOTAL;
  let finalTranscript = "";
  let confidences = [];
  let tutorTurn = 0;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    els.micNote.textContent = "Speech recognition is not available in this browser (try Chrome/Edge). You can still type or paste your transcript and analyse it.";
    els.micBtn.disabled = true;
  }

  /* ---- navigation ---- */
  function showScreen(name) {
    els.screens.forEach((s) => s.classList.toggle("active", s.id === `screen-${name}`));
    els.navBtns.forEach((b) => b.classList.toggle("active", b.dataset.screen === name));
    window.scrollTo({ top: 0 });
  }
  els.navBtns.forEach((b) => b.addEventListener("click", () => showScreen(b.dataset.screen)));

  /* ---- history / streak ---- */
  const KEY = "speak60Attempts";
  function loadAttempts() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; }
  }
  function dayKey(d) { return d.toISOString().slice(0, 10); }
  function computeStreak(attempts) {
    const days = new Set(attempts.map((a) => a.date.slice(0, 10)));
    let streak = 0;
    const cursor = new Date();
    if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (days.has(dayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
    return streak;
  }
  function stats() {
    const attempts = loadAttempts();
    const today = attempts.filter((a) => a.date.slice(0, 10) === dayKey(new Date())).length;
    const best = attempts.length ? Math.max(...attempts.map((a) => a.band)) : 0;
    const avg = attempts.length
      ? Math.round((attempts.reduce((s, a) => s + a.band, 0) / attempts.length) * 10) / 10 : 0;
    return { attempts, today, best, avg, streak: computeStreak(attempts) };
  }

  function renderHome() {
    const s = stats();
    els.streakChip.textContent = `🔥 ${s.streak} day${s.streak === 1 ? "" : "s"}`;
    const pct = Math.min(1, s.today / 3);
    els.goalRing.style.strokeDashoffset = String(RING_C * (1 - pct));
    els.goalText.innerHTML = `<strong>${s.today}/3</strong><span>speeches today</span>`;
    els.homeStats.innerHTML = `
      <div class="statCard"><strong>${s.attempts.length}</strong><span>Total speeches</span></div>
      <div class="statCard"><strong>${s.best ? s.best.toFixed(1) : "—"}</strong><span>Best band</span></div>
      <div class="statCard"><strong>${s.avg ? s.avg.toFixed(1) : "—"}</strong><span>Average band</span></div>
      <div class="statCard"><strong>${s.streak}</strong><span>Day streak</span></div>`;
  }

  function renderProgress() {
    const s = stats();
    els.progressStats.innerHTML = s.attempts.length
      ? `<div class="statCard"><strong>${s.best.toFixed(1)}</strong><span>Best band</span></div>
         <div class="statCard"><strong>${s.avg.toFixed(1)}</strong><span>Average</span></div>
         <div class="statCard"><strong>🔥 ${s.streak}</strong><span>Day streak</span></div>`
      : `<p class="small">No attempts yet — finish your first 60-second speech and your progress will appear here.</p>`;
    const last7 = s.attempts.slice(0, 7).reverse();
    els.chart.innerHTML = last7.map((a) => `
      <div class="chartCol">
        <div class="chartBar" style="height:${Math.round((a.band / 9) * 110)}px"></div>
        <span>${a.band.toFixed(1)}</span>
      </div>`).join("");
    els.historyList.innerHTML = s.attempts.slice(0, 15).map((a) => `
      <li>
        <div class="bandBadge">${a.band.toFixed(1)}</div>
        <div><strong>${a.topic}</strong><br>
        <span class="small">${new Date(a.date).toLocaleString()} · ${a.wpm} wpm · ${a.words} words</span></div>
      </li>`).join("");
  }
  els.clearHistoryBtn.addEventListener("click", () => {
    localStorage.removeItem(KEY);
    renderHome(); renderProgress();
  });

  /* ---- topics ---- */
  const categories = ["All", ...new Set(TOPICS.map((t) => t.category))];
  els.categoryRow.innerHTML = categories.map((c) =>
    `<button type="button" class="chip${c === "All" ? " active" : ""}" data-cat="${c}">${c}</button>`).join("");
  els.categoryRow.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      activeCategory = chip.dataset.cat;
      els.categoryRow.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderTopics();
    });
  });
  function renderTopics() {
    els.topicGrid.innerHTML = TOPICS
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => activeCategory === "All" || t.category === activeCategory)
      .map(({ t, i }) => `
        <button type="button" class="topicCard" data-index="${i}">
          <span class="topicCat">${t.category}</span>
          <strong>${t.title}</strong>
          <span class="small">60 seconds · IELTS Part 2 style</span>
        </button>`).join("");
    els.topicGrid.querySelectorAll(".topicCard").forEach((card) => {
      card.addEventListener("click", () => { selectTopic(Number(card.dataset.index)); showScreen("practice"); });
    });
  }
  function selectTopic(i) {
    topicIndex = ((i % TOPICS.length) + TOPICS.length) % TOPICS.length;
    els.practiceCategory.textContent = TOPICS[topicIndex].category;
    els.practiceTopic.textContent = TOPICS[topicIndex].title;
    els.practicePoints.innerHTML = TOPICS[topicIndex].points.map((p) => `<li>${p}</li>`).join("");
  }
  els.shuffleBtn.addEventListener("click", () => {
    let next = Math.floor(Math.random() * TOPICS.length);
    if (next === topicIndex) next = (next + 1) % TOPICS.length;
    selectTopic(next);
  });
  els.startPracticeBtn.addEventListener("click", () => showScreen("practice"));

  /* ---- recording ---- */
  // Build waveform bars once; animate heights while recording.
  const bars = [];
  for (let i = 0; i < 36; i++) {
    const bar = document.createElement("div");
    bar.className = "waveBar";
    els.waveform.appendChild(bar);
    bars.push(bar);
  }
  function setWave(active) {
    if (waveId) { clearInterval(waveId); waveId = null; }
    if (active) {
      waveId = setInterval(() => {
        bars.forEach((b) => { b.style.height = `${8 + Math.random() * 44}px`; });
      }, 120);
    } else {
      bars.forEach((b) => { b.style.height = "8px"; });
    }
  }
  function renderTimer() {
    els.timerText.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
    els.timerRing.style.strokeDashoffset = String(RING_C * (1 - remaining / TOTAL));
  }
  function setRunning(running) {
    els.micBtn.disabled = running || !SpeechRecognition;
    els.micBtn.classList.toggle("recording", running);
    els.stopBtn.disabled = !running;
    els.analyzeBtn.disabled = running;
  }
  function startSpeaking() {
    finalTranscript = "";
    confidences = [];
    els.transcript.value = "";
    remaining = TOTAL;
    startedAt = Date.now();
    renderTimer();
    setRunning(true);
    setWave(true);
    els.status.textContent = "Listening… speak now.";

    recognition = new SpeechRecognition();
    recognition.lang = els.accentSelect.value;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += piece + " ";
          if (event.results[i][0].confidence) confidences.push(event.results[i][0].confidence);
        } else interim += piece;
      }
      els.transcript.value = (finalTranscript + interim).trim();
    };
    recognition.onerror = (event) => {
      els.status.textContent = `Speech recognition error: ${event.error}. You can type your transcript instead.`;
    };
    recognition.onend = () => {
      if (timerId && remaining > 0) { try { recognition.start(); } catch (e) { /* already running */ } }
    };
    try { recognition.start(); } catch (e) { els.status.textContent = "Could not start the microphone."; }

    timerId = setInterval(() => {
      remaining -= 1;
      renderTimer();
      if (remaining <= 0) stopSpeaking(true);
    }, 1000);
  }
  function stopSpeaking(auto) {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (recognition) { recognition.onend = null; try { recognition.stop(); } catch (e) { /* noop */ } recognition = null; }
    setWave(false);
    const elapsed = startedAt ? Math.round((Date.now() - startedAt) / 1000) : TOTAL;
    els.durationInput.value = String(clamp(elapsed, 1, TOTAL));
    setRunning(false);
    els.status.textContent = auto ? "Time up!" : "Stopped.";
    remaining = TOTAL;
    renderTimer();
    runAnalysis(true);
  }
  els.micBtn.addEventListener("click", startSpeaking);
  els.stopBtn.addEventListener("click", () => stopSpeaking(false));
  els.analyzeBtn.addEventListener("click", () => runAnalysis(true));
  els.againBtn.addEventListener("click", () => showScreen("practice"));
  els.homeBtn.addEventListener("click", () => showScreen("home"));

  /* ---- feedback ---- */
  function scoreRow(icon, label, value, note) {
    const level = value >= 75 ? "good" : value >= 55 ? "ok" : "low";
    return `<div class="scoreRow">
      <span class="scoreIcon">${icon}</span>
      <div class="scoreMain">
        <div class="row"><strong>${label}</strong><span>${value}/100</span></div>
        <div class="bar"><div class="fill ${level}" style="width:${value}%"></div></div>
        <span class="small">${note}</span>
      </div>
    </div>`;
  }
  function runAnalysis(save) {
    const text = els.transcript.value.trim();
    if (!text) {
      els.status.textContent = "No transcript yet — record your speech or type/paste what you said, then analyse.";
      return;
    }
    const confidence = confidences.length
      ? confidences.reduce((s, c) => s + c, 0) / confidences.length : undefined;
    const r = analyzeTranscript(text, Number(els.durationInput.value) || 60, { confidence });
    const fillerList = Object.entries(r.fillersFound).map(([w, n]) => `${w} ×${n}`).join(", ") || "none";
    const repeatedList = r.repeated.map((x) => `${x.word} ×${x.count}`).join(", ") || "none";
    els.feedbackBody.innerHTML = `
      <div class="bandHero">
        <div class="bandRing"><span>${r.estimatedBand.toFixed(1)}</span><small>IELTS band*</small></div>
        <p class="small">*Estimated from your transcript. Great effort — check your sub-scores below.</p>
      </div>
      ${scoreRow("🗣️", "Pronunciation", r.scores.pronunciation, confidence ? "Based on recognition clarity" : "Estimated — record with mic for a clearer read")}
      ${scoreRow("🌊", "Fluency", r.scores.fluency, `${r.wpm} words/minute · ${r.fillerCount} filler words`)}
      ${scoreRow("📚", "Vocabulary", r.scores.vocabulary, `${r.uniqueWords} unique words · diversity ${r.diversity}`)}
      ${scoreRow("🧩", "Grammar", r.scores.grammar, `${r.sentenceCount} sentences · avg ${r.avgSentenceLength} words`)}
      <div class="grid">
        <div><strong>${r.wordCount}</strong><span>words</span></div>
        <div><strong>${r.seconds}s</strong><span>speaking time</span></div>
        <div><strong>${r.wpm}</strong><span>words / minute</span></div>
        <div><strong>${r.fillerCount}</strong><span>filler words</span></div>
      </div>
      <p class="small"><strong>Fillers:</strong> ${fillerList}<br>
      <strong>Repeated words:</strong> ${repeatedList}<br>
      <strong>Connectors used:</strong> ${r.connectorsUsed.join(", ") || "none"}</p>
      <h3>💡 How to improve</h3>
      <ol class="tips">${r.tips.map((t) => `<li>${t}</li>`).join("")}</ol>`;
    if (save) {
      const attempts = loadAttempts();
      attempts.unshift({
        date: new Date().toISOString(),
        topic: TOPICS[topicIndex].title,
        band: r.estimatedBand, wpm: r.wpm, words: r.wordCount,
      });
      localStorage.setItem(KEY, JSON.stringify(attempts.slice(0, 100)));
      renderHome(); renderProgress();
    }
    showScreen("feedback");
  }

  /* ---- tutor chat ---- */
  function addBubble(text, who) {
    const div = document.createElement("div");
    div.className = `bubble ${who}`;
    div.textContent = text;
    els.chatBox.appendChild(div);
    els.chatBox.scrollTop = els.chatBox.scrollHeight;
  }
  addBubble("Hi! I'm your Speak60 practice tutor. Answer my questions in full sentences, like a real IELTS Part 1.\n\nFirst question: " + TUTOR_QUESTIONS[0], "tutor");
  function sendChat() {
    const text = els.chatInput.value.trim();
    if (!text) return;
    addBubble(text, "user");
    els.chatInput.value = "";
    tutorTurn += 1;
    setTimeout(() => addBubble(tutorReply(text, tutorTurn), "tutor"), 450);
  }
  els.chatSendBtn.addEventListener("click", sendChat);
  els.chatInput.addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });

  /* ---- init ---- */
  selectTopic(topicIndex);
  renderTopics();
  renderTimer();
  renderHome();
  renderProgress();
  showScreen("home");
}

/* Export pure functions for Node tests without affecting the browser. */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { TOPICS, tokenize, countFillers, analyzeTranscript, buildTips, tutorReply, TUTOR_QUESTIONS };
}
