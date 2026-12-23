// The only file that knows where data is kept: three Supabase tables
// (see supabase-setup.sql, supabase-classes.sql, supabase-saved-flag.sql,
// supabase-removed-flag.sql and supabase-student-ids.sql).
//   classes          one row per class
//   students         one row per student per class
//   attendance_days  one row per class per day
// The database fills in which teacher a row belongs to from the login, and only
// ever returns that teacher's rows.
//
// Dates are "YYYY-MM-DD". A record is
//   { savedAt: ISO time, saved: true/false, students: [{ id, status }] },
// where status is "present", "absent" or null (not marked), and saved is false
// for a draft (marks kept as the teacher taps) and true once she taps Save.
// "id" is the student's hidden ID, made by the database. It never changes, so
// marks stay with the student whatever happens to her name or roll number.
// Classes and students are never erased, only marked as removed.
// Every function is async and throws if it fails, so the app can tell
// "nothing there" apart from "could not reach the data".
const Store = (() => {
  const request = (table, query, options) => Auth.request(`/rest/v1/${table}?${query}`, options);
  const toRecord = (row) => ({ savedAt: row.saved_at, saved: row.saved, students: row.students });
  const recordColumns = "select=saved_at,saved,students";
  const classIs = (classId) => `class_id=eq.${encodeURIComponent(classId)}`;

  // Changes one existing row. If nothing matched, that counts as a failure.
  async function changeOne(table, query, changes) {
    const rows = await request(table, query, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(changes),
    });
    if (rows.length !== 1) throw new Error(`Nothing to change in ${table}`);
  }

  // Changes a class's student list. The database does the renumbering, and
  // returns the whole list as it is now (see supabase-student-ids.sql).
  const studentColumns = "select=id,roll,name,removed";
  const changeStudents = (action, details) =>
    request(`rpc/${action}`, studentColumns, { method: "POST", body: JSON.stringify(details) });

  return {
    // The teacher's classes, in home-page order: [{ id, name }]. Removed ones are left out.
    async classes() {
      return request("classes", "select=id,name&removed=is.false&order=sort_order,created_at");
    },

    // Adds a class at the end of the home page. Returns { id, name }.
    async addClass(name) {
      const last = await request("classes", "select=sort_order&order=sort_order.desc&limit=1");
      const rows = await request("classes", "select=id,name", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ name, sort_order: last.length ? last[0].sort_order + 1 : 1 }),
      });
      return rows[0];
    },

    async renameClass(classId, name) {
      await changeOne("classes", `id=eq.${encodeURIComponent(classId)}`, { name });
    },

    // Hides a class. Its students and attendance stay in the database. The old name
    // gets a note added, so the teacher can use that name again for a new class.
    async removeClass(classId, name) {
      const note = ` (removed ${new Date().toISOString().slice(0, 19).replace("T", " ")})`;
      await changeOne("classes", `id=eq.${encodeURIComponent(classId)}`, { removed: true, name: name.slice(0, 100 - note.length) + note });
    },

    // These four return the class's whole new list, like students() below.
    // A new student, or one brought back, goes to the end of the list.
    addStudent: (classId, name) => changeStudents("add_student", { in_class: classId, in_name: name }),
    editStudent: (id, name, roll) => changeStudents("edit_student", { in_student: id, in_name: name, in_roll: roll }),
    removeStudent: (id) => changeStudents("remove_student", { in_student: id }),
    restoreStudent: (id) => changeStudents("restore_student", { in_student: id }),

    // Whether a save failed because that name is already used.
    isTaken: (error) => error.message.includes("23505"), // the database's code for "already exists"

    // Everyone ever in one class: [{ id, roll, name, removed }]. Removed students have no roll number.
    async students(classId) {
      return request("students", `${studentColumns}&${classIs(classId)}`);
    },

    // The record for one class on one day (draft or saved), or null if there's nothing yet.
    async load(classId, date) {
      const rows = await request("attendance_days", `${recordColumns}&${classIs(classId)}&day=eq.${date}`);
      return rows.length ? toRecord(rows[0]) : null;
    },

    // Keeps one class's marks for one day, replacing what was there. Returns the record.
    // markSaved true makes the day saved. Otherwise the day stays as it was: a new
    // day starts as a draft, and a saved day stays saved.
    async save(classId, date, students, markSaved = false) {
      const row = { class_id: classId, day: date, saved_at: new Date().toISOString(), students };
      if (markSaved) row.saved = true; // left out, the database keeps the day's current value
      const rows = await request("attendance_days", `on_conflict=class_id,day&${recordColumns}`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(row),
        keepalive: true, // let the save finish even if the page is closed
      });
      return toRecord(rows[0]);
    },

    // Every saved day for a class, oldest first: [{ day, students }]. Drafts are left out.
    async allDays(classId) {
      return request("attendance_days", `select=day,students&${classIs(classId)}&saved=is.true&order=day`);
    },

    // The dates in one month ("YYYY-MM") that are saved for a class. Drafts are left out.
    async savedDates(classId, month) {
      const [y, m] = month.split("-").map(Number);
      const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
      const rows = await request("attendance_days", `select=day&${classIs(classId)}&saved=is.true&day=gte.${month}-01&day=lt.${next}-01`);
      return rows.map((row) => row.day);
    },
  };
})();
