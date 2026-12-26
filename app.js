const $ = (id) => document.getElementById(id);

// The class on screen: { id, name, students, removed }, or null on the home page.
// "students" are in the class now. "removed" were taken out: they're hidden on
// every screen, but their past marks are kept and still go in the Excel file.
let openClass = null;
let today;                      // "YYYY-MM-DD" in the phone's own time zone
let openDate;                   // the day on screen: today or a past day
let record = null;              // attendance for openDate, or null if it could not be loaded
let loading = false;            // a day is being fetched: the list is empty and can't be marked
let dirty = false;              // there are taps not saved yet: still saving, or the save failed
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

// Marks are kept by the student's hidden ID. Names and roll numbers always come
// from the class's list as it is now, on past days too.
// Today lists everyone in the class. A past day lists whoever was in it that day.
// Marks of students not in the class now go in "hidden": not shown, but kept
// each time the day is saved.
function buildRecord(date, saved) {
  const dayList = saved ? saved.students : [];
  const marks = new Map(dayList.map((s) => [s.id, s.status]));
  const current = new Set(openClass.students.map((s) => s.id));
  const listed = saved && date !== today ? openClass.students.filter((s) => marks.has(s.id)) : openClass.students;
  return {
    savedAt: saved ? saved.savedAt : null,
    saved: saved ? saved.saved : false,
    hidden: dayList.filter((s) => !current.has(s.id) && s.status),
    students: listed.map((s) => ({ id: s.id, roll: s.roll, name: s.name, status: marks.get(s.id) || null })),
  };
}

// Waits for saves to finish. Returns false if the teacher chose to stay and keep unsaved changes.
async function mayLeaveDay() {
  await saving;
  if (dirty && !(await askSure(`Your changes to ${longDate(openDate)} are not saved. Leave without saving them?`, "absent"))) {
    return false;
  }
  dirty = false;
  return true;
}

// Returns false if the teacher chose to stay and keep unsaved changes.
async function openDay(date) {
  if (!(await mayLeaveDay())) return false;
  const cls = openClass;
  showLoading(date);
  let loaded = null;
  if (!isWeekend(date)) {
    try {
      loaded = buildRecord(date, await Store.load(cls.id, date));
    } catch (error) {
      console.error(error);
    }
  }
  if (openDate !== date || openClass !== cls) return true; // something else was opened while this loaded
  loading = false;
  record = loaded;
  $("students").replaceChildren(...(record ? record.students.map(studentRow) : []));
  showNoClass(isWeekend(date));
  refresh();
  return true;
}

// Straight away, before anything is fetched: the new day's heading, an empty
// list and "Loading…". So the old class's or day's names never show under the
// new heading, and nothing can be marked until the new list arrives.
function showLoading(date) {
  $("calendar").close();
  hideSaved();
  openDate = date;
  record = null;
  saveFailed = false;
  loading = !isWeekend(date);
  $("day").textContent = weekday(date);
  $("date").textContent = dayMonthYear(date);
  $("past-bar").hidden = date === today;
  $("students").replaceChildren();
  $("days").replaceChildren(); // the weekend calendar may still show the old class's dots
  $("calendar-note").replaceChildren();
  window.scrollTo(0, 0);
  refresh();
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
  if ($("app").hidden || !openClass) return false; // on the login screen or the home page
  const now = dateKey(new Date());
  if (now === today) return false;
  const wasOnToday = openDate === today;
  today = now;
  if (wasOnToday) openDay(today);
  return wasOnToday;
}

// ---------- The list ----------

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
    button.dataset.id = student.id;
    button.dataset.status = status;
    button.setAttribute("aria-label", `${label}: ${student.roll} ${student.name}`);
    row.append(button);
  }
  return row;
}

function statusLine() {
  if (loading) return "Loading attendance…";
  if (!record) return "Could not load this day's attendance. Check your internet connection, then open the day again.";
  if (!openClass.students.length) return "This class has no students. To add some, go back to Classes and tap Edit.";
  if (!record.students.length) return "None of the students in this class now were in it on this day.";
  if (saveFailed) return "Could not save. Check your internet connection, then tap Try again.";
  if (record.saved) return `Saved ${savedTime(record.savedAt)}`;
  if (record.savedAt) return `Draft kept ${savedTime(record.savedAt)}. Tap Save once everyone is marked.`;
  return "Nothing marked yet. Marks are kept as a draft until you tap Save.";
}

function refresh() {
  $("saved").textContent = statusLine();
  $("saved").classList.toggle("error", !loading && (!record || saveFailed));
  $("saved").classList.toggle("loading", loading);
  $("all-present").disabled = $("all-absent").disabled = !record || !record.students.length;

  // Only after a failed save: a button to try again, in place of Save.
  $("retry-save").hidden = !saveFailed;
  $("save-day").hidden = saveFailed;
  $("save-day").disabled = true;
  $("save-day").classList.remove("done", "waiting");
  $("save-day").textContent = "Save";
  if (!record) return;

  const statusById = new Map(record.students.map((s) => [s.id, s.status]));
  for (const button of $("students").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", statusById.get(button.dataset.id) === button.dataset.status);
  }

  // Save: until everyone is marked it is grey, and a tap only shows who was missed.
  // Once done, it says "Saved".
  const button = $("save-day");
  if (!record.students.length) return;
  if (record.students.some((s) => !s.status)) {
    button.classList.add("waiting");
    button.disabled = false;
  } else if (record.saved) {
    button.textContent = "Saved";
    button.classList.add("done");
  } else {
    button.disabled = false;
  }
}

// ---------- Marking and saving ----------

// Every tap is saved straight away, on today and on past days alike.
function changed() {
  dirty = true;
  saveOpenDay();
  refresh();
}

// A short "Saved" (or "Draft saved") message near the bottom of the screen, where
// the teacher is tapping, since the status line at the top may be scrolled out of view.
let toastTimer;
function showSaved(text) {
  const toast = $("toast");
  toast.textContent = text;
  toast.classList.add("shown");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideSaved, 1500);
}

function hideSaved() {
  clearTimeout(toastTimer);
  $("toast").classList.remove("shown");
}

// Keeps the day's marks. Once the teacher has tapped Save (rec.wantSaved), every
// save also marks the day as saved, so a failed Save is retried as a Save.
//
// Each save sends the whole list as it is when the save starts. So while one is
// being sent, at most one more needs to wait, and it carries every tap made in
// the meantime. Fast taps never pile up, even on slow internet.
function saveOpenDay() {
  const classId = openClass.id;
  const date = openDate;
  const rec = record;
  if (rec.saveWaiting) return; // it will include this tap
  rec.saveWaiting = true;
  saving = saving.then(async () => {
    rec.saveWaiting = false;
    const students = rec.students.map((s) => ({ id: s.id, status: s.status }));
    const markSaved = Boolean(rec.wantSaved);
    let saved = null;
    try {
      saved = await Store.save(classId, date, [...students, ...rec.hidden], markSaved);
    } catch (error) {
      console.error(error);
    }
    if (record !== rec) return;
    saveFailed = !saved;
    if (saved) {
      rec.savedAt = saved.savedAt;
      rec.saved = saved.saved;
      dirty = rec.saveWaiting; // tapped again while saving
      if (!dirty) showSaved(rec.saved ? "Saved" : "Draft saved");
    } else {
      hideSaved(); // never leave an earlier "Saved" showing next to a failure
    }
    refresh();
  });
}

$("students").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || dayChanged() || !record) return;
  const student = record.students.find((s) => s.id === button.dataset.id);
  if (student.status === button.dataset.status) return;
  student.status = button.dataset.status;
  changed();
});

// Marks every student the same, after asking first.
async function markAll(status) {
  if (dayChanged() || !record) return;
  const rec = record;
  const yes = await askSure(`This marks all ${rec.students.length} students ${status}.`, status);
  if (!yes || dayChanged() || record !== rec) return; // the day changed while the question was open
  for (const s of rec.students) s.status = status;
  changed();
}

// Shows the app's own "Are you sure?" pop-up. Resolves true for Yes; false for
// Cancel, the Escape key or the phone's back gesture. yesStyle colours the Yes
// button: "present" (green), "absent" (red) or "" (the colour of the bars).
function askSure(text, yesStyle = "", title = "Are you sure?") {
  const dialog = $("sure");
  // Only one question at a time: if one is already open, it counts as Cancel.
  const previous = sureAnswer;
  sureAnswer = null;
  if (previous) previous(false);
  $("sure-title").textContent = title;
  $("sure-text").textContent = text;
  $("sure-yes").className = yesStyle;
  dialog.showModal();
  return new Promise((resolve) => {
    sureAnswer = resolve;
  });
}

let sureAnswer = null; // the open question's resolve function

function answerSure(yes) {
  const resolve = sureAnswer;
  sureAnswer = null;
  $("sure").close();
  if (resolve) resolve(yes);
}

$("sure-yes").addEventListener("click", () => answerSure(true));
$("sure-cancel").addEventListener("click", () => answerSure(false));
// Escape, the back gesture, or closed by the app. The browser sends "close" a
// moment later, so ignore it if a new question has opened since.
$("sure").addEventListener("close", () => {
  if (!$("sure").open) answerSure(false);
});

$("all-present").addEventListener("click", () => markAll("present"));
$("all-absent").addEventListener("click", () => markAll("absent"));

$("retry-save").addEventListener("click", saveOpenDay);

// Scrolls to the first student with no mark, in the middle of the space between the
// top and bottom bars, and highlights the row for 2 seconds.
let missedTimer;
function showMissed() {
  const row = $("students").children[record.students.findIndex((s) => !s.status)];
  const middle = (box) => (box.top + box.bottom) / 2;
  const space = {
    top: $("class-page").querySelector("header").getBoundingClientRect().bottom,
    bottom: $("actions").getBoundingClientRect().top,
  };
  window.scrollBy(0, middle(row.getBoundingClientRect()) - middle(space));
  clearTimeout(missedTimer);
  for (const other of $("students").querySelectorAll(".missed")) other.classList.remove("missed");
  row.classList.add("missed");
  missedTimer = setTimeout(() => row.classList.remove("missed"), 2000);
}

// Save: turns the day from a draft into a saved day. Only possible once everyone is marked.
$("save-day").addEventListener("click", () => {
  if (dayChanged() || !record) return;
  if (record.students.some((s) => !s.status)) return showMissed();
  record.wantSaved = true;
  dirty = true;
  saveOpenDay();
  refresh();
});
// Try again by itself when the phone gets its internet connection back.
window.addEventListener("online", () => {
  if (saveFailed && record) saveOpenDay();
});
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

// ---------- Calendar ----------

let shownMonth; // "YYYY-MM"

async function showMonth(month) {
  const cls = openClass;
  shownMonth = month;
  $("month").textContent = formatKey(`${month}-01`, { month: "long", year: "numeric" });
  $("next-month").disabled = month >= today.slice(0, 7);
  drawDays(month, new Set());
  let saved;
  try {
    saved = new Set(await Store.savedDates(cls.id, month));
  } catch (error) {
    console.error(error);
  }
  if (shownMonth !== month || openClass !== cls) return; // something else was opened while this loaded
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

// ---------- Home page and classes ----------
// Which page shows comes from the address: "#class=<id>" is a class, no "#" is the
// home page. So the phone's back button and reloading the page both work.

let classList = null; // the teacher's classes, once loaded: [{ id, name }]
let pageChange = 0;   // counts page changes, so a slow load can't show an old page

// "#class=<id>&summary" is that class's summary page.
const classFromUrl = () => new URLSearchParams(location.hash.slice(1)).get("class");
const summaryInUrl = () => new URLSearchParams(location.hash.slice(1)).has("summary");
// "#edit" is the home page asking which class to edit; "#class=<id>&edit" is that class's edit page.
const editInUrl = () => new URLSearchParams(location.hash.slice(1)).has("edit");
const homeUrl = () => location.pathname + location.search;

function showPage(page) {
  $("calendar").close();
  $("change-student").close();
  $("home").hidden = page !== "home";
  $("class-page").hidden = page !== "class";
  $("summary-page").hidden = page !== "summary";
  $("edit-page").hidden = page !== "edit";
  window.scrollTo(0, 0);
}

function classesMessage(text, isError = false) {
  $("classes-message").textContent = text;
  $("classes-message").classList.toggle("error", isError);
}

function classRow(cls, index) {
  const button = el("button");
  button.type = "button";
  button.dataset.id = cls.id;
  button.append(el("span", "number", `${index + 1}.`), el("span", "", cls.name));
  const row = el("li");
  row.append(button);
  return row;
}

function drawClasses(message, isError) {
  const picking = editInUrl() && !classFromUrl(); // the Edit screen: her name, and which class to edit
  $("classes").replaceChildren(...(classList || []).map(classRow));
  classesMessage(message || (classList && !classList.length ? `No classes yet.${picking ? "" : " Tap Add class to make one."}` : ""), isError);
  $("classes-title").textContent = picking ? "Pick a class to edit" : "Your classes";
  $("teacher-form").hidden = !picking;
  $("add-class").hidden = $("edit-classes").hidden = picking;
  $("done-editing").hidden = !picking;
  $("add-class").disabled = !classList;
}

async function showHome(message = "") {
  const change = ++pageChange;
  openClass = openDate = record = shownMonth = editing = null;
  $("hello").textContent = `Hello, ${Auth.teacherName()}`;
  $("teacher-name").value = Auth.teacherName();
  formMessage("teacher-message", "");
  $("retry-classes").hidden = true;
  drawClasses(message || (classList ? "" : "Loading your classes…"), Boolean(message));
  showPage("home");
  let list = null;
  try {
    list = await Store.classes();
  } catch (error) {
    console.error(error);
  }
  if (change !== pageChange) return;
  if (!list) {
    $("retry-classes").hidden = false;
    return drawClasses(message || "Could not load your classes. Check your internet connection.", true);
  }
  classList = list;
  drawClasses(message, Boolean(message));
}

// Students by roll number, removed ones by name.
const splitStudents = (students) => ({
  students: students.filter((s) => !s.removed).sort((a, b) => a.roll - b.roll),
  removed: students.filter((s) => s.removed).sort((a, b) => a.name.localeCompare(b.name)),
});

async function showClass(id) {
  const change = ++pageChange;
  if ($("home").hidden) showPage("home"); // opened from a link: show something while it loads
  classesMessage("Opening class…");
  let cls = null;
  let students = null;
  try {
    if (!classList) classList = await Store.classes();
    cls = classList.find((c) => c.id === id);
    if (cls) students = await Store.students(id);
  } catch (error) {
    console.error(error);
  }
  if (change !== pageChange) return;
  if (!students) {
    // Not one of this teacher's classes, or the internet is down: go home instead.
    history.replaceState(null, "", homeUrl());
    return showHome(cls || !classList ? `Could not open ${cls ? cls.name : "the class"}. Check your internet connection, then try again.` : "");
  }
  openClass = { ...cls, ...splitStudents(students) };
  editing = null;
  $("class-name").textContent = cls.name;
  today = dateKey(new Date());
  showLoading(today); // clear the last class's list before the page appears
  showPage("class");
  openDay(today);
  if (summaryInUrl()) showSummary();
}

async function showRoute() {
  const id = classFromUrl();
  if (openClass && id === openClass.id && !editInUrl()) {
    // Between a class and its summary. The class page keeps its state, so
    // there's nothing to lose and no need to ask.
    if (summaryInUrl()) showSummary();
    else showPage("class");
    return;
  }
  if (openClass && !(await mayLeaveDay())) {
    // The phone's back button already changed the address: put it back.
    history.pushState({ fromHome: true }, "", `#class=${openClass.id}`);
    return;
  }
  if (id && editInUrl()) showEdit(id);
  else if (id) showClass(id);
  else showHome();
}

window.addEventListener("popstate", () => {
  if (!$("app").hidden) showRoute();
});

$("classes").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  // While picking, the edit page takes the place of "#edit", so Back goes straight home.
  if (editInUrl()) history.replaceState(history.state, "", `#class=${button.dataset.id}&edit`);
  else history.pushState({ fromHome: true }, "", `#class=${button.dataset.id}`);
  showRoute();
});

// Extra spaces are taken out, so "Eco  3" and "Eco 3" can't both exist.
const tidy = (text) => text.trim().replace(/\s+/g, " ");
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

function formMessage(id, text, isError = false) {
  $(id).textContent = text;
  $(id).classList.toggle("error", isError);
}

$("add-class").addEventListener("click", () => {
  $("new-class-form").reset();
  formMessage("new-class-message", "");
  $("new-class").showModal();
  $("new-class-name").focus();
});

$("new-class-cancel").addEventListener("click", () => $("new-class").close());

$("new-class-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = tidy($("new-class-name").value);
  const problem = (text) => formMessage("new-class-message", text, true);
  if (!name) return problem("Type a name for the class.");
  if (classList.some((c) => sameName(c.name, name))) return problem("You already have a class with this name.");
  $("new-class-add").disabled = $("new-class-cancel").disabled = true;
  formMessage("new-class-message", "Adding…");
  const change = pageChange;
  try {
    const cls = await Store.addClass(name);
    if (change !== pageChange) return; // logged out meanwhile
    classList = [...classList, cls];
    $("new-class").close();
    // Straight to its edit page, to add the students.
    history.pushState({ fromHome: true }, "", `#class=${cls.id}&edit`);
    showRoute();
  } catch (error) {
    console.error(error);
    problem(Store.isTaken(error) ? "You already have a class with this name." : "Could not add the class. Check your internet connection, then try again.");
  } finally {
    $("new-class-add").disabled = $("new-class-cancel").disabled = false;
  }
});

function backToHome() {
  if (history.state && history.state.fromHome) {
    history.back(); // the same as the phone's back button
  } else {
    history.replaceState(null, "", homeUrl());
    showRoute();
  }
}

$("to-classes").addEventListener("click", async () => {
  if (await mayLeaveDay()) backToHome();
});

$("edit-classes").addEventListener("click", () => {
  history.pushState({ fromHome: true }, "", "#edit");
  showRoute();
});
$("done-editing").addEventListener("click", backToHome);

$("retry-classes").addEventListener("click", () => showHome());

// ---------- Edit class ----------

let editing = null; // the class on the edit page: { id, name, students, removed }

async function showEdit(id) {
  const change = ++pageChange;
  openClass = openDate = record = shownMonth = editing = null;
  $("edit-body").hidden = true;
  $("edit-status").textContent = "Opening class…";
  $("edit-status").classList.remove("error");
  showPage("edit");
  let cls = null;
  let students = null;
  try {
    if (!classList) classList = await Store.classes();
    cls = classList.find((c) => c.id === id);
    if (cls) students = await Store.students(id);
  } catch (error) {
    console.error(error);
  }
  if (change !== pageChange) return;
  if (!students) {
    if (classList && !cls) {
      // Not one of this teacher's classes: go home instead.
      history.replaceState(null, "", homeUrl());
      return showHome();
    }
    $("edit-status").textContent = "Could not open the class. Check your internet connection, then go back and try again.";
    $("edit-status").classList.add("error");
    return;
  }
  editing = { ...cls, ...splitStudents(students) };
  $("edit-status").textContent = "";
  $("edit-name").value = cls.name;
  formMessage("rename-message", "");
  $("student-form").reset();
  formMessage("student-message", "");
  formMessage("list-message", "");
  formMessage("delete-message", "");
  drawEditStudents();
  $("edit-body").hidden = false;
}

// A row on the edit page. Each button is [action, label].
function editRow(student, buttons) {
  const row = el("li");
  if (!student.removed) row.append(el("span", "roll", student.roll));
  row.append(el("span", "name", student.name));
  for (const [action, label] of buttons) {
    const button = el("button", action, label);
    button.type = "button";
    button.dataset.id = student.id;
    button.dataset.action = action;
    button.setAttribute("aria-label", `${label}: ${student.name}`);
    row.append(button);
  }
  return row;
}

function drawEditStudents() {
  $("edit-count").textContent = `Students (${editing.students.length})`;
  $("edit-students").replaceChildren(...editing.students.map((s) => editRow(s, [["edit", "Edit"], ["remove", "Remove"]])));
  $("removed-section").hidden = !editing.removed.length;
  $("removed-students").replaceChildren(...editing.removed.map((s) => editRow(s, [["restore", "Bring back"]])));
}

// Every change to the student list goes through here. "change" asks the database,
// which renumbers everyone and sends back the whole new list.
// One at a time, so the list on screen is always the newest one.
let listChange = Promise.resolve();
async function changeStudentList(cls, change) {
  listChange = listChange.catch(() => {}).then(change);
  Object.assign(cls, splitStudents(await listChange));
  if (editing !== cls) return;
  drawEditStudents();
  formMessage("student-message", "");
  formMessage("list-message", "");
}

const OFFLINE = "Check your internet connection, then try again.";

$("edit-back").addEventListener("click", backToHome);

$("rename-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const cls = editing;
  const name = tidy($("edit-name").value);
  const problem = (text) => formMessage("rename-message", text, true);
  if (!name) return problem("Type a name for the class.");
  if (classList.some((c) => c.id !== cls.id && sameName(c.name, name))) return problem("You already have a class with this name.");
  $("rename").disabled = true;
  formMessage("rename-message", "Saving…");
  try {
    await Store.renameClass(cls.id, name);
    if (classList) classList = classList.map((c) => (c.id === cls.id ? { ...c, name } : c));
    cls.name = name;
    if (editing === cls) formMessage("rename-message", "Name saved.");
  } catch (error) {
    console.error(error);
    if (editing === cls) problem(Store.isTaken(error) ? "You already have a class with this name." : `Could not save the name. ${OFFLINE}`);
  } finally {
    $("rename").disabled = false;
  }
});

$("student-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const cls = editing;
  const name = tidy($("new-student").value);
  if (!name) return formMessage("student-message", "Type the student's name.", true);
  const known = new Set([...cls.students, ...cls.removed].map((s) => s.id));
  $("add-student").disabled = true;
  formMessage("student-message", "Adding…");
  try {
    await changeStudentList(cls, () => Store.addStudent(cls.id, name));
    if (editing !== cls) return;
    const added = cls.students.find((s) => !known.has(s.id));
    $("new-student").value = "";
    $("new-student").focus(); // ready for the next one
    formMessage("student-message", `Added ${added.roll}. ${added.name}.`);
  } catch (error) {
    console.error(error);
    if (editing === cls) formMessage("student-message", `Could not add the student. ${OFFLINE}`, true);
  } finally {
    $("add-student").disabled = false;
  }
});

$("edit-students").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const student = editing.students.find((s) => s.id === button.dataset.id);
  if (button.dataset.action === "edit") openStudent(student);
  else removeStudent(student, button);
});

async function removeStudent(student, button) {
  const cls = editing;
  const yes = await askSure(`Remove ${student.name} from ${cls.name}? Everyone below moves up one number. The past marks are kept, and you can bring ${student.name} back later.`, "absent");
  if (!yes || editing !== cls || !cls.students.includes(student)) return;
  button.disabled = true;
  try {
    await changeStudentList(cls, () => Store.removeStudent(student.id));
    if (editing === cls) formMessage("list-message", `${student.name} was removed.`);
  } catch (error) {
    console.error(error);
    button.disabled = false;
    if (editing === cls) formMessage("list-message", `Could not remove ${student.name}. ${OFFLINE}`, true);
  }
}

$("removed-students").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const cls = editing;
  const student = cls.removed.find((s) => s.id === button.dataset.id);
  button.disabled = true;
  try {
    await changeStudentList(cls, () => Store.restoreStudent(student.id));
    if (editing !== cls) return;
    const back = cls.students.find((s) => s.id === student.id);
    formMessage("list-message", `${back.name} is back, as number ${back.roll}.`);
  } catch (error) {
    console.error(error);
    button.disabled = false;
    if (editing === cls) formMessage("list-message", `Could not bring ${student.name} back. ${OFFLINE}`, true);
  }
  $("edit-count").scrollIntoView({ block: "center" }); // where the message shows
});

// The pop-up for changing one student's name or roll number.
let changing = null; // the student in the pop-up

function openStudent(student) {
  changing = student;
  $("student-name").value = student.name;
  $("student-roll").value = student.roll;
  $("student-roll-label").textContent = `Roll number (1 to ${editing.students.length})`;
  formMessage("change-message", "");
  $("change-student").showModal();
}

$("change-cancel").addEventListener("click", () => $("change-student").close());

$("change-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const cls = editing;
  const student = changing;
  const name = tidy($("student-name").value);
  const rollText = $("student-roll").value.trim();
  const roll = Number(rollText);
  const problem = (text) => formMessage("change-message", text, true);
  if (!name) return problem("Type the student's name.");
  if (!/^\d+$/.test(rollText) || roll < 1 || roll > cls.students.length) {
    return problem(`The roll number must be from 1 to ${cls.students.length}.`);
  }
  $("change-save").disabled = $("change-cancel").disabled = true;
  formMessage("change-message", "Saving…");
  try {
    await changeStudentList(cls, () => Store.editStudent(student.id, name, roll));
    if (editing !== cls || changing !== student) return;
    $("change-student").close();
    formMessage("list-message", `Saved ${roll}. ${name}.`);
  } catch (error) {
    console.error(error);
    problem(`Could not save the changes. ${OFFLINE}`);
  } finally {
    $("change-save").disabled = $("change-cancel").disabled = false;
  }
});

$("delete-class").addEventListener("click", async () => {
  const cls = editing;
  const yes = await askSure(`This deletes ${cls.name}. The class, its students and its attendance will no longer show in the app.`, "absent");
  if (!yes || editing !== cls) return;
  $("delete-class").disabled = true;
  formMessage("delete-message", "Deleting…");
  try {
    await Store.removeClass(cls.id, cls.name);
    if (classList) classList = classList.filter((c) => c.id !== cls.id);
    if (editing === cls) backToHome();
  } catch (error) {
    console.error(error);
    if (editing === cls) formMessage("delete-message", `Could not delete the class. ${OFFLINE}`, true);
  } finally {
    $("delete-class").disabled = false;
  }
});

// ---------- Summary ----------

let summaryLoad = 0; // counts summary loads, so a slow one can't overwrite a newer one

// Rounded to two decimals, always shown with two: 1 of 3 is "33.33%", 2 of 3 is
// "66.67%", 3 of 4 is "75.00%". (Rounding can't make a red figure read 75.00%:
// that would need over 5,000 classes.)
const percentText = (numerator, denominator) => `${(Math.round((numerator * 10000) / denominator) / 100).toFixed(2)}%`;

// For each student in the class now: days present ÷ days counted × 100.
// A saved day counts for a student if she was in the class list that day, so
// someone who joins later isn't marked down for the days before. In the list
// but not marked counts as absent.
function attendanceSummary(students, days) {
  return students.map((student) => {
    const entries = days.map((d) => d.students.find((s) => s.id === student.id)).filter(Boolean);
    return { ...student, counted: entries.length, present: entries.filter((s) => s.status === "present").length };
  });
}

// Compared in whole numbers, so rounding can't move anyone across the 75% line.
const isLow = (row) => row.present * 100 < 75 * row.counted;

function summaryRow(row) {
  const li = el("li");
  if (!row.counted) {
    li.append(el("span", "roll", row.roll), el("span", "name", row.name));
    return li;
  }
  li.append(
    el("span", "roll", row.roll),
    el("span", "name", row.name),
    el("span", "days", `${row.present}/${row.counted}`),
    el("span", `percent ${isLow(row) ? "low" : "ok"}`, percentText(row.present, row.counted)),
  );
  li.querySelector(".days").setAttribute("aria-label", `present ${row.present} of ${row.counted} days`);
  return li;
}

function summaryList(id, rows) {
  $(id).replaceChildren(...(rows.length ? rows.map(summaryRow) : [el("li", "nobody", "Nobody")]));
}

function summaryStatus(text, kind = "") {
  $("summary-status").textContent = text;
  $("summary-status").className = kind;
}

async function showSummary() {
  const load = ++summaryLoad;
  const cls = openClass;
  $("summary-class").textContent = cls.name;
  $("summary-body").hidden = true;
  downloadMessage("");
  summaryStatus("Loading summary…", "loading");
  showPage("summary");
  await saving; // include the latest taps on today
  let days = null;
  try {
    days = await Store.allDays(cls.id);
  } catch (error) {
    console.error(error);
  }
  if (load !== summaryLoad || openClass !== cls || $("summary-page").hidden) return;
  if (!days) return summaryStatus("Could not load the summary. Check your internet connection, then try again.", "error");
  if (!days.length) return summaryStatus("No saved days for this class yet. Drafts aren't counted until you tap Save.");
  if (!cls.students.length) return summaryStatus("This class has no students.");

  const rows = attendanceSummary(cls.students, days);
  const counted = rows.filter((r) => r.counted);
  const total = (key) => counted.reduce((sum, r) => sum + r[key], 0);
  summaryStatus("");
  // All the presents ÷ all the days counted, so a student who joined yesterday
  // doesn't pull the average as much as one who has been there all semester.
  $("class-average").textContent = counted.length ? percentText(total("present"), total("counted")) : "–";
  $("classes-taken").textContent = days.length;
  $("summary-note").textContent =
    `Counts every saved day for this class, ${dayMonthYear(days[0].day)} to ${dayMonthYear(days[days.length - 1].day)}. Drafts aren't counted.` +
    (dirty ? ` Your unsaved changes to ${longDate(openDate)} aren't counted.` : "");
  // Lowest percentage first, so the students in most trouble are at the top.
  // Equal percentages stay in roll-number order.
  const sorted = counted.sort((a, b) => a.present * b.counted - b.present * a.counted || a.roll - b.roll);
  summaryList("below-75", sorted.filter(isLow));
  summaryList("above-75", sorted.filter((r) => !isLow(r)));
  // Students added since the last saved day have no percentage yet.
  const newcomers = rows.filter((r) => !r.counted);
  summaryList("no-days", newcomers);
  $("no-days-section").hidden = !newcomers.length;
  $("summary-body").hidden = false;
}

$("open-summary").addEventListener("click", () => {
  history.pushState({ ...history.state, fromClass: true }, "", `#class=${openClass.id}&summary`);
  showRoute();
});

// ---------- Download (Excel) ----------

const ddmmyyyy = (key) => key.split("-").reverse().join("-"); // "2026-12-18" -> "18-12-2026"

function downloadMessage(text, isError = false) {
  $("download-message").textContent = text;
  $("download-message").classList.toggle("error", isError);
}

// Plain data only: no colours, bold or totals.
// Rows 1–3 say which class and dates, row 4 is blank, row 5 is the header,
// then one row per student: "P" for present, "A" for absent or not marked, and
// blank for days she wasn't in the class list (before joining or after leaving).
// Removed students with any marks are at the bottom, with "(Removed)" after the
// name and no roll number.
function buildWorkbook(cls, days, todayKey) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Attendance");
  sheet.addRow([cls.name]);
  sheet.addRow([`From ${ddmmyyyy(days[0].day)} to ${ddmmyyyy(days[days.length - 1].day)}`]);
  sheet.addRow([`Downloaded on ${ddmmyyyy(todayKey)}`]);
  sheet.addRow([]);
  sheet.addRow(["Roll No", "Name", ...days.map((d) => ddmmyyyy(d.day))]);
  const entry = (day, student) => day.students.find((s) => s.id === student.id);
  const removed = cls.removed.filter((student) => days.some((d) => entry(d, student)));
  for (const student of [...cls.students, ...removed]) {
    const marks = days.map((d) => {
      const saved = entry(d, student);
      if (!saved) return null;
      return saved.status === "present" ? "P" : "A";
    });
    sheet.addRow(student.removed ? [null, `${student.name} (Removed)`, ...marks] : [student.roll, student.name, ...marks]);
  }
  sheet.getColumn(1).width = 9;
  sheet.getColumn(2).width = 24;
  for (let i = 0; i < days.length; i++) sheet.getColumn(i + 3).width = 12;
  return workbook;
}

// File names can't contain some characters on Windows, Mac or phones.
const safeFileName = (name) => name.replace(/[\\/:*?"<>|]+/g, "-").trim();

function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

$("download").addEventListener("click", async () => {
  const cls = openClass;
  downloadMessage("");
  if (typeof ExcelJS === "undefined") {
    return downloadMessage("Could not load the Excel tool. Check your internet connection, then reload the page and try again.", true);
  }
  $("download").disabled = true;
  downloadMessage("Preparing the file…");
  try {
    await saving; // include the latest taps
    const days = (await Store.allDays(cls.id)).filter((d) => !isWeekend(d.day));
    if (openClass !== cls) return downloadMessage("");
    if (!days.length) return downloadMessage("No saved days for this class yet, so there's nothing to download. Drafts aren't included.", true);
    const todayKey = dateKey(new Date());
    const buffer = await buildWorkbook(cls, days, todayKey).xlsx.writeBuffer();
    const type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const fileName = `${safeFileName(cls.name)} ${ddmmyyyy(todayKey)}.xlsx`;
    saveFile(new Blob([buffer], { type }), fileName);
    downloadMessage(`Downloaded "${fileName}".`);
  } catch (error) {
    console.error(error);
    downloadMessage("Could not make the file. Check your internet connection, then try again.", true);
  } finally {
    $("download").disabled = false;
  }
});

$("summary-back").addEventListener("click", () => {
  if (history.state && history.state.fromClass) {
    history.back(); // the same as the phone's back button
  } else {
    history.replaceState(null, "", `#class=${openClass.id}`);
    showRoute();
  }
});

// ---------- Login and log out ----------

function showLogin(message = "") {
  $("calendar").close();
  $("sure").close();
  $("new-class").close();
  $("change-student").close();
  $("app").hidden = true;
  $("opening").hidden = true;
  $("name-page").hidden = true;
  $("login").hidden = false;
  $("login-message").textContent = message;
  showGoogleButton();
}

// Google's own button, or ours if Google's can't load.
async function showGoogleButton() {
  $("google-box").hidden = false;
  $("google").hidden = true;
  try {
    await Auth.googleButton($("google-box"), () => {
      $("login-message").textContent = "";
      $("login").hidden = true;
      $("opening").hidden = false;
    }, (problem) => {
      if (problem) showLogin(problem);
      else openApp();
    });
  } catch (error) {
    console.error(error);
    $("google-box").hidden = true;
    $("google").hidden = false;
  }
}

// Clears everything on screen, so the next person on this phone sees nothing.
function clearApp() {
  pageChange++;
  openClass = editing = classList = openDate = shownMonth = record = null;
  dirty = saveFailed = loading = false;
  for (const id of ["hello", "classes", "classes-message", "class-name", "day", "date", "saved", "students", "month", "days",
                    "summary-class", "summary-status", "class-average", "classes-taken", "summary-note", "below-75", "above-75", "no-days", "edit-status", "edit-count", "edit-students", "rename-message", "student-message", "list-message", "removed-students", "delete-message", "first-name-message", "teacher-message"]) {
    $(id).replaceChildren();
  }
  $("edit-name").value = $("new-student").value = $("student-name").value = $("student-roll").value = $("first-name").value = $("teacher-name").value = "";
  $("edit-body").hidden = true;
}

// The first time she signs in, ask for her name before showing the app.
async function openApp() {
  if (!Auth.teacherName()) {
    $("login").hidden = true;
    $("opening").hidden = false;
    try {
      await Auth.fetchNames();
    } catch (error) {
      console.error(error);
    }
    if (!Auth.userId()) return; // the login has ended, and the sign-in screen is showing
    if (!Auth.teacherName()) return showNamePage();
  }
  showApp();
}

function showNamePage() {
  clearApp();
  $("opening").hidden = true;
  $("first-name").value = Auth.googleName();
  $("name-page").hidden = false;
}

// Used by both places a name can be typed. Returns true if it was saved.
async function saveTeacherName(inputId, buttonId, messageId) {
  const name = tidy($(inputId).value);
  if (!name) {
    formMessage(messageId, "Type your name.", true);
    return false;
  }
  $(buttonId).disabled = true;
  formMessage(messageId, "Saving…");
  try {
    await Auth.saveTeacherName(name);
    return true;
  } catch (error) {
    console.error(error);
    formMessage(messageId, `Could not save your name. ${OFFLINE}`, true);
    return false;
  } finally {
    $(buttonId).disabled = false;
  }
}

$("name-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (await saveTeacherName("first-name", "continue", "first-name-message")) showApp();
});

$("teacher-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(await saveTeacherName("teacher-name", "save-teacher", "teacher-message"))) return;
  $("teacher-name").value = Auth.teacherName();
  $("hello").textContent = `Hello, ${Auth.teacherName()}`;
  formMessage("teacher-message", "Name saved.");
});

function showApp() {
  $("login").hidden = true;
  $("name-page").hidden = true;
  $("opening").hidden = true;
  $("app").hidden = false;
  clearApp();
  showRoute();
}

$("google").addEventListener("click", async () => {
  $("google").disabled = true;
  $("login-message").textContent = "";
  try {
    await Auth.startGoogle();
  } catch (error) {
    console.error(error);
    $("google").disabled = false;
    $("login-message").textContent = "Could not open Google sign-in. Please try again.";
  }
});
// Coming back with the phone's back button can show this page just as it was left.
window.addEventListener("pageshow", () => {
  $("google").disabled = false;
});

$("log-out").addEventListener("click", async () => {
  // Log out is only on the home page, so there are never unsaved marks here:
  // leaving a class already asks about those.
  if (!(await askSure("You'll need to sign in with Google to get back in.", "", "Are you sure you want to log out?"))) return;
  await saving;
  await Auth.logOut();
  clearApp();
  history.replaceState(null, "", homeUrl());
  showLogin();
});

// ---------- Start ----------

Auth.whenEnded(() => showLogin("Please sign in again."));

async function start() {
  if (Auth.returning()) {
    $("opening").hidden = false;
    const problem = await Auth.finishGoogle();
    if (problem && !Auth.userId()) return showLogin(problem);
  }
  if (Auth.userId()) openApp();
  else showLogin();
}

start();
