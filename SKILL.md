---
name: wjx-submit
description: Parse, verify, and submit 问卷星/WJX surveys from saved HTML or live URLs. Use when Codex needs to automate WJX forms, generate `submitdata`, validate WJX answer serialization, submit image-evaluation questionnaires, or debug WJX matrix/radio/score payload formatting.
---

# WJX Submit

Use this skill for WJX/问卷星 survey automation where correctness of `submitdata` matters. Prefer the bundled script over hand-written payloads.

## Workflow

1. Inspect the survey HTML or URL before submitting.
2. Build a JSON config with personal fields, answer patterns, and surveys.
3. Run `node scripts/wjx-submit.mjs self-test`.
4. Run `node scripts/wjx-submit.mjs plan config.json` and inspect:
   - `personalPreview` must look like `1$1!202300800644^2!计合^3!男^4!21`.
   - `firstWordsPreview` must look like `4$1!词1^2!词2...`.
   - `imageCount`, `firstTopic`, and `lastTopic` must match the survey page.
5. Only after previews are correct, run `node scripts/wjx-submit.mjs submit config.json`.
6. Treat the submission as successful only if the response starts with `10〒` and includes a `joinid`.

## Script

Use `scripts/wjx-submit.mjs`.

Commands:

```bash
node scripts/wjx-submit.mjs self-test
node scripts/wjx-submit.mjs init-config config.json
node scripts/wjx-submit.mjs plan config.json
node scripts/wjx-submit.mjs submit config.json
```

Config shape:

```json
{
  "personal": {
    "学号": "202300800644",
    "专业": "计合",
    "性别": "男",
    "年龄": "21"
  },
  "patterns": [
    {
      "type": 3,
      "desc": "画面中有类似山石、水流或枝状纹理的具体联想，同时整体呈现抽象的自然意境",
      "score": 6,
      "words": ["纹理自然", "像山水", "层次丰富", "色彩柔和", "有流动感", "细节细腻", "画面耐看", "自然延展", "空间感强", "意境安静"]
    }
  ],
  "surveys": [
    { "url": "https://v.wjx.cn/vm/mdfEJEe.aspx#", "shortid": "mdfEJEe" }
  ]
}
```

Each pattern is reused cyclically across image questions. Every pattern must provide exactly 10 `words`.

## Serialization Rules

For exact separators, read [references/serialization.md](references/serialization.md) when editing the script or debugging a payload.

Critical rules:

- Question answers are joined with `}`.
- A topic is encoded as `topic$answer`.
- Matrix fill type `9` is encoded as `rowid!value^rowid!value`.
- Radio with a text description is encoded as `optionValue^description`.
- Score type `5` is encoded as the numeric score.
- Escape special characters in answer text before joining.

## Safety Checks

Never submit until `plan` output has been inspected. Do not parallelize browser UI writes or payload generation checks. If a WJX page changes its layout or question types, update the parser and add a self-test before submitting.
