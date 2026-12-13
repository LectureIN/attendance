// Each day is stored under its own key, for example "attendance:2026-12-13":
// { savedAt: ISO time, students: [{ roll, name, status }] }
// status is "present", "absent" or null (not marked yet).
const PREFIX = "attendance:";
const $ = (id) => document.getElementById(id);

let today;  // "YYYY-MM-DD" in the phone's own time zone
let record; // today's attendance

// ---------- Dates ----------

function dateKey(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatKey(key, options) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", options);
}

const longDate = (key) =>
  `${formatKey(key, { weekday: "long" })}, ${formatKey(key, { day: "numeric", month: "long", year: "numeric" })}`;

const savedTime = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// ---------- Storage ----------

function load(key) {
  try {
    const data = JSON.parse(localStorage.getItem(PREFIX + key));
    return data && Array.isArray(data.students) ? data : null;
  } catch {
    return null;
  }
}

function save() {
  const savedAt = new Date().toISOString();
  try {
    localStorage.setItem(PREFIX + today, JSON.stringify({ ...record, savedAt }));
    record.savedAt = savedAt;
    return true;
  } catch {
    return false;
  }
}

function savedDates() {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => k.slice(PREFIX.length))
      .filter((key) => load(key))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

// ---------- Today's list ----------

const withStatus = (rec, status) => rec.students.filter((s) => s.status === status);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function startDay() {
  today = dateKey(new Date());
  const saved = load(today);
  const marks = new Map((saved ? saved.students : []).map((s) => [s.roll, s.status]));
  record = {
    savedAt: saved ? saved.savedAt : null,
    students: [...STUDENTS]
      .sort((a, b) => a.roll - b.roll)
      .map((s) => ({ ...s, status: marks.get(s.roll) || null })),
  };
  $("day").textContent = formatKey(today, { weekday: "long" });
  $("date").textContent = formatKey(today, { day: "numeric", month: "long", year: "numeric" });
  $("students").replaceChildren(...record.students.map(studentRow));
  refresh();
}

function studentRow(student) {
  const row = el("li");
  row.append(el("span", "roll", student.roll), el("span", "name", student.name));
  for (const [status, label] of [["present", "Present"], ["absent", "Absent"]]) {
    const button = el("button", status, label);
    button.type = "button";
    button.dataset.roll = student.roll;
    button.dataset.status = status;
    button.setAttribute("aria-label", `${label}: ${student.roll} ${student.name}`);
    row.append(button);
  }
  return row;
}

function refresh(saveWorked = true) {
  const statusByRoll = new Map(record.students.map((s) => [String(s.roll), s.status]));
  for (const button of $("students").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", statusByRoll.get(button.dataset.roll) === button.dataset.status);
  }
  const present = withStatus(record, "present").length;
  const absent = withStatus(record, "absent").length;
  const unmarked = record.students.length - present - absent;
  $("counts").textContent = `${present} present, ${absent} absent` + (unmarked ? `, ${unmarked} not marked` : "");
  $("share").disabled = present + absent === 0;
  $("saved").classList.toggle("error", !saveWorked);
  $("saved").textContent = !saveWorked
    ? "Could not save on this phone. Private browsing or full storage can cause this."
    : record.savedAt ? `Saved ${savedTime(record.savedAt)}` : "Nothing marked yet. Each tap is saved automatically.";
}

// If the page was left open past midnight, move to the new day.
function dayChanged() {
  if (dateKey(new Date()) === today) return false;
  startDay();
  return true;
}

$("students").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || dayChanged()) return;
  record.students.find((s) => String(s.roll) === button.dataset.roll).status = button.dataset.status;
  refresh(save());
});

$("all-present").addEventListener("click", () => {
  if (dayChanged()) return;
  const absent = withStatus(record, "absent").length;
  if (absent && !confirm(`Mark everyone present? This clears ${absent} marked absent.`)) return;
  for (const s of record.students) s.status = "present";
  refresh(save());
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) dayChanged();
});

// ---------- Share ----------

function shareText(key, rec) {
  const section = (title, list) =>
    `${title} (${list.length}):\n${list.map((s) => `${s.roll}. ${s.name}`).join("\n") || "None"}`;
  const parts = [
    `Attendance: ${longDate(key)}`,
    section("Present", withStatus(rec, "present")),
    section("Absent", withStatus(rec, "absent")),
  ];
  const unmarked = withStatus(rec, null);
  if (unmarked.length) parts.push(section("Not marked", unmarked));
  return parts.join("\n\n");
}

$("share").addEventListener("click", () => {
  if (dayChanged()) return;
  window.open("https://wa.me/?text=" + encodeURIComponent(shareText(today, record)), "_blank", "noopener");
});

// ---------- Past days ----------

function showDates() {
  $("history-title").textContent = "Past days";
  $("history-back").hidden = true;
  const dates = savedDates().filter((key) => key !== today);
  $("history-body").replaceChildren(
    ...(dates.length ? dates.map(dateRow) : [el("p", "note", "No past days yet. Today's attendance will be listed here from tomorrow.")])
  );
}

function dateRow(key) {
  const rec = load(key);
  const button = el("button", "date-row", longDate(key));
  button.type = "button";
  button.append(el("small", "", `${withStatus(rec, "present").length} present, ${withStatus(rec, "absent").length} absent`));
  button.addEventListener("click", () => showDay(key));
  return button;
}

function showDay(key) {
  const rec = load(key);
  $("history-title").textContent = longDate(key);
  $("history-back").hidden = false;
  const nodes = [el("p", "note", `Saved ${savedTime(rec.savedAt)}`)];
  for (const [status, title] of [["absent", "Absent"], ["present", "Present"], [null, "Not marked"]]) {
    const list = withStatus(rec, status);
    if (status === null && !list.length) continue;
    nodes.push(el("h3", status || "", `${title} (${list.length})`));
    const ul = el("ul");
    for (const s of list) {
      const li = el("li");
      li.append(el("span", "roll", s.roll), el("span", "", s.name));
      ul.append(li);
    }
    nodes.push(list.length ? ul : el("p", "note", "None"));
  }
  $("history-body").replaceChildren(...nodes);
  $("history").scrollTop = 0;
}

$("open-history").addEventListener("click", () => {
  dayChanged();
  showDates();
  $("history").showModal();
});
$("history-back").addEventListener("click", showDates);
$("history-close").addEventListener("click", () => $("history").close());

startDay();
