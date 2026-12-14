// The only file that knows where attendance is kept: a Supabase table called
// attendance_days, with one row per day (see supabase-setup.sql).
//
// Dates are "YYYY-MM-DD". A record is { savedAt: ISO time, students: [{ roll, name, status }] },
// where status is "present", "absent" or null (not marked).
// All three functions are async and must throw if they fail, so the app can tell
// "nothing saved" apart from "could not reach the saved data".
const Store = (() => {
  const PROJECT_URL = "https://fugcasgbvfioctniimns.supabase.co";
  // The publishable key is meant to be visible in web pages. What it can do is
  // decided by the table's access rules. Never put the secret key here.
  const PUBLISHABLE_KEY = "sb_publishable_LBFOK7JacQy_H9X3duIdzQ_yaJQz-ld";

  async function request(query, options = {}) {
    const response = await fetch(`${PROJECT_URL}/rest/v1/attendance_days?${query}`, {
      ...options,
      headers: { apikey: PUBLISHABLE_KEY, ...options.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(15000), // give up after 15 seconds on a bad connection
    });
    if (!response.ok) throw new Error(`Supabase error ${response.status}: ${await response.text()}`);
    return response.json();
  }

  const toRecord = (row) => ({ savedAt: row.saved_at, students: row.students });

  return {
    // The record for one day, or null if nothing was saved.
    async load(date) {
      const rows = await request(`select=saved_at,students&day=eq.${date}`);
      return rows.length ? toRecord(rows[0]) : null;
    },

    // Saves one day, replacing what was there. Returns the saved record.
    async save(date, students) {
      const rows = await request("on_conflict=day&select=saved_at,students", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=representation",
        },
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
