(() => {
  const views = new Set([
    "setup",
    "dashboard",
    "evidence",
    "tracker",
    "updates",
    "map",
    "passport",
  ]);
  const knownView = (value) => (views.has(value) ? value : null);
  function loginPath(view, legacy = false) {
    const query = new URLSearchParams();
    if (knownView(view)) query.set("view", view);
    if (legacy) query.set("legacy", "1");
    return query.size ? `/login?${query}` : "/login";
  }
  async function get() {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    if (!response.ok) throw Error("Workspace access could not be checked.");
    return response.json();
  }
  async function post(action, body = {}) {
    const response = await fetch(`/api/auth/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return {
      ok: response.ok,
      status: response.status,
      body: await response.json(),
    };
  }
  globalThis.TracewaySession = { knownView, loginPath, get, post };
})();
