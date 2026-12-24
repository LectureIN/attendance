// Sign in with Google, log out, and the connection to Supabase.
// Signing in happens on Google's own page, so this app never sees a password.
// What stays on the phone is a login pass that Supabase issues, renewed by itself,
// so the teacher stays signed in until she logs out.
//
// How it goes: Google draws its own button on our page (googleButton). She picks her
// account in Google's window, Google hands this page a signed note saying who she is,
// and Supabase swaps that note for the login pass. Google's window names our site.
//
// Backup, if Google's button can't load: our own button sends her to Google through
// Supabase (startGoogle), and Google's page names Supabase's address. Google and Supabase
// send her back here with a one-time code in the address, which is swapped for the
// login pass (finishGoogle). The code only works together with a secret that never
// left this phone, so a copied address is useless to anyone else.
const Auth = (() => {
  const PROJECT_URL = "https://fugcasgbvfioctniimns.supabase.co";
  // The publishable key is meant to be visible in web pages. What it can do is
  // decided by the database's access rules. Never put the secret key here.
  const PUBLISHABLE_KEY = "sb_publishable_LBFOK7JacQy_H9X3duIdzQ_yaJQz-ld";
  // Which app is asking Google. Also meant to be visible in web pages.
  const GOOGLE_CLIENT_ID = "666991615530-4ippmt1dqd5j6o898d9rkfhm3fe493j8.apps.googleusercontent.com";
  const SESSION_KEY = "attendance-google-session";
  const SECRET_KEY = "attendance-google-secret"; // only there while she is on Google's page
  localStorage.removeItem("attendance-session"); // the old demo login, if this phone has it

  let onEnded = () => {};
  let userId = null; // the teacher this page is open for

  // The login kept on this phone, or {} if there is none.
  function readSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY)) || {};
    } catch {
      return {};
    }
  }

  // teacherName is the name she chose, "" if she hasn't yet. It's kept with her
  // account in Supabase, so it's the same on every phone she signs in on.
  function namesOf(user) {
    const details = user.user_metadata || {};
    return { teacherName: details.teacher_name || "", googleName: details.full_name || details.name || "" };
  }

  function storeSession(data) {
    const session = {
      userId: data.user.id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
      ...namesOf(data.user),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  // Forgets the login and tells the app to show the login screen.
  function endSession() {
    if (readSession().userId === userId) localStorage.removeItem(SESSION_KEY);
    userId = null;
    onEnded();
    return new Error("Login has ended");
  }

  function send(path, options = {}) {
    return fetch(PROJECT_URL + path, {
      ...options,
      headers: { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json", ...options.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(15000), // give up after 15 seconds on a bad connection
    });
  }

  const requestSession = (type, body) =>
    send(`/auth/v1/token?grant_type=${type}`, { method: "POST", body: JSON.stringify(body) });

  // Keeps the names on this phone up to date. Locked, like accessToken below, so it
  // can't overwrite a login pass that is being renewed.
  function keepNames(user) {
    return navigator.locks.request(SESSION_KEY, () => {
      const session = readSession();
      if (session.userId !== user.id) return;
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, ...namesOf(user) }));
    });
  }

  // The access pass lasts about an hour. This swaps it for a new one when needed.
  // The lock stops two requests, or two tabs, from swapping it at the same time.
  function accessToken() {
    return navigator.locks.request(SESSION_KEY, async () => {
      const session = readSession();
      if (!session.userId || session.userId !== userId) throw endSession();
      if (Date.now() < session.expiresAt - 60000) return session.accessToken;
      const response = await requestSession("refresh_token", { refresh_token: session.refreshToken });
      if ([400, 401, 403].includes(response.status)) throw endSession();
      if (!response.ok) throw new Error(`Could not renew login: ${response.status}`);
      return storeSession(await response.json()).accessToken;
    });
  }

  const base64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  // Loads Google's sign-in code, only when the sign-in screen needs it.
  let googleCode = null;
  function loadGoogle() {
    if (!googleCode) {
      googleCode = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const fail = () => {
          googleCode = null; // so the next visit to the sign-in screen tries again
          script.remove();
          reject(new Error("Google's sign-in button did not load"));
        };
        const timer = setTimeout(fail, 8000);
        script.src = "https://accounts.google.com/gsi/client";
        script.onload = () => {
          clearTimeout(timer);
          if (window.google && google.accounts && google.accounts.id) resolve();
          else fail();
        };
        script.onerror = () => {
          clearTimeout(timer);
          fail();
        };
        document.head.append(script);
      });
    }
    return googleCode;
  }

  // What Google and Supabase sent back: normally after "?", but some errors come after "#".
  let returned = new URLSearchParams(location.search);
  if (!returned.has("code") && !returned.has("error")) {
    const afterHash = new URLSearchParams(location.hash.slice(1));
    if (afterHash.has("error")) returned = afterHash;
  }

  userId = readSession().userId || null;

  // Swaps Google's signed note for the login pass. Returns null, or a message to show.
  async function finishGoogleButton(note, secret) {
    try {
      const response = await requestSession("id_token", { provider: "google", id_token: note, nonce: secret });
      const data = await response.json();
      if (response.ok) {
        userId = storeSession(data).userId;
        return null;
      }
      console.error(data);
      if (response.status === 429) return "Too many tries. Wait a few minutes, then try again.";
      if (data.error_code === "signup_disabled") return "New teachers can't sign in yet. New sign-ups are turned off in Supabase.";
      return "Google sign-in didn't work. Please try again.";
    } catch (problem) {
      console.error(problem);
      return "Could not sign in. Check your internet connection and try again.";
    }
  }

  return {
    userId: () => userId,

    // Called when Supabase no longer accepts the login.
    whenEnded(callback) {
      onEnded = callback;
    },

    // Puts Google's own button in the given box. onResult gets null if signing in
    // worked, or a message to show the teacher. onStart runs when she has picked an account.
    async googleButton(box, onStart, onResult) {
      await loadGoogle();
      // A one-time secret. Google signs its hash into the note, and Supabase checks it
      // against the secret, so a copied note can't be used from anywhere else.
      const secret = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const hash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))));
      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: hash,
        callback: async ({ credential }) => {
          onStart();
          onResult(await finishGoogleButton(credential, secret));
        },
      });
      box.replaceChildren();
      google.accounts.id.renderButton(box, {
        type: "standard", theme: "outline", size: "large", text: "signin_with", shape: "rectangular",
        width: Math.min(340, box.clientWidth || 300),
      });
    },

    // Backup: leaves this page for Google's sign-in page, through Supabase.
    async startGoogle() {
      const secret = base64Url(crypto.getRandomValues(new Uint8Array(48)));
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
      localStorage.setItem(SECRET_KEY, secret);
      location.assign(`${PROJECT_URL}/auth/v1/authorize?` + new URLSearchParams({
        provider: "google",
        redirect_to: location.origin + location.pathname,
        code_challenge: base64Url(new Uint8Array(hash)),
        code_challenge_method: "s256",
      }));
    },

    // Whether this page was opened by coming back from Google.
    returning: () => Boolean(returned.get("code") || returned.get("error")),

    // Finishes signing in after coming back from Google.
    // Returns null if it worked, or a message to show the teacher.
    async finishGoogle() {
      const code = returned.get("code");
      const error = returned.get("error");
      const reason = returned.get("error_description") || "";
      const secret = localStorage.getItem(SECRET_KEY);
      localStorage.removeItem(SECRET_KEY);
      // The code works only once, so take it out of the address before anything else.
      returned = new URLSearchParams();
      history.replaceState(null, "", location.pathname);
      if (error) {
        console.error(error, reason);
        if (/signups? not allowed/i.test(reason)) return "New teachers can't sign in yet. New sign-ups are turned off in Supabase.";
        if (error === "access_denied") return "Sign-in was cancelled. Tap the button to try again.";
        return "Google sign-in didn't work. Please try again.";
      }
      if (!secret) return "Sign-in wasn't finished. Please try again.";
      try {
        const response = await requestSession("pkce", { auth_code: code, code_verifier: secret });
        const data = await response.json();
        if (response.ok) {
          userId = storeSession(data).userId;
          return null;
        }
        console.error(data);
        if (response.status === 429) return "Too many tries. Wait a few minutes, then try again.";
        return "Sign-in wasn't finished. Please try again.";
      } catch (problem) {
        console.error(problem);
        return "Could not sign in. Check your internet connection and try again.";
      }
    },

    // Logs out on this phone, even with no internet.
    async logOut() {
      await navigator.locks.request(SESSION_KEY, () => {
        const session = readSession();
        if (session.userId === userId) {
          localStorage.removeItem(SESSION_KEY);
          send("/auth/v1/logout?scope=local", {
            method: "POST",
            headers: { Authorization: `Bearer ${session.accessToken}` },
            keepalive: true,
          }).catch(() => {});
        }
        userId = null;
      });
    },

    teacherName: () => readSession().teacherName || "",
    googleName: () => readSession().googleName || "",

    // Asks Supabase for her name, in case she chose it on another phone.
    async fetchNames() {
      await keepNames(await this.request("/auth/v1/user"));
    },

    async saveTeacherName(name) {
      await keepNames(await this.request("/auth/v1/user", {
        method: "PUT",
        body: JSON.stringify({ data: { teacher_name: name } }),
      }));
    },

    // Sends a request to the database as the logged-in teacher.
    async request(path, options = {}) {
      const token = await accessToken();
      const response = await send(path, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) throw endSession();
      if (!response.ok) throw new Error(`Supabase error ${response.status}: ${await response.text()}`);
      return response.json();
    },
  };
})();
