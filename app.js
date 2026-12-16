const $ = (id) => document.getElementById(id);

let today;                      // "YYYY-MM-DD" in the phone's own time zone
let openDate;                   // the day on screen: today or a past day
let record = null;              // attendance for openDate, or null if it could not be loaded
let dirty = false;              // there are changes that are not saved yet
let saveFailed = false;
let saving = Promise.resolve(); // saves run one after another, in the order they were made

// ---------- Dates ----------

const pad = (n) => String(n).padStart(2, "0");
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function formatKey(key, options) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", options);
}

const weekday = (key) => formatKey(key, { weekday: "long" });
const dayMonthYear = (key) => formatKey(key, { day: "numeric", month: "long", year: "numeric" });
const longDate = (key) => `${weekday(key)}, ${dayMonthYear(key)}`;

function isWeekend(key) {
  const [y, m, d] = key.split("-").map(Number);
  return [0, 6].includes(new Date(y, m - 1, d).getDay()); // Sunday, Saturday
}

const savedTime = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// ---------- Opening a day ----------

// Past days keep the names they were saved with. Today follows students.js.
function buildRecord(date, saved) {
  if (saved && date !== today) return saved;
  const marks = new Map((saved ? saved.students : []).map((s) => [s.roll, s.status]));
  return {
    savedAt: saved ? saved.savedAt : null,
    students: [...STUDENTS]
      .sort((a, b) => a.roll - b.roll)
      .map((s) => ({ ...s, status: marks.get(s.roll) || null })),
  };
}

// Returns false if the teacher chose to stay and keep unsaved changes.
async function openDay(date) {
  await saving;
  if (dirty && !confirm(`Leave without saving your changes to ${longDate(openDate)}?`)) return false;
  openDate = date;
  record = null;
  dirty = saveFailed = false;
  let loaded = null;
  if (!isWeekend(date)) {
    try {
      loaded = buildRecord(date, await Store.load(date));
    } catch (error) {
      console.error(error);
    }
  }
  if (openDate !== date) return true; // another day was opened while this one loaded
  record = loaded;
  $("day").textContent = weekday(date);
  $("date").textContent = dayMonthYear(date);
  $("past-bar").hidden = date === today;
  $("students").replaceChildren(...(record ? record.students.map(studentRow) : []));
  window.scrollTo(0, 0);
  showNoClass(isWeekend(date));
  refresh();
  return true;
}

// On a weekend the calendar sits in the page, in place of the attendance list.
function showNoClass(noClass) {
  $("attendance").hidden = noClass;
  $("actions").hidden = noClass;
  $("open-calendar").hidden = noClass;
  $("no-class").hidden = !noClass;
  if (!noClass) return;
  $("calendar").close();
  $("no-class").append($("calendar-panel"));
  showMonth(openDate.slice(0, 7));
}

// If the page was left open past midnight, move on to the new day.
// A past day that is open stays open.
function dayChanged() {
  if ($("app").hidden) return false; // on the login screen
  const now = dateKey(new Date());
  if (now === today) return false;
  const wasOnToday = openDate === today;
  today = now;
  if (wasOnToday) openDay(today);
  return wasOnToday;
}

// ---------- The list ----------

const withStatus = (status) => record.students.filter((s) => s.status === status);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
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

function statusLine() {
  if (!record) return "Could not load this day's attendance. Check your internet connection, then open the day again.";
  if (saveFailed) return "Could not save. Check your internet connection, then tap Save changes.";
  if (dirty && openDate !== today) return "Changes not saved yet.";
  if (record.savedAt) return `Saved ${savedTime(record.savedAt)}`;
  return openDate === today
    ? "Nothing marked yet. Each tap is saved automatically."
    : "No attendance saved for this day. Mark it, then tap Save changes.";
}

function refresh() {
  $("saved").textContent = statusLine();
  $("saved").classList.toggle("error", !record || saveFailed);
  $("all-present").disabled = !record;

  const needsSave = dirty && (openDate !== today || saveFailed);
  $("save").hidden = !needsSave;
  $("share").hidden = needsSave;
  $("share").disabled = true;
  $("counts").textContent = "";
  if (!record) return;

  const statusByRoll = new Map(record.students.map((s) => [String(s.roll), s.status]));
  for (const button of $("students").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", statusByRoll.get(button.dataset.roll) === button.dataset.status);
  }
  const present = withStatus("present").length;
  const absent = withStatus("absent").length;
  const unmarked = record.students.length - present - absent;
  $("counts").textContent = `${present} present, ${absent} absent` + (unmarked ? `, ${unmarked} not marked` : "");
  $("share").disabled = present + absent === 0;
}

// ---------- Marking and saving ----------

// Today saves on every tap. Past days wait for "Save changes", so a stray tap can't alter them.
function changed() {
  dirty = true;
  if (openDate === today) saveOpenDay();
  refresh();
}

function saveOpenDay() {
  const date = openDate;
  const rec = record;
  const students = rec.students.map((s) => ({ ...s }));
  saving = saving.then(async () => {
    let saved = null;
    try {
      saved = await Store.save(date, students);
    } catch (error) {
      console.error(error);
    }
    if (record !== rec) return;
    saveFailed = !saved;
    if (saved) {
      rec.savedAt = saved.savedAt;
      dirty = rec.students.some((s, i) => s.status !== students[i].status); // tapped again while saving
    }
    refresh();
  });
}

$("students").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || dayChanged() || !record) return;
  const student = record.students.find((s) => String(s.roll) === button.dataset.roll);
  if (student.status === button.dataset.status) return;
  student.status = button.dataset.status;
  changed();
});

$("all-present").addEventListener("click", () => {
  if (dayChanged() || !record) return;
  const absent = withStatus("absent").length;
  if (absent && !confirm(`Mark everyone present? This clears ${absent} marked absent.`)) return;
  for (const s of record.students) s.status = "present";
  changed();
});

$("save").addEventListener("click", saveOpenDay);
$("back-to-today").addEventListener("click", () => {
  dayChanged();
  openDay(today);
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) dayChanged();
});
window.addEventListener("beforeunload", (event) => {
  if (dirty) event.preventDefault();
});

// ---------- Share ----------

function shareText() {
  const section = (title, list) =>
    `${title} (${list.length}):\n${list.map((s) => `${s.roll}. ${s.name}`).join("\n") || "None"}`;
  const parts = [
    `Attendance: ${longDate(openDate)}`,
    section("Present", withStatus("present")),
    section("Absent", withStatus("absent")),
  ];
  const unmarked = withStatus(null);
  if (unmarked.length) parts.push(section("Not marked", unmarked));
  return parts.join("\n\n");
}

$("share").addEventListener("click", () => {
  if (dayChanged() || !record) return;
  window.open("https://wa.me/?text=" + encodeURIComponent(shareText()), "_blank", "noopener");
});

// ---------- Calendar ----------

let shownMonth; // "YYYY-MM"

async function showMonth(month) {
  shownMonth = month;
  $("month").textContent = formatKey(`${month}-01`, { month: "long", year: "numeric" });
  $("next-month").disabled = month >= today.slice(0, 7);
  drawDays(month, new Set());
  let saved;
  try {
    saved = new Set(await Store.savedDates(month));
  } catch (error) {
    console.error(error);
  }
  if (shownMonth !== month) return; // an arrow was tapped while this loaded
  $("calendar-note").classList.toggle("error", !saved);
  if (!saved) {
    $("calendar-note").textContent = "Could not load which days are saved. Check your internet connection.";
    return;
  }
  $("calendar-note").replaceChildren(el("span", "dot"), "Attendance saved");
  drawDays(month, saved);
}

function drawDays(month, saved) {
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const buttons = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${month}-${pad(d)}`;
    const button = el("button", "", d);
    button.type = "button";
    button.dataset.date = key;
    button.disabled = key > today || isWeekend(key);
    button.classList.toggle("saved", saved.has(key));
    button.classList.toggle("open", key === openDate);
    if (key === today) button.setAttribute("aria-current", "date");
    button.setAttribute("aria-label", longDate(key) + (saved.has(key) ? ", attendance saved" : ""));
    buttons.push(button);
  }
  buttons[0].style.gridColumnStart = new Date(y, m - 1, 1).getDay() + 1;
  $("days").replaceChildren(...buttons);
}

function moveMonth(step) {
  const [y, m] = shownMonth.split("-").map(Number);
  showMonth(dateKey(new Date(y, m - 1 + step, 1)).slice(0, 7));
}

$("open-calendar").addEventListener("click", () => {
  dayChanged();
  if (isWeekend(openDate)) return; // the calendar is already on the page
  $("calendar").prepend($("calendar-panel"));
  showMonth(openDate.slice(0, 7));
  $("calendar").showModal();
});
$("prev-month").addEventListener("click", () => moveMonth(-1));
$("next-month").addEventListener("click", () => moveMonth(1));
$("close-calendar").addEventListener("click", () => $("calendar").close());
$("days").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (button && (await openDay(button.dataset.date))) $("calendar").close();
});

// ---------- Login and log out ----------

let recordOwner = null; // the teacher whose attendance is on screen

function showLogin(message = "") {
  $("calendar").close();
  $("app").hidden = true;
  $("opening").hidden = true;
  $("login").hidden = false;
  $("login-message").textContent = message;
}

// Clears everything on screen, so the next person on this phone sees nothing.
function clearApp() {
  openDate = shownMonth = record = recordOwner = null;
  dirty = saveFailed = false;
  for (const id of ["day", "date", "saved", "counts", "students", "month", "days"]) $(id).replaceChildren();
}

function showApp() {
  $("login").hidden = true;
  $("opening").hidden = true;
  $("app").hidden = false;
  // If the login ran out before a change was saved, the same teacher gets it back.
  if (dirty && record && recordOwner === Auth.userId()) return refresh();
  clearApp();
  recordOwner = Auth.userId();
  today = dateKey(new Date());
  openDay(today);
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("log-in").disabled = true;
  $("login-message").textContent = "";
  const problem = await Auth.logIn($("email").value.trim(), $("password").value);
  $("log-in").disabled = false;
  if (problem) {
    $("login-message").textContent = problem;
    return;
  }
  $("login-form").reset();
  showApp();
});

$("log-out").addEventListener("click", async () => {
  await saving;
  if (dirty && !confirm("Log out without saving your changes?")) return;
  await Auth.logOut();
  clearApp();
  needLogin();
});

// ---------- Demo mode ----------
// When demo-login.js has an email and password, the app signs in as that account
// by itself instead of showing the login screen. Empty them to bring the screen back.

const demoMode = Boolean(DEMO_LOGIN.email && DEMO_LOGIN.password);

async function logInAsDemo() {
  $("calendar").close();
  $("login").hidden = true;
  $("app").hidden = true;
  $("opening").hidden = false;
  const problem = await Auth.logIn(DEMO_LOGIN.email, DEMO_LOGIN.password);
  if (problem) showLogin(`Automatic login failed. ${problem}`);
  else showApp();
}

function needLogin(message) {
  if (demoMode) logInAsDemo();
  else showLogin(message);
}

Auth.whenEnded(() => needLogin("Please log in again."));

if (Auth.userId()) showApp();
else needLogin();
