// The only file that knows where attendance is kept. To move to a server,
// rewrite the three functions below and leave the rest of the app alone.
//
// Dates are "YYYY-MM-DD". A record is { savedAt: ISO time, students: [{ roll, name, status }] },
// where status is "present", "absent" or null (not marked).
// All three are async and must throw if they fail, so the app can tell
// "nothing saved" apart from "could not reach the saved data".
const Store = (() => {
  const PREFIX = "attendance:";

  return {
    // The record for one day, or null if nothing was saved.
    async load(date) {
      return JSON.parse(localStorage.getItem(PREFIX + date));
    },

    // Saves one day, replacing what was there. Returns the saved record.
    async save(date, students) {
      const record = { savedAt: new Date().toISOString(), students };
      localStorage.setItem(PREFIX + date, JSON.stringify(record));
      return record;
    },

    // The dates in one month ("YYYY-MM") that have attendance saved.
    async savedDates(month) {
      return Object.keys(localStorage)
        .filter((key) => key.startsWith(PREFIX + month + "-"))
        .map((key) => key.slice(PREFIX.length));
    },
  };
})();
