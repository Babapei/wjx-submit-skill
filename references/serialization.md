# WJX Answer Serialization

The WJX mobile script defines:

```js
spChars = ["$", "}", "^", "|", "!", "<"]
spToChars = ["ξ", "｝", "ˆ", "¦", "！", "＜"]
```

Escape answer text by replacing each `spChars` character with the corresponding `spToChars` value before joining.

## Submit Data Shape

Join question answers with `}`:

```text
1$...}2$...}3$...
```

Each question starts with:

```text
topic$answer
```

## Type 9 Matrix Fill

Correct:

```text
1$1!202300800644^2!计合^3!男^4!21
4$1!纹理自然^2!像山水^3!层次丰富
```

Incorrect:

```text
1$1^202300800644^2^计合^3^男^4^21
```

The wrong form shifts values in WJX exports because it omits `!` between row id and value.

## Type 3 Radio With Description

For radio questions that expose a required text field through `rel="tqq..."`, use:

```text
topic$optionValue^description
```

Example:

```text
2$3^纹理让人联想到树枝、山脉或河流，但整体仍保持抽象的视觉感受
```

## Type 5 Score

Use the selected numeric value:

```text
3$6
```

## `jqsign`

`jqsign` is `dataenc(jqnonce)`. The key is `ktimes % 10`; when the modulo result is `0`, use `1`.

For `ktimes=90`, XOR each nonce character with `1`.
