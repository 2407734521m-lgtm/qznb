// Wave Lattice 封面墙 (wave.qianzhi.pw 新增):
// 首页默认视图 — Three.js 透视封面墙, 封面来自飙升榜歌单 (游客可达)。
// 点封面即播该曲; 播放开始后自动退场回到歌词舞台; 回到首页时再出现。
// 不改上游模块: 只读全局 playQueue/currentIdx/homeForcedOpen,
// 播放复用上游 playQueueAt, 与「为你挑选」点播同一条路。
(function () {
  'use strict';
  if (typeof THREE === 'undefined') return;

  var WALL_PLAYLIST_ID = '19723756'; // 飙升榜, 100 首, 游客可达
  var PLANE = 1.0;
  var GAP = 0.14;
  var STEP = PLANE + GAP;

  var container = null;
  var renderer = null;
  var scene = null;
  var camera = null;
  var group = null;
  var raycaster = null;
  var pointer = null;
  var tracks = [];
  var meshes = [];
  var loader = null;
  var rafId = 0;
  var running = false;
  var visible = false;
  var hasData = false;
  var scrollY = 0;
  var scrollTarget = 0;
  var maxScroll = 0;
  var cols = 9;
  var camZ = 6.0;
  var hovered = null;
  var pointerPar = { x: 0, y: 0 };
  var downPos = null;
  var downTime = 0;
  var clock = 0;
  var lastT = 0;

  function isMobile() { return window.innerWidth < 640; }

  function pickCols() {
    var w = window.innerWidth;
    if (w >= 1024) return 9;
    if (w >= 640) return 6;
    return 4;
  }

  function fitCamera() {
    var fov = 55;
    var aspect = window.innerWidth / Math.max(1, window.innerHeight);
    var need = cols * STEP + 0.6;
    var z = need / (2 * Math.tan((fov / 2) * Math.PI / 180) * aspect);
    while (z > 10 && cols > 3) {
      cols -= 1;
      need = cols * STEP + 0.6;
      z = need / (2 * Math.tan((fov / 2) * Math.PI / 180) * aspect);
    }
    camZ = Math.max(5.2, z);
    if (camera) {
      camera.aspect = aspect;
      camera.position.set(0, 0.4, camZ);
      camera.lookAt(0, 0.1, 0);
      camera.updateProjectionMatrix();
    }
  }

  function coverUrl(track, size) {
    var url = track && track.cover ? String(track.cover) : '';
    if (!url) return '';
    if (url.indexOf('?') === -1) url += '?param=' + size + 'y' + size;
    return '/api/cover?url=' + encodeURIComponent(url);
  }

  function buildGrid() {
    if (!group) return;
    while (group.children.length) {
      var child = group.children.pop();
      if (child.material) {
        if (child.material.map) child.material.map.dispose();
        child.material.dispose();
      }
      if (child.geometry) child.geometry.dispose();
    }
    meshes = [];
    var rows = Math.ceil(tracks.length / cols);
    var gridW = cols * STEP - GAP;
    var gridH = rows * STEP - GAP;
    var startX = -gridW / 2 + PLANE / 2;
    var startY = gridH / 2 - PLANE / 2;
    var geo = new THREE.PlaneGeometry(PLANE, PLANE);
    tracks.forEach(function (track, i) {
      var col = i % cols;
      var row = Math.floor(i / cols);
      var mat = new THREE.MeshBasicMaterial({ color: 0x141414 });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(startX + col * STEP, startY - row * STEP, 0);
      mesh.userData.wallIndex = i;
      group.add(mesh);
      meshes.push(mesh);
    });
    // 可视高度 (世界单位) 与滚动上限
    var visH = 2 * camZ * Math.tan((55 / 2) * Math.PI / 180);
    maxScroll = Math.max(0, gridH - visH + 1.6);
    scrollY = Math.min(scrollY, maxScroll);
    scrollTarget = Math.min(scrollTarget, maxScroll);
    // 封面纹理: 先加载前 24 张, 其余空闲时补
    loadTextures(0, Math.min(24, tracks.length));
    if (tracks.length > 24) {
      var rest = 24;
      var pump = function () {
        if (!visible && rest >= tracks.length) return;
        loadTextures(rest, Math.min(rest + 12, tracks.length));
        rest += 12;
        if (rest < tracks.length) setTimeout(pump, 120);
      };
      setTimeout(pump, 400);
    }
  }

  function loadTextures(from, to) {
    for (var i = from; i < to; i++) {
      (function (idx) {
        var url = coverUrl(tracks[idx], 200);
        if (!url) return;
        loader.load(url, function (tex) {
          var mesh = meshes[idx];
          if (!mesh) return;
          tex.anisotropy = 2;
          mesh.material.map = tex;
          mesh.material.color.set(0xffffff);
          mesh.material.needsUpdate = true;
        }, undefined, function () { /* 封面失败留深色占位 */ });
      })(i);
    }
  }

  function layout() {
    cols = pickCols();
    fitCamera();
    if (hasData) buildGrid();
  }

  function loop(t) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;
    clock += dt;
    // 缓慢漂移 + 指针视差
    scrollY += (scrollTarget - scrollY) * Math.min(1, dt * 7);
    if (group) {
      group.position.y = scrollY;
      group.rotation.y = pointerPar.x * 0.05;
      group.rotation.x = -0.30 + pointerPar.y * 0.03;
      camera.position.x = Math.sin(clock * 0.07) * 0.12;
      camera.lookAt(0, 0.1, 0);
    }
    if (hovered && hovered.scale.x < 1.07) {
      hovered.scale.setScalar(Math.min(1.07, hovered.scale.x + dt * 0.9));
    }
    renderer.render(scene, camera);
  }

  function startLoop() {
    if (running) return;
    running = true;
    lastT = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function setVisible(next) {
    if (next === visible) return;
    visible = next;
    if (!renderer) return;
    if (next) {
      renderer.domElement.style.display = 'block';
      requestAnimationFrame(function () {
        renderer.domElement.style.opacity = '1';
      });
      document.body.classList.add('wave-wall-on');
      startLoop();
    } else {
      renderer.domElement.style.opacity = '0';
      document.body.classList.remove('wave-wall-on');
      stopLoop();
      setTimeout(function () {
        if (!visible) renderer.domElement.style.display = 'none';
      }, 650);
    }
  }

  function wallShouldShow() {
    try {
      if (document.body.classList.contains('splash-active')) return false;
      if (document.body.classList.contains('immersive-mode')) return false;
      if (!document.body.classList.contains('empty-home-active')) return false;
      if (!hasData) return false;
      return true;
    } catch (_) { return false; }
  }

  function tickVisibility() {
    setVisible(wallShouldShow());
  }

  function playWallTrack(index) {
    try {
      if (typeof playQueueAt !== 'function') return;
      var queue = tracks.map(function (song) {
        return (typeof cloneSong === 'function') ? cloneSong(song) : song;
      });
      playQueue = queue;
      currentIdx = index;
      homeForcedOpen = false;
      homeSuppressed = false;
      if (typeof setHomeControlsLocked === 'function') setHomeControlsLocked(false);
      if (typeof safeRenderQueuePanel === 'function') safeRenderQueuePanel('wave-wall', { scrollCurrent: true });
      if (typeof safeShelfRebuild === 'function') safeShelfRebuild('wave-wall', true);
      if (typeof forcePlaybackControlsInteractive === 'function') forcePlaybackControlsInteractive();
      Promise.resolve(playQueueAt(currentIdx, {
        manual: true,
        context: { type: 'wave-wall', playlistName: 'Wave 封面墙' },
      })).catch(function (error) { console.warn('[WaveWall]', error); });
    } catch (error) { console.warn('[WaveWall] play failed', error); }
  }

  function pickMesh(clientX, clientY) {
    if (!renderer || !camera || !meshes.length) return null;
    var rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    var hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object : null;
  }

  function bindInput() {
    var el = renderer.domElement;
    el.addEventListener('pointermove', function (e) {
      pointerPar.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointerPar.y = (e.clientY / window.innerHeight) * 2 - 1;
      var mesh = pickMesh(e.clientX, e.clientY);
      if (hovered && hovered !== mesh) {
        hovered.scale.setScalar(1);
        hovered = null;
      }
      if (mesh) {
        hovered = mesh;
        el.style.cursor = 'pointer';
      } else {
        el.style.cursor = '';
      }
    });
    el.addEventListener('pointerdown', function (e) {
      downPos = { x: e.clientX, y: e.clientY };
      downTime = Date.now();
    });
    el.addEventListener('pointerup', function (e) {
      if (!downPos) return;
      var moved = Math.abs(e.clientX - downPos.x) + Math.abs(e.clientY - downPos.y);
      var held = Date.now() - downTime;
      downPos = null;
      if (moved > 8 || held > 450) return;
      var mesh = pickMesh(e.clientX, e.clientY);
      if (mesh && typeof mesh.userData.wallIndex === 'number') {
        playWallTrack(mesh.userData.wallIndex);
      }
    });
    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      scrollTarget = Math.max(0, Math.min(maxScroll, scrollTarget + e.deltaY * 0.0035));
    }, { passive: false });
    var touchY = null;
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) touchY = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (touchY === null || e.touches.length !== 1) return;
      var dy = touchY - e.touches[0].clientY;
      touchY = e.touches[0].clientY;
      scrollTarget = Math.max(0, Math.min(maxScroll, scrollTarget + dy * 0.004));
    }, { passive: true });
    el.addEventListener('touchend', function () { touchY = null; }, { passive: true });
  }

  function fetchWallData() {
    fetch('/api/playlist/tracks?id=' + WALL_PLAYLIST_ID)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var list = (data && data.tracks) || [];
        tracks = list.filter(function (t) { return t && t.id && t.cover; }).slice(0, 100);
        if (!tracks.length) return;
        hasData = true;
        buildGrid();
        tickVisibility();
      })
      .catch(function (error) { console.warn('[WaveWall] playlist load failed', error); });
  }

  function init() {
    // 调试口子: 供本地/线上核对墙状态 (不影响正常使用)
    window.__waveWallState = function () {
      return {
        tracks: tracks.length,
        hasData: hasData,
        visible: visible,
        meshes: meshes.length,
        withMap: meshes.filter(function (m) { return !!(m.material && m.material.map); }).length,
        scrollY: Math.round(scrollY * 100) / 100,
        maxScroll: Math.round(maxScroll * 100) / 100,
      };
    };
    container = document.getElementById('canvas-container');
    if (!container) return;
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x050505, 1);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;display:none;opacity:0;transition:opacity .6s ease;touch-action:pan-y;';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050505);
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 100);
    group = new THREE.Group();
    group.rotation.x = -0.30;
    scene.add(group);
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();
    loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    cols = pickCols();
    fitCamera();
    bindInput();
    fetchWallData();
    window.addEventListener('resize', function () {
      if (!renderer) return;
      renderer.setSize(window.innerWidth, window.innerHeight);
      layout();
    });
    setInterval(tickVisibility, 400);
    tickVisibility();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
