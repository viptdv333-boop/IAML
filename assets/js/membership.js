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
      function history(key, title, nameLabel, detailsLabel, legacy) {
        var group = el("fieldset", { "class": "membership-history" }, el("legend", {}, title));
        var rows = el("div", { "class": "membership-history__rows" });
        var entries = [], count = 0;
        if (!data[key] && legacy) group.appendChild(el("p", { "class": "field-hint" }, t("Previously submitted text"), ": ", legacy));
        group.appendChild(rows);
        function add(value) {
          value = value || {};
          var prefix = key + "-" + (++count);
          var row = el("div", { "class": "membership-history__row" });
          function input(keyName, label, type, max) {
            var id = prefix + "-" + keyName;
            var control = el(type === "textarea" ? "textarea" : "input", {
              id: id, type: type === "textarea" ? null : type, name: id, maxlength: max || null,
              rows: type === "textarea" ? 3 : null
            });
            control.value = value[keyName] == null ? "" : value[keyName];
            row.appendChild(el("div", { "class": "field" }, el("label", { "for": id }, label), control));
            return control;
          }
          var name = input("name", nameLabel, "text", 300);
          name.required = true;
          var start = input("start_year", t("Start year"), "number");
          var end = input("end_year", t("End year"), "number");
          start.required = true;
          start.min = end.min = "1900";
          start.max = end.max = String(new Date().getUTCFullYear());
          var currentId = prefix + "-current";
          var current = el("input", { id: currentId, type: "checkbox" });
          current.checked = value.end_year == null && value.start_year != null;
          row.appendChild(el("label", { "for": currentId }, current, t("To present")));
          function years() {
            end.disabled = current.checked;
            end.required = !current.checked;
            if (current.checked) end.value = "";
            end.min = start.value || "1900";
          }
          current.addEventListener("change", years);
          start.addEventListener("input", years);
          years();
          var details = input("details", detailsLabel, "textarea", 2000);
          var remove = el("button", { type: "button", "class": "btn btn--o" }, t("Remove place"));
          var entry = { row: row, remove: remove, read: function () {
            return { name: name.value.trim(), start_year: Number(start.value), end_year: current.checked ? null : Number(end.value), details: details.value.trim() };
          } };
          remove.addEventListener("click", function () {
            entries.splice(entries.indexOf(entry), 1);
            row.remove();
            refresh();
          });
          row.appendChild(remove);
          rows.appendChild(row);
          entries.push(entry);
          refresh();
        }
        var addButton = el("button", { type: "button", "class": "btn btn--o" }, t("Add place"));
        function refresh() {
          entries.forEach(function (entry) { entry.remove.disabled = entries.length === 1; });
          addButton.disabled = entries.length >= 30;
        }
        addButton.addEventListener("click", function () { add(); entries[entries.length - 1].row.querySelector("input").focus(); });
        group.appendChild(addButton);
        (data[key] && data[key].length ? data[key] : [{}]).forEach(add);
        form.appendChild(group);
        return function () { return entries.map(function (entry) { return entry.read(); }); };
      }
      var education = history("education_entries", t("Places of study"), t("Educational institution"), t("Education (free text)"), data.education);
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
      var work = history("work_entries", t("Employment history by year"), t("Organization"), t("Position and work details"), data.work_history);
      form.appendChild(el("p", { "class": "field-hint" }, t("This questionnaire is visible only to you and administrators.")));
      var button = el("button", { type: "submit", "class": "btn btn--p" }, t("Submit membership application"));
      var message = el("p", { "class": "cform__msg", "aria-live": "polite" });
      form.appendChild(button);
      form.appendChild(message);
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (button.disabled || !form.reportValidity()) return;
        var request = {}, token = generation;
        ["first_name", "last_name", "birth_date", "degree"].forEach(function (key) { request[key] = form.elements[key].value.trim(); });
        request.education_entries = education();
        request.work_entries = work();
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
