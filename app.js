/* 부산·경남 신규 업장 지도 — app logic
   지도: Leaflet 1.9.4 + OpenStreetMap 타일 + leaflet.markercluster (무료·키 없음)
   데이터: window.MAP_DATA (data.js, sync_data.py 로 동기화) */
(function () {
  'use strict';

  /* ---------------- data ---------------- */
  var RAW = window.MAP_DATA || { permits: [], fran: [], base: '' };
  var P = (RAW.permits || []).map(function (o) { o.kind = 'permit'; return o; });
  var FR = (RAW.fran || []).map(function (o) { o.kind = 'fran'; return o; });
  P.sort(function (a, b) {
    return (a.date === b.date ? 0 : a.date < b.date ? 1 : -1) || String(a.name).localeCompare(String(b.name));
  });
  FR.sort(function (a, b) {
    return ((a.rank || 99) - (b.rank || 99)) || String(a.name).localeCompare(String(b.name));
  });

  var CATS = ['이자카야', '일식', '술집·포차', '펍·호프', '바', '한식·고기', '기타'];
  var CATVAR = {
    '이자카야': '--c-iza', '일식': '--c-jpn', '술집·포차': '--c-sul', '펍·호프': '--c-pub',
    '바': '--c-bar', '한식·고기': '--c-kor', '기타': '--c-etc'
  };
  var REGIONS = ['전체', '부산', '창원', '김해', '양산', '진주', '거제', '통영', '사천', '기타'];
  var FR_COLOR = '#e0731d';

  /* 지도 기본값 */
  var OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  var OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  var BACKUP_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
  var BACKUP_ATTR = OSM_ATTR + ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>';
  var SAT_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  var SAT_ATTR = 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community';
  var REFERRER = 'strict-origin-when-cross-origin';
  var CENTER = [35.18, 128.55];
  var MAX_ZOOM = 19;
  var FOCUS_ZOOM = 17;

  /* ---------------- elements ---------------- */
  function $(id) { return document.getElementById(id); }
  var el = {
    q: $('q'), searchBox: $('searchBox'), qClear: $('qClear'),
    tabPermit: $('tabPermit'), tabFran: $('tabFran'), tabPermitN: $('tabPermitN'), tabFranN: $('tabFranN'),
    rowRegion: $('rowRegion'), rowCat: $('rowCat'),
    mapsec: $('mapsec'), map: $('map'), mapLoading: $('mapLoading'), mapFallback: $('mapFallback'),
    fbMap: $('fbMap'), fbTitle: $('fbTitle'), fbDesc: $('fbDesc'),
    btnZoomIn: $('btnZoomIn'), btnZoomOut: $('btnZoomOut'), btnMapType: $('btnMapType'),
    btnMyLoc: $('btnMyLoc'), btnFit: $('btnFit'),
    legend: $('legend'), cards: $('cards'), listCount: $('listCount'), baseDate: $('baseDate'),
    scrim: $('scrim'), sheet: $('sheet'), sheetClose: $('sheetClose'), sheetTitle: $('sheetTitle'),
    sheetBadges: $('shBadges'), sheetBody: $('sheetBody'), toast: $('toast')
  };

  var state = { tab: 'permit', region: '전체', cat: '전체', q: '', selId: null, list: [], num: {}, sheetStaff: '' };
  var km = {
    ready: false, map: null, clusterer: null, markers: [],
    baseLayer: null, satLayer: null, mode: 'normal',
    myMarker: null, reason: '', tileErrors: 0, backupUsed: false, loadHideTid: 0
  };
  var CATCOLOR = {};

  /* ---------------- utils ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function closest(node, sel) {
    while (node && node !== document) {
      if (node.nodeType === 1 && node.matches && node.matches(sel)) return node;
      node = node.parentNode;
    }
    return null;
  }
  function md(dateStr) {
    var p = String(dateStr || '').split('-');
    return p.length >= 3 ? p[1] + '.' + p[2] : String(dateStr || '');
  }
  function readCatColors() {
    var cs = getComputedStyle(document.documentElement);
    CATS.forEach(function (c) { CATCOLOR[c] = (cs.getPropertyValue(CATVAR[c]) || '').trim() || '#8b929d'; });
  }
  function catColor(it) {
    if (it.kind === 'fran') return FR_COLOR;
    return CATCOLOR[it.cat] || CATCOLOR['기타'] || '#8b929d';
  }
  function regionChip(it) {
    var g = it.group || '';
    if (g === '부산' || g === '창원' || g === '김해' || g === '양산' || g === '진주') return g;
    var reg = it.region || '';
    if (reg.indexOf('거제') >= 0) return '거제';
    if (reg.indexOf('통영') >= 0) return '통영';
    if (reg.indexOf('사천') >= 0) return '사천';
    return '기타';
  }
  function findById(id) {
    var all = P.concat(FR);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function baseList() { return state.tab === 'permit' ? P : FR; }
  function hay(it) {
    return [it.name, it.region, it.roadAddr, it.jibunAddr, it.addr, it.brand, it.item, it.stage, it.cat, it.type, it.group]
      .filter(Boolean).join(' ').toLowerCase();
  }
  function pass(it, skip) {
    if (state.q && hay(it).indexOf(state.q) < 0) return false;
    if (skip !== 'region' && state.region !== '전체' && regionChip(it) !== state.region) return false;
    if (skip !== 'cat' && state.cat !== '전체' && (it.cat || '기타') !== state.cat) return false;
    return true;
  }
  function current() { return baseList().filter(function (it) { return pass(it, null); }); }

  /* ---------------- links & copy text ---------------- */
  function cleanAddrForSearch(addr) {
    var s = (addr || '').trim();
    if (!s || s === '-') return '';
    if (/^미공개/.test(s)) {
      var m = s.match(/\(([^)]+)\)/);
      return (m && m[1]) ? m[1].replace(/일대|추정|상세\s*미공개/g, '').trim() : '';
    }
    s = s.split('—')[0].split(',')[0];
    s = s.replace(/\([^)]*\)/g, '').replace(/\s+(지하\s*\d+층|\d+층|\d+호|일부호?|B?\d+-\d+호).*$/i, '').trim();
    return s;
  }
  function naverStoreUrl(it) {
    return 'https://m.map.naver.com/search2/search.naver?query=' + encodeURIComponent((it.name + ' ' + (it.region || '')).trim());
  }
  function naverAddrUrl(addr, fallback) {
    var q = cleanAddrForSearch(addr) || (fallback || '').trim();
    return 'https://m.map.naver.com/search2/search.naver?query=' + encodeURIComponent(q);
  }
  function kakaoMapUrl(it) {
    return 'https://map.kakao.com/link/map/' + encodeURIComponent(it.name) + ',' + it.lat + ',' + it.lng;
  }
  function kakaoRouteUrl(it) {
    return 'https://map.kakao.com/link/to/' + encodeURIComponent(it.name) + ',' + it.lat + ',' + it.lng;
  }
  function googleMapUrl(it) {
    return 'https://www.google.com/maps/search/?api=1&query=' + it.lat + ',' + it.lng;
  }
  function telHref(phone) { return 'tel:' + String(phone || '').replace(/[^0-9+]/g, ''); }

  function buildStaffText(it) {
    var lines = [];
    if (it.kind === 'permit') {
      lines.push('[오픈 예정으로 보이는 곳 방문해서 전화번호 확보하기] ' + it.name + ' (' + (it.cat || '기타') + ')');
      lines.push('• 지역/일자: ' + it.region + ' · ' + md(it.date));
      if (it.sqm) lines.push('• 면적: ' + it.sqm + '㎡ (' + it.pyeong + '평)');
      if (it.phone) lines.push('• 연락처: ' + it.phone);
      lines.push('• 주소: ' + (it.roadAddr || it.jibunAddr || '-'));
    } else {
      lines.push('[프랜차이즈 · 오픈 예정으로 보이는 곳 방문해서 전화번호 확보하기] ' + it.name + ' (' + (it.badge || '') + ')');
      lines.push('• 업종/지역: ' + (it.item || it.cat || '') + ' · ' + it.region);
      if (it.phone) lines.push('• 연락처: ' + it.phone);
      lines.push('• 예정지: ' + (it.addr || '-'));
      if (it.note) lines.push('• 참고: ' + it.note);
    }
    var rawAddr = it.kind === 'permit' ? (it.roadAddr || it.jibunAddr || '') : (it.addr || '');
    lines.push('• 네이버지도: ' + naverAddrUrl(rawAddr, it.region));
    return lines.join('\n');
  }

  /* ---------------- toast & clipboard ---------------- */
  var toastTid = 0;
  function showToast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('on');
    clearTimeout(toastTid);
    toastTid = setTimeout(function () { el.toast.classList.remove('on'); }, 2000);
  }
  function selectText(node) {
    if (!node) return;
    try {
      var range = document.createRange();
      range.selectNodeContents(node);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }
  function copyText(text, previewEl) {
    function ok() { showToast('복사 완료! 담당자분께 바로 붙여넣기 하세요'); }
    function fail() { selectText(previewEl); showToast('전체 선택됐어요 — 길게 눌러 복사해 주세요'); }
    function legacy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var done = document.execCommand('copy');
        document.body.removeChild(ta);
        if (done) ok(); else fail();
      } catch (e) { fail(); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, legacy);
    } else {
      legacy();
    }
  }

  /* ---------------- chips ---------------- */
  function chipHTML(val, label, active, n, color, disabled) {
    return '<button type="button" class="chip' + (active ? ' on' : '') + '" data-v="' + esc(val) + '"' +
      (disabled ? ' disabled' : '') + '>' +
      (color ? '<i style="--cc:' + color + '"></i>' : '') +
      esc(label) + (n == null ? '' : ' <em>' + n + '</em>') + '</button>';
  }
  function renderChips() {
    var b = baseList();
    var htmlR = REGIONS.map(function (r) {
      var n = b.filter(function (i) { return pass(i, 'region') && (r === '전체' || regionChip(i) === r); }).length;
      return chipHTML(r, r, state.region === r, n, null, n === 0 && state.region !== r);
    }).join('');
    el.rowRegion.innerHTML = '<span class="lab">지역</span>' + htmlR;

    var htmlC = ['전체'].concat(CATS).map(function (c) {
      var n = c === '전체'
        ? b.filter(function (i) { return pass(i, 'cat'); }).length
        : b.filter(function (i) { return pass(i, 'cat') && (i.cat || '기타') === c; }).length;
      return chipHTML(c, c, state.cat === c, n, c === '전체' ? null : 'var(' + CATVAR[c] + ')', n === 0 && state.cat !== c);
    }).join('');
    el.rowCat.innerHTML = '<span class="lab">업종</span>' + htmlC;
  }

  /* ---------------- legend ---------------- */
  function renderLegend() {
    var b = baseList();
    var html = '';
    if (state.tab === 'fran') {
      html = '<span class="lg" style="--cc:' + FR_COLOR + '"><i></i>프랜차이즈 <b>' + b.length + '</b></span>';
    } else {
      CATS.forEach(function (c) {
        var n = b.filter(function (i) { return (i.cat || '기타') === c; }).length;
        if (!n) return;
        html += '<span class="lg" style="--cc:var(' + CATVAR[c] + ')"><i></i>' + esc(c) + ' <b>' + n + '</b></span>';
      });
    }
    el.legend.innerHTML = html;
  }

  /* ---------------- list ---------------- */
  function dateText(it) {
    if (it.kind === 'fran') return it.badge || it.stage || '';
    var txt = md(it.date);
    var p = String(it.date || '').split('-');
    if (p.length >= 3) txt = p[0] + '.' + p[1] + '.' + p[2];
    if (typeof it.daysAgo === 'number') txt += ' (' + (it.daysAgo === 0 ? '오늘' : it.daysAgo + '일 전') + ')';
    return txt;
  }
  function cardHTML(it, n) {
    var color = catColor(it);
    var meta = '<span class="pill cat" style="--cc:' + color + '">' + esc(it.cat || '기타') + '</span>';
    if (it.kind === 'fran') {
      meta += '<span class="pill fran">프랜차이즈 · 오픈예정</span>';
      meta += '<span class="meta-t">' + esc(it.region || '') + '</span>';
      meta += '<span class="meta-t">' + esc(it.badge || '') + '</span>';
    } else {
      meta += '<span class="meta-t">' + esc(it.region || '') + '</span>';
      meta += '<span class="meta-t">· ' + esc(md(it.date)) + (typeof it.daysAgo === 'number' ? ' · ' + (it.daysAgo === 0 ? '오늘' : it.daysAgo + '일 전') : '') + '</span>';
    }
    var addr = it.kind === 'fran' ? (it.addr || '') : (it.roadAddr || it.jibunAddr || '');
    return '<button type="button" class="lcard' + (state.selId === it.id ? ' sel' : '') + '" data-id="' + esc(it.id) + '">' +
      '<div class="lc-top"><span class="lc-num" style="background:' + color + '">' + n + '</span>' +
      '<span class="lc-name">' + esc(it.name) + '</span><span class="lc-go" aria-hidden="true">›</span></div>' +
      '<div class="lc-meta">' + meta + '</div>' +
      '<div class="lc-addr" title="' + esc(addr) + '">' + esc(addr || '-') + '</div>' +
      '</button>';
  }
  function renderList() {
    var list = current();
    state.list = list;
    state.num = {};
    list.forEach(function (it, i) { state.num[it.id] = i + 1; });
    var total = baseList().length;
    el.listCount.textContent = '목록 ' + list.length + '곳' + (list.length !== total ? ' / 전체 ' + total + '곳' : '');
    if (!list.length) {
      el.cards.innerHTML = '<div class="empty"><strong>조건에 맞는 업장이 없어요</strong>' +
        '검색어나 필터를 바꿔 보세요.<br>' +
        '<button type="button" class="act reset" id="btnReset">검색·필터 초기화</button></div>';
      return;
    }
    el.cards.innerHTML = list.map(function (it) { return cardHTML(it, state.num[it.id]); }).join('');
  }
  function highlightListCard() {
    var cards = el.cards.querySelectorAll('.lcard');
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('sel', cards[i].getAttribute('data-id') === state.selId);
    }
  }

  /* ---------------- fallback map (CDN 미로드 / 오프라인) ---------------- */
  function setControlsOff(off) {
    [el.btnZoomIn, el.btnZoomOut, el.btnMapType, el.btnMyLoc, el.btnFit].forEach(function (b) {
      if (b) b.classList.toggle('off', !!off);
    });
  }
  function showFallback(reason, detail) {
    km.ready = false;
    km.reason = reason || 'load-failed';
    el.mapLoading.hidden = true;
    el.mapFallback.hidden = false;
    el.map.style.visibility = 'hidden';
    setControlsOff(true);
    el.fbTitle.textContent = '지도를 불러오지 못했어요';
    el.fbDesc.textContent = (navigator.onLine === false ? '오프라인 상태예요. ' : '') +
      '인터넷 연결을 확인한 뒤 새로고침해 주세요. 지금은 개략 위치 미리보기예요.';
    renderFallbackPins();
    if (detail) {
      try { console.warn('[permit-map] fallback:', reason, detail); } catch (e) {}
    }
  }
  function renderFallbackPins() {
    var svg = el.fbMap;
    if (!svg) return;
    var w = el.mapsec.clientWidth || 400;
    var h = el.mapsec.clientHeight || 320;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    var list = state.list || [];

    var grid = '';
    for (var gx = 14; gx < w; gx += 44) {
      grid += '<line x1="' + gx + '" y1="0" x2="' + gx + '" y2="' + h + '" stroke="#ffffff" stroke-opacity=".5" stroke-width="1"/>';
    }
    for (var gy = 12; gy < h; gy += 44) {
      grid += '<line x1="0" y1="' + gy + '" x2="' + w + '" y2="' + gy + '" stroke="#ffffff" stroke-opacity=".5" stroke-width="1"/>';
    }
    if (!list.length) {
      svg.innerHTML = grid + '<text x="' + (w / 2) + '" y="' + (h / 2 + 20) + '" text-anchor="middle" font-size="13" fill="#59626a">표시할 업장이 없어요</text>';
      return;
    }

    var lats = list.map(function (i) { return Number(i.lat); });
    var lngs = list.map(function (i) { return Number(i.lng); });
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
    var padTop = 104, padBottom = 50, padLeft = 24, padRight = 84;
    var cw = Math.max(60, w - padLeft - padRight);
    var ch = Math.max(60, h - padTop - padBottom);
    var spanLat = Math.max(maxLat - minLat, 0.02);
    var spanLng = Math.max(maxLng - minLng, 0.03);
    var LATK = 1.22;
    var scale = Math.min(cw / spanLng, ch / (spanLat * LATK));
    var ox = padLeft + (cw - spanLng * scale) / 2;
    var oy = padTop + (ch - spanLat * LATK * scale) / 2;
    function px(lng) { return ox + (lng - minLng) * scale; }
    function py(lat) { return oy + (maxLat - lat) * LATK * scale; }

    var pts = list.map(function (it, i) {
      return { it: it, n: state.num[it.id] || (i + 1), x: px(Number(it.lng)), y: py(Number(it.lat)) };
    });
    /* 가까운 핀은 번호가 겹치지 않게 살짝 밀어낸다 */
    for (var iter = 0; iter < 40; iter++) {
      for (var i = 0; i < pts.length; i++) {
        for (var j = i + 1; j < pts.length; j++) {
          var dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y;
          var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
          if (d < 27) {
            var push = (27 - d) / 2 + 0.4;
            var ux = dx / d, uy = dy / d;
            pts[i].x -= ux * push; pts[i].y -= uy * push;
            pts[j].x += ux * push; pts[j].y += uy * push;
          }
        }
      }
      pts.forEach(function (p) {
        p.x = Math.max(padLeft, Math.min(w - padRight, p.x));
        p.y = Math.max(padTop, Math.min(h - padBottom, p.y));
      });
    }

    var parts = [];
    pts.forEach(function (p) {
      var color = catColor(p.it);
      var isSel = p.it.id === state.selId;
      parts.push('<g class="fb-pin" data-id="' + esc(p.it.id) + '" transform="translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')">' +
        (isSel ? '<circle class="ring" r="18" fill="none" stroke="#1b2126" stroke-width="2" stroke-dasharray="4 3"/>' : '') +
        '<circle class="pin" r="13" fill="' + color + '" stroke="#fff" stroke-width="2"/>' +
        '<text y="4">' + p.n + '</text></g>');
    });
    svg.innerHTML = grid + parts.join('');
  }

  /* ---------------- leaflet map ---------------- */
  function pinDataUri(color, num) {
    var label = String(num);
    var fs = label.length > 1 ? 13 : 15;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46">' +
      '<path d="M18 2C9.7 2 3 8.7 3 17c0 11.2 15 26.5 15 26.5S33 28.2 33 17C33 8.7 26.3 2 18 2z" fill="' + color + '" stroke="#ffffff" stroke-width="2.5"/>' +
      '<text x="18" y="22.5" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="' + fs + '" font-weight="800" fill="#ffffff">' + label + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function onBaseTileError() {
    km.tileErrors += 1;
    if (km.tileErrors >= 4 && !km.backupUsed && km.ready) switchToBackupTiles();
  }
  function makeBaseLayer(url, attr) {
    var layer = L.tileLayer(url, {
      subdomains: url.indexOf('openstreetmap.org') >= 0 ? 'abc' : 'abcd',
      maxZoom: MAX_ZOOM,
      attribution: attr,
      referrerPolicy: REFERRER,
      crossOrigin: false,
      detectRetina: false
    });
    layer.on('tileerror', onBaseTileError);
    layer.on('tileload', hideLoadingSoon);
    return layer;
  }
  function hideLoadingSoon() {
    if (km.loadHideTid) { clearTimeout(km.loadHideTid); km.loadHideTid = 0; }
    el.mapLoading.hidden = true;
  }
  function switchToBackupTiles() {
    if (!km.ready || km.backupUsed) return;
    km.backupUsed = true;
    try { km.map.removeLayer(km.baseLayer); } catch (e) {}
    km.baseLayer = makeBaseLayer(BACKUP_URL, BACKUP_ATTR);
    if (km.mode === 'normal') km.baseLayer.addTo(km.map);
    showToast('기본 지도 서버가 원활하지 않아 대체 지도로 바꿨어요');
  }

  function initLeafletMap() {
    try {
      var hasCluster = typeof L.markerClusterGroup === 'function';
      km.map = L.map(el.map, {
        center: CENTER,
        zoom: 9,
        minZoom: 5,
        maxZoom: MAX_ZOOM,
        zoomControl: false,
        attributionControl: true,
        tap: true
      });
      km.map.attributionControl.setPrefix(false);

      km.baseLayer = makeBaseLayer(OSM_URL, OSM_ATTR);
      km.satLayer = L.tileLayer(SAT_URL, {
        maxZoom: MAX_ZOOM,
        attribution: SAT_ATTR,
        referrerPolicy: REFERRER,
        crossOrigin: false
      });
      km.baseLayer.addTo(km.map);
      km.mode = 'normal';

      if (hasCluster) {
        km.clusterer = L.markerClusterGroup({
          maxClusterRadius: 60,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          disableClusteringAtZoom: 15,
          zoomToBoundsOnClick: true,
          animate: true,
          iconCreateFunction: function (cluster) {
            var n = cluster.getChildCount();
            var size = n >= 10 ? 48 : 42;
            return L.divIcon({
              html: '<div class="cluster-in" style="width:' + size + 'px;height:' + size + 'px">' + n + '</div>',
              className: 'cluster-wrap',
              iconSize: L.point(size, size)
            });
          }
        });
        km.map.addLayer(km.clusterer);
      }

      km.ready = true;
      km.reason = '';
      el.mapFallback.hidden = true;
      el.map.style.visibility = 'visible';
      el.btnMapType.textContent = '위성';
      setControlsOff(false);
      renderMapItems(true);
      km.loadHideTid = setTimeout(function () { el.mapLoading.hidden = true; }, 1800);
      setTimeout(function () { try { km.map.invalidateSize(); } catch (e) {} }, 60);
    } catch (err) {
      showFallback('load-failed', err && err.message);
    }
  }

  function renderMapItems(refit) {
    if (!km.ready) {
      if (!el.mapFallback.hidden) renderFallbackPins();
      return;
    }
    var list = state.list || current();
    if (km.clusterer) km.clusterer.clearLayers();
    km.markers = [];
    var lg = km.clusterer || null;
    list.forEach(function (it, i) {
      if (!isFinite(Number(it.lat)) || !isFinite(Number(it.lng))) return;
      var color = catColor(it);
      var n = state.num[it.id] || (i + 1);
      var icon = L.icon({
        iconUrl: pinDataUri(color, n),
        iconSize: [36, 46],
        iconAnchor: [18, 44],
        className: 'kpin-icon'
      });
      var marker = L.marker([Number(it.lat), Number(it.lng)], { icon: icon, title: it.name, alt: it.name, keyboard: true });
      marker.on('click', function () { openDetail(it.id, 'marker'); });
      km.markers.push(marker);
    });
    if (lg) {
      if (km.markers.length) lg.addLayers(km.markers);
    } else {
      km.markers.forEach(function (m) { m.addTo(km.map); });
    }
    if (refit) fitAll();
  }

  function fitAll() {
    if (!km.ready) return;
    var list = state.list || [];
    if (!list.length) { km.map.setView(CENTER, 9, { animate: false }); return; }
    if (list.length === 1) {
      km.map.setView([Number(list[0].lat), Number(list[0].lng)], 16, { animate: false });
      return;
    }
    var pts = list.map(function (it) { return [Number(it.lat), Number(it.lng)]; });
    km.map.fitBounds(L.latLngBounds(pts), { padding: [34, 34], maxZoom: 11, animate: true, duration: 0.4 });
  }

  function focusItem(it) {
    if (!km.ready) {
      renderFallbackPins();
      return;
    }
    km.map.flyTo([Number(it.lat), Number(it.lng)], FOCUS_ZOOM, { duration: 0.55, easeLinearity: 0.25 });
  }

  function needMap() {
    if (km.ready) return true;
    showToast('지금은 지도를 사용할 수 없어요. 새로고침해 주세요.');
    return false;
  }

  function goMyLocation() {
    if (!needMap()) return;
    if (!navigator.geolocation) { showToast('이 기기에서 위치 기능을 사용할 수 없어요'); return; }
    showToast('내 위치를 찾는 중…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var ll = [pos.coords.latitude, pos.coords.longitude];
      km.map.setView(ll, 16, { animate: true });
      if (km.myMarker) { try { km.map.removeLayer(km.myMarker); } catch (e) {} }
      km.myMarker = L.circleMarker(ll, {
        radius: 8, color: '#ffffff', weight: 3, fillColor: '#186a4a', fillOpacity: 1
      }).addTo(km.map);
      km.myMarker.bindTooltip('내 위치', {
        permanent: true, direction: 'top', className: 'me-tip', offset: [0, -10]
      });
      showToast('내 위치로 이동했어요');
    }, function () {
      showToast('위치 권한을 허용해 주세요');
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }

  function setMapMode(mode) {
    if (!needMap()) return;
    if (mode === 'sat') {
      if (km.map.hasLayer(km.baseLayer)) km.map.removeLayer(km.baseLayer);
      km.satLayer.addTo(km.map);
      km.mode = 'sat';
      el.btnMapType.textContent = '일반';
      showToast('위성 지도로 전환했어요');
    } else {
      if (km.map.hasLayer(km.satLayer)) km.map.removeLayer(km.satLayer);
      km.baseLayer.addTo(km.map);
      if (km.baseLayer.bringToBack) km.baseLayer.bringToBack();
      km.mode = 'normal';
      el.btnMapType.textContent = '위성';
      showToast('일반 지도로 전환했어요');
    }
  }

  /* ---------------- bottom sheet ---------------- */
  function renderSheet(it) {
    var color = catColor(it);
    var badges = '<span class="pill cat" style="--cc:' + color + '">' + esc(it.cat || '기타') + '</span>';
    badges += it.kind === 'fran'
      ? '<span class="pill fran">프랜차이즈 · 오픈예정</span>'
      : '<span class="pill new">신규 인허가</span>';
    el.sheetBadges.innerHTML = badges;
    el.sheetTitle.textContent = it.name;

    var rows = '';
    function row(tag, val) {
      if (val == null || val === '') return;
      rows += '<div class="row"><span class="tag">' + esc(tag) + '</span><span class="val">' + val + '</span></div>';
    }
    function plain(s) { return esc(s).replace(/\n/g, '<br>'); }

    if (it.kind === 'permit') {
      var catVal = esc(it.cat || '기타');
      if (it.type && it.type !== it.cat) catVal += '<small>' + esc(it.type) + '</small>';
      row('업종', catVal);
      row('지역', esc(it.region || '-'));
      row('인허가일', esc(dateText(it)) + (it.isNew ? ' <small>최근 4일 신규</small>' : ''));
      row('면적', it.sqm != null ? esc(it.sqm + '㎡') + ' <small>' + esc(it.pyeong) + '평</small>' : '-');
      row('도로명', it.roadAddr ? plain(it.roadAddr) : '-');
      row('지번', it.jibunAddr ? plain(it.jibunAddr) : '-');
      if (it.phone) row('전화', esc(it.phone));
    } else {
      row('업종', esc(it.cat || '기타') + (it.brand ? ' <small>브랜드 · ' + esc(it.brand) + '</small>' : ''));
      row('지역', esc(it.region || '-'));
      row('오픈예정일', esc(it.badge || it.stage || '-'));
      if (it.stage && it.stage !== it.badge) row('단계', plain(it.stage));
      if (it.item) row('주요 메뉴', plain(it.item));
      if (it.addr) row('예정지', plain(it.addr));
      if (it.phone) row('전화', esc(it.phone));
      if (it.note) row('참고', plain(it.note));
      if (it.source) row('출처', plain(it.source));
    }

    var addrRaw = it.kind === 'permit' ? (it.roadAddr || it.jibunAddr || '') : (it.addr || '');
    var acts = '';
    acts += '<a class="act ka" id="lnkKakao" href="' + esc(kakaoMapUrl(it)) + '" target="_blank" rel="noopener">카카오맵</a>';
    acts += '<a class="act nv" id="lnkNaver" href="' + esc(naverAddrUrl(addrRaw, it.region)) + '" target="_blank" rel="noopener">네이버지도</a>';
    acts += '<a class="act" id="lnkGoogle" href="' + esc(googleMapUrl(it)) + '" target="_blank" rel="noopener">구글지도</a>';
    acts += '<a class="act" id="lnkRoute" href="' + esc(kakaoRouteUrl(it)) + '" target="_blank" rel="noopener">길찾기</a>';
    if (it.phone) acts += '<a class="act" id="lnkTel" href="' + esc(telHref(it.phone)) + '">전화</a>';
    if (it.kind === 'fran' && /^https:\/\//i.test(it.hp || '')) {
      acts += '<a class="act' + (it.phone ? '' : ' wide') + '" id="lnkHome" href="' + esc(it.hp) + '" target="_blank" rel="noopener">브랜드 홈페이지</a>';
    }
    var staff = buildStaffText(it);
    state.sheetStaff = staff;

    el.sheetBody.innerHTML =
      '<div class="sh-info">' + rows + '</div>' +
      '<div class="sh-acts">' + acts +
      '<button type="button" class="act copy wide" id="btnCopyStaff">담당자 전달문구 복사</button></div>' +
      '<div class="sh-preview-hd"><span>담당자 전달용 문구 (눌러서 복사)</span></div>' +
      '<div class="sh-preview" id="staffPreview" role="button" tabindex="0" title="눌러서 복사">' + esc(staff) + '</div>';
  }

  function showSheet() {
    el.scrim.classList.add('on');
    el.sheet.classList.add('on');
    el.scrim.setAttribute('aria-hidden', 'false');
    el.sheet.setAttribute('aria-hidden', 'false');
  }
  function closeSheet() {
    el.scrim.classList.remove('on');
    el.sheet.classList.remove('on');
    el.scrim.setAttribute('aria-hidden', 'true');
    el.sheet.setAttribute('aria-hidden', 'true');
    var had = state.selId;
    state.selId = null;
    highlightListCard();
    if (had && !km.ready && !el.mapFallback.hidden) renderFallbackPins();
  }
  function openDetail(id, source) {
    var it = findById(id);
    if (!it) return;
    state.selId = id;
    if (source === 'list') {
      focusItem(it);
    } else if (source === 'marker' && km.ready) {
      km.map.panTo([Number(it.lat), Number(it.lng)], { animate: true, duration: 0.35 });
    } else if (!km.ready && !el.mapFallback.hidden) {
      renderFallbackPins();
    }
    renderSheet(it);
    highlightListCard();
    showSheet();
  }

  /* ---------------- render all ---------------- */
  function renderAll(refit) {
    renderChips();
    renderList();
    renderLegend();
    renderMapItems(!!refit);
  }
  function setTab(tab) {
    if (state.tab === tab) return;
    state.tab = tab;
    state.region = '전체';
    state.cat = '전체';
    state.q = '';
    state.selId = null;
    el.q.value = '';
    el.searchBox.classList.remove('hasq');
    closeSheet();
    var isP = tab === 'permit';
    el.tabPermit.classList.toggle('on', isP);
    el.tabFran.classList.toggle('on', !isP);
    el.tabPermit.setAttribute('aria-selected', isP ? 'true' : 'false');
    el.tabFran.setAttribute('aria-selected', isP ? 'false' : 'true');
    renderAll(true);
  }
  function resetFilters() {
    state.region = '전체';
    state.cat = '전체';
    state.q = '';
    state.selId = null;
    el.q.value = '';
    el.searchBox.classList.remove('hasq');
    renderAll(true);
  }

  /* ---------------- events ---------------- */
  el.tabPermit.addEventListener('click', function () { setTab('permit'); });
  el.tabFran.addEventListener('click', function () { setTab('fran'); });

  document.querySelector('.filters').addEventListener('click', function (e) {
    var btn = closest(e.target, '.chip');
    if (!btn || btn.disabled) return;
    var row = btn.parentNode.id;
    var v = btn.getAttribute('data-v');
    if (row === 'rowRegion') state.region = v; else state.cat = v;
    state.selId = null;
    renderAll(true);
  });

  var qTimer = 0;
  el.q.addEventListener('input', function () {
    el.searchBox.classList.toggle('hasq', el.q.value.length > 0);
    clearTimeout(qTimer);
    qTimer = setTimeout(function () {
      state.q = el.q.value.trim().toLowerCase();
      state.selId = null;
      renderAll(false);
    }, 120);
  });
  el.qClear.addEventListener('click', function () {
    el.q.value = '';
    el.searchBox.classList.remove('hasq');
    state.q = '';
    state.selId = null;
    renderAll(true);
    el.q.focus();
  });

  el.cards.addEventListener('click', function (e) {
    if (closest(e.target, '#btnReset')) { resetFilters(); return; }
    var card = closest(e.target, '.lcard');
    if (card) openDetail(card.getAttribute('data-id'), 'list');
  });

  el.fbMap.addEventListener('click', function (e) {
    var g = closest(e.target, '.fb-pin');
    if (g) openDetail(g.getAttribute('data-id'), 'fallback');
  });

  el.scrim.addEventListener('click', closeSheet);
  el.sheetClose.addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && el.sheet.classList.contains('on')) closeSheet();
  });

  el.sheetBody.addEventListener('click', function (e) {
    if (closest(e.target, '#btnCopyStaff') || closest(e.target, '#staffPreview')) {
      copyText(state.sheetStaff, el.sheetBody.querySelector('#staffPreview'));
    }
  });
  el.sheetBody.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && closest(e.target, '#staffPreview')) {
      e.preventDefault();
      copyText(state.sheetStaff, e.target);
    }
  });

  el.btnZoomIn.addEventListener('click', function () {
    if (!needMap()) return;
    km.map.zoomIn(1, { animate: true });
  });
  el.btnZoomOut.addEventListener('click', function () {
    if (!needMap()) return;
    km.map.zoomOut(1, { animate: true });
  });
  el.btnMapType.addEventListener('click', function () {
    if (!needMap()) return;
    setMapMode(km.mode === 'normal' ? 'sat' : 'normal');
  });
  el.btnMyLoc.addEventListener('click', goMyLocation);
  el.btnFit.addEventListener('click', function () {
    if (!needMap()) return;
    fitAll();
    showToast('전체 업장이 보이도록 맞췄어요');
  });

  window.addEventListener('resize', function () {
    if (km.ready) { try { km.map.invalidateSize(); } catch (e) {} }
    else if (!el.mapFallback.hidden) renderFallbackPins();
  });

  /* ---------------- boot ---------------- */
  function boot() {
    readCatColors();
    el.tabPermitN.textContent = String(P.length);
    el.tabFranN.textContent = String(FR.length);
    var base = String(RAW.base || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(base)) el.baseDate.textContent = base.replace(/-/g, '.');
    else if (base) el.baseDate.textContent = base;

    el.map.style.visibility = 'hidden';
    renderAll(true);

    if (!window.L || typeof window.L.map !== 'function') {
      showFallback('load-failed', 'leaflet-not-loaded');
      return;
    }
    initLeafletMap();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 테스트·디버그용 핸들 */
  window.__kpm = {
    state: state, km: km, current: current, openDetail: openDetail, closeSheet: closeSheet,
    catColor: catColor, regionChip: regionChip, buildStaffText: buildStaffText,
    fitAll: fitAll, focusItem: focusItem, setMapMode: setMapMode
  };
})();
