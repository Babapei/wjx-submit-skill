#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SPECIAL_FROM = ["$", "}", "^", "|", "!", "<"];
const SPECIAL_TO = ["ξ", "｝", "ˆ", "¦", "！", "＜"];

function escapeAnswer(value) {
  let out = String(value ?? "");
  for (let i = 0; i < SPECIAL_FROM.length; i += 1) {
    out = out.split(SPECIAL_FROM[i]).join(SPECIAL_TO[i]);
  }
  return out.trim();
}

function matrixAnswer(values) {
  return values.map((value, index) => `${index + 1}!${escapeAnswer(value)}`).join("^");
}

function radioWithText(optionValue, text) {
  return `${optionValue}^${escapeAnswer(text)}`;
}

function dataenc(nonce, ktimes = 90) {
  let key = ktimes % 10;
  if (key === 0) key = 1;
  return [...nonce].map((char) => String.fromCharCode(char.charCodeAt(0) ^ key)).join("");
}

function pickMatch(text, regex, label) {
  const match = text.match(regex);
  if (!match) throw new Error(`Could not parse ${label}`);
  return match[1];
}

function stripTags(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseFieldBlocks(html) {
  const fields = [];
  const starts = [...html.matchAll(/<div class='field ui-field-contain' topic='(\d+)'[\s\S]*?data-role='fieldcontain' type='(\d+)'>/g)];
  for (let i = 0; i < starts.length; i += 1) {
    const match = starts[i];
    const topic = Number(match[1]);
    const type = match[2];
    const nextIndex = starts[i + 1]?.index ?? html.length;
    const block = html.slice(match.index, nextIndex);
    const titleMatch = block.match(/<div class='topichtml'>([\s\S]*?)<\/div>/);
    const title = titleMatch ? stripTags(titleMatch[1]) : "";
    const rows = [...block.matchAll(/<textarea[^>]*rowid='(\d+)'[^>]*id='q\d+_\d+'[\s\S]*?<\/textarea>/g)]
      .map((rowMatch) => Number(rowMatch[1]));
    const labels = [...block.matchAll(/<tr id='drv\d+_(\d+)t'>[\s\S]*?<span class='itemTitleSpan'>([\s\S]*?)<\/span>/g)]
      .map((rowMatch) => ({ rowid: Number(rowMatch[1]), label: stripTags(rowMatch[2]) }));
    fields.push({ topic, type, title, rows, labels });
  }
  return fields.sort((a, b) => a.topic - b.topic);
}

function parseSurvey(html, fallbackShortid) {
  const title = stripTags(pickMatch(html, /<title>([\s\S]*?)<\/title>/, "title"));
  const nonce = pickMatch(html, /var jqnonce = "([^"]+)"/, "jqnonce");
  const rnd = pickMatch(html, /var rndnum="([^"]+)"/, "rndnum");
  const starttime = html.match(/<input[^>]*id="starttime"[^>]*value="([^"]+)"/)?.[1]
    || html.match(/<input[^>]*value="([^"]+)"[^>]*id="starttime"/)?.[1];
  if (!starttime) throw new Error("Could not parse starttime");
  const shortid = html.match(/activityId\s*=\s*"([^"]+)"/)?.[1] || fallbackShortid;
  if (!shortid) throw new Error("Could not parse shortid; provide survey.shortid in config");
  const fields = parseFieldBlocks(html);
  return { title, nonce, rnd, starttime, shortid, fields };
}

function buildPersonalPart(survey, personal) {
  const field = survey.fields.find((item) => item.topic === 1 && item.type === "9");
  if (!field) throw new Error("Topic 1 personal matrix was not found");
  const values = field.labels.map(({ label }) => {
    if (!(label in personal)) throw new Error(`Missing personal value for matrix row "${label}"`);
    return personal[label];
  });
  return `1$${matrixAnswer(values)}`;
}

function imageQuestionFields(survey) {
  return survey.fields.filter((field) => field.type === "3" && /(DSC|processed_DSC)/.test(field.title));
}

function assertFollowupFields(survey, topic) {
  const score = survey.fields.find((field) => field.topic === topic + 1);
  const words = survey.fields.find((field) => field.topic === topic + 2);
  if (!score || score.type !== "5") throw new Error(`Expected score field type 5 at topic ${topic + 1}`);
  if (!words || words.type !== "9") throw new Error(`Expected words matrix field type 9 at topic ${topic + 2}`);
}

function patternFor(patterns, index) {
  if (!patterns?.length) throw new Error("Config must include at least one answer pattern");
  return patterns[index % patterns.length];
}

function buildSubmitData(survey, config) {
  const parts = [buildPersonalPart(survey, config.personal)];
  const images = imageQuestionFields(survey);
  if (!images.length) throw new Error("No image classification questions found");
  images.forEach((field, index) => {
    assertFollowupFields(survey, field.topic);
    const pattern = patternFor(config.patterns, index);
    if (!Array.isArray(pattern.words) || pattern.words.length !== 10) {
      throw new Error(`Pattern ${index % config.patterns.length} must include exactly 10 words`);
    }
    parts.push(`${field.topic}$${radioWithText(pattern.type, pattern.desc)}`);
    parts.push(`${field.topic + 1}$${pattern.score}`);
    parts.push(`${field.topic + 2}$${matrixAnswer(pattern.words)}`);
  });
  return { submitdata: parts.join("}"), imageCount: images.length, firstImage: images[0], lastImage: images.at(-1) };
}

function submitUrl(survey, ktimes = 90) {
  const params = new URLSearchParams({
    shortid: survey.shortid,
    starttime: survey.starttime,
    source: "directphone",
    submittype: "1",
    ktimes: String(ktimes),
    rn: survey.rnd,
    jqnonce: survey.nonce,
    jqsign: dataenc(survey.nonce, ktimes),
    cst: String(Date.now()),
  });
  return `https://v.wjx.cn/joinnew/processjq.ashx?${params.toString()}`;
}

async function readSurveyHtml(surveyConfig) {
  if (surveyConfig.html) return fs.readFile(surveyConfig.html, "utf8");
  if (!surveyConfig.url) throw new Error("Each survey needs html or url");
  const response = await fetch(surveyConfig.url, { redirect: "follow" });
  if (!response.ok) throw new Error(`GET ${surveyConfig.url} failed: ${response.status}`);
  return response.text();
}

async function processConfig(config, shouldSubmit) {
  const ktimes = config.ktimes ?? 90;
  const results = [];
  for (const surveyConfig of config.surveys) {
    const html = await readSurveyHtml(surveyConfig);
    const survey = parseSurvey(html, surveyConfig.shortid);
    const built = buildSubmitData(survey, config);
    const url = submitUrl(survey, ktimes);
    const result = {
      shortid: survey.shortid,
      title: survey.title,
      starttime: survey.starttime,
      imageCount: built.imageCount,
      firstTopic: built.firstImage.topic,
      lastTopic: built.lastImage.topic,
      personalPreview: buildPersonalPart(survey, config.personal),
      firstWordsPreview: built.submitdata.split("}")[3],
      bytes: Buffer.byteLength(built.submitdata),
    };
    if (shouldSubmit) {
      const body = new URLSearchParams({ submitdata: built.submitdata });
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
      });
      const text = await response.text();
      result.response = text;
      result.success = text.startsWith("10〒");
      result.joinid = text.match(/[?&]joinid=(\d+)/)?.[1] || null;
      if (!result.success) throw new Error(`Submission failed for ${survey.shortid}: ${text.slice(0, 300)}`);
    }
    results.push(result);
  }
  return results;
}

function defaultConfig() {
  return {
    personal: {
      "学号": "202300800644",
      "专业": "计合",
      "性别": "男",
      "年龄": "21",
    },
    patterns: [
      {
        type: 3,
        desc: "画面中有类似山石、水流或枝状纹理的具体联想，同时整体呈现抽象的自然意境",
        score: 6,
        words: ["纹理自然", "像山水", "层次丰富", "色彩柔和", "有流动感", "细节细腻", "画面耐看", "自然延展", "空间感强", "意境安静"],
      },
      {
        type: 2,
        desc: "画面主要由色块、晕染和纹理变化组成，具体形象不明确，更偏抽象氛围",
        score: 5,
        words: ["色彩晕染", "抽象感强", "过渡柔和", "纹理细密", "氛围明显", "层次较多", "画面平衡", "质感温润", "自然扩散", "整体安静"],
      },
    ],
    surveys: [
      { url: "https://v.wjx.cn/vm/example.aspx#", shortid: "example" },
    ],
  };
}

function selfTest() {
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  assert(matrixAnswer(["a", "b"]) === "1!a^2!b", "matrixAnswer must use row!value separated by ^");
  assert(matrixAnswer(["a!b", "c^d"]) === "1!a！b^2!cˆd", "matrixAnswer must escape special chars");
  assert(radioWithText(3, "abc") === "3^abc", "radioWithText must use option^text");
  assert(dataenc("abc", 90) === "`cb", "dataenc ktimes multiple of 10 must XOR with 1");
  const tinyHtml = `
    <html><head><title>圆盘X</title></head>
    <script>var jqnonce = "abc"; var rndnum="1.23";</script>
    <body><input type="hidden" value="2026/6/2 10:00:00" id="starttime" name="starttime" />
    <div class='field ui-field-contain' topic='1' id='div1' req='1' data-role='fieldcontain' type='9'>
      <div class='topichtml'>个人信息</div>
      <tr id='drv1_1t'><span class='itemTitleSpan'>学号</span></tr><textarea rowid='1' id='q1_0'></textarea>
      <tr id='drv1_2t'><span class='itemTitleSpan'>专业</span></tr><textarea rowid='2' id='q1_1'></textarea>
    </div>
    <div class='field ui-field-contain' topic='2' id='div2' req='1' data-role='fieldcontain' type='3'><div class='topichtml'>DSC1 选出</div></div>
    <div class='field ui-field-contain' topic='3' id='div3' req='1' data-role='fieldcontain' type='5'><div class='topichtml'>评分</div></div>
    <div class='field ui-field-contain' topic='4' id='div4' req='1' data-role='fieldcontain' type='9'><div class='topichtml'>词语</div><textarea rowid='1' id='q4_0'></textarea></div>
    </body></html>`;
  const survey = parseSurvey(tinyHtml, "tiny");
  const built = buildSubmitData(survey, {
    personal: { "学号": "202300800644", "专业": "计合" },
    patterns: [{ type: 3, desc: "描述", score: 6, words: ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"] }],
  });
  assert(built.submitdata.includes("1$1!202300800644^2!计合"), "personal matrix serialization is wrong");
  assert(built.submitdata.includes("4$1!一^2!二^3!三"), "words matrix serialization is wrong");
}

async function main() {
  const [command, configPath] = process.argv.slice(2);
  if (command === "self-test") {
    selfTest();
    console.log("self-test ok");
    return;
  }
  if (command === "init-config") {
    const output = configPath || "wjx-config.example.json";
    await fs.writeFile(output, `${JSON.stringify(defaultConfig(), null, 2)}\n`);
    console.log(`wrote ${output}`);
    return;
  }
  if (!["plan", "submit"].includes(command) || !configPath) {
    const script = path.basename(fileURLToPath(import.meta.url));
    console.error(`Usage:
  node ${script} self-test
  node ${script} init-config [output.json]
  node ${script} plan config.json
  node ${script} submit config.json`);
    process.exit(2);
  }
  const config = JSON.parse(await fs.readFile(configPath, "utf8"));
  const results = await processConfig(config, command === "submit");
  console.log(JSON.stringify(results, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
