/* 전국 3D 테마 코스 지도 · 1단계 MVP
 * MapLibre GL JS + OpenFreeMap (API 키 없음)
 * 낮/야경 전환 시 setStyle 후 'style.load'에서 3D 건물·코스선을 다시 붙이고,
 * 핀은 DOM 마커라서 스타일 교체와 상관없이 그대로 남는다.
 */
(function () {
  'use strict';

  var STYLES = {
    day: 'https://tiles.openfreemap.org/styles/liberty',
    night: 'https://tiles.openfreemap.org/styles/dark'
  };
  var START_CAMERA = { center: [126.992, 37.5275], zoom: 14.1, pitch: 62, bearing: -12 };
  var NATION_CAMERA = { center: [127.75, 36.05], zoom: 6.35, pitch: 28, bearing: 0 };
  var KOREA_BOUNDS = [[120.5, 31.0], [134.8, 40.8]];
  var CHECK = '예시 · 확인 필요';
  var MOBILE_Q = window.matchMedia('(max-width: 720px)');

  var state = {
    theme: 'day',
    filter: '전체',
    courseId: null,
    stopIndex: -1,
    data: null,
    markers: {},       // courseId -> [{marker, el}]
    styleReady: false,
    dashStep: 0,
    pitched: true,
    debug: /(^|[#&])debug=1/.test(location.hash)
  };

  var $ = function (id) { return document.getElementById(id); };

  // ---------- hash ----------
  function readHash() {
    var out = {};
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) return out;
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) out[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return out;
  }
  function writeHash() {
    var parts = [];
    if (state.courseId) parts.push('course=' + encodeURIComponent(state.courseId));
    parts.push('theme=' + state.theme);
    if (state.courseId && state.stopIndex >= 0) parts.push('stop=' + (state.stopIndex + 1));
    if (state.debug) parts.push('debug=1');
    var h = '#' + parts.join('&');
    if (location.hash !== h) history.replaceState(null, '', h);
  }

  // ---------- helpers ----------
  function getCourse(id) {
    if (!state.data) return null;
    for (var i = 0; i < state.data.courses.length; i++) if (state.data.courses[i].id === id) return state.data.courses[i];
    return null;
  }
  function visibleCourses() {
    if (!state.data) return [];
    return state.data.courses.filter(function (c) {
      return state.filter === '전체' || c.themes.indexOf(state.filter) >= 0;
    });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }
  function cardPadding() {
    var open = !$('stopCard').classList.contains('hidden');
    if (MOBILE_Q.matches) {
      return { top: 110, bottom: open ? Math.round(window.innerHeight * 0.52) : 150, left: 20, right: 70 };
    }
    return { top: 70, bottom: 40, left: open ? 410 : 370, right: 90 };
  }

  function status() {
    var st = { theme: state.theme, styleReady: state.styleReady, course: state.courseId, stop: state.stopIndex };
    if (typeof map !== 'undefined' && map) {
      try {
        st.zoom = +map.getZoom().toFixed(2); st.pitch = Math.round(map.getPitch());
        st.buildings = !!map.getLayer('k3d-buildings');
        st.courseLayers = ['course-glow-outer', 'course-glow-mid', 'course-casing', 'course-core', 'course-dash'].filter(function (id) { return map.getLayer(id); }).length;
        st.buildingFeatures = map.getLayer('k3d-buildings') ? map.queryRenderedFeatures({ layers: ['k3d-buildings'] }).length : 0;
      } catch (e) { st.err = e.message; }
    }
    var pins = document.querySelectorAll('.pin-wrap'); var shown = 0;
    pins.forEach(function (p) { if (p.style.display !== 'none' && p.isConnected) shown++; });
    st.pins = pins.length; st.pinsShown = shown;
    var log = window.__k3dLog || [];
    st.errors = log.filter(function (l) { return l.kind === 'error'; }).length;
    st.warns = log.filter(function (l) { return l.kind === 'warn'; }).length;
    return st;
  }
  window.__k3dStatus = status;
  function showDebug() {
    if (!state.debug) return;
    var el = $('debugPanel');
    el.classList.remove('hidden');
    var draw = function () {
      var log = (window.__k3dLog || []).slice(-12).map(function (l) { return '[' + l.kind + '] ' + l.msg; }).join('\n');
      el.textContent = 'STATUS ' + JSON.stringify(status(), null, 1) + '\n---\n' + (log || '(console error/warn 없음)');
    };
    draw();
    setInterval(draw, 1000);
  }

  // ---------- map ----------
  var map;
  try {
    map = new maplibregl.Map({
    container: 'map',
    style: STYLES.day,
    center: START_CAMERA.center,
    zoom: START_CAMERA.zoom,
    pitch: START_CAMERA.pitch,
    bearing: START_CAMERA.bearing,
    maxPitch: 75,
    maxBounds: KOREA_BOUNDS,
    minZoom: 5,
    hash: false,
    attributionControl: { compact: true },
    localIdeographFontFamily: "'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif",
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    fadeDuration: 150
  });
  } catch (err) {
    console.error('map init failed: ' + (err && err.message));
    var ld = $('loading');
    ld.innerHTML = '<div class="fatal"><b>이 브라우저에서는 3D 지도를 켤 수 없어요.</b><br>WebGL(그래픽 가속)이 꺼져 있거나 지원되지 않는 환경이에요.<br>크롬·사파리·엣지 최신 버전에서 다시 열어 주세요.</div>';
    showDebug();
    return;
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  window.__k3dMap = map; // 검수용

  function firstSymbolLayerId() {
    var layers = map.getStyle().layers || [];
    for (var i = 0; i < layers.length; i++) if (layers[i].type === 'symbol') return layers[i].id;
    return undefined;
  }

  function koreanLabels() {
    var layers = map.getStyle().layers || [];
    layers.forEach(function (l) {
      if (l.type !== 'symbol') return;
      var tf = map.getLayoutProperty(l.id, 'text-field');
      if (!tf) return;
      var s = JSON.stringify(tf);
      if (s.indexOf('name') >= 0) {
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ko'], ['get', 'name']]);
      }
    });
  }

  function nightTint() {
    var layers = map.getStyle().layers || [];
    layers.forEach(function (l) {
      try {
        if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#080a22');
        else if (l.type === 'fill' && l['source-layer'] === 'water') map.setPaintProperty(l.id, 'fill-color', '#0b1a3e');
        else if (l.type === 'line' && l['source-layer'] === 'transportation') {
          if (/motorway|trunk/.test(l.id)) map.setPaintProperty(l.id, 'line-color', '#7a5a2a');
          else if (/primary|secondary/.test(l.id)) map.setPaintProperty(l.id, 'line-color', '#3a3570');
        } else if (l.type === 'symbol') {
          map.setPaintProperty(l.id, 'text-halo-color', '#080a22');
          map.setPaintProperty(l.id, 'text-color', '#b8c0ee');
        }
      } catch (e) { /* 레이어마다 지원 속성이 달라 무시 */ }
    });
  }

  function buildingPaint(theme) {
    var h = ['coalesce', ['get', 'render_height'], 0];
    var color = theme === 'night'
      ? ['interpolate', ['linear'], h, 0, '#1b1d4d', 25, '#2e2a78', 60, '#2aa9cf', 120, '#ffc45e', 250, '#fff1c2']
      : ['interpolate', ['linear'], h, 0, '#f3efe6', 40, '#e9e6df', 120, '#dde1e8', 250, '#cfd7e6'];
    return {
      'fill-extrusion-color': color,
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, h],
      'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, ['coalesce', ['get', 'render_min_height'], 0]],
      'fill-extrusion-opacity': theme === 'night' ? 0.95 : 0.9,
      'fill-extrusion-vertical-gradient': true
    };
  }

  function add3DBuildings() {
    var src = map.getSource('openmaptiles') ? 'openmaptiles' : null;
    if (!src) return;
    ['building-3d'].forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    });
    if (map.getLayer('k3d-buildings')) map.removeLayer('k3d-buildings');
    map.addLayer({
      id: 'k3d-buildings',
      type: 'fill-extrusion',
      source: src,
      'source-layer': 'building',
      minzoom: 13,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: buildingPaint(state.theme)
    }, firstSymbolLayerId());
  }

  function atmosphere() {
    try {
      if (state.theme === 'night') {
        map.setLight({ anchor: 'viewport', color: '#a9b8ff', intensity: 0.32, position: [1.2, 200, 35] });
        map.setSky({ 'sky-color': '#050716', 'horizon-color': '#2b2466', 'fog-color': '#0a0c28', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.4 });
      } else {
        map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.42, position: [1.2, 210, 40] });
        map.setSky({ 'sky-color': '#8fc8ff', 'horizon-color': '#eef6ff', 'fog-color': '#ffffff', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.2 });
      }
    } catch (e) { /* 구형 브라우저 */ }
  }

  function courseGeoJSON() {
    return {
      type: 'FeatureCollection',
      features: (state.data ? state.data.courses : []).map(function (c) {
        return { type: 'Feature', properties: { id: c.id, color: c.color }, geometry: { type: 'LineString', coordinates: c.path } };
      })
    };
  }

  var DASH_SEQ = [
    [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
    [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]
  ];

  function addCourseLayers() {
    if (!state.data) return;
    if (map.getSource('k3d-courses')) {
      ['course-dash', 'course-core', 'course-casing', 'course-glow-mid', 'course-glow-outer'].forEach(function (id) { if (map.getLayer(id)) map.removeLayer(id); });
      map.removeSource('k3d-courses');
    }
    map.addSource('k3d-courses', { type: 'geojson', data: courseGeoJSON(), lineMetrics: true });
    var sel = ['==', ['get', 'id'], state.courseId || '__none__'];
    var night = state.theme === 'night';
    map.addLayer({
      id: 'course-glow-outer', type: 'line', source: 'k3d-courses',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 6, 10, 14, 15, 26],
        'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 4, 15, 16],
        'line-opacity': ['case', sel, night ? 0.6 : 0.42, night ? 0.3 : 0.2]
      }
    });
    map.addLayer({
      id: 'course-glow-mid', type: 'line', source: 'k3d-courses',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 7, 15, 12],
        'line-blur': 3,
        'line-opacity': ['case', sel, 0.85, 0.4]
      }
    });
    map.addLayer({
      id: 'course-casing', type: 'line', source: 'k3d-courses',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#0b3d5c',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3.4, 10, 5.6, 15, 8.5],
        'line-opacity': night ? 0 : ['case', sel, 0.7, 0.35]
      }
    });
    map.addLayer({
      id: 'course-core', type: 'line', source: 'k3d-courses',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.6, 10, 3.2, 15, 5.5],
        'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#3ef2c4', 0.5, '#9ff0a0', 1, '#ffd166'],
        'line-opacity': ['case', sel, 1, 0.75]
      }
    });
    map.addLayer({
      id: 'course-dash', type: 'line', source: 'k3d-courses',
      filter: sel,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 15, 2.6],
        'line-opacity': night ? 0.9 : 0.8,
        'line-dasharray': DASH_SEQ[state.dashStep]
      }
    });
    applyCourseFilter();
  }

  function updateCourseSelectionPaint() {
    if (!map.getLayer('course-core')) return;
    var sel = ['==', ['get', 'id'], state.courseId || '__none__'];
    var night = state.theme === 'night';
    map.setPaintProperty('course-glow-outer', 'line-opacity', ['case', sel, night ? 0.6 : 0.42, night ? 0.3 : 0.2]);
    map.setPaintProperty('course-glow-mid', 'line-opacity', ['case', sel, 0.85, 0.4]);
    map.setPaintProperty('course-core', 'line-opacity', ['case', sel, 1, 0.75]);
    if (map.getLayer('course-casing')) map.setPaintProperty('course-casing', 'line-opacity', night ? 0 : ['case', sel, 0.7, 0.35]);
    map.setFilter('course-dash', ['all', sel, visibilityFilter()]);
  }

  function visibilityFilter() {
    var ids = visibleCourses().map(function (c) { return c.id; });
    return ['in', ['get', 'id'], ['literal', ids]];
  }

  function applyCourseFilter() {
    if (map.getLayer('course-core')) {
      var f = visibilityFilter();
      ['course-glow-outer', 'course-glow-mid', 'course-casing', 'course-core'].forEach(function (id) { if (map.getLayer(id)) map.setFilter(id, f); });
      updateCourseSelectionPaint();
    }
    var vis = visibleCourses().map(function (c) { return c.id; });
    Object.keys(state.markers).forEach(function (cid) {
      state.markers[cid].forEach(function (m) { m.el.style.display = vis.indexOf(cid) >= 0 ? '' : 'none'; });
    });
  }

  function onStyleLoad() {
    try {
      koreanLabels();
      if (state.theme === 'night') nightTint();
      add3DBuildings();
      atmosphere();
      addCourseLayers();
      state.styleReady = true;
      document.body.setAttribute('data-style-ready', state.theme);
    } catch (e) {
      console.warn('style setup', e);
    }
  }
  map.on('style.load', onStyleLoad);
  // 스타일이 가리키는 아이콘 중 스프라이트에 없는 것은 투명 1px로 채워 경고를 막는다
  map.on('styleimagemissing', function (e) {
    if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });

  // dash animation (가볍게 90ms 간격)
  var lastDash = 0;
  function animate(ts) {
    if (!document.hidden && ts - lastDash > 90 && map.getLayer('course-dash') && state.courseId) {
      lastDash = ts;
      state.dashStep = (state.dashStep + 1) % DASH_SEQ.length;
      map.setPaintProperty('course-dash', 'line-dasharray', DASH_SEQ[state.dashStep]);
    }
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  // ---------- theme toggle ----------
  function setTheme(theme, opts) {
    opts = opts || {};
    if (theme !== 'day' && theme !== 'night') theme = 'day';
    var changed = theme !== state.theme;
    state.theme = theme;
    document.body.classList.toggle('theme-night', theme === 'night');
    document.body.classList.toggle('theme-day', theme === 'day');
    $('btnDay').classList.toggle('active', theme === 'day');
    $('btnNight').classList.toggle('active', theme === 'night');
    $('btnDay').setAttribute('aria-pressed', String(theme === 'day'));
    $('btnNight').setAttribute('aria-pressed', String(theme === 'night'));
    if (changed || opts.force) {
      state.styleReady = false;
      document.body.removeAttribute('data-style-ready');
      map.setStyle(STYLES[theme], { diff: false });
    }
    if (!opts.silent) writeHash();
  }
  $('btnDay').addEventListener('click', function () { setTheme('day'); });
  $('btnNight').addEventListener('click', function () { setTheme('night'); });

  // ---------- markers ----------
  function buildMarkers() {
    state.data.courses.forEach(function (c) {
      state.markers[c.id] = c.stops.map(function (s, i) {
        var el = document.createElement('div');
        el.className = 'pin-wrap';
        var shape = document.createElement('div');
        shape.className = 'pin';
        shape.style.background = c.color;
        shape.style.color = c.color;
        shape.innerHTML = '<b>' + (i + 1) + '</b>';
        el.appendChild(shape);
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', c.title + ' ' + (i + 1) + '번 ' + s.name);
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          selectCourse(c.id, { stop: i });
        });
        var marker = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 0] })
          .setLngLat(s.coord)
          .addTo(map);
        return { marker: marker, el: el };
      });
    });
  }
  function refreshPinStates() {
    Object.keys(state.markers).forEach(function (cid) {
      state.markers[cid].forEach(function (m, i) {
        var pin = m.el.firstChild;
        pin.classList.toggle('dim', !!state.courseId && cid !== state.courseId);
        pin.classList.toggle('active', cid === state.courseId && i === state.stopIndex);
        m.el.style.zIndex = cid === state.courseId ? (i === state.stopIndex ? 3 : 2) : 1;
      });
    });
  }

  // ---------- UI: chips & course list ----------
  function renderChips() {
    var box = $('themeChips');
    box.innerHTML = '';
    state.data.themes.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (t === state.filter ? ' active' : '');
      b.textContent = t;
      b.addEventListener('click', function () {
        state.filter = t;
        renderChips();
        renderCourseList();
        applyCourseFilter();
        var cur = getCourse(state.courseId);
        if (cur && visibleCourses().indexOf(cur) < 0) clearSelection();
      });
      box.appendChild(b);
    });
  }

  function renderCourseList() {
    var list = $('courseList');
    var vis = visibleCourses();
    $('courseCount').textContent = vis.length + '개';
    list.innerHTML = '';
    if (!vis.length) {
      list.innerHTML = '<div class="empty">아직 <b>' + esc(state.filter) + '</b> 코스가 없어요. 2단계에서 크리에이터 코스가 들어오면 여기에 보여요.</div>';
      return;
    }
    vis.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'course-card' + (c.id === state.courseId ? ' active' : '');
      b.innerHTML =
        '<span class="swatch" style="background:linear-gradient(180deg,' + c.color + ',#ffd166)"></span>' +
        '<span class="c-title">' + esc(c.title) + '</span>' +
        '<span class="c-sub">' + esc(c.region) + ' · 스톱 ' + c.stops.length + '곳</span>' +
        '<span class="c-tags">' + c.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</span>';
      b.addEventListener('click', function () { selectCourse(c.id, { stop: -1 }); });
      list.appendChild(b);
    });
  }

  // ---------- stop card ----------
  function val(v, verified) {
    if (v === null || v === undefined || v === '') return '<span class="badge-check">' + CHECK + '</span>';
    return esc(v) + (verified === false ? ' <span class="badge-check">확인 필요</span>' : '');
  }
  function navLinks(s) {
    var name = encodeURIComponent(s.name);
    var lat = s.coord[1], lng = s.coord[0];
    return '' +
      '<a target="_blank" rel="noopener" href="https://map.naver.com/p/search/' + name + '">네이버 지도</a>' +
      '<a target="_blank" rel="noopener" href="https://map.kakao.com/link/to/' + name + ',' + lat + ',' + lng + '">카카오맵</a>' +
      '<a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng + '">구글 지도</a>';
  }
  function mediaBlock(s) {
    var q = encodeURIComponent(s.searchQuery || s.name);
    return '' +
      '<div class="media-item">🎬 크리에이터 추천 영상 <span class="badge-check">' + CHECK + '</span></div>' +
      '<div class="media-item">📝 큐레이션 블로그 후기 <span class="badge-check">' + CHECK + '</span></div>' +
      '<div class="media-item">🔎 <a target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=' + q + '">유튜브에서 검색</a> · ' +
      '<a target="_blank" rel="noopener" href="https://search.naver.com/search.naver?where=blog&query=' + q + '">네이버 블로그 검색</a></div>';
  }

  function renderStopCard() {
    var card = $('stopCard');
    var c = getCourse(state.courseId);
    if (!c || state.stopIndex < 0) {
      card.classList.add('hidden');
      document.body.classList.remove('card-open');
      $('coursePanel').classList.remove('hidden');
      return;
    }
    var s = c.stops[state.stopIndex];
    var last = c.stops.length - 1;
    card.innerHTML =
      '<div class="sc-top"><span class="sc-course">' + esc(c.title) + ' · ' + (state.stopIndex + 1) + '/' + c.stops.length + '</span>' +
      '<button type="button" class="sc-close" id="scClose" aria-label="카드 닫기">✕</button></div>' +
      '<div class="sc-name"><span class="sc-num" style="background:' + c.color + '">' + (state.stopIndex + 1) + '</span><h2>' + esc(s.name) + '</h2></div>' +
      '<div class="sc-cat">' + esc(s.category) + '</div>' +
      '<dl class="sc-rows">' +
      '<dt>주소</dt><dd>' + val(s.address, s.addressVerified) + '</dd>' +
      '<dt>특징</dt><dd>' + val(s.feature) + '</dd>' +
      '<dt>대표 메뉴</dt><dd>' + val(s.menu) + '</dd>' +
      '<dt>영업시간</dt><dd>' + val(s.hours) + '</dd>' +
      '<dt>휴무</dt><dd>' + val(s.closed) + '</dd>' +
      '<dt>주차</dt><dd>' + val(s.parking, s.parkingVerified) + '</dd>' +
      '</dl>' +
      '<div class="sc-section"><h3>관련 영상 · 후기</h3><div class="media-list">' + mediaBlock(s) + '</div></div>' +
      '<div class="sc-section"><h3>길찾기 열기</h3><div class="nav-links">' + navLinks(s) + '</div></div>' +
      '<div class="sc-steps">' +
      '<button type="button" id="scPrev"' + (state.stopIndex === 0 ? ' disabled' : '') + '>◀ 이전 스톱</button>' +
      '<button type="button" id="scNext"' + (state.stopIndex === last ? ' disabled' : '') + '>다음 스톱 ▶</button>' +
      '</div>' +
      '<div class="sc-foot">핀 위치와 코스선은 대략값이에요. 방문 전 영업시간·운영 여부를 공식 안내에서 확인하세요.</div>';
    card.classList.remove('hidden');
    document.body.classList.add('card-open');
    $('coursePanel').classList.add('hidden');
    card.scrollTop = 0;
    $('scClose').addEventListener('click', function () { state.stopIndex = -1; refreshPinStates(); renderStopCard(); writeHash(); });
    $('scPrev').addEventListener('click', function () { goStop(state.stopIndex - 1); });
    $('scNext').addEventListener('click', function () { goStop(state.stopIndex + 1); });
  }

  // ---------- selection & camera ----------
  function flyToCourse(c, instant) {
    var cam = c.camera;
    var pad = cardPadding();
    var b = new maplibregl.LngLatBounds(c.path[0], c.path[0]);
    c.path.forEach(function (p) { b.extend(p); });
    var fit = null;
    try { fit = map.cameraForBounds(b, { padding: pad, bearing: cam.bearing }); } catch (e) { fit = null; }
    var center = fit && fit.center ? fit.center : cam.center;
    var zoom = fit && typeof fit.zoom === 'number' ? Math.min(fit.zoom - 0.35, 15) : cam.zoom - (MOBILE_Q.matches ? 0.7 : 0);
    var opts = { center: center, zoom: zoom, pitch: cam.pitch, bearing: cam.bearing, padding: pad, essential: true };
    if (instant) map.jumpTo(opts); else map.flyTo(Object.assign({ duration: 2600, curve: 1.5 }, opts));
  }
  function flyToStop(c, i, instant) {
    var s = c.stops[i];
    var opts = { center: s.coord, zoom: MOBILE_Q.matches ? 15.2 : 15.8, pitch: 60, bearing: c.camera.bearing, padding: cardPadding(), essential: true };
    if (instant) map.jumpTo(opts); else map.flyTo(Object.assign({ duration: 2200, curve: 1.4 }, opts));
  }
  function goStop(i) {
    var c = getCourse(state.courseId);
    if (!c) return;
    i = Math.max(0, Math.min(c.stops.length - 1, i));
    state.stopIndex = i;
    refreshPinStates();
    renderStopCard();
    flyToStop(c, i);
    writeHash();
  }
  function selectCourse(id, opts) {
    opts = opts || {};
    var c = getCourse(id);
    if (!c) return;
    if (state.filter !== '전체' && c.themes.indexOf(state.filter) < 0) {
      state.filter = '전체';
      renderChips();
      applyCourseFilter();
    }
    state.courseId = id;
    state.stopIndex = typeof opts.stop === 'number' ? opts.stop : -1;
    renderCourseList();
    refreshPinStates();
    updateCourseSelectionPaint();
    renderStopCard();
    if (state.stopIndex >= 0) flyToStop(c, state.stopIndex, opts.instant);
    else flyToCourse(c, opts.instant);
    if (!opts.silent) writeHash();
  }
  function clearSelection() {
    state.courseId = null;
    state.stopIndex = -1;
    renderCourseList();
    refreshPinStates();
    updateCourseSelectionPaint();
    renderStopCard();
    writeHash();
  }

  // ---------- tools ----------
  $('btnNation').addEventListener('click', function () {
    state.stopIndex = -1;
    renderStopCard();
    refreshPinStates();
    map.flyTo(Object.assign({ duration: 2400, essential: true, padding: cardPadding() }, NATION_CAMERA));
    writeHash();
  });
  function syncPitchLabel() {
    state.pitched = map.getPitch() > 5;
    $('pitchLabel').textContent = state.pitched ? '2D' : '3D';
  }
  map.on('pitchend', syncPitchLabel);
  $('btnPitch').addEventListener('click', function () {
    if (map.getPitch() > 5) map.easeTo({ pitch: 0, bearing: 0, duration: 900 });
    else map.easeTo({ pitch: 58, bearing: -20, duration: 900 });
  });
  var meMarker = null;
  $('btnLocate').addEventListener('click', function () {
    if (!navigator.geolocation) { toast('이 브라우저는 위치를 지원하지 않아요'); return; }
    toast('현재 위치를 찾는 중…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var ll = [pos.coords.longitude, pos.coords.latitude];
      if (!meMarker) {
        var el = document.createElement('div');
        el.className = 'me-dot';
        meMarker = new maplibregl.Marker({ element: el });
      }
      meMarker.setLngLat(ll).addTo(map);
      map.flyTo({ center: ll, zoom: 14.5, pitch: 55, duration: 2000, essential: true });
    }, function () {
      toast('위치 권한이 없어서 현재 위치를 못 찾았어요');
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  });
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); } catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }
  $('btnShare').addEventListener('click', function () {
    writeHash();
    var url = location.href;
    copyText(url).then(function () { toast('링크 복사됐어요!'); }, function () {
      window.prompt('이 링크를 복사하세요', url);
    });
  });

  // 지도 빈 곳을 누르면 카드 닫기 (모바일 편의)
  map.on('click', function () {
    if (state.stopIndex >= 0 && MOBILE_Q.matches) {
      state.stopIndex = -1;
      refreshPinStates();
      renderStopCard();
      writeHash();
    }
  });

  // 해시를 직접 바꿔 붙여 넣은 경우
  window.addEventListener('hashchange', function () {
    var h = readHash();
    if (h.theme && h.theme !== state.theme) setTheme(h.theme, { silent: true });
    if (h.course && getCourse(h.course)) {
      var st = h.stop ? parseInt(h.stop, 10) - 1 : -1;
      if (h.course !== state.courseId || st !== state.stopIndex) selectCourse(h.course, { stop: isNaN(st) ? -1 : st, silent: true });
    }
  });

  // ---------- boot ----------
  function boot(data) {
    state.data = data;
    renderChips();
    renderCourseList();
    buildMarkers();
    var h = readHash();
    if (h.theme === 'night') setTheme('night', { silent: true });
    if (state.styleReady) addCourseLayers();
    if (h.course && getCourse(h.course)) {
      var c = getCourse(h.course);
      var st = h.stop ? parseInt(h.stop, 10) - 1 : -1;
      if (isNaN(st) || st < -1 || st >= c.stops.length) st = -1;
      selectCourse(h.course, { stop: st, silent: true });
    }
    writeHash();
    showDebug();
    map.once('idle', function () { $('loading').classList.add('done'); });
    setTimeout(function () { $('loading').classList.add('done'); }, 6000);
  }

  fetch('data/courses.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('courses.json ' + r.status); return r.json(); })
    .then(boot)
    .catch(function (e) {
      $('loading').textContent = '코스 데이터를 불러오지 못했어요. 새로고침해 주세요.';
      console.warn(e);
    });
})();
