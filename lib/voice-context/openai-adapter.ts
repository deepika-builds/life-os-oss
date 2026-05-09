import { TOOLS } from "./tool-schema";

// OpenAI Realtime API expects each tool wrapped as:
//   { type: "function", name, description, parameters }
// JSON Schema types stay lowercase (which matches our canonical schema).

export function getOpenAITools() {
  return TOOLS.map((t) => ({
    type: "function" as const,
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
}
