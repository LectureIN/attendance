// The only file that knows where attendance is kept: a Supabase table called
// attendance_days, with one row per teacher per day (see supabase-setup.sql).
// The database fills in which teacher a row belongs to from the login, and only
// ever returns that teacher's rows.
//
// Dates are "YYYY-MM-DD". A record is { savedAt: ISO time, students: [{ roll, name, status }] },
// where status is "present", "absent" or null (not marked).
// All three functions are async and must throw if they fail, so the app can tell
// "nothing saved" apart from "could not reach the saved data".
const Store = (() => {
  const request = (query, options) => Auth.request(`/rest/v1/attendance_days?${query}`, options);
  const toRecord = (row) => ({ savedAt: row.saved_at, students: row.students });

  return {
    // The record for one day, or null if nothing was saved.
    async load(date) {
      const rows = await request(`select=saved_at,students&day=eq.${date}`);
      return rows.length ? toRecord(rows[0]) : null;
    },

    // Saves one day, replacing what was there. Returns the saved record.
    async save(date, students) {
      const rows = await request("on_conflict=teacher_id,day&select=saved_at,students", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ day: date, saved_at: new Date().toISOString(), students }),
        keepalive: true, // let the save finish even if the page is closed
      });
      return toRecord(rows[0]);
    },

    // The dates in one month ("YYYY-MM") that have attendance saved.
    async savedDates(month) {
      const [y, m] = month.split("-").map(Number);
      const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
      const rows = await request(`select=day&day=gte.${month}-01&day=lt.${next}-01`);
      return rows.map((row) => row.day);
    },
  };
})();
