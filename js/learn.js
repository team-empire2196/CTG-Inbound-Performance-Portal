/* learn.js - LEARNING MODALITY: training videos / materials for EVERYONE (admin, supervisor, agent).
 * The list lives in data/learning.json (no PII, safe to publish). Items are added by committing:
 *   - kind "file":    an .mp4 in the videos/ folder of this repo  -> plays inside the portal
 *   - kind "youtube": a YouTube link (e.g. https://youtu.be/XXXXXXXXXXX) -> embedded player
 *   - kind "link":    any https link (PDF, Drive, docs) -> opens in a new tab
 * The page is read-only for everyone; new videos ship through a git commit of learning.json (+ the file).
 */
(function () {
  'use strict';
  var G = window.GX, esc = G.esc, $ = G.$, toast = G.toast;
  var q = '', items = null, err = '';

  function ytId(src) {
    var m = String(src || '').match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/) || String(src || '').match(/^([\w-]{11})$/);
    return m ? m[1] : '';
  }
  function kindBadge(it) {
    if (it.kind === 'file') return '<span class="chip g">' + (it.drive ? 'Drive video' : 'Portal video') + '</span>';
    if (it.kind === 'youtube') return '<span class="chip r">YouTube</span>';
    return '<span class="chip c">Link</span>';
  }
  function openItem(it) {
    if (it.kind === 'file') {
      G.modal('<h3>' + esc(it.title) + '</h3>' +
        '<video controls playsinline preload="metadata" style="width:100%;aspect-ratio:16/9;background:#000;border-radius:12px;margin-top:10px" src="' + esc(it.src) + '"></video>' +
        (it.desc ? '<p class="sm mut" style="margin-top:10px">' + esc(it.desc) + '</p>' : '') +
        '<p class="sm mut" style="margin-top:6px">Tap the video to play. On mobile data, Wi-Fi is better.' +
        (it.drive ? ' Not playing? <a href="https://drive.google.com/file/d/' + esc(it.drive) + '/view" target="_blank" rel="noopener">Open in Drive &#8599;</a>' : '') + '</p>', 'wide');
      return;
    }
    if (it.kind === 'youtube') {
      var id = ytId(it.src);
      if (!id) { toast('This YouTube link could not be read.', 'err'); return; }
      G.modal('<h3>' + esc(it.title) + '</h3>' +
        '<div style="margin-top:10px;width:100%;aspect-ratio:16/9"><iframe src="https://www.youtube-nocookie.com/embed/' + esc(id) + '" title="' + esc(it.title) + '" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen style="width:100%;height:100%;border:0;border-radius:12px"></iframe></div>' +
        (it.desc ? '<p class="sm mut" style="margin-top:10px">' + esc(it.desc) + '</p>' : ''), 'wide');
      return;
    }
    if (/^https:\/\//i.test(it.src || '')) window.open(it.src, '_blank', 'noopener');
    else toast('Only https links are supported for link items.', 'err');
  }
  function listHtml() {
    var list = (items || []).filter(function (it) {
      if (!q) return true;
      return ((it.title || '') + ' ' + (it.desc || '')).toLowerCase().indexOf(q.toLowerCase()) >= 0;
    });
    if (!items || !items.length) return '<div class="banner info">No videos published yet. The first lessons are coming soon - check this page again!</div>';
    if (!list.length) return '<div class="banner info">Nothing matches "' + esc(q) + '".</div>';
    return list.map(function (it) {
      return '<button class="tile" data-learn="' + esc(String(it.id)) + '"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">' +
        '<h3>' + esc(it.title || 'Untitled') + '</h3>' + kindBadge(it) + '</div>' +
        (it.desc ? '<p class="sm mut">' + esc(it.desc) + '</p>' : '') +
        (it.date ? '<p class="sm mut">' + esc(it.date) + '</p>' : '') +
        '<p style="color:var(--p6);font-weight:700;margin-top:2px">&#9654; ' + (it.kind === 'link' ? 'Open' : 'Watch') + '</p></button>';
    }).join('');
  }

  G.pages.learn = async function () {
    if (items == null) {
      try {
        var d = await G.fetchJson('data/learning.json');
        items = (d && Array.isArray(d.items)) ? d.items : [];
        err = '';
      } catch (e) { items = []; err = 'The learning list could not be loaded (' + e.message + ').'; }
    }
    return '<div class="page-title"><h2>Learning Modality</h2></div>' +
      '<p class="sm mut">Training videos and materials for everyone - watch right here in the portal.</p>' +
      (err ? '<div class="banner bad">' + esc(err) + '</div>' : '') +
      '<div class="f" style="max-width:420px;margin-top:10px"><label>Search<input id="lnQ" placeholder="Search by title or topic" value="' + esc(q) + '"></label></div>' +
      '<div id="lnList" class="tiles" style="margin-top:12px">' + listHtml() + '</div>' +
      '<p class="sm mut" style="margin-top:14px">New videos are added here by the admin. Watch in the app, or tap a link to open it separately.</p>';
  };

  document.addEventListener('input', function (e) {
    if (e.target.id === 'lnQ') { q = e.target.value; var l = $('#lnList'); if (l) l.innerHTML = listHtml(); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-learn]');
    if (!b || !items) return;
    var it = items.filter(function (x) { return String(x.id) === b.getAttribute('data-learn'); })[0];
    if (it) openItem(it);
  });
})();
