// SPDX-License-Identifier: Apache-2.0

// AI agents whose names or addresses must not appear in a commit's
// attribution. To cover another agent, add a row: `pattern` is tested
// against the value of a trailer or footer line, case-insensitively.
export const AGENTS = [
  { name: "Claude / Anthropic", pattern: /\b(claude|anthropic)\b/i },
  { name: "Cursor", pattern: /\bcursor(agent)?\b/i },
  { name: "GitHub Copilot", pattern: /\bcopilot\b/i },
  { name: "Codex / OpenAI", pattern: /\b(codex|openai|chatgpt)\b/i },
  { name: "Gemini", pattern: /\bgemini\b/i },
  { name: "Aider", pattern: /\baider\b/i },
  { name: "Devin", pattern: /\bdevin\b/i },
  { name: "Windsurf / Codeium", pattern: /\b(windsurf|codeium)\b/i },
  { name: "Amp", pattern: /\bampcode\b/i },
];

// Trailers that credit someone with the commit.
export const ATTRIBUTION_TRAILERS = [
  "co-authored-by",
  "signed-off-by",
  "assisted-by",
  "generated-by",
];

export function matchAgent(text) {
  return AGENTS.find(({ pattern }) => pattern.test(text))?.name;
}
