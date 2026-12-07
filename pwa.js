/**
 * 《爆爆膜 Online》PWA 加入主畫面引導（pwa.js）
 * 支援 Android Chrome 一鍵安裝、iOS Safari 加入主畫面指引，以及 LINE／FB／IG 內建瀏覽器提示。
 */
(function () {
  'use strict';

  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var isLine = /\bLine\//i.test(ua);
  var isInApp = isLine || /FBAN|FBAV|FB_IAB|Instagram|MicroMessenger/i.test(ua);
  var KEY = 'bbm-a2hs-later';
  var SNOOZE_MS = 3 * 86400000;
  var deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    var btn = document.querySelector('#bbm-a2hs .a2go');
    if (btn) btn.hidden = false;
  });

  window.addEventListener('appinstalled', function () {
    closePrompt(true);
  });

  function isSnoozed() {
    try {
      return Date.now() - (Number(localStorage.getItem(KEY)) || 0) < SNOOZE_MS;
    } catch (e) {
      return false;
    }
  }

  function closePrompt(saveSnooze) {
    var el = document.getElementById('bbm-a2hs');
    if (el) {
      el.classList.remove('on');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }
    if (saveSnooze !== false) {
      try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
    }
  }

  function buildSteps() {
    if (isInApp) {
      var how = isLine ? '點下方按鈕用手機預設瀏覽器開啟' : '點右上角「⋯」選「在瀏覽器中開啟」';
      return '<p class="a2why">目前在 App 內建瀏覽器開啟，無法安裝全螢幕 PWA。</p>'
        + '<ol><li>' + how + '</li><li>開啟後再依提示加入主畫面</li></ol>'
        + (isLine ? '<button class="btn btn-small a2ext" type="button">用瀏覽器開啟</button>' : '');
    }
    if (isIOS) {
      return '<ol>'
        + '<li>點 Safari 下方的「分享」按鈕 ⬆</li>'
        + '<li>往下滑選擇「加入主畫面」＋</li>'
        + '<li>從主畫面開啟即可全螢幕＋搖桿暢玩！</li></ol>';
    }
    return '<ol>'
      + '<li>點瀏覽器右上角選單 ⋮</li>'
      + '<li>選擇「安裝應用程式」或「加到主畫面」</li>'
      + '<li>之後從桌面圖示開啟即可全螢幕遊玩！</li></ol>'
      + '<button class="btn btn-small a2go" type="button"' + (deferredPrompt ? '' : ' hidden') + '>一鍵安裝到主畫面</button>';
  }

  function showPrompt() {
    if (document.getElementById('bbm-a2hs')) return;
    var titleScreen = document.getElementById('screen-title');
    if (!titleScreen || titleScreen.classList.contains('hidden')) return;

    var el = document.createElement('div');
    el.id = 'bbm-a2hs';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '加入主畫面');
    el.innerHTML =
      '<button class="a2x" type="button" aria-label="關閉">×</button>' +
      '<div class="a2hd">' +
        '<img src="icon-192.png" alt="爆爆膜">' +
        '<div><b>把《爆爆膜》加入主畫面</b><span>全螢幕橫向遊玩・內建虛擬搖桿・離線秒開</span></div>' +
      '</div>' +
      buildSteps() +
      '<button class="a2later" type="button">稍後再說</button>';

    document.body.appendChild(el);
    el.querySelector('.a2x').onclick = function () { closePrompt(true); };
    el.querySelector('.a2later').onclick = function () { closePrompt(true); };

    var goBtn = el.querySelector('.a2go');
    if (goBtn) {
      goBtn.onclick = function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function (r) {
          if (r && r.outcome === 'accepted') closePrompt(true);
        }).catch(function () {});
        deferredPrompt = null;
        goBtn.hidden = true;
      };
    }

    var extBtn = el.querySelector('.a2ext');
    if (extBtn) {
      extBtn.onclick = function () {
        var u = new URL(location.href);
        u.searchParams.set('openExternalBrowser', '1');
        location.href = u.href;
      };
    }

    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.add('on'); });
    });
  }

  function init() {
    if (standalone || !(isIOS || isAndroid) || isSnoozed()) return;
    setTimeout(showPrompt, 1600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.BBM_PWA = { show: showPrompt, standalone: standalone };
})();
