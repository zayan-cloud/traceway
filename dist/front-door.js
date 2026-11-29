(() => {
  const access = TracewaySession;
  const fragmentView = () => access.knownView(location.hash.slice(1));
  function openIntro() {
    const legacyView = fragmentView();
    if (legacyView) {
      // Browser fragments never reach the server. Preserve old workspace links here.
      location.replace(access.loginPath(legacyView, true));
      return;
    }
    access
      .get()
      .then((session) => {
        for (const action of document.querySelectorAll(
          "[data-session-action]",
        )) {
          action.textContent = session.authenticated
            ? "Open dashboard"
            : "Sign in";
          action.href = session.authenticated ? "/dashboard" : "/login";
          action.classList.toggle(
            "primary",
            session.authenticated && !action.closest("header"),
          );
        }
        for (const guest of document.querySelectorAll("[data-guest-demo]")) {
          guest.hidden = session.authenticated;
        }
      })
      .catch(() => {}); // The public page and its sign-in link are available without a session.
  }
  function openLogin() {
    const form = document.getElementById("login-form");
    const email = form.elements.email;
    const password = form.elements.password;
    const submit = form.querySelector("[type=submit]");
    const status = document.getElementById("login-status");
    const error = document.getElementById("login-error");
    const toggle = form.querySelector(".password-toggle");
    const demo = document.getElementById("open-demo");
    const demoError = document.getElementById("demo-error");
    const localSetup = document.getElementById("local-setup-toggle");
    const setupFields = document.getElementById("local-setup-fields");
    const setupCode = form.elements.code;
    const query = new URLSearchParams(location.search);
    const returnView = () =>
      fragmentView() || access.knownView(query.get("view"));
    const dashboardDestination = () => {
      const view = returnView();
      const legacy = query.get("legacy") === "1" ? "?legacy=1" : "";
      return view ? `/dashboard${legacy}#${view}` : "/dashboard";
    };
    let configured = false;
    let creating = false;
    let pending = false;
    toggle.addEventListener("click", () => {
      const show = password.type === "password";
      password.type = show ? "text" : "password";
      toggle.textContent = show ? "Hide password" : "Show password";
    });
    function clearError() {
      error.hidden = true;
      error.textContent = "";
      for (const field of [email, password]) {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-describedby");
      }
    }
    function showError(message, invalidCredentials = false) {
      error.hidden = false;
      error.textContent = message;
      if (!invalidCredentials) return;
      for (const field of [email, password]) {
        field.setAttribute("aria-invalid", "true");
        field.setAttribute("aria-describedby", "login-error");
      }
      password.focus();
    }
    form.addEventListener("input", clearError);
    localSetup.addEventListener("click", () => {
      if (pending) return;
      creating = !creating;
      clearError();
      setupFields.hidden = !creating;
      setupCode.disabled = !creating;
      setupCode.required = creating;
      password.minLength = creating ? 12 : 0;
      password.autocomplete = creating ? "new-password" : "current-password";
      submit.disabled = !creating && !configured;
      submit.textContent = creating ? "Create account and sign in" : "Sign in";
      localSetup.textContent = creating ? "Back to sign in" : "Create a local account";
      (creating ? setupCode : email).focus();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if ((!configured && !creating) || pending || !form.reportValidity()) return;
      clearError();
      pending = true;
      submit.disabled = true;
      demo.disabled = true;
      submit.textContent = creating ? "Creating account…" : "Signing in…";
      form.setAttribute("aria-busy", "true");
      let navigating = false;
      try {
        const response = await access.post(creating ? "local-setup" : "login", {
          email: email.value,
          password: password.value,
          ...(creating ? { code: setupCode.value.trim() } : {}),
          view: returnView(),
          legacy: query.get("legacy") === "1",
        });
        if (response.ok) {
          navigating = true;
          location.replace(response.body.destination);
        } else {
          showError(
            response.body.message || "Could not sign in. Try again.",
            response.status === 401,
          );
        }
      } catch {
        showError("Could not reach the sign-in server. Try again.");
      } finally {
        if (!navigating) {
          pending = false;
          submit.disabled = false;
          demo.disabled = false;
          submit.textContent = creating ? "Create account and sign in" : "Sign in";
          form.removeAttribute("aria-busy");
        }
      }
    });
    const sampleDestination = () => {
      const view = access.knownView(location.hash.slice(1));
      return view ? `/sample#${view}` : "/sample";
    };
    async function openDemo(sample = false) {
      if (pending) return;
      clearError();
      demoError.hidden = true;
      demoError.textContent = "";
      pending = true;
      submit.disabled = true;
      demo.disabled = true;
      demo.textContent = sample ? "Opening fictional sample…" : "Opening demo…";
      try {
        const response = await access.post(
          "demo",
          sample ? { sample: true } : {},
        );
        if (!response.ok)
          throw Error("Could not open a demo session. Try again.");
        location.replace(
          sample ? sampleDestination() : dashboardDestination(),
        );
      } catch (error) {
        demoError.hidden = false;
        demoError.textContent = error.message;
        pending = false;
        submit.disabled = !creating && !configured;
        demo.disabled = false;
        demo.textContent = "Try Avonbrook demo";
      }
    }
    demo.addEventListener("click", () => openDemo());
    access
      .get()
      .then((session) => {
        if (query.get("sample") === "1") {
          if (session.authenticated) location.replace(sampleDestination());
          else openDemo(true);
          return;
        }
        if (session.authenticated) {
          location.replace(dashboardDestination());
          return;
        }
        configured = session.configured;
        localSetup.hidden = !session.localSetup;
        submit.disabled = !configured || pending;
        status.textContent = configured
          ? ""
          : "Sign-in is unavailable until the workspace owner configures access.";
      })
      .catch(() => {
        status.textContent =
          "The sign-in server is unavailable. Start the Traceway server and reload.";
      });
  }
  if (document.body.dataset.frontDoor === "login") openLogin();
  else {
    openIntro();
    window.addEventListener("hashchange", openIntro);
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) openIntro();
    });
  }
})();
