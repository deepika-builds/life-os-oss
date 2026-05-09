import { TOOLS, type ToolSchema } from "./tool-schema";

// Gemini Live expects type names in UPPERCASE (OBJECT, STRING, NUMBER, ARRAY).
// We store the canonical lowercase JSON Schema in tool-schema.ts and convert.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function uppercaseTypes(node: any): any {
  if (Array.isArray(node)) return node.map(uppercaseTypes);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "type" && typeof v === "string") {
        out[k] = v.toUpperCase();
      } else {
        out[k] = uppercaseTypes(v);
      }
    }
    return out;
  }
  return node;
}

function toGeminiTool(tool: ToolSchema) {
  return {
    name: tool.name,
    description: tool.description,
    parameters: uppercaseTypes(tool.parameters),
  };
}

export function getGeminiTools() {
  return [{ functionDeclarations: TOOLS.map(toGeminiTool) }];
}
