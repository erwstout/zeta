/**
 * Text from outside as JSON, or undefined when it isn't JSON. No error, as
 * JSON.parse puts a piece of the text in its message, and that must not reach the log or Settings.
 */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
