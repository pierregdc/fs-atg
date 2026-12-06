// © France Student — Mini rendu Markdown sûr (tout est échappé avant mise en forme).

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

export function md(src) {
  const blocks = [];
  let t = String(src ?? "").replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, _l, c) => {
    blocks.push(`<pre><code>${esc(c.replace(/\n$/, ""))}</code></pre>`);
    return `\u0000B${blocks.length - 1}\u0000`;
  });
  t = esc(t);
  const out = [];
  let list = null;
  let para = [];
  const flushP = () => {
    if (para.length) out.push(`<p>${inline(para.join("<br>"))}</p>`);
    para = [];
  };
  const flushL = () => {
    if (list) out.push(`<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.t}>`);
    list = null;
  };
  for (const ln of t.split("\n")) {
    let m;
    if ((m = ln.match(/^\u0000B(\d+)\u0000$/))) {
      flushP();
      flushL();
      out.push(`\u0000B${m[1]}\u0000`);
    } else if ((m = ln.match(/^(#{1,4})\s+(.*)$/))) {
      flushP();
      flushL();
      const n = m[1].length + 2;
      out.push(`<h${n}>${inline(m[2])}</h${n}>`);
    } else if ((m = ln.match(/^\s*[-*]\s+(.*)$/))) {
      flushP();
      if (!list || list.t !== "ul") {
        flushL();
        list = { t: "ul", items: [] };
      }
      list.items.push(m[1]);
    } else if ((m = ln.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushP();
      if (!list || list.t !== "ol") {
        flushL();
        list = { t: "ol", items: [] };
      }
      list.items.push(m[1]);
    } else if (!ln.trim()) {
      flushP();
      flushL();
    } else {
      flushL();
      para.push(ln);
    }
  }
  flushP();
  flushL();
  return out.join("").replace(/\u0000B(\d+)\u0000/g, (_m, i) => blocks[Number(i)]);
}
