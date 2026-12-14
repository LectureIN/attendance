// Login, log out, and the connection to Supabase.
// The password goes straight to Supabase and is never stored. What stays on the
// phone is a login pass that Supabase issues, so the teacher stays logged in.
const Auth = (() => {
  const PROJECT_URL = "https://fugcasgbvfioctniimns.supabase.co";
  // The publishable key is meant to be visible in web pages. What it can do is
  // decided by the database's access rules. Never put the secret key here.
  const PUBLISHABLE_KEY = "sb_publishable_LBFOK7JacQy_H9X3duIdzQ_yaJQz-ld";
  const SESSION_KEY = "attendance-session";

  let onEnded = () => {};
  let userId = null; // the teacher this page is open for

  function readSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  }

  function storeSession(data) {
    const session = {
      userId: data.user.id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  // Forgets the login and tells the app to show the login screen.
  function endSession() {
    if (readSession()?.userId === userId) localStorage.removeItem(SESSION_KEY);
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

  // The access pass lasts about an hour. This swaps it for a new one when needed.
  // The lock stops two requests, or two tabs, from swapping it at the same time.
  function accessToken() {
    return navigator.locks.request(SESSION_KEY, async () => {
      const session = readSession();
      if (!session || session.userId !== userId) throw endSession();
      if (Date.now() < session.expiresAt - 60000) return session.accessToken;
      const response = await requestSession("refresh_token", { refresh_token: session.refreshToken });
      if ([400, 401, 403].includes(response.status)) throw endSession();
      if (!response.ok) throw new Error(`Could not renew login: ${response.status}`);
      return storeSession(await response.json()).accessToken;
    });
  }

  userId = readSession()?.userId || null;

  return {
    userId: () => userId,

    // Called when Supabase no longer accepts the login.
    whenEnded(callback) {
      onEnded = callback;
    },

    // Returns null if it worked, or a message to show the teacher.
    async logIn(email, password) {
      try {
        const response = await requestSession("password", { email, password });
        const data = await response.json();
        if (response.ok) {
          userId = storeSession(data).userId;
          return null;
        }
        if (data.error_code === "invalid_credentials") return "Wrong email or password.";
        if (data.error_code === "email_not_confirmed") return "This email hasn't been confirmed in Supabase yet.";
        if (response.status === 429) return "Too many tries. Wait a few minutes, then try again.";
        console.error(data);
      } catch (error) {
        console.error(error);
      }
      return "Could not log in. Check your internet connection and try again.";
    },

    // Logs out on this phone, even with no internet.
    async logOut() {
      await navigator.locks.request(SESSION_KEY, () => {
        const session = readSession();
        if (session?.userId === userId) {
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
