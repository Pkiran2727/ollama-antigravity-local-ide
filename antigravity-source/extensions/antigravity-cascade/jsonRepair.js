/**
 * General fault-tolerant JSON cleaner and parser
 */
function repairAndParseJson(rawText) {
  if (!rawText) return null;

  // 1. Strip markdown code fence if present
  let candidate = rawText.trim();
  const codeBlockMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    candidate = codeBlockMatch[1].trim();
  }

  // 2. Extract JSON envelope {...} or [...]
  const firstBrace = candidate.indexOf('{');
  const firstBracket = candidate.indexOf('[');
  let startIdx = -1;
  let isArray = false;

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIdx = firstBrace;
    const endIdx = candidate.lastIndexOf('}');
    if (endIdx > startIdx) candidate = candidate.substring(startIdx, endIdx + 1);
  } else if (firstBracket !== -1) {
    startIdx = firstBracket;
    const endIdx = candidate.lastIndexOf(']');
    if (endIdx > startIdx) candidate = candidate.substring(startIdx, endIdx + 1);
  }

  // 3. Fast direct JSON.parse attempt
  try {
    return JSON.parse(candidate);
  } catch (e) {}

  // 4. Sanitize common LLM quirks:
  let cleaned = candidate
    // Remove trailing commas before } or ]
    .replace(/,\s*([}\]])/g, '$1')
    // Fix unquoted word keys: { name: "val" } -> { "name": "val" }
    .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
    // Replace single quotes around keys/values with double quotes
    .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
    // Handle smart quotes
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");

  try {
    return JSON.parse(cleaned);
  } catch (e) {}

  // 5. Handle unescaped newlines inside strings if any
  try {
    const newlineFixed = cleaned.replace(/"([^"]*)"/g, (match, p1) => {
      return '"' + p1.replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
    });
    return JSON.parse(newlineFixed);
  } catch (e) {}

  return null;
}

/**
 * Fault-tolerant JSON parser & repair utility for local LLM tool calls
 */
function repairToolCallJson(rawText) {
  if (!rawText) return null;

  // 1. First attempt with repairAndParseJson
  const parsed = repairAndParseJson(rawText);
  if (parsed && (parsed.tool || parsed.name)) {
    return normalizeToolObj(parsed);
  }

  // 2. Regex fallback extraction for tool & arguments when JSON structure is heavily broken
  const toolMatch = rawText.match(/["']?tool["']?\s*:\s*["']([^"']+)["']/i) ||
                    rawText.match(/["']?name["']?\s*:\s*["']([^"']+)["']/i);
  if (toolMatch) {
    const toolName = toolMatch[1];
    const cmdMatch = rawText.match(/["']?command["']?\s*:\s*["']([^"']+)["']/i);
    const pathMatch = rawText.match(/["']?path["']?\s*:\s*["']([^"']+)["']/i);
    const contentMatch = rawText.match(/["']?content["']?\s*:\s*["']([\s\S]*?)["']\s*[,}]/i);
    const urlMatch = rawText.match(/["']?url["']?\s*:\s*["']([^"']+)["']/i);

    const args = {};
    if (cmdMatch) args.command = cmdMatch[1];
    if (pathMatch) args.path = pathMatch[1];
    if (contentMatch) args.content = contentMatch[1];
    if (urlMatch) args.url = urlMatch[1];

    return { tool: toolName, args: args };
  }

  return null;
}

function normalizeToolObj(obj) {
  const toolName = obj.tool || obj.name || '';
  const args = obj.args || obj.arguments || obj.parameters || {};
  return { tool: toolName, args: args, arguments: args };
}

module.exports = { repairToolCallJson, repairAndParseJson };

