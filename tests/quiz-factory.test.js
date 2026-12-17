import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";

import {
  QUIZ_FACTORIES,
  QUIZ_TYPES,
  quizEnToL1,
  quizL1ToEn,
  quizAudioToEn,
  quizAudioTypeIn,
  quizTypeIn,
  quizCloze,
  quizClozeChoice,
  quizTileL1En,
  quizPreview,
  buildQuiz,
  xpForQuizType,
  invalidateDistractorCache,
} from "../docs/src/services/quiz-factory.js";
import { pointsForQuizType } from "../docs/src/services/srs.js";
import db from "../docs/src/services/db.js";
import { todayKey } from "../docs/src/services/date.js";
import { availableLangs, getLang, setLang, t } from "../docs/src/services/i18n.js";
import { readFile } from "node:fs/promises";
import { mapAll } from "../docs/src/services/import.js";
import { matchesDictionary } from "../docs/src/services/learning-card.js";
import { senses } from "../docs/data/learning-cards.js";
import { collections } from "../docs/data/phrases.js";
import { maskHeadword } from "../docs/src/utils/text.js";
import { phraseFor } from "../docs/src/services/phrases.js";

function makeWord(overrides = {}) {
  return {
    id: 100,
    word: "river",
    translations: { ru: "река", ua: "річка" },
    type: "noun",
    level: "A2",
    audio: { us_mp3: "https://example/river.mp3" },
    examples: [{ en: "Cross the river.", ru: "Пересеки реку.", ua: "Перейди річку." }],
    ...overrides,
  };
}

test("every shipped sense has one target and its bilingual cloze restores the original sentence", async () => {
  const raw = JSON.parse(await readFile(new URL("../docs/data/words.json", import.meta.url), "utf8"));
  const words = mapAll(raw);
  assert.ok(matchesDictionary(words));
  assert.ok(!matchesDictionary([...words.slice(1), words[1]]));
  assert.ok(!matchesDictionary([{ ...words[0], examples: [] }, ...words.slice(1)]));
  assert.equal(Object.keys(senses).length, words.length);
  const translationPrompts = new Map();
  const sentences = new Set();
  for (const word of words) {
    const sense = senses[word.id];
    assert.deepEqual(sense.slice(0, 3), [word.word, word.type, word.level]);
    const example = word.examples[0];
    for (const lang of ["en", "ru", "ua"]) {
      const text = example[lang].toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\d]/gu, "");
      const key = `${lang}:${text}`;
      assert.ok(!sentences.has(key), `Repeated ${lang} context for ${word.id}: ${example[lang]}`);
      sentences.add(key);
    }
    for (const lang of ["ru", "ua"]) {
      for (const text of [word.translations[lang], example[lang]]) {
        assert.doesNotMatch(text, /[\[\]{}<>|\uFFFD]|___/, `${word.id}: ${text}`);
        assert.doesNotMatch(text, lang === "ua" ? /[ыэъё]/i : /[іїєґ]/i, `${word.id}: ${text}`);
      }
      const card = await quizCloze(word, lang);
      assert.equal(card.tag, "quiz-cloze", `${word.id}: ${word.word}`);
      assert.equal(card.attrs.target, word.word);
      assert.ok(card.attrs.translation && word.translations[lang]);
      assert.equal(card.attrs.sentence.replace("___", word.word).toLowerCase(), word.examples[0].en.toLowerCase());
      const { attrs } = await quizTypeIn(word, lang);
      const key = JSON.stringify([lang, word.type, attrs.prompt]);
      if (translationPrompts.has(key)) assert.equal(translationPrompts.get(key), word.word);
      translationPrompts.set(key, word.word);
    }
  }
  const byId = new Map(words.map(w => [w.id, w]));
  const tear = byId.get(5272);
  assert.deepEqual(tear.phonetics, { us: "/tɪr/", uk: "/tɪə(r)/" });
  const used = byId.get(5644);
  assert.deepEqual(used.translations, { ru: "подержанный", ua: "вживаний" });
  assert.deepEqual(used.phonetics, { us: "/juːzd/", uk: "/juːzd/" });
  for (const key of ["us_mp3", "uk_mp3", "us_ogg", "uk_ogg"]) {
    assert.notEqual(tear.audio[key], byId.get(5273).audio[key], `tear (noun) and tear (verb) share ${key}`);
    const [accent, format] = key.split("_");
    assert.ok(used.audio[key].endsWith(`/used__${accent === "uk" ? "gb" : "us"}_3.${format}`), key);
  }
  assert.equal(byId.get(4308).translations.ua, "червоний");
  assert.equal(byId.get(4496).translations.ua, "праворуч");
  assert.equal(byId.get(4990).translations.ua, "чоловік або дружина");
  assert.equal(byId.get(5407).translations.ua, "консервна банка (брит.)");
  assert.equal(byId.get(5487).translations.ua, "грошовий переказ");
  assert.deepEqual(byId.get(5688).translations, { ru: "кровеносный сосуд", ua: "кровоносна судина" });
  assert.equal(byId.get(5795).translations.ru, "хорошо");
  for (const [pronoun, other] of [[3383, 3382], [3390, 3389], [3412, 3411]]) {
    assert.deepEqual(byId.get(pronoun).phonetics, byId.get(other).phonetics);
  }
  assert.equal(byId.get(612).translations.ru, "брать взаймы");
  assert.equal(byId.get(3017).translations.ru, "давать взаймы");
  for (const id of [3042, 3043]) {
    const word = byId.get(id);
    assert.equal((await quizEnToL1(word, "ru")).attrs.prompt, word.examples[0].en);
  }
  for (const factory of [quizTypeIn, quizL1ToEn, quizTileL1En]) {
    const card = await factory(byId.get(1), "ru");
    assert.match(card.attrs.prompt, /покидать.*___/);
    assert.doesNotMatch(card.attrs.prompt, /\babandon\b/i);
  }
});

test("Oxford recordings match the selected accent and do not have conflicting transcriptions", async () => {
  const raw = JSON.parse(await readFile(new URL("../docs/data/words.json", import.meta.url), "utf8"));
  const words = mapAll(raw);
  const transcriptions = new Map();
  for (const word of words) {
    for (const accent of ["us", "uk"]) {
      const url = word.audio[`${accent}_mp3`];
      assert.ok(url.includes(`/english/${accent}_pron/`) && url.endsWith(".mp3"), `${word.id}: ${accent} ${url}`);
      const ogg = url.replace("_pron/", "_pron_ogg/").replace(/\.mp3$/, ".ogg");
      assert.equal(word.audio[`${accent}_ogg`], ogg, `${word.id}: ${accent} recording pair`);
      const ipa = word.phonetics[accent];
      if (transcriptions.has(url)) {
        assert.equal(ipa, transcriptions.get(url), `${word.id}: ${url}`);
      }
      transcriptions.set(url, ipa);
    }
  }

  // A unique URL can still belong to another sense or an alternative pronunciation.
  const byId = new Map(words.map(word => [word.id, word]));
  for (const [id, accent, ipa, recording] of [
    [87, "us", "/ˈædres/", "address__us_1_rr"],
    [1533, "uk", "/ˈdɪskaʊnt/", "discount__gb_1"],
    [1556, "us", "/ˈdɪspjuːt/", "dispute__us_2"],
    [1556, "uk", "/ˈdɪspjuːt/", "dispute__gb_2"],
    [1948, "us", "/ɪkˈsperɪment/", "experiment__us_3"],
    [1948, "uk", "/ɪkˈsperɪment/", "experiment__gb_7"],
    [2293, "us", "/ɡəˈrɑːdʒ/", "garage__us_2_rr"],
    [2293, "uk", "/ˈɡærɪdʒ/", "garage__gb_3"],
    [2465, "us", "/hæv/", "have__us_4_rr"],
    [2466, "uk", "/hæv/", "have__gb_3"],
    [2467, "us", "/ˈhæf tə/", "have_to_1_us_2_rr"],
    [2467, "uk", "/ˈhæf tə/", "have_to_1_gb_2"],
    [2469, "uk", "/hiː/", "he__gb_4"],
    [2500, "us", "/hɜːr/", "her__us_4"],
    [2501, "uk", "/hɜː(r)/", "her__gb_5"],
    [2502, "us", "/ɜːrb/", "herb__us_1"],
    [2524, "uk", "/hɪm/", "him__gb_1"],
    [2531, "us", "/hɪz/", "his__us_3_rr"],
    [2532, "uk", "/hɪz/", "his__gb_1"],
    [2748, "us", "/ˈɪnsaɪd/", "inside__us_4_rr"],
    [2748, "uk", "/ˈɪnsaɪd/", "inside__gb_2"],
    [2824, "us", "/ˈɪntuː/", "into__us_2_rr"],
    [2824, "uk", "/ˈɪntuː/", "into__gb_3"],
    [2913, "uk", "/ˈkɪləmiːtə(r)/", "kilometre__gb_3"],
    [2977, "uk", "/ˈleɪə(r)/", "layer__gb_3"],
    [2980, "us", "/led/", "lead__us_2"],
    [2981, "us", "/liːd/", "lead__us_1"],
    [3038, "uk", "/ˈlaɪbrəri/", "library__gb_1"],
    [3084, "us", "/ˈlɪtrətʃər/", "literature__us_7"],
    [3091, "uk", "/laɪv/", "live__gb_2"],
    [3092, "uk", "/laɪv/", "live__gb_2"],
    [3093, "uk", "/lɪv/", "live__gb_1"],
    [3169, "uk", "/ˈmeɪnlənd/", "mainland__gb_2"],
    [3239, "us", "/məˈtʃʊr/", "mature__us_1_rr"],
    [3240, "uk", "/məˈtʃʊə(r)/", "mature__gb_1"],
    [3248, "us", "/miː/", "me__us_3"],
    [3248, "uk", "/miː/", "me__gb_4"],
    [3333, "uk", "/maɪˈnjuːt/", "minute__gb_2"],
    [3334, "uk", "/ˈmɪnɪt/", "minute__gb_1"],
    [3343, "us", "/ˈmɪʃn/", "mission__us_2"],
    [3343, "uk", "/ˈmɪʃn/", "mission__gb_1"],
    [3426, "us", "/mʌst/", "must__us_2"],
    [3426, "uk", "/mʌst/", "must__gb_2"],
    [3478, "us", "/ˈniːðər/", "neither__us_2_rr"],
    [3479, "uk", "/ˈnaɪðə(r)/", "neither__gb_1"],
    [3565, "us", "/ˈɑːbdʒɪkt/", "object__us_2_rr"],
    [3566, "us", "/əbˈdʒekt/", "object__us_3"],
    [3592, "us", "/ʌv/", "of__us_3_rr"],
    [3592, "uk", "/ɒv/", "of__gb_2"],
    [3628, "us", "/ˈɑːntu/", "onto__us_3_rr"],
    [3628, "uk", "/ˈɒntu/", "onto__gb_2"],
    [3677, "uk", "/ɔːt/", "aught__gb_1"],
    [3678, "us", "/ˈaʊər/", "our__us_2_rr"],
    [3679, "uk", "/ˈaʊəz/", "ours__gb_2"],
    [3680, "uk", "/ˌaʊəˈselvz/", "ourselves__gb_2"],
    [3791, "uk", "/ˈpætnt/", "patent__gb_1"],
    [3819, "us", "/pɜːr/", "per__us_2"],
    [3819, "uk", "/pɜː(r)/", "per__gb_2"],
    [3830, "uk", "/pəˈhæps/", "perhaps__gb_3"],
    [3835, "uk", "/ˈpɜːmɪt/", "permit__gb_2"],
    [3836, "uk", "/pəˈmɪt/", "permit__gb_1"],
    [3909, "us", "/pliːz/", "please__us_1"],
    [3909, "uk", "/pliːz/", "please__gb_1"],
    // Oxford American lists this pair for both senses; point__us_3.ogg returns 404.
    [3929, "us", "/pɔɪnt/", "point__us_1"],
    [3930, "us", "/pɔɪnt/", "point__us_1"],
    [4023, "uk", "/ˈpreznt/", "present__gb_4"],
    [4024, "uk", "/prɪˈzent/", "present__gb_3"],
    [4090, "us", "/ˈprəʊduːs/", "produce__us_3"],
    [4091, "us", "/prəˈduːs/", "produce__us_1"],
    [4109, "uk", "/ˈprəʊɡres/", "progress__gb_4"],
    [4110, "uk", "/prəˈɡres/", "progress__gb_5"],
    [4113, "uk", "/ˈprɒdʒekt/", "project__gb_3"],
    [4114, "uk", "/prəˈdʒekt/", "project__gb_2"],
    [4144, "us", "/ˈprəʊtest/", "protest__us_1_rr"],
    [4145, "us", "/prəˈtest/", "protest__us_2_rr"],
    [4298, "us", "/ˈrekərd/", "record__us_1"],
    [4299, "us", "/rɪˈkɔːrd/", "record__us_2"],
    [4419, "us", "/rɪˈsɜːrtʃ/", "research__us_3_rr"],
    [4419, "uk", "/ˈriːsɜːtʃ/", "research__gb_4"],
    [4420, "uk", "/rɪˈsɜːtʃ/", "research__gb_6"],
    [4526, "uk", "/ruːm/", "room__gb_3"],
    [4538, "us", "/ruːt/", "route__us_1_rr"],
    [4574, "uk", "/seɪnt/", "saint__gb_1"],
    [4587, "us", "/ˈsænwɪtʃ/", "sandwich__us_1_rr"],
    [4592, "uk", "/ˈsætədeɪ/", "saturday_1_gb_1"],
    [4683, "uk", "/ˈseprət/", "separate__gb_3"],
    [4684, "uk", "/ˈsepəreɪt/", "separate__gb_2"],
    [4718, "us", "/ʃæl/", "shall__us_2_rr"],
    [4718, "uk", "/ʃæl/", "shall__gb_2"],
    [4729, "us", "/ʃiː/", "she__us_2"],
    [4729, "uk", "/ʃiː/", "she__gb_2"],
    [4763, "us", "/ʃʊd/", "should__us_3_rr"],
    [4763, "uk", "/ʃʊd/", "should__gb_3"],
    [4814, "uk", "/sɜː(r)/", "sir__gb_1"],
    [4899, "us", "/sʌm/", "some__us_1_rr"],
    [4899, "uk", "/sʌm/", "some__gb_2"],
    [4990, "uk", "/spaʊs/", "spouse__gb_3"],
    [5113, "us", "/ˈsʌbdʒɪkt/", "subject__us_4_rr"],
    [5114, "uk", "/ˈsʌbdʒɪkt/", "subject__gb_7"],
    [5149, "us", "/səˈdʒest/", "suggest__us_1_rr"],
    [5163, "us", "/ˈsʌndeɪ/", "sunday__us_1_rr"],
    [5171, "uk", "/ˈsʌplɪmənt/", "supplement__gb_1"],
    [5172, "uk", "/ˈsʌplɪment/", "supplement__gb_3"],
    [5201, "us", "/ˈsɜːrveɪ/", "survey__us_1"],
    [5202, "us", "/sərˈveɪ/", "survey__us_2_rr"],
    [5206, "uk", "/ˈsʌspekt/", "suspect__gb_3"],
    [5207, "uk", "/səˈspekt/", "suspect__gb_1"],
    [5272, "us", "/tɪr/", "tear__us_2"],
    [5273, "us", "/ter/", "tear__us_1"],
    [5285, "us", "/ˈtemprətʃər/", "temperature__us_1"],
    [5323, "us", "/ðæn/", "than__us_1_rr"],
    [5324, "uk", "/ðæn/", "than__gb_2"],
    [5330, "us", "/ðæt/", "that__us_1"],
    [5332, "uk", "/ðæt/", "that__gb_1"],
    [5333, "us", "/ðiː/", "the__us_2_rr"],
    [5333, "uk", "/ðiː/", "the__gb_5"],
    [5339, "us", "/ðem/", "them__us_2_rr"],
    [5339, "uk", "/ðem/", "them__gb_2"],
    [5345, "us", "/ˈθiːəri/", "theory__us_2_rr"],
    [5390, "uk", "/ˈθɜːzdeɪ/", "thursday_1_gb_1"],
    [5415, "us", "/tuː/", "to__us_3"],
    [5416, "uk", "/tuː/", "to__gb_9"],
    [5452, "uk", "/tʊə(r)/", "tour__gb_5"],
    [5456, "uk", "/ˈtʊənəmənt/", "tournament__gb_1"],
    [5487, "uk", "/ˈtrænsfɜː(r)/", "transfer__gb_4"],
    [5488, "uk", "/trænsˈfɜː(r)/", "transfer__gb_3"],
    [5499, "us", "/ˈtrænspɔːrt/", "transport__us_1"],
    [5500, "us", "/trænˈspɔːrt/", "transport__us_2"],
    [5504, "us", "/ˈtrɔːmə/", "trauma__us_2_rr"],
    [5547, "uk", "/ˈtjuːzdeɪ/", "tuesday__gb_1"],
    [5577, "us", "/ʌnˈkʌmftəbl/", "uncomfortable__us_4"],
    [5625, "uk", "/ˈʌpdeɪt/", "update__gb_2"],
    [5626, "uk", "/ˌʌpˈdeɪt/", "update__gb_1"],
    [5627, "us", "/ˈʌpɡreɪd/", "upgrade__us_2"],
    [5628, "us", "/ˌʌpˈɡreɪd/", "upgrade__us_1_rr"],
    [5640, "us", "/ʌs/", "us__us_1_rr"],
    [5640, "uk", "/ʌs/", "us__gb_3"],
    [5641, "uk", "/ˈjuːsɪdʒ/", "usage__gb_1"],
    [5642, "us", "/juːs/", "use__us_2"],
    [5643, "us", "/juːz/", "use__us_1"],
    [5645, "us", "/ˈjuːst tu/", "used_to__us_1"],
    [5645, "uk", "/ˈjuːst tu/", "used_to_1_gb_2"],
    [5663, "uk", "/væn/", "van__gb_10"],
    [5674, "us", "/ˈviːəkl/", "vehicle__us_5"],
    [5690, "uk", "/ˈvaɪə/", "via__gb_3"],
    [5768, "us", "/wiː/", "we__us_2"],
    [5768, "uk", "/wiː/", "we__gb_2"],
    [5781, "uk", "/ˈwenzdeɪ/", "wednesday_1_gb_1"],
    [5856, "uk", "/wɪnd/", "wind__gb_1"],
    [5857, "uk", "/waɪnd/", "wind__gb_2"],
    [5870, "us", "/wɪð/", "with__us_1_rr"],
    [5912, "us", "/wʊd/", "would__us_8_rr"],
    [5912, "uk", "/wʊd/", "would__gb_3"],
    // Both wound cards concern injury, not the past tense of wind /waɪnd/.
    [5913, "us", "/wuːnd/", "wound__us_2"],
    [5914, "uk", "/wuːnd/", "wound__gb_2"],
    [5927, "uk", "/jɪə(r)/", "year__gb_1"],
    [5938, "us", "/juː/", "you__us_2_rr"],
    [5938, "uk", "/juː/", "you__gb_2"],
    [5942, "us", "/jʊr/", "your__us_3_rr"],
    [5942, "uk", "/jɔː(r)/", "your__gb_1"],
    [5943, "us", "/jʊrz/", "yours__us_1_rr"],
    [5944, "uk", "/jɔːˈself/", "yourself__gb_1"],
  ]) {
    const word = byId.get(id);
    assert.equal(word.phonetics[accent], ipa, `${id}: ${accent}`);
    for (const format of ["mp3", "ogg"]) {
      assert.ok(word.audio[`${accent}_${format}`].endsWith(`/${recording}.${format}`), `${id}: ${recording}.${format}`);
    }
  }
});

test("each topic phrase trains one Oxford sense with both translations and a maskable headword", () => {
  const seen = new Set();
  const phrases = new Set();
  for (const [topic, rows] of Object.entries(collections)) {
    assert.ok(rows.length >= 5, `${topic} needs enough words for a short round`);
    for (const [id, en, ru, ua] of rows) {
      assert.ok(!seen.has(id), `Two phrases for Oxford ID ${id}`);
      seen.add(id);
      assert.ok(!phrases.has(en), `Repeated collocation: ${en}`);
      phrases.add(en);
      assert.ok(maskHeadword(en, senses[id][0]), `${id}: ${en}`);
      assert.match(ru, /[а-яё]/i);
      assert.match(ua, /[а-яіїєґ]/i);
      assert.doesNotMatch(ru, /[іїєґ|\uFFFD]/i, `${id}: ${ru}`);
      assert.doesNotMatch(ua, /[ыэъё|\uFFFD]/i, `${id}: ${ua}`);
      assert.equal(phraseFor(id).topic, topic);
    }
  }
  assert.equal(phraseFor(601).en, "book a flight");
  assert.notEqual(phraseFor(600)?.en, "book a flight");
});

test("advanced collections support a short round at each level and every collection has a localized name", () => {
  for (const topic of ["environment", "research", "law", "arts", "business", "relationships", "civic"]) {
    for (const level of ["B1", "B2", "C1"]) {
      const count = collections[topic].filter(([id]) => senses[id][2] === level).length;
      assert.ok(count >= 5, `${topic}: only ${count} cards at ${level}`);
    }
  }
  const previous = getLang();
  try {
    for (const lang of availableLangs()) {
      setLang(lang);
      const names = t("dictionary.topics");
      for (const topic of Object.keys(collections)) {
        assert.ok(names[topic]?.trim(), `Missing ${lang} name for ${topic}`);
      }
    }
  } finally {
    setLang(previous);
  }
});

test("ambiguous translation prompts use masked collocations without revealing the target", async () => {
  for (const [id, cue] of [[4936, "___ English"], [5252, "___ about work"]]) {
    const [word, type, level, ru, ua] = senses[id];
    for (const lang of ["ru", "ua"]) {
      const { attrs } = await quizTypeIn({ id, word, type, level, translations: { ru, ua } }, lang);
      assert.ok(attrs.prompt.includes(cue));
      assert.ok(!attrs.prompt.includes(word));
      assert.equal(attrs.target, word);
    }
  }
});

before(async () => {
  if (!db.isOpen()) await db.open();
  await db.words.clear();
  await db.progress.clear();
  await db.words.bulkPut([
    makeWord({ id: 1, word: "river", type: "noun" }),
    makeWord({ id: 2, word: "mountain", type: "noun" }),
    makeWord({ id: 3, word: "forest", type: "noun" }),
    makeWord({ id: 4, word: "ocean", type: "noun" }),
    makeWord({ id: 5, word: "valley", type: "noun" }),
    makeWord({ id: 6, word: "desert", type: "noun" }),
    makeWord({ id: 7, word: "meadow", type: "noun" }),
    makeWord({ id: 8, word: "stream", type: "noun" }),
    makeWord({ id: 9, word: "lake", type: "noun" }),
    makeWord({ id: 10, word: "creek", type: "noun" }),
    makeWord({ id: 100, word: "river2", type: "noun" }),
    makeWord({ id: 101, word: "mountain2", type: "noun" }),
    makeWord({ id: 102, word: "forest2", type: "noun" }),
    makeWord({ id: 103, word: "ocean2", type: "noun" }),
  ].map(w => ({ ...w, translations: { ru: `перевод ${w.word}` } })));
  const today = todayKey();
  await db.progress.bulkPut([
    { wordId: 2, points: 60, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 3, points: 60, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 4, points: 80, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 5, points: 60, lastTouchedDate: null, accumulatedToday: 0 },
    { wordId: 6, points: 80, lastTouchedDate: null, accumulatedToday: 0 },
    { wordId: 7, points: 80, lastTouchedDate: null, accumulatedToday: 0 },
  ]);
  invalidateDistractorCache();
});

describe("pointsForQuizType (points-based rules)", () => {
  test("easy = 5", () => {
    assert.equal(pointsForQuizType("en-to-l1"), 5);
    assert.equal(pointsForQuizType("l1-to-en"), 5);
    assert.equal(pointsForQuizType("audio-to-en"), 5);
  });
  test("medium = 10", () => {
    assert.equal(pointsForQuizType("tile-l1-en"), 10);
    assert.equal(pointsForQuizType("tile-audio-en"), 10);
  });
  test("hard = 20", () => {
    assert.equal(pointsForQuizType("type-in"), 20);
    assert.equal(pointsForQuizType("cloze"), 20);
    assert.equal(pointsForQuizType("audio-type-in"), 20);
  });
  test("cloze-choice = 5 (easy)", () => {
    assert.equal(pointsForQuizType("cloze-choice"), 5);
  });
});

describe("QUIZ_TYPES registry completeness", () => {
  test("9 types registered (preview excluded from grid)", () => {
    assert.equal(QUIZ_TYPES.length, 9);
    assert.ok(!QUIZ_TYPES.includes("preview"), "preview must not appear in the selector grid");
  });
  test("includes audio-type-in (new)", () => {
    assert.ok(QUIZ_TYPES.includes("audio-type-in"));
  });
  test("every factory is callable", () => {
    for (const t of QUIZ_TYPES) {
      assert.equal(typeof QUIZ_FACTORIES[t], "function", `Missing: ${t}`);
    }
  });
  test("preview registered in QUIZ_FACTORIES even though not in grid", () => {
    assert.equal(typeof QUIZ_FACTORIES["preview"], "function");
  });
});

describe("quiz factory specs return correct tags and attrs", () => {
  test("quizEnToL1 returns quiz-choice with 4 options", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizEnToL1(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    const options = JSON.parse(spec.attrs.options);
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes("река"));
    assert.equal(spec.attrs.prompt, "river2");
  });

  test("quizL1ToEn returns quiz-choice with translation prompt", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizL1ToEn(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    assert.equal(spec.attrs.prompt, "река");
    const options = JSON.parse(spec.attrs.options);
    assert.ok(options.includes("river2"));
  });

  test("reverse and cloze choices exclude equivalent answers even via a homonym", async () => {
    const speak = makeWord({ id: 4936, word: "speak", type: "verb", level: "A1",
      translations: { ru: "говорить", ua: "говорити" }, examples: [{ en: "They speak Spanish at home." }] });
    const peers = [
      { ...speak, id: 5252, word: "talk" },
      { ...speak, id: 5251, word: "talk", type: "noun", translations: { ru: "разговор", ua: "розмова" } },
      { ...speak, id: 1596, word: "dog", type: "noun", translations: { ru: "собака", ua: "собака" } },
    ];
    await db.words.bulkPut(peers);
    invalidateDistractorCache();
    try {
      for (const factory of [quizL1ToEn, quizClozeChoice]) {
        for (const lang of ["ru", "ua"]) {
          const { attrs } = await factory(speak, lang);
          const options = JSON.parse(attrs.options);
          assert.equal(options[attrs["correct-index"]], "speak");
          assert.deepEqual(options.sort(), ["dog", "speak"]);
        }
      }
    } finally {
      await db.words.bulkDelete(peers.map(word => word.id));
      invalidateDistractorCache();
    }
  });

  test("quizAudioToEn returns quiz-choice with audio", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizAudioToEn(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    assert.equal(spec.attrs.prompt, t("quizType.audio-to-en"));
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });

  test("audio choices exclude homophones and typing gives a meaning cue", async () => {
    const son = makeWord({ id: 501, word: "son", level: "A1", phonetics: { us: "/sʌn/" },
      audio: { us_mp3: "son.mp3" }, translations: { ru: "сын" }, examples: [{ en: "His son is five." }] });
    const sun = makeWord({ id: 502, word: "sun", level: "A1", phonetics: { us: "/sʌn/" }, audio: { us_mp3: "sun.mp3" } });
    await db.words.bulkPut([son, sun]);
    invalidateDistractorCache();
    try {
      assert.deepEqual(JSON.parse((await quizAudioToEn(son, "ru")).attrs.options), ["son"]);
      assert.match((await quizAudioTypeIn(son, "ru")).attrs.prompt, /сын · His ___ is five/);
    } finally {
      await db.words.bulkDelete([son.id, sun.id]);
      invalidateDistractorCache();
    }
  });

  test("quizTypeIn returns quiz-input with prompt + target", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTypeIn(word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.prompt, "река");
    assert.equal(spec.attrs.target, "river2");
  });

  test("quizAudioTypeIn returns quiz-input with audio-url", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizAudioTypeIn(word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.prompt, t("quizType.audio-type-in"));
    assert.equal(spec.attrs.target, "river2");
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });

  test("quizCloze masks the word in example sentence", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const spec = await quizCloze(word, "ru");
    assert.equal(spec.tag, "quiz-cloze");
    assert.ok(spec.attrs.sentence.includes("___"));
    assert.equal(spec.attrs.target, "river");
  });

  test("quizClozeChoice returns quiz-cloze with options", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const spec = await quizClozeChoice(word, "ru");
    assert.equal(spec.tag, "quiz-cloze");
    const options = JSON.parse(spec.attrs.options);
    assert.equal(options.length, 4);
    assert.ok(options.includes("river"));
  });

  test("quizTileL1En (l1 mode) returns quiz-letters", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTileL1En(word, "ru", "l1");
    assert.equal(spec.tag, "quiz-letters");
    assert.equal(spec.attrs.prompt, "река");
    assert.equal(spec.attrs.target, "river2");
  });

  test("quizTileL1En (audio mode) returns quiz-letters with audio-url", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTileL1En(word, "ru", "audio");
    assert.equal(spec.tag, "quiz-letters");
    assert.equal(spec.attrs.prompt, t("quizType.tile-audio-en"));
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });
});

describe("distractor selection — excludes today's pool", () => {
  test("rare parts of speech still get four distinct answers from the same level", async () => {
    const word = makeWord({ word: "the", type: "article" });
    const spec = await quizL1ToEn(word, "ru", ["A1", "A2"]);
    assert.equal(new Set(JSON.parse(spec.attrs.options)).size, 4);
  });
  test("does not include words touched today", async () => {
    const word = makeWord({ id: 1, word: "river" });
    for (let i = 0; i < 50; i++) {
      const spec = await quizL1ToEn(word, "ru");
      const options = JSON.parse(spec.attrs.options);
      assert.ok(!options.includes("mountain"), "mountain touched today, must be excluded");
      assert.ok(!options.includes("forest"), "forest touched today, must be excluded");
      assert.ok(!options.includes("ocean"), "ocean touched today, must be excluded");
      invalidateDistractorCache();
    }
  });

  test("prefers words at stage >= 2 (points >= 40)", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const seenPreferred = new Set();
    for (let i = 0; i < 100; i++) {
      const spec = await quizL1ToEn(word, "ru");
      const options = JSON.parse(spec.attrs.options);
      for (const o of options) {
        if (["valley", "desert", "meadow"].includes(o)) seenPreferred.add(o);
      }
      invalidateDistractorCache();
    }
    assert.ok(seenPreferred.size >= 1, "should use at least one preferred distractor across runs");
  });
});

describe("audio-type-in (new quiz)", () => {
  test("buildQuiz resolves audio-type-in", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await buildQuiz("audio-type-in", word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.target, "river2");
    assert.ok(spec.attrs["audio-url"]);
  });
});

describe("preview (study mode) quiz", () => {
  test("quizPreview returns quiz-preview tag with serialized word + lang", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizPreview(word, "ua");
    assert.equal(spec.tag, "quiz-preview");
    assert.equal(spec.attrs.lang, "ua");
    const parsed = JSON.parse(spec.attrs["word-data"]);
    assert.equal(parsed.word, "river2");
    assert.equal(parsed.translations.ua, "річка");
  });

  test("buildQuiz resolves preview", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await buildQuiz("preview", word, "ru");
    assert.equal(spec.tag, "quiz-preview");
    assert.ok(spec.attrs["word-data"]);
  });

  test("preview grants 1 SRS pt", () => {
    assert.equal(pointsForQuizType("preview"), 1);
  });

  test("xpForQuizType gives 1 for preview", () => {
    assert.equal(xpForQuizType("preview", true), 1);
    assert.equal(xpForQuizType("preview", false), 1, "wrong xp floor still 1");
  });
});
