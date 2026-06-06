export function createUnifiedDiff(filePath: string, original: string, updated: string): string {
  const originalLines = splitLines(original);
  const updatedLines = splitLines(updated);
  const oldCount = Math.max(originalLines.length, 1);
  const newCount = Math.max(updatedLines.length, 1);
  const lines = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${oldCount} +1,${newCount} @@`
  ];

  for (const line of originalLines) {
    lines.push(`-${line}`);
  }
  for (const line of updatedLines) {
    lines.push(`+${line}`);
  }
  return lines.join("\n");
}

export function splitLines(text: string): string[] {
  const normalized = String(text || "").replace(/\r\n/g, "\n");
  if (!normalized) {
    return [];
  }
  return normalized.endsWith("\n")
    ? normalized.slice(0, -1).split("\n")
    : normalized.split("\n");
}

export function joinLines(lines: string[], finalNewline: boolean): string {
  const joined = lines.join("\n");
  return finalNewline && joined ? `${joined}\n` : joined;
}

