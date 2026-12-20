import { expect, it } from "vite-plus/test";

import {
  formatInlineContextReference,
  splitPromptWords,
} from "@t3tools/client-runtime/composer-editor/inline-context-references";

const pdf = formatInlineContextReference({ kind: "file", contextId: "file_pdf", label: "a.pdf" });
const png = formatInlineContextReference({ kind: "image", contextId: "image_png", label: "b.png" });

it.each([
  ["plain words", "  fix the\nbuild ", "  ", "fix the\nbuild", " "],
  ["chips before the words", `${pdf} ${png} \nsum it up`, `${pdf} ${png} \n`, "sum it up", ""],
  ["chips after the words", `sum it up ${pdf}`, "", "sum it up", ` ${pdf}`],
  ["chips and no words", `${pdf} `, `${pdf} `, "", ""],
])("splits a prompt with %s", (_name, prompt, lead, words, trail) => {
  expect(splitPromptWords(prompt)).toEqual({ lead, words, trail });
});

it("refuses a prompt with a chip among its words", () => {
  expect(splitPromptWords(`compare ${pdf} with the spec`)).toBeNull();
});
