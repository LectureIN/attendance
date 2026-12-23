// Makes the app work on older phones, by adding what their browsers lack.
// Newer phones skip all of it. Loaded before every other script, and written in
// old-style JavaScript on purpose, so that even very old browsers can read it.
// Reaches back to about iOS 12.2 and Chrome 66. Anything older gets a message.
(function () {
  "use strict";

  // Can this browser read the app's code at all? If not, say so instead of staying blank.
  try {
    new Function("async function a() { try { const b = { ...{} }; for (const c of [b]) await c; } catch { return `x`; } }");
    if (!window.fetch || !window.URLSearchParams || !window.crypto || !crypto.subtle || !window.AbortController) throw new Error("missing");
  } catch (error) {
    var note = document.getElementById("opening");
    note.textContent = "This phone's browser is too old for the attendance app. Please update the browser or the phone, or use another phone.";
    note.hidden = false;
    return;
  }

  // Giving up on slow requests (missing before iOS 16 and Chrome 103).
  if (!AbortSignal.timeout) {
    AbortSignal.timeout = function (ms) {
      var controller = new AbortController();
      setTimeout(function () { controller.abort(); }, ms);
      return controller.signal;
    };
  }

  // One login renewal at a time (missing before iOS 15.4). This version takes
  // turns within one tab, not between tabs.
  if (!navigator.locks) {
    var lines = {};
    Object.defineProperty(navigator, "locks", {
      value: {
        request: function (name, work) {
          var turn = (lines[name] || Promise.resolve()).then(function () { return work(); });
          lines[name] = turn.catch(function () {});
          return turn;
        }
      }
    });
  }

  // Swapping a list's contents (missing before iOS 14 and Chrome 86).
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      this.append.apply(this, arguments);
    };
  }

  // Pop-ups (missing before iOS 15.4). See .old-dialog in style.css.
  if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) {
    var backdrop = document.createElement("div");
    backdrop.className = "old-backdrop";
    backdrop.hidden = true;
    document.body.appendChild(backdrop);
    var dialogs = Array.prototype.slice.call(document.querySelectorAll("dialog"));
    var anyOpen = function () { return dialogs.filter(function (d) { return d.open; })[0]; };

    dialogs.forEach(function (dialog) {
      var cameFrom = null;
      dialog.classList.add("old-dialog");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      Object.defineProperty(dialog, "open", {
        configurable: true,
        get: function () { return dialog.hasAttribute("open"); }
      });
      dialog.showModal = function () {
        if (dialog.open) return;
        cameFrom = document.activeElement;
        dialog.setAttribute("open", "");
        backdrop.hidden = false;
        var first = dialog.querySelector("[autofocus]") || dialog.querySelector("input, button");
        if (first) first.focus();
      };
      dialog.close = function () {
        if (!dialog.open) return;
        dialog.removeAttribute("open");
        backdrop.hidden = !anyOpen();
        if (cameFrom && cameFrom.focus) cameFrom.focus();
        setTimeout(function () { dialog.dispatchEvent(new Event("close")); }, 0);
      };
    });

    document.addEventListener("keydown", function (event) {
      var open = anyOpen();
      if (open && event.key === "Escape") open.close();
    });
  }

  // Spaces between things side by side (missing before iOS 14.5 and Chrome 84).
  var row = document.createElement("div");
  row.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
  row.appendChild(document.createElement("div"));
  row.appendChild(document.createElement("div"));
  document.body.appendChild(row);
  if (row.scrollHeight !== 1) document.documentElement.classList.add("no-gap");
  document.body.removeChild(row);
})();
