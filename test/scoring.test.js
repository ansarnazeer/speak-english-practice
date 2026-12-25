/* Sanity tests for Speak60 scoring. Run: node test/scoring.test.js */
"use strict";
const assert = require("node:assert");
const { TOPICS, tokenize, analyzeTranscript, tutorReply } = require("../app.js");

assert.ok(TOPICS.length >= 12, "at least 12 topics");
assert.ok(TOPICS.every((t) => t.category && t.points.length === 4), "topics have category + 4 cue points");
assert.deepStrictEqual(tokenize("Hello, world! It's me."), ["hello", "world", "it's", "me"]);

const strong = analyzeTranscript(
  "One skill I want to learn is public speaking, because I believe it will help me in interviews and in my future career. " +
  "Firstly, I plan to practise by recording short speeches every day and reviewing my mistakes carefully. " +
  "For example, I can speak about a familiar topic for one minute and then check my speed and vocabulary. " +
  "However, I know that confidence takes time, so I will also join a speaking club at college. " +
  "As a result, I expect to become clearer, calmer and more persuasive whenever I present my ideas to other people.",
  60
);
console.log("strong sample:", JSON.stringify(strong, null, 2));
assert.ok(strong.wordCount > 90, "strong sample word count");
assert.ok(strong.wpm > 90 && strong.wpm < 160, "strong sample wpm in range");
assert.strictEqual(strong.fillerCount, 0, "strong sample has no fillers");
assert.ok(strong.connectorsUsed.length >= 3, "strong sample connectors detected");
for (const key of ["pronunciation", "fluency", "vocabulary", "grammar"]) {
  assert.ok(strong.scores[key] >= 0 && strong.scores[key] <= 100, `${key} score in 0-100`);
}
assert.ok(strong.estimatedBand >= 6.5 && strong.estimatedBand <= 7.5, "strong sample band 6.5-7.5");
assert.strictEqual(strong.tips.length, 3, "exactly 3 tips");

const withConfidence = analyzeTranscript("I enjoy learning new skills every single day at college with my friends.", 30, { confidence: 0.95 });
assert.ok(withConfidence.scores.pronunciation >= 90, "high recognition confidence -> high pronunciation proxy");

const weak = analyzeTranscript("Um, like, I want to learn, uh, cooking. You know, it is, like, good. Um, basically I like food.", 60);
console.log("weak sample:", JSON.stringify(weak, null, 2));
assert.ok(weak.fillerCount >= 4, "weak sample fillers counted");
assert.ok(weak.estimatedBand < strong.estimatedBand, "weak band below strong band");
assert.ok(weak.estimatedBand <= 4.5, "very short answer band capped");
assert.strictEqual(weak.tips.length, 3, "weak sample still gets 3 tips");

const empty = analyzeTranscript("", 60);
assert.strictEqual(empty.wordCount, 0);
assert.strictEqual(empty.wpm, 0);
assert.ok(empty.estimatedBand >= 3.5 && empty.estimatedBand <= 8.5, "band within scale");

const reply = tutorReply("I enjoy my studies because I learn new things every day, for example programming and design.", 1);
assert.ok(reply.includes("Next question:"), "tutor asks a follow-up");

console.log("All Speak60 scoring tests passed.");
