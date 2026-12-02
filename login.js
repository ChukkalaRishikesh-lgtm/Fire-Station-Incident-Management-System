// ===== login.js - behaviour of the FireRescue 360 login page =====
// Uses auth.js (loaded first) for the actual sign-in and session handling.

var form = document.getElementById("login-form");
var emailInput = document.getElementById("email");
var passwordInput = document.getElementById("password");
var rememberBox = document.getElementById("remember");
var loginButton = document.getElementById("login-button");
var buttonText = document.getElementById("login-button-text");
var alertBox = document.getElementById("login-alert");
var toggleButton = document.getElementById("toggle-password");
var forgotDialog = document.getElementById("forgot-dialog");

var isBusy = false; // true while signing in, so a second click does nothing

// Where to go after signing in (only our own protected pages are allowed)
var params = new URLSearchParams(window.location.search);
var destination = FireAuth.safeNext(params.get("next"));

// ===== Messages =====
var alertIcons = { error: "\u26A0 ", success: "\u2713 ", info: "\u2139 " };

function showAlert(type, text) {
  alertBox.className = "alert alert-" + type;
  alertBox.textContent = alertIcons[type] + text;
  alertBox.hidden = false;
}

function clearAlert() {
  alertBox.hidden = true;
  alertBox.textContent = "";
}

function setFieldError(input, text) {
  var error = document.getElementById(input.id + "-error");
  if (text === "") {
    error.hidden = true;
    error.textContent = "";
    input.removeAttribute("aria-invalid");
  } else {
    error.textContent = text;
    error.hidden = false;
    input.setAttribute("aria-invalid", "true");
  }
}

// ===== Checking what was typed =====
function isValidEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

// Returns true if both fields are fine; otherwise shows messages and returns false
function validateForm(email, password) {
  var emailProblem = "", passwordProblem = "";
  if (email === "") {
    emailProblem = "Enter your email address.";
  } else if (!isValidEmail(email)) {
    emailProblem = "Enter a valid email address, for example name@station.org.";
  }
  if (password === "") {
    passwordProblem = "Enter your password.";
  }
  setFieldError(emailInput, emailProblem);
  setFieldError(passwordInput, passwordProblem);

  if (emailProblem !== "") { emailInput.focus(); }
  else if (passwordProblem !== "") { passwordInput.focus(); }
  return emailProblem === "" && passwordProblem === "";
}

// ===== Loading state =====
function setBusy(busy, label) {
  isBusy = busy;
  loginButton.disabled = busy;
  loginButton.setAttribute("aria-busy", busy ? "true" : "false");
  buttonText.textContent = label;
  emailInput.readOnly = busy;
  passwordInput.readOnly = busy;
}

// Plain-language text for each way sign-in can fail
function failureText(result) {
  if (result.code === "locked") {
    return "Too many failed attempts. Wait " + result.seconds + " seconds, then try again.";
  }
  if (result.code === "network") {
    return "Could not reach the sign-in service. Check your connection and try again.";
  }
  if (result.code === "unsupported") {
    return "This page cannot check passwords securely here. Open it over https, from localhost, or as a local file.";
  }
  if (result.code === "storage") {
    return "Could not start a session because this browser is blocking site storage. Allow storage for this site and try again.";
  }
  return "Incorrect email or password. Check your details and try again.";
}

function handleSubmit(event) {
  event.preventDefault();
  if (isBusy) { return; }

  clearAlert();
  var email = emailInput.value.trim();
  var password = passwordInput.value;

  if (!validateForm(email, password)) {
    showAlert("error", "Fix the highlighted fields and try again.");
    return;
  }

  setBusy(true, "Logging in\u2026");
  FireAuth.signIn(email, password, rememberBox.checked).then(function (result) {
    if (result.ok) {
      // keep the button locked while we leave the page
      setBusy(true, "Opening dashboard\u2026");
      showAlert("success", "Login successful. Opening the dashboard\u2026");
      setTimeout(function () { window.location.replace(destination); }, 600);
      return;
    }
    setBusy(false, "Log in");
    showAlert("error", failureText(result));
    passwordInput.value = "";
    passwordInput.focus();
  }).catch(function () {
    setBusy(false, "Log in");
    showAlert("error", failureText({ code: "network" }));
  });
}

// ===== Show / hide password =====
function togglePassword() {
  var showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  toggleButton.textContent = showing ? "Show" : "Hide";
  toggleButton.setAttribute("aria-pressed", showing ? "false" : "true");
  toggleButton.setAttribute("aria-label", showing ? "Show password" : "Hide password");
}

// ===== Forgot password =====
function openForgot(event) {
  event.preventDefault();
  if (typeof forgotDialog.showModal === "function") {
    forgotDialog.showModal();
  } else {
    showAlert("info", "Password recovery is not set up in this demonstration, so no email has been sent. Ask your station administrator to reset your password.");
  }
}

// ===== Start =====
// Already signed in? Skip the form.
if (FireAuth.getSession() !== null) {
  window.location.replace(destination);
}

// Message left by the page that sent the visitor here
var reasons = {
  required: ["info", "Log in to open the incident dashboard."],
  expired: ["info", "Your session has ended. Log in again to continue."],
  loggedout: ["success", "You have been logged out. Your incident records were kept."]
};
var reason = reasons[params.get("reason")];
if (reason) { showAlert(reason[0], reason[1]); }

// Fill the email from "Remember me"
var saved = FireAuth.rememberedEmail();
if (saved !== "") {
  emailInput.value = saved;
  rememberBox.checked = true;
}

// Demo account hint (hidden when FIRE_AUTH.demoHint is null)
var hint = FireAuth.config.demoHint;
if (hint) {
  document.getElementById("demo-email").textContent = hint.email;
  document.getElementById("demo-password").textContent = hint.password;
  document.getElementById("demo-hint").hidden = false;
  document.getElementById("fill-demo").addEventListener("click", function () {
    emailInput.value = hint.email;
    passwordInput.value = hint.password;
    setFieldError(emailInput, "");
    setFieldError(passwordInput, "");
    loginButton.focus();
  });
}

// Typing clears the message for that field
emailInput.addEventListener("input", function () { setFieldError(emailInput, ""); });
passwordInput.addEventListener("input", function () { setFieldError(passwordInput, ""); });

form.addEventListener("submit", handleSubmit);
toggleButton.addEventListener("click", togglePassword);
document.getElementById("forgot-link").addEventListener("click", openForgot);

if (saved === "") { emailInput.focus(); } else { passwordInput.focus(); }
