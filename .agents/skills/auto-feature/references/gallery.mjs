// Build an offline gallery from the current mockup index, without globbing old revisions.
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const [, , directory, revision = "Макеты"] = process.argv;
if (!directory) throw new Error("Укажите каталог макетов со списком index.md.");
const root = realpathSync(directory);
const images = join(root, "screenshots");
if (realpathSync(images) !== images) throw new Error("Нужен локальный каталог screenshots.");
const lines = readFileSync(join(root, "index.md"), "utf8").split(/\r?\n/);
const title = lines.find(line => line.startsWith("# "))?.slice(2).trim();
if (!title) throw new Error("В index.md нет названия функции.");
const template = readFileSync(new URL("./gallery.template.html", import.meta.url), "utf8");
const frames = [];
const used = new Set();

const loadImage = (cell, mode, width, height) => {
  const relative = cell.match(/^\[[^\]]+\]\((screenshots\/[\w.-]+\.png)\)$/)?.[1];
  if (!relative || !relative.includes("-" + mode + "-") || used.has(relative)) {
    throw new Error("Проверьте ссылку и повторное использование снимка " + cell);
  }
  const file = realpathSync(resolve(root, relative));
  if (!file.startsWith(images + sep)) throw new Error("Снимок вне каталога " + relative);
  const bytes = readFileSync(file);
  if (bytes.length < 24 || bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
      bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) {
    throw new Error("Проверьте формат и размеры снимка " + relative);
  }
  used.add(relative);
  return "data:image/png;base64," + bytes.toString("base64");
};

let group;
for (const line of lines) {
  if (line.startsWith("## ")) group = line.slice(3).trim();
  if (!line.includes("](screenshots/")) continue;
  const [start, name, desc, desktop, mobile, end, ...extra] = line.split("|").map(cell => cell.trim());
  if (!group || start !== "" || !name || !desc || end !== "" || extra.length) {
    throw new Error("Проверьте раздел и строку таблицы " + line);
  }
  frames.push({
    group, name, desc,
    desktop: loadImage(desktop, "desktop", 1440, 900),
    mobile: loadImage(mobile, "mobile", 375, 812),
  });
}
if (!frames.length) throw new Error("В index.md нет пар макетов.");
const data = JSON.stringify({ title, revision, frames }).replace(/</g, "\\u003c");
const target = join(images, "gallery.html");
const staged = target + "." + process.pid + ".tmp";
writeFileSync(staged, template.replace("__DATA__", () => data), { flag: "wx" });
renameSync(staged, target);
console.log(JSON.stringify({ target, states: frames.length, images: used.size }));
