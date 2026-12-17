// The only file that knows where data is kept: three Supabase tables
// (see supabase-setup.sql and supabase-classes.sql).
//   classes          one row per class
//   students         one row per student per class
//   attendance_days  one row per class per day
// The database fills in which teacher a row belongs to from the login, and only
// ever returns that teacher's rows.
//
// Dates are "YYYY-MM-DD". A record is { savedAt: ISO time, students: [{ roll, name, status }] },
// where status is "present", "absent" or null (not marked).
// Every function is async and throws if it fails, so the app can tell
// "nothing there" apart from "could not reach the data".
const Store = (() => {
  const request = (table, query, options) => Auth.request(`/rest/v1/${table}?${query}`, options);
  const toRecord = (row) => ({ savedAt: row.saved_at, students: row.students });
  const classIs = (classId) => `class_id=eq.${encodeURIComponent(classId)}`;

  return {
    // The teacher's classes, in home-page order: [{ id, name }].
    async classes() {
      return request("classes", "select=id,name&order=sort_order,created_at");
    },

    // The students in one class, by roll number: [{ roll, name }].
    async students(classId) {
      return request("students", `select=roll,name&${classIs(classId)}&order=roll`);
    },

    // The record for one class on one day, or null if nothing was saved.
    async load(classId, date) {
      const rows = await request("attendance_days", `select=saved_at,students&${classIs(classId)}&day=eq.${date}`);
      return rows.length ? toRecord(rows[0]) : null;
    },

    // Saves one class on one day, replacing what was there. Returns the saved record.
    async save(classId, date, students) {
      const rows = await request("attendance_days", "on_conflict=class_id,day&select=saved_at,students", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ class_id: classId, day: date, saved_at: new Date().toISOString(), students }),
        keepalive: true, // let the save finish even if the page is closed
      });
      return toRecord(rows[0]);
    },

    // Every saved day for a class, oldest first: [{ day, students }].
    async allDays(classId) {
      return request("attendance_days", `select=day,students&${classIs(classId)}&order=day`);
    },

    // The dates in one month ("YYYY-MM") that have attendance saved for a class.
    async savedDates(classId, month) {
      const [y, m] = month.split("-").map(Number);
      const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
      const rows = await request("attendance_days", `select=day&${classIs(classId)}&day=gte.${month}-01&day=lt.${next}-01`);
      return rows.map((row) => row.day);
    },
  };
})();
