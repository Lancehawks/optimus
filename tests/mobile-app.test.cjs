const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

function sourceFiles(directory) {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
  });
}

// The Android app imports a few web modules as "@shared/<file>" (see
// mobile/metro.config.js). Metro only bundles them if they, and everything
// they import, are plain relative imports inside src/lib.
test("modules the mobile app shares with the web stay self-contained", () => {
  const shared = new Set();
  for (const file of sourceFiles("mobile/src")) {
    for (const match of read(file).matchAll(/from "@shared\/([^"]+)"/g)) shared.add(match[1]);
  }
  assert.ok(shared.size > 0, "the app should share at least one module");

  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const file = `src/lib/${name}`;
    assert.ok(fs.existsSync(path.join(root, file)), `${file} should exist`);
    const source = read(file);
    for (const match of source.matchAll(/^import[^"']*["']([^"']+)["']/gm)) {
      const specifier = match[1];
      assert.match(specifier, /^\.\/[\w.-]+\.js$/, `${file} imports ${specifier}; shared modules may only import ./sibling.js`);
      visit(specifier.slice(2));
    }
    assert.doesNotMatch(source, /process\.env|require\(/, `${file} should not read the server environment`);
  };
  shared.forEach(visit);
});

test("the tasks list can return every unfinished task", () => {
  const route = read("src/app/api/tasks/route.js");
  assert.match(route, /status !== "open" && !TASK_STATUSES\.includes\(status\)/);
  assert.match(route, /if \(status === "open"\) \{\s*conditions\.push\("t\.status != 'done'"\);/);
});

// Notes keep their blocks only if the phone's editor knows every block and
// inline type the web's editor writes.
test("the phone's note editor uses the web's note schema", () => {
  const web = read("src/components/notes/editor/schema.js");
  const phone = read("mobile/src/components/notes/NoteEditor.tsx");
  const mentionSchema = /type: "mention",\s*propSchema: \{\s*kind: \{ default: "note", values: \["task", "project", "note"\] \},\s*id: \{ default: "" \},\s*label: \{ default: "" \},\s*\},\s*content: "none",/;
  for (const source of [web, phone]) {
    assert.match(source, mentionSchema);
    assert.match(source, /heading: createHeadingBlockSpec\(\{ levels: \[1, 2, 3\] \}\)/);
    assert.match(source, /codeBlock: createCodeBlockSpec\(/);
    assert.match(source, /\.\.\.defaultBlockSpecs,/);
    assert.match(source, /\.\.\.defaultInlineContentSpecs,/);
  }
  // Mentions export as the same links, so the HTML copy matches too.
  assert.match(phone, /data-mention-kind=\{kind\} data-mention-id=\{id\}/);
  assert.match(web, /data-mention-kind=\{kind\} data-mention-id=\{id\}/);
});

test("pushes open the matching phone screen with only plain IDs", () => {
  const push = read("mobile/src/push/push.ts");
  assert.match(push, /\[A-Za-z0-9-\]\+/);
  assert.match(push, /return id \? `\/task\/\$\{id\}` : "\/tasks";/);
  assert.match(push, /return id \? `\/note\/\$\{id\}` : "\/notes";/);
  assert.match(push, /project_invitation_accepted"\) return "\/notifications";/);
  assert.match(push, /data\?\.type === "daily_agenda" \|\| data\?\.type === "morning_review"\) return "\/review";/);
});

// The phone applies the day plan with the request the web's review sends.
test("the phone's morning review applies the day plan like the web", () => {
  const web = read("src/components/day-plan/DayPlanReview.js");
  const phone = read("mobile/src/app/review.tsx");
  const data = read("mobile/src/data/review.ts");
  assert.match(web, /dayPlanService\.apply\(\{\s*date: todayStr,\s*status,/);
  assert.match(data, /api<[^>]+>\("\/day-plan\/apply", \{ method: "POST", body \}\)/);
  assert.match(phone, /\{ date: today, status: kind, blocks: planned \}/);
  assert.match(phone, /start_time: wallToInstant\(today, block\.start, timeZone\)\.toISOString\(\)/);
  for (const source of [read("src/components/dashboard/MorningReviewModal.js"), data]) {
    assert.match(source, /30 minutes/);
    assert.match(source, /2 hours/);
  }
});

// BlockNote refuses code blocks in languages it wasn't given, so the phone's
// list (kept without the highlighter's grammars) must match the web's.
test("the phone's note editor accepts every code language the web does", async () => {
  const { codeBlockOptions } = await import("@blocknote/code-block");
  const phone = JSON.parse(read("mobile/src/components/notes/codeLanguages.json"));
  assert.equal(phone.defaultLanguage, codeBlockOptions.defaultLanguage);
  assert.deepEqual(
    phone.supportedLanguages,
    Object.fromEntries(Object.entries(codeBlockOptions.supportedLanguages).map(([key, value]) => [key, { name: value.name, ...(value.aliases ? { aliases: value.aliases } : {}) }]))
  );
});
