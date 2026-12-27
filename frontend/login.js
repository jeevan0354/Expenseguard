/* The sign-in and sign-up page. Both use login.html; the address decides which one is shown. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id), joining = location.pathname === "/signup";
  const PROBLEMS = { setup: "Google sign-in is not available. Use your email.", cancelled: "Google sign-in was cancelled.", expired: "That took too long or was opened in another browser. Try Google again.", google: "Google could not sign you in. Try again, or use your email." };
  const say = text => { $("problem").textContent = text; $("problem").hidden = !text; };
  if (joining) {
    document.body.className = "joining"; document.title = "Create an account – ExpenseGuard India"; $("title").textContent = "Create your account"; $("intro").textContent = "It takes less than a minute."; $("send-text").textContent = "Create account";
    $("name-box").hidden = $("hint").hidden = false; $("password").autocomplete = "new-password";
    $("strength").hidden = false; $("password").addEventListener("input", strength);
  }
  $(joining ? "to-signup" : "to-login").setAttribute("aria-current", "page");
  function strength() {   // a rough guide only: longer and more varied is harder to guess
    const p = $("password").value, kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z\d]/].filter(k => k.test(p)).length, level = !p ? 0 : p.length < 8 || new Set(p).size < 4 ? 1 : p.length >= 12 && kinds > 1 ? 3 : 2;
    $("strength").dataset.level = level; $("hint").textContent = ["At least 8 characters.", p.length < 8 ? "Too short. Use at least 8 characters." : "Easy to guess. Use more different characters.", "Good. A longer one is even safer.", "Strong password."][level];
  }
  say(PROBLEMS[new URLSearchParams(location.search).get("problem")] || ""); if (location.search) history.replaceState(null, "", location.pathname);
  $("reveal").addEventListener("click", () => { const on = $("password").type === "password"; $("password").type = on ? "text" : "password"; $("reveal").textContent = on ? "Hide" : "Show"; $("reveal").setAttribute("aria-pressed", on); $("password").focus(); });
  function wrong() {
    if (joining && !$("name").value.trim()) return ["name", "Enter your name."];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s.]{2,}$/.test($("email").value.trim())) return ["email", "Enter a valid email address."];
    if (!$("password").value) return ["password", "Enter your password."];
    if (joining && $("password").value.length < 8) return ["password", "Use at least 8 characters for your password."];
    return null;
  }
  $("form").addEventListener("submit", async e => {
    e.preventDefault(); if ($("send").disabled) return; const bad = wrong(); for (const id of ["name", "email", "password"]) $(id).setAttribute("aria-invalid", !!bad && bad[0] === id);
    if (bad) { say(bad[1]); return $(bad[0]).focus(); }
    say(""); const label = $("send-text").textContent; $("send").disabled = true; $("send-text").textContent = joining ? "Creating your account…" : "Signing in…";
    try {
      const res = await fetch(joining ? "/api/signup" : "/api/signin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: $("name").value, email: $("email").value, password: $("password").value }) });
      if (res.ok) return location.replace("/"); say((await res.json()).error || "That did not work. Try again.");
    } catch { say("The website could not be reached. Check your connection and try again."); }
    $("send").disabled = false; $("send-text").textContent = label;
  });
})();
