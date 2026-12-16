/* ClipBridge iPhone 側クライアント
 *
 * 複数 PC: この画面を配っている PC（ハブ）だけでなく、同じ tailnet の他の PC にも
 * 直接つなぐ。PC ごとのトークンは localStorage にまとめて保存し、上部のピルで切り替える。
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const PCS_KEY = 'clipbridge.pcs';       // [{ origin, name, token }]
  const ACTIVE_KEY = 'clipbridge.active'; // 使用中の PC の origin
  const LEGACY_TOKEN_KEY = 'clipbridge.token';     // 2.0 までの保存形式
  const LEGACY_NAME_KEY = 'clipbridge.pcName';

  const els = {
    conn: $('conn'),
    pcSwitch: $('pcSwitch'),
    pcSwitchName: $('pcSwitchName'),
    pcMenu: $('pcMenu'),
    pcMenuStatus: $('pcMenuStatus'),
    pcList: $('pcList'),
    addPcBtn: $('addPcBtn'),
    pairView: $('pairView'),
    mainView: $('mainView'),
    addView: $('addView'),
    pairForm: $('pairForm'),
    codeInput: $('codeInput'),
    pairButton: $('pairButton'),
    pairMsg: $('pairMsg'),
    clipText: $('clipText'),
    clipMeta: $('clipMeta'),
    newBadge: $('newBadge'),
    clipImageWrap: $('clipImageWrap'),
    clipImage: $('clipImage'),
    clipImageNote: $('clipImageNote'),
    copyBtn: $('copyBtn'),
    shareImageBtn: $('shareImageBtn'),
    imageSaveHint: $('imageSaveHint'),
    copyFallback: $('copyFallback'),
    copyHint: $('copyHint'),
    sendBtn: $('sendBtn'),
    sendText: $('sendText'),
    sendMsg: $('sendMsg'),
    imageInput: $('imageInput'),
    imageBtn: $('imageBtn'),
    imageModeInputs: document.querySelectorAll('input[name="imageMode"]'),
    imageProgress: $('imageProgress'),
    imageBar: $('imageBar'),
    imageMsg: $('imageMsg'),
    imageDetail: $('imageDetail'),
    historyCard: $('historyCard'),
    historyMeta: $('historyMeta'),
    historyLocked: $('historyLocked'),
    historyBody: $('historyBody'),
    historySearch: $('historySearch'),
    historyList: $('historyList'),
    historyMsg: $('historyMsg'),
    a2hs: $('a2hs'),
    pcName: $('pcName'),
    unpairBtn: $('unpairBtn'),
    updateNotice: $('updateNotice'),
    guideBtn: $('guideBtn'),
    onboardView: $('onboardView'),
    onboardEyebrow: $('onboardEyebrow'),
    onboardTitle: $('onboardTitle'),
    onboardLead: $('onboardLead'),
    onboardDots: $('onboardDots'),
    onboardBack: $('onboardBack'),
    onboardNext: $('onboardNext'),
    onboardSkip: $('onboardSkip'),
    shortcutAddBtn: $('shortcutAddBtn'),
    shortcutUrlText: $('shortcutUrlText'),
    shortcutTokenText: $('shortcutTokenText'),
    shortcutTokenReveal: $('shortcutTokenReveal'),
    shortcutTestMsg: $('shortcutTestMsg'),
    addFromSettingsBtn: $('addFromSettingsBtn'),
    peerList: $('peerList'),
    peersRefreshBtn: $('peersRefreshBtn'),
    peerUrlInput: $('peerUrlInput'),
    peerUrlBtn: $('peerUrlBtn'),
    addForm: $('addForm'),
    addTargetName: $('addTargetName'),
    addCodeInput: $('addCodeInput'),
    addButton: $('addButton'),
    addMsg: $('addMsg'),
    addCancelBtn: $('addCancelBtn'),
    toast: $('toast'),
  };

  // ---- 保存領域（ホーム画面版でも使えるよう例外を握りつぶす） ------------
  const storage = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  };

  function loadPcs() {
    try {
      const list = JSON.parse(storage.get(PCS_KEY) || '[]');
      if (Array.isArray(list)) {
        return list.filter((pc) => pc && typeof pc.origin === 'string' && typeof pc.token === 'string');
      }
    } catch { /* 壊れていたら空にする */ }
    return [];
  }

  let pcs = loadPcs();
  // 2.0 までの単一トークンを引き継ぐ
  const legacyToken = storage.get(LEGACY_TOKEN_KEY);
  if (legacyToken && !pcs.some((pc) => pc.origin === location.origin)) {
    pcs.push({ origin: location.origin, name: storage.get(LEGACY_NAME_KEY) || '', token: legacyToken });
  }
  if (legacyToken || storage.get(LEGACY_NAME_KEY)) {
    storage.remove(LEGACY_TOKEN_KEY);
    storage.remove(LEGACY_NAME_KEY);
    savePcs();
  }

  function savePcs() { storage.set(PCS_KEY, JSON.stringify(pcs)); }

  function upsertPc(pc) {
    const index = pcs.findIndex((item) => item.origin === pc.origin);
    if (index >= 0) pcs[index] = Object.assign({}, pcs[index], pc);
    else pcs.push(pc);
    savePcs();
    return pcs.find((item) => item.origin === pc.origin);
  }

  function hostLabel(origin) {
    try { return new URL(origin).hostname.split('.')[0]; } catch { return origin; }
  }

  function displayName(pc) { return (pc && (pc.name || hostLabel(pc.origin))) || '—'; }

  // ---- URL からの引き継ぎ（QR / manifest start_url / 失敗時のメッセージ） --
  const url = new URL(location.href);
  const tokenFromUrl = url.searchParams.get('t');
  const pairResult = url.searchParams.get('pair');
  const ONBOARDING_KEY = 'clipbridge.onboarding';          // 次に開いたとき初回セットアップを出す PC の origin
  const onboardedKey = (origin) => 'clipbridge.onboarded:' + origin;
  let pendingOnboarding = null;                            // localStorage が使えない環境でも、このページ表示中は覚えておく
  if (tokenFromUrl) {
    const known = pcs.some((pc) => pc.origin === location.origin);
    upsertPc({ origin: location.origin, token: tokenFromUrl, name: (pcs.find((pc) => pc.origin === location.origin) || {}).name || '' });
    storage.set(ACTIVE_KEY, location.origin);
    if (!known) { // QR リンク / コード入力での初回接続
      storage.set(ONBOARDING_KEY, location.origin);
      pendingOnboarding = location.origin;
    }
  }
  if (tokenFromUrl || pairResult) history.replaceState(null, '', '/');

  let active = pcs.find((pc) => pc.origin === storage.get(ACTIVE_KEY)) || pcs[0] || null;
  const pcStatus = {};           // origin -> { state: 'ok' | 'warn' | 'err' | '', label }
  let current = null;            // 最新の PC クリップボード
  let preview = null;            // PC の画像のプレビュー { id, origin, blob, url }
  let lastHash = null;
  let eventSource = null;
  let toastTimer = null;
  let sendTimer = null;
  let firstEvent = true;
  let addTarget = null;          // 追加しようとしている PC { origin, name }

  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  // ---- 表示ユーティリティ -------------------------------------------------
  function toast(text, kind = '') {
    els.toast.textContent = text;
    els.toast.className = 'toast ' + kind;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
  }

  function setConn(state, label, pc = active) {
    if (pc) pcStatus[pc.origin] = { state, label };
    if (!active) {
      els.conn.className = 'pill ' + state;
      els.conn.textContent = label;
      return;
    }
    if (!pc || pc.origin !== active.origin) return;
    els.pcSwitch.className = 'pill switcher ' + state;
    els.pcSwitch.title = label;
    els.pcSwitchName.textContent = displayName(active);
    els.pcMenuStatus.textContent = label;
    renderPcList();
  }

  function relativeTime(epochSeconds) {
    const diff = Math.max(0, Date.now() / 1000 - epochSeconds);
    if (diff < 5) return 'たった今';
    if (diff < 60) return `${Math.floor(diff)} 秒前`;
    if (diff < 3600) return `${Math.floor(diff / 60)} 分前`;
    const date = new Date(epochSeconds * 1000);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function vibrate() { if (navigator.vibrate) navigator.vibrate(15); }

  // ---- 画面切替 --------------------------------------------------------------
  // サイドバー（ハンバーガー）はメイン画面のときだけ出す。接続・追加・初回セットアップは一本道の画面
  function setNav(visible) {
    document.body.classList.toggle('has-nav', visible);
    if (!visible && window.ClipNav) window.ClipNav.close();
  }

  function showPair(message, isError = true) {
    stopScan();
    disconnect();
    closeMenu();
    els.mainView.hidden = true;
    els.addView.hidden = true;
    els.onboardView.hidden = true;
    els.pairView.hidden = false;
    setNav(false);
    els.pcSwitch.hidden = true;
    els.conn.hidden = false;
    els.pairMsg.textContent = message || '';
    els.pairMsg.className = 'msg ' + (message ? (isError ? 'error' : 'ok') : '');
    setConn('', '未接続', null);
    setTimeout(() => els.codeInput.focus({ preventScroll: true }), 50);
  }

  function showMain() {
    stopScan();
    els.pairView.hidden = true;
    els.addView.hidden = true;
    els.onboardView.hidden = true;
    els.mainView.hidden = false;
    setNav(true);
    els.conn.hidden = true;
    els.pcSwitch.hidden = false;
    els.pcSwitchName.textContent = displayName(active);
    els.pcName.textContent = active ? `接続先: ${displayName(active)}` : '';
    els.a2hs.hidden = !(isIOS && !standalone);
    renderPcList();
    renderHistoryState();
    connect();
    if (active && active.pro) loadHistory(true);
  }

  function resetClip() {
    current = null;
    lastHash = null;
    firstEvent = true;
    dropPreview();
    els.clipText.hidden = false;
    els.clipText.textContent = '（読み込み中…）';
    els.clipText.classList.add('empty');
    els.clipImageWrap.hidden = true;
    els.shareImageBtn.hidden = true;
    els.imageSaveHint.hidden = true;
    els.clipMeta.textContent = '';
    els.newBadge.hidden = true;
    els.copyBtn.disabled = true;
    els.copyFallback.hidden = true;
    els.copyHint.hidden = true;
    els.sendMsg.textContent = '';
    els.sendMsg.className = 'msg';
    setImageMsg('');
    els.imageDetail.hidden = true;
    els.historyList.innerHTML = '';
    els.historyMsg.textContent = '';
    renderHistoryState();
  }

  function switchTo(origin) {
    const pc = pcs.find((item) => item.origin === origin);
    if (!pc) return;
    disconnect();
    active = pc;
    storage.set(ACTIVE_KEY, origin);
    resetClip();
    closeMenu();
    showMain();
    refresh();
  }

  function removePc(origin, message) {
    const removed = pcs.find((pc) => pc.origin === origin);
    pcs = pcs.filter((pc) => pc.origin !== origin);
    delete pcStatus[origin];
    savePcs();
    if (active && active.origin === origin) {
      disconnect();
      active = pcs[0] || null;
      if (active) storage.set(ACTIVE_KEY, active.origin); else storage.remove(ACTIVE_KEY);
      resetClip();
    }
    if (!active) {
      showPair(message);
      return;
    }
    showMain();
    refresh();
    if (message) toast(message.replace(/。.*$/, '。'));
    else if (removed) toast(`${displayName(removed)} の接続を解除しました`);
  }

  // ---- API ---------------------------------------------------------------------
  async function api(path, options = {}, pc = active) {
    if (!pc) throw new Error('PC が選ばれていません');
    const headers = Object.assign({ 'X-Token': pc.token || '' }, options.headers || {});
    let response;
    try {
      response = await fetch(pc.origin + path, Object.assign({ cache: 'no-store', mode: 'cors' }, options, { headers }));
    } catch {
      setConn('err', 'オフライン', pc);
      throw new Error(`${displayName(pc)} に接続できません。iPhone の Tailscale がオンか、PC で ClipBridge が起動しているか確認してください。`);
    }
    if (response.status === 401) {
      removePc(pc.origin, `${displayName(pc)} との接続が解除されました。PC の画面に表示されている新しいコードで接続し直してください。`);
      throw new Error('接続が解除されました');
    }
    let data = {};
    try { data = await response.json(); } catch { /* 本文なし */ }
    if (!response.ok) throw new Error(data.message || `エラー (${response.status})`);
    return data;
  }

  async function pairWith(origin, code) {
    const response = await fetch(origin + '/api/pair', {
      method: 'POST',
      cache: 'no-store',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'コードが違います。');
    return data;
  }

  // ---- 初回ペアリング（この画面を配っている PC と） -------------------------
  els.codeInput.addEventListener('input', () => {
    els.codeInput.value = els.codeInput.value.replace(/\D/g, '').slice(0, 6);
    if (els.codeInput.value.length === 6) els.pairForm.requestSubmit();
  });

  els.pairForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = els.codeInput.value;
    if (code.length !== 6) { els.pairMsg.textContent = '6 桁の数字を入力してください。'; els.pairMsg.className = 'msg error'; return; }
    els.pairButton.disabled = true;
    els.pairMsg.textContent = '接続しています…';
    els.pairMsg.className = 'msg';
    try {
      const data = await pairWith(location.origin, code);
      upsertPc({ origin: location.origin, name: data.pc_name || '', token: data.token });
      storage.set(ACTIVE_KEY, location.origin);
      storage.set(ONBOARDING_KEY, location.origin); // 読み直したあとに初回セットアップを出す
      // トークン付き URL で読み直し、manifest（ホーム画面追加用）にもトークンを反映させる
      location.replace('/?t=' + encodeURIComponent(data.token));
    } catch (error) {
      els.pairMsg.textContent = error instanceof TypeError
        ? 'PC に接続できません。iPhone の Tailscale がオンか、PC で ClipBridge が起動しているか確認してください。'
        : error.message;
      els.pairMsg.className = 'msg error';
      els.codeInput.value = '';
      els.codeInput.focus();
    } finally {
      els.pairButton.disabled = false;
    }
  });

  // ---- PC の切り替えメニュー ---------------------------------------------------
  function renderPcList() {
    els.pcList.innerHTML = '';
    for (const pc of pcs) {
      const li = document.createElement('li');
      li.className = 'pc-item' + (active && pc.origin === active.origin ? ' active' : '');
      const status = pcStatus[pc.origin] || { state: '', label: '' };
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pc-pick';
      pick.setAttribute('role', 'menuitemradio');
      pick.setAttribute('aria-checked', active && pc.origin === active.origin ? 'true' : 'false');
      const dot = document.createElement('span');
      dot.className = 'dot ' + status.state;
      const text = document.createElement('span');
      text.className = 'pc-text';
      const name = document.createElement('span');
      name.className = 'pc-name';
      name.textContent = displayName(pc);
      const sub = document.createElement('span');
      sub.className = 'pc-sub';
      const host = hostLabel(pc.origin);
      sub.textContent = [host.toLowerCase() !== displayName(pc).toLowerCase() ? host : '', status.label].filter(Boolean).join(' ・ ');
      text.append(name, sub);
      pick.append(dot, text);
      pick.addEventListener('click', () => { if (!active || pc.origin !== active.origin) switchTo(pc.origin); else closeMenu(); });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'link pc-remove';
      remove.textContent = '解除';
      remove.setAttribute('aria-label', `${displayName(pc)} の接続を解除`);
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        if (window.confirm(`${displayName(pc)} の接続を解除しますか？`)) removePc(pc.origin);
      });
      li.append(pick, remove);
      els.pcList.appendChild(li);
    }
  }

  async function probeAll() {
    // メニューを開いたとき、各 PC が今つながるかを軽く確認する（使用中の PC は SSE の状態をそのまま使う）
    await Promise.all(pcs.filter((pc) => !active || pc.origin !== active.origin).map(async (pc) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const response = await fetch(pc.origin + '/api/health', { cache: 'no-store', mode: 'cors', signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (data.pc_name && data.pc_name !== pc.name) upsertPc({ origin: pc.origin, name: data.pc_name });
        pcStatus[pc.origin] = { state: response.ok ? 'ok' : 'err', label: response.ok ? 'オンライン' : 'エラー' };
      } catch {
        pcStatus[pc.origin] = { state: 'err', label: 'オフライン' };
      } finally {
        clearTimeout(timer);
      }
    }));
    renderPcList();
  }

  function openMenu() {
    renderPcList();
    els.pcMenu.hidden = false;
    els.pcSwitch.setAttribute('aria-expanded', 'true');
    probeAll();
  }

  function closeMenu() {
    els.pcMenu.hidden = true;
    els.pcSwitch.setAttribute('aria-expanded', 'false');
  }

  els.pcSwitch.addEventListener('click', (event) => {
    event.stopPropagation();
    if (els.pcMenu.hidden) openMenu(); else closeMenu();
  });
  document.addEventListener('click', (event) => {
    if (!els.pcMenu.hidden && !els.pcMenu.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

  // ---- PC の追加 ------------------------------------------------------------------
  function showAdd() {
    closeMenu();
    disconnect();
    els.mainView.hidden = true;
    els.pairView.hidden = true;
    els.onboardView.hidden = true;
    els.addView.hidden = false;
    setNav(false);
    els.addForm.hidden = true;
    addTarget = null;
    els.addMsg.textContent = '';
    els.addMsg.className = 'msg';
    els.peerUrlInput.value = '';
    loadPeers();
  }

  function leaveAdd() {
    stopScan();
    els.addView.hidden = true;
    if (active) { showMain(); refresh(); } else showPair('');
  }

  function peerItem(label, sub, button) {
    const li = document.createElement('li');
    li.className = 'pc-item';
    const text = document.createElement('span');
    text.className = 'pc-text';
    const name = document.createElement('span');
    name.className = 'pc-name';
    name.textContent = label;
    const detail = document.createElement('span');
    detail.className = 'pc-sub';
    detail.textContent = sub;
    text.append(name, detail);
    li.append(text);
    if (button) li.append(button);
    return li;
  }

  async function loadPeers(refresh = false) {
    els.peerList.innerHTML = '';
    els.peerList.appendChild(peerItem('探しています…', '同じ Tailscale ネットワークの PC に問い合わせています', null));
    els.peersRefreshBtn.disabled = true;
    // 使用中の PC がオフラインなら、登録済みの別の PC に聞く
    const sources = [active, ...pcs.filter((pc) => !active || pc.origin !== active.origin)].filter(Boolean);
    let result = null;
    let lastError = null;
    for (const source of sources) {
      try {
        result = await api('/api/peers' + (refresh ? '?refresh=1' : ''), {}, source);
        break;
      } catch (error) {
        lastError = error;
      }
    }
    els.peersRefreshBtn.disabled = false;
    els.peerList.innerHTML = '';
    if (!result) {
      els.peerList.appendChild(peerItem('PC を探せませんでした', lastError ? lastError.message : '登録済みの PC に接続できません。下の欄に URL を入力して追加できます。', null));
      return;
    }
    const known = new Set(pcs.map((pc) => pc.origin));
    const candidates = result.peers.filter((peer) => { try { return !known.has(new URL(peer.url).origin); } catch { return false; } });
    if (!candidates.length) {
      els.peerList.appendChild(peerItem(
        result.peers.length ? '見つかった PC はすべて追加済みです' : 'ほかの PC が見つかりません',
        '追加したい PC で ClipBridge を起動し、Tailscale に接続してから「再検索」を押してください。',
        null,
      ));
      return;
    }
    for (const peer of candidates) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = '選ぶ';
      button.addEventListener('click', () => selectTarget(new URL(peer.url).origin, peer.name));
      els.peerList.appendChild(peerItem(peer.name, [peer.host !== peer.name ? peer.host : '', peer.version ? `v${peer.version}` : ''].filter(Boolean).join(' ・ '), button));
    }
  }

  const video = $('scanVideo');
  let scan = null;

  function stopScan(message = '') {
    if (scan) clearTimeout(scan.timer);
    scan = null;
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    $('scanBtn').hidden = false;
    $('scanStop').hidden = true;
    $('scanMsg').textContent = message;
  }

  function readPairUrl(text) {
    let url;
    try { url = new URL(text); } catch { return null; }
    // 追加後はライセンスも共有するため、同じ tailnet のペアリング URL に限定。
    const suffix = location.hostname.split('.').slice(1).join('.');
    const parts = url.hostname.split('.');
    if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
        url.pathname !== '/' || !/^\?code=\d{6}$/.test(url.search) ||
        !['', '8443', '8444', '8445'].includes(url.port) ||
        !suffix.endsWith('.ts.net') || parts.slice(1).join('.') !== suffix) return null;
    return url;
  }

  $('scanBtn').addEventListener('click', async () => {
    if (scan || els.addButton.disabled) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.jsQR) {
      stopScan('カメラを利用できません。ページを再読み込みするか、一覧から PC を選んでください。');
      return;
    }
    const session = {};
    scan = session;
    els.addForm.hidden = true;
    addTarget = null;
    $('scanBtn').hidden = true;
    $('scanStop').hidden = false;
    $('scanMsg').textContent = 'カメラを起動しています…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (scan !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (scan !== session) return;
      $('scanMsg').textContent = 'PC の QR コード全体を映してください。';
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      function frame() {
        if (scan !== session) return;
        try {
          if (!stream.active) throw new Error();
          if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
            const size = Math.min(video.videoWidth, video.videoHeight);
            const width = Math.min(720, size);
            if (canvas.width !== width || canvas.height !== width) canvas.width = canvas.height = width;
            ctx.drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, width, width);
            const qr = window.jsQR(ctx.getImageData(0, 0, width, width).data, width, width);
            if (qr) {
              const url = readPairUrl(qr.data);
              if (url) {
                selectTarget(url.origin, null, url.searchParams.get('code'));
                return;
              }
              $('scanMsg').textContent = '同じ Tailscale ネットワークにある PC の ClipBridge 用 QR コードを映してください。';
            }
          }
          session.timer = setTimeout(frame, 180);
        } catch {
          stopScan('読み取りが中断されました。もう一度お試しください。');
        }
      }
      frame();
    } catch (error) {
      if (scan === session) stopScan(error.name === 'NotAllowedError'
        ? 'カメラの使用を許可するか、一覧から PC を選んでください。'
        : 'カメラを起動できません。ほかのアプリで使用中か確認してください。');
    }
  });
  $('scanStop').addEventListener('click', () => stopScan());
  window.addEventListener('pagehide', () => stopScan());
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopScan(); });

  function selectTarget(origin, name, code = '') {
    if (els.addButton.disabled) return;
    stopScan();
    addTarget = { origin, name: name || hostLabel(origin) };
    els.addTargetName.textContent = `${addTarget.name}（${new URL(origin).host}）`;
    els.addForm.hidden = false;
    els.addCodeInput.value = code;
    els.addMsg.textContent = '';
    els.addMsg.className = 'msg';
    els.addForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!code) setTimeout(() => {
      if (!els.addForm.hidden && !els.addView.hidden) els.addCodeInput.focus({ preventScroll: true });
    }, 300);
  }

  els.peersRefreshBtn.addEventListener('click', () => loadPeers(true));
  els.peerUrlBtn.addEventListener('click', () => {
    let parsed;
    try {
      parsed = new URL(els.peerUrlInput.value.trim());
    } catch {
      els.addMsg.textContent = 'URL の形式が正しくありません。https:// から入力してください。';
      els.addMsg.className = 'msg error';
      return;
    }
    if (parsed.protocol !== 'https:') {
      els.addMsg.textContent = 'https:// の URL を入力してください。';
      els.addMsg.className = 'msg error';
      return;
    }
    selectTarget(parsed.origin, hostLabel(parsed.origin));
  });

  els.addCodeInput.addEventListener('input', () => {
    els.addCodeInput.value = els.addCodeInput.value.replace(/\D/g, '').slice(0, 6);
    if (els.addCodeInput.value.length === 6) els.addForm.requestSubmit();
  });

  els.addForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!addTarget || els.addButton.disabled) return;
    const code = els.addCodeInput.value;
    if (code.length !== 6) { els.addMsg.textContent = '6 桁の数字を入力してください。'; els.addMsg.className = 'msg error'; return; }
    els.addButton.disabled = true;
    els.addMsg.textContent = `${addTarget.name} に接続しています…`;
    els.addMsg.className = 'msg';
    try {
      // 3 台目以降は Pro（追加する PC か、登録済みのどれかの PC でライセンスが有効なこと）
      if (pcs.filter((pc) => pc.origin !== addTarget.origin).length >= FREE_PC_LIMIT) {
        const health = await fetchHealth(addTarget.origin);
        if (!(health && health.pro) && !(await findLicense())) {
          els.addMsg.textContent = '3 台目以降の PC を追加するには ClipBridge Pro が必要です。どれかの PC のセットアップ画面でライセンスを適用してから、もう一度お試しください。';
          els.addMsg.className = 'msg error';
          return;
        }
      }
      const data = await pairWith(addTarget.origin, code);
      const pc = upsertPc({ origin: addTarget.origin, name: data.pc_name || addTarget.name, token: data.token });
      toast(`${displayName(pc)} を追加しました`);
      switchTo(pc.origin);
      shareLicense();
      showOnboarding(); // 追加した PC 用のショートカット設定を案内する
    } catch (error) {
      els.addMsg.textContent = error instanceof TypeError
        ? `${addTarget.name} に接続できません。その PC で ClipBridge が起動しているか、Tailscale がオンか確認してください。`
        : error.message;
      els.addMsg.className = 'msg error';
      els.addCodeInput.value = '';
      els.addCodeInput.focus();
    } finally {
      els.addButton.disabled = false;
    }
  });

  els.addCancelBtn.addEventListener('click', leaveAdd);
  els.addPcBtn.addEventListener('click', showAdd);
  els.addFromSettingsBtn.addEventListener('click', showAdd);

  // ---- PC → iPhone -------------------------------------------------------------
  function metaText(data) {
    const when = relativeTime(data.updated);
    if (data.kind === 'image') {
      if (!data.image) return `画像 ・ ${when}`;
      const dims = data.image.width && data.image.height ? `${data.image.width}×${data.image.height} ・ ` : '';
      return `画像 ${dims}${formatBytes(data.image.size)} ・ ${when}`;
    }
    return `${data.length.toLocaleString()} 文字 ・ ${when}`;
  }

  function render(data) {
    current = data;
    const changed = data.hash !== lastHash;
    lastHash = data.hash;
    const hasImage = data.kind === 'image' && !!data.image;
    els.clipText.hidden = hasImage;
    els.clipImageWrap.hidden = !hasImage;
    // iOS の Safari では Web ページから写真に直接保存できないため、確実に使える「画像を長押し」を案内する
    els.shareImageBtn.hidden = !(hasImage && navigator.share && navigator.canShare);
    if (data.kind === 'other') {
      // ファイルの複数コピーや独自形式。どうすれば画像が届くかを案内する
      els.imageSaveHint.textContent = OTHER_HINT;
      els.imageSaveHint.hidden = false;
    } else {
      els.imageSaveHint.hidden = !hasImage;
      if (!hasImage || changed) els.imageSaveHint.textContent = SAVE_HINT;
    }
    if (data.kind === 'text' && data.text) {
      els.clipText.textContent = data.text;
      els.clipText.classList.remove('empty');
      els.copyBtn.disabled = false;
    } else if (data.kind === 'image') {
      els.clipText.textContent = '（画像がコピーされていますが、中身を取り出せませんでした。もう一度コピーし直してください）';
      els.clipText.classList.add('empty');
      els.copyBtn.disabled = !hasImage;
    } else {
      els.clipText.textContent = data.kind === 'other' ? '（文字でも画像でもない内容です）' : '（空です）';
      els.clipText.classList.add('empty');
      els.copyBtn.disabled = true;
    }
    if (hasImage) showPreview(active, data.image); else dropPreview();
    els.clipMeta.textContent = metaText(data);
    if (changed && !firstEvent) {
      els.newBadge.hidden = data.source === 'phone';
      if (data.source !== 'phone' && window.ClipNav) window.ClipNav.notify('home');
      const target = hasImage ? els.clipImageWrap : els.clipText;
      target.classList.remove('flash');
      void target.offsetWidth;
      target.classList.add('flash');
      els.copyFallback.hidden = true;
      els.copyHint.hidden = true;
    }
    firstEvent = false;
  }

  setInterval(() => { if (current) els.clipMeta.textContent = metaText(current); }, 10000);

  const SAVE_HINT = '写真に保存するには、上の画像を長押しして「“写真”に保存」を選びます。';
  const OTHER_HINT = 'PC のクリップボードには文字でも画像でもないもの（複数のファイル、文書の一部など）が入っています。画像を送るには、Win+Shift+S のスクリーンショット、ブラウザーの「画像をコピー」、またはエクスプローラーで画像ファイルを 1 つコピーしてください。';

  // PC のクリップボードにある画像を取り寄せて表示する（コピー・共有はこの blob を使う）
  function dropPreview() {
    if (preview && preview.url) {
      // 長押しメニューの「“写真”に保存」が進行中でも壊れないよう、URL の解放は少し遅らせる
      const url = preview.url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    preview = null;
    els.clipImage.removeAttribute('src');
    els.clipImageNote.textContent = '';
  }

  async function fetchImageBlob(pc, image) {
    let response;
    try {
      response = await fetch(`${pc.origin}/api/image?id=${encodeURIComponent(image.id)}`, { cache: 'no-store', mode: 'cors', headers: { 'X-Token': pc.token || '' } });
    } catch {
      throw new Error('画像を取得できません（接続を確認してください）');
    }
    if (response.status === 401) {
      removePc(pc.origin, `${displayName(pc)} との接続が解除されました。PC の画面に表示されている新しいコードで接続し直してください。`);
      throw new Error('接続が解除されました');
    }
    if (!response.ok) throw new Error('画像を取得できませんでした（PC 側の内容が変わった可能性があります）');
    return response.blob();
  }

  async function showPreview(pc, image) {
    if (!pc) return;
    if (preview && preview.id === image.id && preview.origin === pc.origin) return;
    dropPreview();
    const pending = { id: image.id, origin: pc.origin, blob: null, url: null };
    preview = pending;
    els.clipImageNote.textContent = '読み込んでいます…';
    try {
      const blob = await fetchImageBlob(pc, image);
      if (preview !== pending) return; // その間に別の内容になった
      pending.blob = blob;
      pending.url = URL.createObjectURL(blob);
      els.clipImage.src = pending.url;
      els.clipImageNote.textContent = '';
    } catch (error) {
      if (preview === pending) els.clipImageNote.textContent = error.message;
    }
  }

  async function copyImage() {
    els.newBadge.hidden = true;
    const blob = preview && preview.blob;
    if (!blob) { toast('画像をまだ読み込んでいます。少し待ってからもう一度押してください。', 'error'); return; }
    try {
      if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) throw new Error('unsupported');
      // Safari が受け付ける画像形式は PNG だけ。別形式なら変換結果の Promise を渡す（ユーザー操作の範囲内で write を呼ぶため）
      const png = blob.type === 'image/png' ? blob : toPng(blob);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      vibrate();
      toast('画像を iPhone にコピーしました');
      els.imageSaveHint.textContent = SAVE_HINT;
    } catch {
      els.imageSaveHint.textContent = '自動でコピーできませんでした。上の画像を長押しして「コピー」を選んでください（「“写真”に保存」で写真にも入ります）。';
      els.imageSaveHint.hidden = false;
    }
  }

  els.shareImageBtn.addEventListener('click', async () => {
    // 共有シート（AirDrop / メッセージ / “ファイル”に保存 など）。写真への保存は長押しメニューの方が確実
    const blob = preview && preview.blob;
    if (!blob) { toast('画像をまだ読み込んでいます。少し待ってからもう一度押してください。', 'error'); return; }
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const file = new File([blob], `ClipBridge-${fileStamp()}.${ext}`, { type: blob.type || 'image/png' });
    if (!(navigator.canShare && navigator.canShare({ files: [file] }))) {
      toast('この iOS では共有シートに画像を渡せません。画像を長押しして保存してください。', 'error');
      return;
    }
    try {
      await navigator.share({ files: [file], title: 'ClipBridge' });
    } catch (error) {
      if (!error || error.name !== 'AbortError') toast('共有できませんでした', 'error');
    }
  });

  els.copyBtn.addEventListener('click', async () => {
    if (!current) return;
    if (current.kind === 'image') { await copyImage(); return; }
    if (!current.text) return;
    els.newBadge.hidden = true;
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('unsupported');
      await navigator.clipboard.writeText(current.text);
      vibrate();
      toast(`iPhone にコピーしました（${current.length.toLocaleString()} 文字）`);
      els.copyFallback.hidden = true;
      els.copyHint.hidden = true;
    } catch {
      // 自動コピー不可: 選択状態のテキスト欄を出して手動コピーしてもらう
      els.copyFallback.value = current.text;
      els.copyFallback.hidden = false;
      els.copyHint.hidden = false;
      els.copyFallback.focus();
      els.copyFallback.setSelectionRange(0, els.copyFallback.value.length);
      try {
        if (document.execCommand('copy')) {
          toast('iPhone にコピーしました');
          els.copyFallback.hidden = true;
          els.copyHint.hidden = true;
        }
      } catch { /* 手動にフォールバック */ }
    }
  });

  // ---- iPhone → PC -------------------------------------------------------------
  async function send(text) {
    const target = active;
    const data = await api('/api/clip', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: text,
    }, target);
    vibrate();
    els.sendMsg.textContent = `${displayName(target)} へ送りました（${data.length.toLocaleString()} 文字）`;
    els.sendMsg.className = 'msg ok';
    toast(`${displayName(target)} へ送りました`);
    return data;
  }

  async function readPhoneClipboard() {
    // 画像も読めるよう read() を優先し、非対応・失敗なら readText() に戻す
    if (navigator.clipboard.read) {
      let items = null;
      try {
        items = await navigator.clipboard.read();
      } catch (error) {
        if (/NotAllowed|denied|permission/i.test(String(error && (error.name + ' ' + error.message)))) throw error;
      }
      if (items) {
        for (const item of items) {
          const imageType = item.types.find((type) => type.startsWith('image/'));
          if (imageType) {
            const blob = await item.getType(imageType);
            const ext = (imageType.split('/')[1] || 'png').replace('jpeg', 'jpg');
            return { image: new File([blob], `clipboard.${ext}`, { type: imageType }) };
          }
        }
        for (const item of items) {
          if (item.types.includes('text/plain')) return { text: await (await item.getType('text/plain')).text() };
        }
        return {};
      }
    }
    if (!navigator.clipboard.readText) throw new Error('unsupported');
    return { text: await navigator.clipboard.readText() };
  }

  els.sendBtn.addEventListener('click', async () => {
    els.sendBtn.disabled = true;
    els.sendMsg.textContent = '';
    els.sendMsg.className = 'msg';
    try {
      if (!navigator.clipboard) throw new Error('unsupported');
      const content = await readPhoneClipboard();
      if (content.image) {
        await sendImages([content.image], 'clipboard');
        return;
      }
      if (!content.text) {
        els.sendMsg.textContent = 'iPhone のクリップボードにテキストも画像もありません。';
        els.sendMsg.className = 'msg error';
        return;
      }
      await send(content.text);
    } catch (error) {
      if (error && /unsupported|NotAllowed|denied|permission/i.test(String(error.name || error.message))) {
        els.sendMsg.textContent = '読み取りが許可されませんでした。下の欄に貼り付けてください。';
        els.sendMsg.className = 'msg error';
        els.sendText.focus();
      } else if (error && error.message) {
        els.sendMsg.textContent = error.message;
        els.sendMsg.className = 'msg error';
      }
    } finally {
      els.sendBtn.disabled = false;
    }
  });

  els.sendText.addEventListener('input', () => {
    clearTimeout(sendTimer);
    const text = els.sendText.value;
    if (!text) return;
    sendTimer = setTimeout(async () => {
      try {
        await send(text);
        els.sendText.value = '';
      } catch (error) {
        els.sendMsg.textContent = error.message;
        els.sendMsg.className = 'msg error';
      }
    }, 450);
  });

  // ---- iPhone → PC（画像） ------------------------------------------------------
  const IMAGE_MODE_KEY = 'clipbridge.imageMode'; // save: 保存 + クリップボード / clip: クリップボードだけ
  const NATIVE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/bmp']); // Windows (GDI+) がそのまま開ける形式
  let imageBusy = false;

  function imageMode() { return storage.get(IMAGE_MODE_KEY) === 'clip' ? 'clip' : 'save'; }
  for (const input of els.imageModeInputs) {
    input.checked = input.value === imageMode();
    input.addEventListener('change', () => { if (input.checked) storage.set(IMAGE_MODE_KEY, input.value); });
  }

  function formatBytes(n) {
    if (!n) return '0 KB';
    return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
  }

  function fileStamp() {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  function setImageMsg(text, kind = '') {
    els.imageMsg.textContent = text;
    els.imageMsg.className = 'msg ' + kind;
  }

  function setProgress(ratio) {
    const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    els.imageBar.style.width = pct + '%';
    els.imageProgress.setAttribute('aria-valuenow', String(pct));
  }

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  async function drawToCanvas(file) {
    let source;
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      source = await loadImageElement(file); // HEIC など createImageBitmap が扱えない形式も <img> なら Safari が描ける
    }
    let width = source.naturalWidth || source.width;
    let height = source.naturalHeight || source.height;
    const limit = 16 * 1024 * 1024; // iOS の canvas 上限（画素数）
    if (width * height > limit) {
      const scale = Math.sqrt(limit / (width * height));
      width = Math.floor(width * scale);
      height = Math.floor(height * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(source, 0, 0, width, height);
    if (source.close) source.close();
    return canvas;
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), type, quality));
  }

  async function toPng(blob) {
    return canvasToBlob(await drawToCanvas(blob), 'image/png');
  }

  async function prepareImage(file) {
    // HEIC / WebP など Windows 側で開けない可能性のある形式は、iPhone 側で JPEG（透過がありうる形式は PNG）に変換してから送る
    if (NATIVE_IMAGE_TYPES.has(file.type)) return file;
    try {
      const canvas = await drawToCanvas(file);
      const keepAlpha = /webp|svg|avif/i.test(file.type);
      const type = keepAlpha ? 'image/png' : 'image/jpeg';
      const blob = await canvasToBlob(canvas, type, 0.92);
      const stem = (file.name || 'image').replace(/\.[^.]+$/, '') || 'image';
      return new File([blob], `${stem}.${keepAlpha ? 'png' : 'jpg'}`, { type });
    } catch {
      return file; // 変換できなければそのまま送る（PC 側で開けない形式なら警告が返る）
    }
  }

  function uploadImage(file, pc, onProgress) {
    const save = imageMode() === 'save' ? '1' : '0';
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${pc.origin}/api/image?name=${encodeURIComponent(file.name || 'image')}&save=${save}`);
      xhr.setRequestHeader('X-Token', pc.token || '');
      xhr.responseType = 'json';
      xhr.timeout = 180000;
      xhr.upload.addEventListener('progress', (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); });
      xhr.addEventListener('load', () => {
        const data = xhr.response && typeof xhr.response === 'object' ? xhr.response : {};
        if (xhr.status === 401) {
          removePc(pc.origin, `${displayName(pc)} との接続が解除されました。PC の画面に表示されている新しいコードで接続し直してください。`);
          reject(new Error('接続が解除されました'));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) { reject(new Error(data.message || `エラー (${xhr.status})`)); return; }
        resolve(data);
      });
      xhr.addEventListener('error', () => {
        setConn('err', 'オフライン', pc);
        reject(new Error(`${displayName(pc)} に接続できません。iPhone の Tailscale がオンか、PC で ClipBridge が起動しているか確認してください。`));
      });
      xhr.addEventListener('timeout', () => reject(new Error('送信がタイムアウトしました。通信状態を確認してください。')));
      xhr.addEventListener('abort', () => reject(new Error('送信を中止しました。')));
      xhr.send(file);
    });
  }

  async function sendImages(files, from = 'picker') {
    const target = active;
    if (!target || imageBusy || !files.length) return;
    imageBusy = true;
    els.imageBtn.disabled = true;
    els.imageDetail.hidden = true;
    els.imageProgress.hidden = false;
    setProgress(0);
    let sent = 0;
    let last = null;
    let failure = null;
    try {
      for (let index = 0; index < files.length; index += 1) {
        const counter = files.length > 1 ? `（${index + 1} / ${files.length}）` : '';
        setImageMsg(`画像を準備しています…${counter}`);
        const file = await prepareImage(files[index]);
        setImageMsg(`${displayName(target)} へ送信中…${counter}`);
        setProgress(0);
        last = await uploadImage(file, target, setProgress);
        sent += 1;
      }
    } catch (error) {
      failure = error;
    }
    els.imageProgress.hidden = true;
    els.imageBtn.disabled = false;
    imageBusy = false;
    const name = displayName(target);
    if (sent && last) {
      vibrate();
      let text;
      if (last.saved && last.clipboard) {
        text = sent > 1
          ? `${sent} 枚を ${name} に保存し、最後の 1 枚をクリップボードに入れました。`
          : `${last.name}（${formatBytes(last.size)}）を ${name} に保存し、クリップボードに入れました。PC で Ctrl+V で貼り付けできます。`;
      } else if (last.saved) {
        text = `${sent > 1 ? `${sent} 枚` : last.name} を ${name} に保存しました（クリップボードには入れられませんでした: ${last.warning}）`;
      } else {
        text = sent > 1
          ? `${sent} 枚を送り、最後の 1 枚を ${name} のクリップボードに入れました（保存はしていません）。`
          : `${formatBytes(last.size)} の画像を ${name} のクリップボードに入れました（保存はしていません）。PC で Ctrl+V で貼り付けできます。`;
      }
      setImageMsg(text, 'ok');
      if (last.saved) {
        els.imageDetail.textContent = `保存先: ${last.path || last.dir}`;
        els.imageDetail.hidden = false;
      }
      toast(`${name} へ送りました`);
      if (from === 'clipboard') {
        els.sendMsg.textContent = `iPhone のコピー内容（画像）を ${name} へ送りました`;
        els.sendMsg.className = 'msg ok';
      }
    }
    if (failure) {
      setImageMsg((sent ? `${sent} 枚を送ったあとにエラー: ` : '送れませんでした: ') + failure.message, 'error');
      if (from === 'clipboard') {
        els.sendMsg.textContent = failure.message;
        els.sendMsg.className = 'msg error';
      }
    }
  }

  els.imageBtn.addEventListener('click', () => {
    if (!active || imageBusy) return;
    els.imageInput.value = '';
    els.imageInput.click();
  });
  els.imageInput.addEventListener('change', async () => {
    const files = Array.from(els.imageInput.files || []);
    if (files.length) await sendImages(files);
    els.imageInput.value = '';
  });

  // ---- Pro: 履歴（直近 100 件の検索・再送・ピン留め） -------------------------------
  const FREE_PC_LIMIT = 2;
  let historyTimer = null;
  let historyRequest = 0;

  async function fetchHealth(origin) {
    try {
      const response = await fetch(origin + '/api/health', { cache: 'no-store', mode: 'cors' });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  // ---- Pro: ライセンスを PC から PC へ運ぶ ---------------------------------------
  // iPhone は登録済みのすべての PC に直接つながるので、Pro が有効な PC のキーを、まだ有効でない PC
  // （または同じ契約で期限が古い PC）へ届ける。キーは PC 側で署名を検証し、iPhone には保存しない。
  async function licenseOf(pc) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(pc.origin + '/api/license', { cache: 'no-store', mode: 'cors', headers: { 'X-Token': pc.token || '' }, signal: controller.signal });
      return response.ok ? await response.json() : null;
    } catch {
      return null; // オフライン、または配布に対応していない古い版
    } finally {
      clearTimeout(timer);
    }
  }

  function betterLicense(a, b) {
    // 無期限 > 期限が遠い順（expires は YYYY-MM-DD なので文字列比較でよい）
    if (!b || !b.pro || !b.key) return a;
    if (!a) return b;
    if (!a.expires) return a;
    if (!b.expires) return b;
    return b.expires > a.expires ? b : a;
  }

  async function findLicense() {
    const found = await Promise.all(pcs.map(licenseOf));
    return found.reduce(betterLicense, null);
  }

  let sharingLicense = false;
  async function shareLicense() {
    if (sharingLicense || pcs.length < 2) return;
    sharingLicense = true;
    try {
      const states = await Promise.all(pcs.map(async (pc) => ({ pc, license: await licenseOf(pc) })));
      const best = states.map((state) => state.license).reduce(betterLicense, null);
      if (!best) return;
      const applied = [];
      for (const { pc, license } of states) {
        if (!license) continue; // つながらない PC は次の機会に
        const behind = !license.pro || (license.id === best.id && !!license.expires && (!best.expires || best.expires > license.expires));
        if (!behind) continue;
        try {
          const response = await fetch(pc.origin + '/api/license', {
            method: 'POST', cache: 'no-store', mode: 'cors',
            headers: { 'X-Token': pc.token || '', 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: best.key }),
          });
          const result = response.ok ? await response.json() : null;
          if (!result || !result.applied) continue;
          const wasPro = !!pc.pro;
          const updated = upsertPc({ origin: pc.origin, pro: !!result.pro });
          if (!wasPro && result.pro) applied.push(displayName(updated));
          if (active && active.origin === pc.origin) {
            active = updated;
            renderHistoryState();
            if (result.pro) loadHistory(true);
          }
        } catch { /* 次の機会に */ }
      }
      if (applied.length) toast(`${applied.join('、')} に ClipBridge Pro を適用しました`, 'ok');
    } finally {
      sharingLicense = false;
    }
  }

  function renderHistoryState() {
    const pro = !!(active && active.pro);
    els.historyLocked.hidden = pro;
    els.historyBody.hidden = !pro;
    if (!pro) els.historyMeta.textContent = '';
  }

  function setHistoryMsg(text, kind = '') {
    els.historyMsg.textContent = text;
    els.historyMsg.className = 'msg ' + kind;
  }

  async function fetchBlob(pc, path) {
    const response = await fetch(pc.origin + path, { cache: 'no-store', mode: 'cors', headers: { 'X-Token': pc.token || '' } });
    if (!response.ok) throw new Error('取得できませんでした');
    return response.blob();
  }

  function historyItem(entry, pc) {
    const li = document.createElement('li');
    li.className = 'history-item' + (entry.pinned ? ' pinned' : '');
    let thumb = null;
    if (entry.kind === 'image') {
      const label = document.createElement('p');
      label.className = 'history-text';
      label.textContent = `画像 ${entry.width}×${entry.height} ・ ${formatBytes(entry.size)}`;
      li.append(label);
    } else {
      const text = document.createElement('pre');
      text.className = 'history-text';
      text.textContent = entry.text + (entry.truncated ? ' …' : '');
      text.addEventListener('click', () => text.classList.toggle('expanded'));
      li.append(text);
    }
    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.textContent = [
      entry.source === 'phone' ? 'iPhone から' : 'PC でコピー',
      relativeTime(entry.created),
      entry.kind === 'text' ? `${entry.length.toLocaleString()} 文字` : '',
      entry.pinned ? 'ピン留め' : '',
    ].filter(Boolean).join(' ・ ');
    const actions = document.createElement('div');
    actions.className = 'history-actions';
    const button = (label, className, handler) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn small ' + className;
      el.textContent = label;
      el.addEventListener('click', async () => {
        el.disabled = true;
        try { await handler(el); } catch (error) { setHistoryMsg(error.message, 'error'); } finally { el.disabled = false; }
      });
      return el;
    };
    actions.append(button('PC へ戻す', 'primary', async () => {
      await api(`/api/history/${entry.id}/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, pc);
      vibrate();
      toast(`${displayName(pc)} のクリップボードに戻しました`);
    }));
    if (entry.kind === 'text') {
      actions.append(button('iPhone にコピー', '', async () => {
        let text = entry.text;
        if (entry.truncated) text = (await api(`/api/history/${entry.id}`, {}, pc)).text;
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('このブラウザーではコピーできません');
        await navigator.clipboard.writeText(text);
        vibrate();
        toast('iPhone にコピーしました');
      }));
    } else {
      actions.append(button('表示', '', async (el) => {
        if (thumb) { thumb.remove(); thumb = null; el.textContent = '表示'; return; }
        const blob = await fetchBlob(pc, `/api/history/${entry.id}/image`);
        thumb = document.createElement('img');
        thumb.className = 'history-thumb';
        thumb.alt = '履歴の画像';
        thumb.src = URL.createObjectURL(blob);
        li.insertBefore(thumb, meta);
        el.textContent = '閉じる';
      }));
    }
    actions.append(button(entry.pinned ? 'ピン留め解除' : 'ピン留め', entry.pinned ? 'on' : '', async () => {
      await api(`/api/history/${entry.id}/pin`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: !entry.pinned }) }, pc);
      loadHistory(true);
    }));
    actions.append(button('削除', 'danger', async () => {
      await api(`/api/history/${entry.id}/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, pc);
      loadHistory(true);
    }));
    li.append(meta, actions);
    return li;
  }

  async function loadHistory(force = false) {
    const pc = active;
    if (!pc || !pc.pro || els.mainView.hidden) return;
    const request = ++historyRequest;
    const query = els.historySearch.value.trim();
    try {
      const data = await api('/api/history?q=' + encodeURIComponent(query) + '&limit=50', {}, pc);
      if (request !== historyRequest || !active || active.origin !== pc.origin) return; // 古い応答は捨てる
      els.historyList.innerHTML = '';
      if (!data.items.length) {
        const empty = document.createElement('li');
        empty.className = 'history-empty';
        empty.textContent = query ? '一致する項目がありません。' : 'まだ履歴がありません。PC でコピーするか、ここから送ると記録されます。';
        els.historyList.appendChild(empty);
      }
      for (const entry of data.items) els.historyList.appendChild(historyItem(entry, pc));
      els.historyMeta.textContent = `${data.total} 件 ・ ピン留め ${data.pinned}`;
      setHistoryMsg('');
    } catch (error) {
      if (force || !els.historyList.children.length) setHistoryMsg(error.message, 'error');
    }
  }

  function scheduleHistoryRefresh() {
    clearTimeout(historyTimer);
    historyTimer = setTimeout(() => loadHistory(false), 700);
  }

  els.historySearch.addEventListener('input', () => {
    clearTimeout(historyTimer);
    historyTimer = setTimeout(() => loadHistory(true), 300);
  });

  // ---- SSE 接続 ----------------------------------------------------------------
  function connect() {
    if (!active || eventSource) return;
    const pc = active;
    setConn('warn', '接続中…', pc);
    eventSource = new EventSource(pc.origin + '/api/events?t=' + encodeURIComponent(pc.token));
    eventSource.addEventListener('open', () => setConn('ok', '接続中', pc));
    eventSource.addEventListener('clip', (event) => {
      try {
        const data = JSON.parse(event.data);
        render(data);
        noteShortcutArrival(data);
      } catch { /* ignore */ }
      scheduleHistoryRefresh();
    });
    eventSource.addEventListener('error', async () => {
      setConn('warn', '再接続中…', pc);
      // EventSource からは 401 を判別できないため、通常の API で確認する
      try { await api('/api/clip', {}, pc); } catch { /* 解除済み or 一時的な切断（オフライン表示は api 側） */ }
    });
    // PC 名と Pro の状態、PC 側の更新の有無を取り直す（Pro はライセンス適用で変わる）
    fetchHealth(pc.origin).then((data) => {
      if (!data) return;
      const updated = upsertPc({ origin: pc.origin, name: data.pc_name || pc.name || '', pro: !!data.pro, shortcut_url: data.shortcut_url || pc.shortcut_url || '' });
      if (active && active.origin === pc.origin) {
        const becamePro = !!data.pro && !pc.pro;
        active = updated; // 使用中の PC の表示名・Pro 状態も更新する
        showMainLabels();
        renderHistoryState();
        renderUpdateNotice(pc, data);
        if (becamePro || (data.pro && !els.historyList.children.length)) loadHistory(true);
      }
      shareLicense();
    });
  }

  // PC 側に新しいバージョンがあるときの案内（更新そのものは PC の画面で行う）
  const noticedUpdates = new Set();
  function renderUpdateNotice(pc, health) {
    const latest = health.update_available ? (health.latest_version || '') : '';
    els.updateNotice.hidden = !latest;
    if (!latest) return;
    els.updateNotice.textContent = `${displayName(pc)} の ClipBridge に新しいバージョン${latest && !latest.includes(' ') ? ` ${latest}` : ''}があります。PC のセットアップ画面に出ているお知らせから更新できます。`;
    const key = pc.origin + '|' + latest;
    if (!noticedUpdates.has(key)) {
      noticedUpdates.add(key);
      toast(`${displayName(pc)} に新しいバージョンがあります。PC の画面から更新してください。`);
    }
  }

  function showMainLabels() {
    els.pcSwitchName.textContent = displayName(active);
    els.pcName.textContent = active ? `接続先: ${displayName(active)}` : '';
    renderPcList();
  }

  function disconnect() {
    if (eventSource) { eventSource.close(); eventSource = null; }
  }

  async function refresh() {
    if (!active) return;
    try { render(await api('/api/clip')); } catch { /* 接続不可は pill 側で表示 */ }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      disconnect();
      if (active && !els.mainView.hidden) { refresh(); connect(); }
    } else {
      disconnect();
    }
  });
  window.addEventListener('pageshow', (event) => { if (event.persisted && active && !els.mainView.hidden) { disconnect(); refresh(); connect(); } });

  // ---- 初回セットアップ（ペアリング直後のウィザード） ----------------------------------
  const DEFAULT_SHORTCUT_URL = 'https://www.icloud.com/shortcuts/36c11823bdb7479b9fb2c47e0c917beb';
  let onboardSteps = [];
  let onboardIndex = 0;
  let onboardPc = null;

  function onboardStepList() {
    const steps = ['welcome'];
    if (isIOS && !standalone) steps.push('home');
    steps.push('shortcut', 'done');
    return steps;
  }

  function renderOnboardStep() {
    const step = onboardSteps[onboardIndex];
    for (const card of els.onboardView.querySelectorAll('.onboard-step')) card.hidden = card.dataset.step !== step;
    els.onboardDots.innerHTML = '';
    onboardSteps.forEach((_, index) => {
      const dot = document.createElement('li');
      dot.className = index === onboardIndex ? 'on' : (index < onboardIndex ? 'done' : '');
      els.onboardDots.appendChild(dot);
    });
    const name = displayName(onboardPc);
    const titles = {
      welcome: ['接続できました', `${name} とつながりました。使い方を 1 分で確認しましょう。`],
      home: ['ホーム画面に追加', 'アプリのように開けるようにします。'],
      shortcut: ['ショートカットを設定', `iPhone でコピーした文字を、画面を開かずに ${name} へ送れるようにします。`],
      done: ['準備ができました', 'いつでも「接続」カードの「セットアップガイド」から見直せます。'],
    };
    const [title, lead] = titles[step];
    els.onboardTitle.textContent = title;
    els.onboardLead.textContent = lead;
    els.onboardEyebrow.textContent = `セットアップ ${onboardIndex + 1} / ${onboardSteps.length}`;
    els.onboardBack.hidden = onboardIndex === 0;
    els.onboardNext.textContent = onboardIndex === onboardSteps.length - 1 ? '使い始める' : '次へ';
    els.onboardSkip.hidden = onboardIndex === onboardSteps.length - 1;
    if (step === 'shortcut') {
      els.shortcutAddBtn.href = onboardPc.shortcut_url || DEFAULT_SHORTCUT_URL;
      els.shortcutUrlText.textContent = onboardPc.origin + '/api/clip';
      els.shortcutTokenText.dataset.masked = '1';
      els.shortcutTokenText.textContent = '••••••••••••';
      els.shortcutTokenReveal.textContent = '表示';
      const ok = storage.get('clipbridge.shortcutOk:' + onboardPc.origin);
      els.shortcutTestMsg.textContent = ok ? `✅ ショートカットから届いています（${ok}）` : 'まだ届いていません';
      els.shortcutTestMsg.className = 'msg ' + (ok ? 'ok' : '');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function showOnboarding(force = false) {
    stopScan();
    if (!active) return;
    if (!force && storage.get(onboardedKey(active.origin))) return;
    onboardPc = active;
    onboardSteps = onboardStepList();
    onboardIndex = 0;
    closeMenu();
    els.mainView.hidden = true;
    els.pairView.hidden = true;
    els.addView.hidden = true;
    els.onboardView.hidden = false;
    setNav(false);
    els.conn.hidden = true;
    els.pcSwitch.hidden = false;
    els.pcSwitchName.textContent = displayName(active);
    connect(); // SSE をつないだままにして、ショートカットからの到着を検知する
    renderOnboardStep();
  }

  function finishOnboarding() {
    if (onboardPc) storage.set(onboardedKey(onboardPc.origin), new Date().toISOString());
    storage.remove(ONBOARDING_KEY);
    showMain();
    refresh();
  }

  els.onboardNext.addEventListener('click', () => {
    if (onboardIndex >= onboardSteps.length - 1) { finishOnboarding(); return; }
    onboardIndex += 1;
    renderOnboardStep();
  });
  els.onboardBack.addEventListener('click', () => { if (onboardIndex > 0) { onboardIndex -= 1; renderOnboardStep(); } });
  els.onboardSkip.addEventListener('click', finishOnboarding);
  els.guideBtn.addEventListener('click', () => showOnboarding(true));

  els.shortcutTokenReveal.addEventListener('click', () => {
    const masked = els.shortcutTokenText.dataset.masked === '1';
    els.shortcutTokenText.dataset.masked = masked ? '0' : '1';
    els.shortcutTokenText.textContent = masked ? (onboardPc ? onboardPc.token : '') : '••••••••••••';
    els.shortcutTokenReveal.textContent = masked ? '隠す' : '表示';
  });

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* フォールバックへ */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }

  for (const button of els.onboardView.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', async () => {
      const id = button.dataset.copy;
      const value = id === 'shortcutTokenText' ? (onboardPc ? onboardPc.token : '') : els[id].textContent;
      const label = id === 'shortcutTokenText' ? 'X-Token の値' : 'URL';
      if (await copyText(value)) { vibrate(); toast(`${label}をコピーしました。ショートカットに貼り付けてください。`); }
      else toast('コピーできませんでした。値を長押しして選択してください。', 'error');
    });
  }

  function noteShortcutArrival(data) {
    // ショートカット（URL の内容を取得）経由で届いたら、セットアップの確認を完了にする
    if (!data || data.source !== 'phone' || data.via !== 'shortcut' || !active) return;
    const stamp = new Date(data.updated * 1000);
    const label = `${String(stamp.getHours()).padStart(2, '0')}:${String(stamp.getMinutes()).padStart(2, '0')} に ${data.length.toLocaleString()} 文字`;
    const first = !storage.get('clipbridge.shortcutOk:' + active.origin);
    storage.set('clipbridge.shortcutOk:' + active.origin, label);
    if (!els.onboardView.hidden && onboardSteps[onboardIndex] === 'shortcut') {
      els.shortcutTestMsg.textContent = `✅ ショートカットから届きました（${label}）`;
      els.shortcutTestMsg.className = 'msg ok';
      vibrate();
    } else if (first) {
      toast('ショートカットからの送信を確認しました');
    }
  }

  // ---- 解除 ----------------------------------------------------------------------
  els.unpairBtn.addEventListener('click', () => {
    if (!active) return;
    if (!window.confirm(`${displayName(active)} の接続を解除しますか？`)) return;
    removePc(active.origin, pcs.length <= 1 ? '接続を解除しました。再接続するには PC の画面に表示されているコードを入力してください。' : '');
    if (!active) els.pairMsg.className = 'msg';
  });

  // ---- 起動 ----------------------------------------------------------------------
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* 省略可能な機能 */ });
  }

  if (pairResult === 'invalid') {
    if (active) {
      showMain();
      refresh();
      toast('このリンクは使えなくなっています。PC の画面の最新のコードを使ってください。', 'error');
    } else {
      showPair('このリンクは使えなくなっています。PC の画面に表示されている最新のコードを入力してください。');
    }
  } else if (active && (pendingOnboarding === active.origin || storage.get(ONBOARDING_KEY) === active.origin) && !storage.get(onboardedKey(active.origin))) {
    showOnboarding(); // ペアリング直後: 初回セットアップから始める（SSE はつないだまま）
    refresh();
  } else if (active) {
    storage.remove(ONBOARDING_KEY);
    showMain();
    refresh();
  } else {
    showPair('');
  }
})();
