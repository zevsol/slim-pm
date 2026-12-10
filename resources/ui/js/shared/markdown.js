import { escapeHtml } from "../base/escape.js";

function renderInlineMd(raw) {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, '<code class="mono">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return s;
}

export function renderMarkdownHtml(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let inList = false;
  let inTable = false;

  function closeBlocks() {
    if (inList) { out.push("</ul>"); inList = false; }
    if (inTable) { out.push("</tbody></table>"); inTable = false; }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      closeBlocks();
      if (!inCode) { out.push('<pre><code class="mono">'); inCode = true; }
      else { out.push("</code></pre>"); inCode = false; }
      continue;
    }
    if (inCode) { out.push(escapeHtml(line) + "\n"); continue; }
    const tr = line.trim();
    if (!tr) { closeBlocks(); continue; }
    if (/^---+$/.test(tr)) { closeBlocks(); out.push('<hr style="border:none;border-top:1px solid var(--border);margin:14px 0;"/>'); continue; }
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(tr);
    if (hMatch) {
      closeBlocks();
      const lvl = hMatch[1].length;
      out.push("<h" + lvl + ">" + renderInlineMd(hMatch[2]) + "</h" + lvl + ">");
      continue;
    }
    if (tr.startsWith("> ")) {
      closeBlocks();
      out.push("<blockquote>" + renderInlineMd(tr.slice(2)) + "</blockquote>");
      continue;
    }
    if (tr.startsWith("|") && tr.endsWith("|")) {
      if (inList) { out.push("</ul>"); inList = false; }
      const cells = tr.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (!inTable) {
        out.push("<table><thead><tr>" + cells.map((c) => "<th>" + renderInlineMd(c) + "</th>").join("") + "</tr></thead><tbody>");
        inTable = true;
      } else {
        out.push("<tr>" + cells.map((c) => "<td>" + renderInlineMd(c) + "</td>").join("") + "</tr>");
      }
      continue;
    }
    if (/^[-*]\s+/.test(tr)) {
      if (inTable) { out.push("</tbody></table>"); inTable = false; }
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push("<li>" + renderInlineMd(tr.replace(/^[-*]\s+/, "")) + "</li>");
      continue;
    }
    closeBlocks();
    out.push("<p>" + renderInlineMd(tr) + "</p>");
  }
  closeBlocks();
  if (inCode) out.push("</code></pre>");
  return out.join("\n");
}
