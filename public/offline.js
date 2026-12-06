document.addEventListener('DOMContentLoaded', function () {
  var btn = document.getElementById('retry-btn');
  if (btn) {
    btn.addEventListener('click', function () {
      window.location.reload();
    });
  }
});
