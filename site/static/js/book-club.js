(function () {
  "use strict";

  function refresh() {
    var now = Date.now();
    document.querySelectorAll("[data-book-club-selection]").forEach(function (selection) {
      selection.querySelectorAll("[data-book-club-end]").forEach(function (date) {
        date.hidden = Date.parse(date.dataset.bookClubEnd) <= now;
      });
      selection.hidden = !selection.querySelector("[data-book-club-end]:not([hidden])");
    });
  }

  refresh();
  window.setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
})();
