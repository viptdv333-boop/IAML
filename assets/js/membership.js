(function () {
  "use strict";
  var I = window.IAML;
  if (!I || document.body.getAttribute("data-page") !== "account") return;
  var el = I.el, t = I.t, ui = I.ui;
  I.ready(function () {
    var parent = document.getElementById("accountMore");
    if (!parent) return;
    var section = el("section", { "class": "account__section" });
    parent.insertBefore(section, parent.firstChild);
    var generation = 0;
    function render(application, user) {
      I.clear(section);
      section.appendChild(el("h2", {}, t("Organization membership")));
      var labels = { pending: t("Application under review"), approved: t("Membership approved"), rejected: t("Application declined") };
      if (application) {
        section.appendChild(el("p", { role: "status" }, labels[application.status]));
        if (application.review_note) section.appendChild(el("p", {}, application.review_note));
        if (application.status !== "rejected") return;
      }
      var form = el("form", { "class": "cform membership-form" });
      var data = application || user;
      function field(name, label, type, max) {
        var id = "membership-" + name;
        var input = el(type === "textarea" ? "textarea" : "input", {
          id: id, name: name, type: type === "textarea" ? null : type,
          required: "", maxlength: max || null, rows: type === "textarea" ? "4" : null
        });
        input.value = data[name] || "";
        form.appendChild(el("div", { "class": "field" }, el("label", { "for": id }, label), input));
        return input;
      }
      field("first_name", t("First name"), "text", 80);
      field("last_name", t("Last name"), "text", 80);
      var birth = field("birth_date", t("Date of birth"), "date");
      birth.min = "1900-01-01";
      birth.max = new Date().toISOString().slice(0, 10);
      field("education", t("Education (free text)"), "textarea", 5000);
      var hasDegree = el("input", { type: "checkbox", name: "has_degree", id: "membership-has-degree" });
      hasDegree.checked = !!data.has_degree;
      form.appendChild(el("div", { "class": "field" }, el("label", { "for": "membership-has-degree" }, hasDegree, t("I hold an academic degree"))));
      var degree = field("degree", t("Academic degree"), "text", 500);
      function toggleDegree() {
        degree.required = hasDegree.checked;
        degree.disabled = !hasDegree.checked;
        degree.parentNode.hidden = !hasDegree.checked;
      }
      hasDegree.addEventListener("change", toggleDegree);
      toggleDegree();
      var work = field("work_history", t("Employment history by year"), "textarea", 10000);
      work.placeholder = t("For each workplace, enter the years, organization and position. Include current employment.");
      form.appendChild(el("p", { "class": "field-hint" }, t("This questionnaire is visible only to you and administrators.")));
      var button = el("button", { type: "submit", "class": "btn btn--p" }, t("Submit membership application"));
      var message = el("p", { "class": "cform__msg", "aria-live": "polite" });
      form.appendChild(button);
      form.appendChild(message);
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (button.disabled || !form.reportValidity()) return;
        var request = {}, token = generation;
        ["first_name", "last_name", "birth_date", "education", "degree", "work_history"].forEach(function (key) { request[key] = form.elements[key].value.trim(); });
        request.has_degree = hasDegree.checked;
        ui.busy(button, true);
        I.api.post("/me/membership", request).then(function (res) {
          if (token === generation) render(res.application, user);
        }, function (err) {
          if (token === generation) ui.applyErrors(form, err, { status: message });
        }).then(function () { ui.busy(button, false); });
      });
      section.appendChild(form);
    }
    function load(user) {
      var token = ++generation;
      I.clear(section);
      if (!user) return;
      section.appendChild(el("p", {}, t("Loading…")));
      I.api.get("/me/membership").then(function (res) {
        if (token === generation) render(res.application, user);
      }, function (err) {
        if (token !== generation) return;
        I.clear(section);
        section.appendChild(el("p", { role: "alert" }, I.errorText(err)));
        var retry = el("button", { type: "button", "class": "btn btn--o" }, t("Try again"));
        retry.addEventListener("click", function () { load(user); });
        section.appendChild(retry);
      });
    }
    I.live().then(function (ok) {
      if (!ok) return;
      return I.whenUser().then(function (user) { load(user); I.api.session.onChange(load); });
    });
  });
})();
