# Attendance app

## Before every push: raise the version number

`index.html` links to the app's own files with a version number, like `app.js?v=2`.
A new number makes browsers fetch the new files instead of reusing old copies.

Before every push to GitHub:

1. In `index.html`, raise the number by one (`?v=2` becomes `?v=3`) on every link that has one:
   `style.css`, `demo-login.js`, `auth.js`, `storage.js` and `app.js`.
2. Keep the number the same on all of them, so a new file never runs with an old one.
3. Commit that change, then push.

Give any new CSS or JS file of our own the same `?v=` number. Leave the ExcelJS link
alone: its version is already in its address.

Check with: `grep -n '?v=' index.html`
