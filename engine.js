(function () {
  const SEEN_KEY = "brilliants_seen_internet_v2";
  const TRIVIA_URL = "https://the-trivia-api.com/v2/questions";
  const OPENTDB_URL = "https://opentdb.com/api.php";

  const SUBJECT_MAP = {
    Geography: { trivia: "geography", otdb: 22 },
    Chemistry: { trivia: "science", otdb: 17 },
    Physics: { trivia: "science", otdb: 17 },
    Biology: { trivia: "science", otdb: 17 },
    Mathematics: { trivia: "science", otdb: 19 },
    "General Science": { trivia: "science", otdb: 17 },
    "Computer Science": { trivia: "science", otdb: 18 },
    "Agriculture Science": { trivia: "science", otdb: 17 },
    "Add Maths": { trivia: "science", otdb: 19 },
    "English Language": { trivia: "arts_and_literature", otdb: 10 },
    "Design and Communication Technology": { trivia: "arts_and_literature", otdb: 25 },
    Accounting: { trivia: "general_knowledge", otdb: 9 },
    Business: { trivia: "general_knowledge", otdb: 9 }
  };

  const queueByKey = {};

  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function loadSeen() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (e) {
      return new Set();
    }
  }

  function markSeen(keys) {
    const seen = loadSeen();
    keys.forEach((k) => {
      if (k) seen.add(k);
    });
    try {
      const recent = Array.from(seen).slice(-2500);
      localStorage.setItem(SEEN_KEY, JSON.stringify(recent));
    } catch (e) {}
  }

  function decodeEntities(str) {
    const el = document.createElement("textarea");
    el.innerHTML = str || "";
    return el.value;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function resolveDifficulty(difficulty, schoolLevel, stage) {
    if (difficulty && difficulty !== "Mixed") {
      return difficulty.toLowerCase();
    }
    const lvl = String(schoolLevel || "").toUpperCase();
    const stg = String(stage || "").toUpperCase();

    if (lvl === "JHS 1" || lvl === "JHS 2") return "easy";
    if (lvl === "JHS 3" || stg === "JHS") return "medium";
    if (lvl === "SHS 3") return "hard";
    return "medium";
  }

  async function pullTriviaApi(subject, apiDiff) {
    const cfg = SUBJECT_MAP[subject] || { trivia: "general_knowledge" };
    const params = new URLSearchParams({
      limit: "25",
      categories: cfg.trivia
    });
    if (apiDiff) {
      params.set("difficulties", apiDiff);
    }

    const res = await fetch(`${TRIVIA_URL}?${params.toString()}`);
    if (!res.ok) throw new Error(`The Trivia API error (${res.status})`);
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];

    return rows.map((row) => {
      const qText = row.question && row.question.text ? row.question.text.trim() : "";
      const correct = row.correctAnswer;
      const options = shuffle([correct, ...(row.incorrectAnswers || [])]);
      return {
        id: row.id ? `tta:${row.id}` : "",
        norm: `q:${normalizeText(qText)}`,
        subject,
        topic: row.category || subject,
        question: qText,
        options,
        answer: options.indexOf(correct),
        explanation: `Correct answer: ${correct}.`
      };
    });
  }

  async function pullOpenTdb(subject, apiDiff) {
    const cfg = SUBJECT_MAP[subject] || { otdb: 9 };
    const params = new URLSearchParams({
      amount: "25",
      category: String(cfg.otdb),
      type: "multiple"
    });
    if (apiDiff) {
      params.set("difficulty", apiDiff);
    }

    const res = await fetch(`${OPENTDB_URL}?${params.toString()}`);
    if (!res.ok) throw new Error(`Open Trivia DB error (${res.status})`);
    const payload = await res.json();
    if (payload.response_code !== 0 || !Array.isArray(payload.results)) return [];

    return payload.results.map((row, index) => {
      const qText = decodeEntities(row.question).trim();
      const correct = decodeEntities(row.correct_answer);
      const wrong = (row.incorrect_answers || []).map(decodeEntities);
      const options = shuffle([correct, ...wrong]);
      return {
        id: `otdb:${cfg.otdb}:${normalizeText(qText)}:${index}`,
        norm: `q:${normalizeText(qText)}`,
        subject,
        topic: decodeEntities(row.category) || subject,
        question: qText,
        options,
        answer: options.indexOf(correct),
        explanation: `Correct answer: ${correct}.`
      };
    });
  }

  async function fetchFreshBatch(subject, apiDiff) {
    const seen = loadSeen();
    const collected = [];

    try {
      const a = await pullTriviaApi(subject, apiDiff);
      collected.push(...a);
    } catch (e) {}

    if (collected.length < 8) {
      try {
        const b = await pullOpenTdb(subject, apiDiff);
        collected.push(...b);
      } catch (e) {}
    }

    const uniqueNew = [];
    const batchSeen = new Set();

    for (const item of collected) {
      if (!item.question || item.options.length !== 4 || item.answer < 0) continue;
      const alreadySeen =
        (item.id && seen.has(item.id)) ||
        (item.norm && seen.has(item.norm)) ||
        batchSeen.has(item.norm);

      if (!alreadySeen) {
        batchSeen.add(item.norm);
        uniqueNew.push(item);
      }
    }

    return uniqueNew;
  }

  async function generateQuestion(options = {}) {
    const subject = options.subject || "Mathematics";
    const schoolLevel = options.schoolLevel || "";
    const stage = options.stage || "";
    const apiDiff = resolveDifficulty(options.difficulty, schoolLevel, stage);
    const classLabel = schoolLevel || stage || "General";
    const bucketKey = `${subject}::${apiDiff}`;

    if (!queueByKey[bucketKey]) {
      queueByKey[bucketKey] = [];
    }

    if (queueByKey[bucketKey].length === 0) {
      queueByKey[bucketKey] = await fetchFreshBatch(subject, apiDiff);
    }

    const seen = loadSeen();
    while (queueByKey[bucketKey].length > 0) {
      const candidate = queueByKey[bucketKey].shift();
      const isDuplicate =
        (candidate.id && seen.has(candidate.id)) ||
        (candidate.norm && seen.has(candidate.norm));

      if (!isDuplicate) {
        markSeen([candidate.id, candidate.norm]);
        return {
          ...candidate,
          classLevel: classLabel,
          appliedDifficulty: apiDiff
        };
      }
    }

    throw new Error(
      `Could not load a new unseen ${apiDiff} question for ${subject} (${classLabel}) right now. Try switching difficulty or subject.`
    );
  }

  async function generateQuiz(options = {}) {
    const count = options.amount && options.amount > 0 ? options.amount : 1;
    const questions = [];
    for (let i = 0; i < count; i++) {
      questions.push(await generateQuestion(options));
    }
    return questions;
  }

  function checkAnswer(question, selectedIndex) {
    const correct = Number(selectedIndex) === Number(question.answer);
    return {
      correct,
      message: correct
        ? "Excellent! Correct answer."
        : "Not quite. Check the explanation below.",
      explanation: question.explanation || ""
    };
  }

  window.BrilliantsEngine = {
    generateQuestion,
    generateQuiz,
    checkAnswer
  };
})();
