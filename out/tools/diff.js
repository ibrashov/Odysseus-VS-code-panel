"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createUnifiedDiff = createUnifiedDiff;
exports.splitLines = splitLines;
exports.joinLines = joinLines;
function createUnifiedDiff(filePath, original, updated) {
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
function splitLines(text) {
    const normalized = String(text || "").replace(/\r\n/g, "\n");
    if (!normalized) {
        return [];
    }
    return normalized.endsWith("\n")
        ? normalized.slice(0, -1).split("\n")
        : normalized.split("\n");
}
function joinLines(lines, finalNewline) {
    const joined = lines.join("\n");
    return finalNewline && joined ? `${joined}\n` : joined;
}
//# sourceMappingURL=diff.js.map