/**
 * Utilities for structured JSON output and defensive JSON parsing with local LLMs (e.g. llama3.2:latest).
 */

const JSON_TYPE_LOWERCASE_KEYS = new Set(['OBJECT', 'ARRAY', 'STRING', 'INTEGER', 'NUMBER', 'BOOLEAN', 'NULL']);

/**
 * Recursively converts uppercase Gemini-style schema types (OBJECT, ARRAY, STRING, INTEGER)
 * into standard lowercase JSON Schema types required by Ollama's structured `format` parameter.
 */
export function normalizeJsonSchemaForOllama(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(normalizeJsonSchemaForOllama);
  }
  if (schema && typeof schema === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      if (key === 'type' && typeof value === 'string' && JSON_TYPE_LOWERCASE_KEYS.has(value.toUpperCase())) {
        out[key] = value.toLowerCase();
      } else {
        out[key] = normalizeJsonSchemaForOllama(value);
      }
    }
    return out;
  }
  return schema;
}

/**
 * Strips markdown code fences and repairs common minor JSON syntax issues
 * (such as trailing commas) before parsing.
 */
export function extractAndParseJson<T = Record<string, unknown>>(raw: string): T {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Cannot parse empty LLM response as JSON');
  }

  const trimmed = raw.trim();
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = (codeBlockMatch ? codeBlockMatch[1] : trimmed).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Extract outermost JSON object or array
    const objStart = candidate.indexOf('{');
    const arrStart = candidate.indexOf('[');
    let slice = candidate;

    if (arrStart !== -1 && (objStart === -1 || arrStart < objStart)) {
      const arrEnd = candidate.lastIndexOf(']');
      if (arrEnd > arrStart) {
        slice = candidate.slice(arrStart, arrEnd + 1);
      }
    } else if (objStart !== -1) {
      const objEnd = candidate.lastIndexOf('}');
      if (objEnd > objStart) {
        slice = candidate.slice(objStart, objEnd + 1);
      }
    }

    try {
      return JSON.parse(slice) as T;
    } catch {
      // Repair trailing commas before } or ] and control chars inside strings
      const repaired = slice
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
      return JSON.parse(repaired) as T;
    }
  }
}

const CLOUD_MODEL_PREFIXES = ['claude-', 'gpt-', 'gemini-', 'minimax', 'nemotron', 'glm-'];

/**
 * Resolves a requested model identifier for local Ollama execution.
 * Cloud/AgentRouter identifiers (e.g. `minimax-m3:cloud`, `claude-opus-5`) map cleanly
 * to the configured local Ollama model (`llama3.2:latest`).
 */
export function resolveOllamaModelName(requestedModel: string | undefined, defaultModel: string): string {
  const candidate = requestedModel?.trim();
  if (!candidate) return defaultModel;

  const lower = candidate.toLowerCase();
  if (lower.endsWith(':cloud') || CLOUD_MODEL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return defaultModel;
  }
  return candidate;
}
