/* apk.js - the "APK" button (top right of the login page and of every header).
 * Tap -> downloads the Android app file from config.json "apkUrl" (default app/Genex-CTG.apk) if that file has been uploaded.
 * If the file is not there yet it offers the Chrome "Install app" (PWA) instead, or shows the 3 install steps. */
(function () {
  'use strict';
  var G = window.GX || (window.GX = {}), deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
  function say(html) {
    if (G.modal) { var m = G.modal(html + '<p style="text-align:right;margin:14px 0 0"><button class="btn primary" id="apkOk">OK</button></p>'); var b = m.querySelector('#apkOk'); if (b) b.onclick = G.closeModal; }
    else alert(html.replace(/<[^>]+>/g, ' '));
  }
  async function click() {
    var url = (G.cfg && G.cfg.apkUrl) || 'app/Genex-CTG.apk';
    try {
      var r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      if (r.ok && !/text\/html/i.test(r.headers.get('content-type') || '')) {
        var a = document.createElement('a'); a.href = url; a.download = 'Genex-CTG.apk'; document.body.appendChild(a); a.click(); a.remove();
        return;
      }
    } catch (e) { /* offline or not found: fall through */ }
    if (deferred) { deferred.prompt(); try { await deferred.userChoice; } catch (e) {} deferred = null; return; }
    say('<h3>Install the Android app</h3><p>The APK file is not uploaded on this site yet, so you can install the app straight from Chrome:</p>' +
      '<ol style="padding-left:20px;line-height:1.7"><li>Open this site in <b>Chrome</b> on your Android phone.</li><li>Tap the <b>three dots</b> (top right).</li><li>Tap <b>Install app</b> (or <i>Add to Home screen</i>).</li></ol>' +
      '<p class="sm" style="color:var(--mut)">Admin: to make the APK download button work, put the APK file at <code>app/Genex-CTG.apk</code> in the site (see README).</p>');
  }
  G.apkClick = click;
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-apk]'); if (t) { e.preventDefault(); click(); } });
})();
