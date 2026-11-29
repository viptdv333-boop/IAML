(function () {
  "use strict";
  var I = window.IAML, A = I.admin, h = A.h;
  A.membershipView = function (root) {
    var dead = false, offset = 0;
    var holder = h("div");
    root.appendChild(holder);
    function load() {
      A.clear(holder);
      holder.appendChild(A.loading());
      I.api.get("/admin/membership", { limit: 30, offset: offset }).then(function (res) {
        if (dead) return;
        A.clear(holder);
        holder.appendChild(h("p", { text: "Pending applications appear first. Approved applicants are organization members." }));
        res.items.forEach(function (item) {
          var card = h("section", { class: "membership-card" });
          card.appendChild(h("h2", { text: item.first_name + " " + item.last_name }));
          card.appendChild(h("p", { text: item.email + " · " + item.status }));
          [
            ["Date of birth", item.birth_date], ["Education", item.education],
            ["Academic degree", item.has_degree ? item.degree : "None"],
            ["Employment history by year", item.work_history]
          ].forEach(function (entry) {
            card.appendChild(h("h3", { text: entry[0] }));
            card.appendChild(h("p", { style: "white-space:pre-wrap;overflow-wrap:anywhere", text: entry[1] }));
          });
          if (item.status === "pending") {
            var noteId = A.uid("review-note");
            var note = h("textarea", { id: noteId, maxlength: "2000", rows: "3" });
            card.appendChild(h("label", { for: noteId, text: "Review note (visible to the applicant)" }));
            card.appendChild(note);
            var buttons = [];
            function review(status) {
              buttons.forEach(function (b) { b.disabled = true; });
              I.api.post("/admin/membership/" + item.id + "/review", { status: status, review_note: note.value.trim() }).then(load, function (err) {
                if (!dead) card.appendChild(h("p", { role: "alert", text: A.errText(err) }));
                buttons.forEach(function (b) { b.disabled = false; });
              });
            }
            buttons.push(A.btn("Approve membership", { kind: "primary", onClick: function () { review("approved"); } }));
            buttons.push(A.btn("Decline application", { kind: "secondary", onClick: function () { review("rejected"); } }));
            card.appendChild(h("div", { class: "actions" }, buttons));
          } else if (item.review_note) card.appendChild(h("p", { text: item.review_note }));
          holder.appendChild(card);
        });
        if (!res.items.length) holder.appendChild(h("p", { text: "No membership applications." }));
        holder.appendChild(A.btn("Previous", { disabled: offset === 0, onClick: function () { offset = Math.max(0, offset - 30); load(); } }));
        holder.appendChild(A.btn("Next", { disabled: offset + 30 >= res.total, onClick: function () { offset += 30; load(); } }));
      }, function (err) {
        if (!dead) { A.clear(holder); holder.appendChild(A.errorState(err, load)); }
      });
    }
    load();
    return function () { dead = true; };
  };
})();
