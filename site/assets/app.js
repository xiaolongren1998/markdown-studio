/* Markdown Studio — 站点共用交互（无外部依赖） */
(function () {
  'use strict';

  var STORE_KEY = 'md-studio-theme';
  var media = window.matchMedia('(prefers-color-scheme: dark)');

  function stored() {
    try {
      var v = localStorage.getItem(STORE_KEY);
      return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function save(mode) {
    try { localStorage.setItem(STORE_KEY, mode); } catch (e) { /* storage unavailable */ }
  }

  function resolved(mode) {
    return mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
  }

  function apply(mode) {
    document.documentElement.setAttribute('data-theme', resolved(mode));
    var btn = document.getElementById('theme-toggle');
    if (btn) {
      var label = mode === 'system' ? '跟随系统' : mode === 'light' ? '浅色' : '深色';
      btn.textContent = mode === 'dark' ? '☾' : mode === 'light' ? '☀' : '◐';
      btn.setAttribute('title', '主题：' + label + '（点击切换）');
      btn.setAttribute('aria-label', '主题：' + label + '，点击切换');
    }
  }

  var mode = stored();
  apply(mode);

  // 避免首屏闪白：脚本在 body 末尾执行，此处仅同步一次系统主题变化
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', function () { if (stored() === 'system') apply('system'); });
  }

  var toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var order = ['system', 'light', 'dark'];
      mode = order[(order.indexOf(stored()) + 1) % order.length];
      save(mode);
      apply(mode);
    });
  }

  // 当前页导航高亮
  var page = document.body.getAttribute('data-page');
  if (page) {
    var links = document.querySelectorAll('.nav a[data-page]');
    for (var i = 0; i < links.length; i += 1) {
      if (links[i].getAttribute('data-page') === page) {
        links[i].classList.add('current');
        links[i].setAttribute('aria-current', 'page');
      }
    }
  }

  // 功能页：分类筛选 + 卡片下钻
  var chips = document.querySelectorAll('.chip[data-filter]');
  var cards = document.querySelectorAll('.feature-card[data-group]');
  if (chips.length && cards.length) {
    function filter(group) {
      for (var j = 0; j < cards.length; j += 1) {
        var match = group === 'all' || cards[j].getAttribute('data-group') === group;
        cards[j].hidden = !match;
        if (!match) cards[j].setAttribute('aria-expanded', 'false');
      }
    }
    for (var c = 0; c < chips.length; c += 1) {
      chips[c].addEventListener('click', function () {
        for (var k = 0; k < chips.length; k += 1) {
          chips[k].classList.remove('active');
          chips[k].setAttribute('aria-pressed', 'false');
        }
        this.classList.add('active');
        this.setAttribute('aria-pressed', 'true');
        filter(this.getAttribute('data-filter'));
      });
    }
    for (var d = 0; d < cards.length; d += 1) {
      cards[d].addEventListener('click', function () {
        var open = this.getAttribute('aria-expanded') === 'true';
        this.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
      cards[d].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.click();
        }
      });
    }
  }
})();
