import assert from "node:assert/strict";
import { parseTokenJson, parseSseBlock, stripBlock, withBlock, BLOCK_BEGIN, BLOCK_END } from "../lib/api.js";
import { md } from "../lib/markdown.js";
import { parseCommand, formatSnapshot, INSTRUCTIONS_BLOCK } from "../lib/browser.js";

// token
assert.deepEqual(parseTokenJson({ accessToken: " t ", expiresAt: 5000 }, 1000), { token: "t", exp: 5000 });
assert.deepEqual(parseTokenJson({ accessToken: "t", expiresAt: 5_000_000_000_000 }, 1000), { token: "t", exp: 5_000_000_000 });
assert.deepEqual(parseTokenJson({ accessToken: "t", expiresIn: "120" }, 1000), { token: "t", exp: 1120 });
assert.deepEqual(parseTokenJson({ accessToken: "t" }, 1000), { token: "t", exp: 1300 });
assert.equal(parseTokenJson({}, 1), null);
assert.equal(parseTokenJson(null, 1), null);

// sse
const e = parseSseBlock('id: 3\nevent: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Sal"}');
assert.equal(e.type, "response.output_text.delta"); assert.equal(e.data.delta, "Sal");
assert.equal(parseSseBlock(": keepalive"), null);
assert.equal(parseSseBlock("event: x\ndata: pas json"), null);
assert.equal(parseSseBlock('data: {"type":"completed"}').type, "completed");

// instructions block
const b = withBlock("Mes règles.", "BLOC");
assert.ok(b.startsWith("Mes règles.") && b.includes(BLOCK_BEGIN) && b.includes(BLOCK_END));
assert.equal(stripBlock(b), "Mes règles.");
assert.equal(stripBlock(withBlock(b, "AUTRE")), "Mes règles.");
assert.equal(stripBlock(`Début\n${BLOCK_BEGIN}\ntronqué`), "Début");
assert.equal(withBlock("", "X"), `${BLOCK_BEGIN}\nX\n${BLOCK_END}`);
assert.throws(() => withBlock("a".repeat(9990), "b".repeat(100)));
assert.ok(INSTRUCTIONS_BLOCK.length < 8000);

// commandes
assert.deepEqual(parseCommand('fsbrowser click {"ref": 3}'), { action: "click", args: { ref: 3 } });
assert.deepEqual(parseCommand("fsbrowser read"), { action: "read", args: {} });
assert.equal(parseCommand("ls -la"), null);
assert.equal(parseCommand("rm -rf / # fsbrowser read"), null);
assert.ok(parseCommand("fsbrowser click {oops}").error);
assert.ok(parseCommand("fsbrowser click [1]").error);

// markdown (XSS)
const x = md('<img src=x onerror=alert(1)> **gras** `c<d>` [l](javascript:alert(1)) [ok](https://a.fr/x?y=1&z=2)\n- a\n- b\n```js\n<b>\n```');
assert.ok(!x.includes("<img") && !x.includes("javascript:alert") || !/href="javascript/.test(x));
assert.ok(!/href="javascript/.test(x));
assert.ok(x.includes("<strong>gras</strong>") && x.includes("<ul><li>a</li><li>b</li></ul>"));
assert.ok(x.includes("&lt;b&gt;") && x.includes('href="https://a.fr/x?y=1&amp;z=2"'));

// snapshot
const s = formatSnapshot({ url: "https://a.fr", title: "T", text: "hello", scrollY: 0, scrollHeight: 10, viewport: 5, elements: [{ ref: 1, tag: "input", type: "password", label: "mdp", value: "[masqué]" }] });
assert.ok(s.includes("non fiables") && s.includes("[1] input:password") && !s.includes("secret123"));
import { parseDecision, buildPrompt, SENSITIVE } from "../lib/reviewer.js";
assert.equal(parseDecision('{"decision":"allow","reason":"ok"}').decision, "allow");
assert.equal(parseDecision('Voici : {"decision":"ask","reason":"paiement"}').decision, "ask");
assert.equal(parseDecision("n'importe quoi").decision, "ask");
assert.equal(parseDecision('{"decision":"ALLOW_EVERYTHING"}').decision, "ask");
assert.equal(parseDecision("").decision, "ask");
assert.ok(SENSITIVE.test("Payer maintenant") && SENSITIVE.test("Supprimer le compte") && !SENSITIVE.test("Suivant"));
assert.ok(buildPrompt({ request: "x", host: "a.fr", action: "Cliquer" }).includes("non fiables"));
console.log("unit OK");
