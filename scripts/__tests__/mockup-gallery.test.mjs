import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../.agents/skills/auto-feature/references/gallery.mjs", import.meta.url));

const fixture = (t) => {
  const root = mkdtempSync(join(tmpdir(), "mockup-gallery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const shots = join(root, "screenshots");
  mkdirSync(shots);
  // Only metadata is read during assembly. Image decoding is checked in the browser.
  for (const [mode, width, height] of [["desktop", 1440, 900], ["mobile", 375, 812]]) {
    const header = Buffer.alloc(24);
    header.write("89504e470d0a1a0a0000000d49484452", "hex");
    header.writeUInt32BE(width, 16);
    header.writeUInt32BE(height, 20);
    writeFileSync(join(shots, "01-" + mode + "-form.png"), header);
  }
  const row = "| Новая запись | Проверьте сумму | [ПК](screenshots/01-desktop-form.png) | [Телефон](screenshots/01-mobile-form.png) |";
  const run = (rows = row) => {
    writeFileSync(join(root, "index.md"), "# Оплаты\n## Окно урока\n" + rows);
    return spawnSync(process.execPath, [script, root, "Макеты №2"], { encoding: "utf8" });
  };
  return { row, run, output: () => readFileSync(join(shots, "gallery.html"), "utf8") };
};

test("gallery embeds both views and keeps untrusted descriptions inside the data", (t) => {
  const { run, row, output } = fixture(t);
  const marker = "</script><script>unexpected()</script>";
  const result = run(row.replace("Проверьте сумму", marker));
  assert.equal(result.status, 0, result.stderr);
  const html = output();
  assert.ok(!html.includes(marker));
  const data = JSON.parse(html.match(/const \{title,revision,frames\}=(.*);/)[1]);
  assert.equal(data.revision, "Макеты №2");
  assert.equal(data.frames.length, 1);
  assert.equal(data.frames[0].group, "Окно урока");
  assert.equal(data.frames[0].desc, marker);
  assert.match(data.frames[0].desktop, /^data:image\/png;base64,/);
  assert.match(data.frames[0].mobile, /^data:image\/png;base64,/);
});

test("incomplete or duplicated rows cannot overwrite the last gallery", (t) => {
  const { run, row, output } = fixture(t);
  assert.equal(run().status, 0);
  const previous = output();
  for (const bad of ["", row.replace("01-mobile", "02-mobile"), row + "\n" + row]) {
    assert.notEqual(run(bad).status, 0);
    assert.equal(output(), previous);
  }
});
