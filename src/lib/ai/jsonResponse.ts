/**
 * Parse a model response containing one JSON object.
 *
 * NVIDIA Nemotron 3 Ultra is called without native JSON response_format.
 * The model is prompted to emit JSON, then this helper extracts the first
 * balanced object and leaves all semantic checks to the caller's schema validator.
 */
export function parseJsonObjectResponse(content: string): Record<string, unknown> {
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new SyntaxError('Model response is empty.');
  }

  const source = content.replace(/<think>[\\s\\S]*?<\\/think>/gi, '').trim();
  if (!source) throw new SyntaxError('Model response contained no final answer.');

  for (let start = 0; start < source.length; start += 1) {
    if (source[start] !== '{') continue;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < source.length; index += 1) {
      const char = source[index];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
        inString = true;
      } else if (char === '{') {
        depth += 1;
      } else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          const candidate = source.slice(start, index + 1);
          try {
            const parsed: unknown = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              return parsed as Record<string, unknown>;
            }
          } catch {
            // Continue to the next balanced object candidate.
          }
          break;
        }
      }
    }
  }

  throw new SyntaxError('Model response did not contain a valid JSON object.');
}
