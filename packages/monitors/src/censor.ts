export function censorValue(text: string): string {
  if (text.length <= 8) return "****";
  return text.slice(0, 4) + "****" + text.slice(-4);
}
