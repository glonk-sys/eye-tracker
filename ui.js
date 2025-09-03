(() => {
  // Build top-left control bar
  const ui = document.createElement('div');
  ui.className = 'app-ui';
  ui.innerHTML = `
    <button class="btn-start" id="btnStart">Start</button>
    <button class="btn-stop"  id="btnStop"  disabled>Stop</button>
    <button class="btn-toggle" id="btnHands" disabled>Hands: Off</button>
    <span class="ui-status" id="uiStatus">Idle. Click Start to allow camera.</span>
  `;
  document.querySelector('.wrap').appendChild(ui);

  // HUD bottom center
  const hud = document.createElement('div');
  hud.className = 'hud';
  hud.innerHTML = `
    <span class="dot" id="faceDot"></span><span>Face</span>
    <span>·</span>
    <span id="hudHands">Hands: 0</span>
    <span>·</span>
    <span id="hudFps">FPS: —</span>
  `;
  document.querySelector('.wrap').appendChild(hud);

  // Debug panel (collapsible)
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `
    <button class="collapse" id="panelToggle">▾</button>
    <h3>Debug Panel</h3>
    <div class="row"><span>Face:</span><strong id="dbgFace">—</strong></div>
    <div class="row"><span>Hands Detected:</span><strong id="dbgHands">0</strong></div>
    <div class="row"><span>FPS (loop):</span><strong id="dbgFps">—</strong></div>
    <div class="tog"><input type="checkbox" id="chkShowBones" checked /><label for="chkShowBones">Show bones/joints</label></div>
    <div class="tog"><input type="checkbox" id="chkThickLines" checked /><label for="chkThickLines">Thick neon lines</label></div>
    <div class="log" id="dbgLog"></div>
  `;
  document.querySelector('.wrap').appendChild(panel);

  // Elements
  const btnStart = document.getElementById('btnStart');
  const btnStop  = document.getElementById('btnStop');
  const btnHands = document.getElementById('btnHands');
  const uiStatus = document.getElementById('uiStatus');
  const faceDot  = document.getElementById('faceDot');
  const hudHands = document.getElementById('hudHands');
  const hudFps   = document.getElementById('hudFps');

  const dbgFace  = document.getElementById('dbgFace');
  const dbgHands = document.getElementById('dbgHands');
  const dbgFps   = document.getElementById('dbgFps');
  const dbgLog   = document.getElementById('dbgLog');

  // Panel collapse
  const panelToggle = document.getElementById('panelToggle');
  let panelOpen = true;
  panelToggle.onclick = () => {
    panelOpen = !panelOpen;
    panel.style.height = panelOpen ? '' : '40px';
    panel.querySelectorAll(':scope > :not(.collapse)').forEach(el => el.style.display = panelOpen ? '' : 'none');
    panelToggle.textContent = panelOpen ? '▾' : '▸';
  };

  function setButtonsState(running) {
    btnStart.disabled = running;
    btnStop.disabled  = !running;
    btnHands.disabled = !running;
  }

  // Wire buttons -> App
  btnStart.onclick = async () => {
    await window.App.start();
    setButtonsState(true);
  };
  btnStop.onclick = () => {
    window.App.stop();
    setButtonsState(false);
    btnHands.textContent = 'Hands: Off';
  };
  btnHands.onclick = () => {
    window.App.toggleHands();
    const enabled = window.App.isHandsEnabled();
    btnHands.textContent = enabled ? 'Hands: On' : 'Hands: Off';
  };

  // Subscribe to tracker events
  window.App.on('status', (msg) => { uiStatus.textContent = msg; });
  window.App.on('fps', (fps) => { hudFps.textContent = `FPS: ${fps}`; dbgFps.textContent = String(fps); });
  window.App.on('handsCount', (n) => { hudHands.textContent = `Hands: ${n}`; dbgHands.textContent = String(n); });
  window.App.on('face', ({ok}) => {
    faceDot.className = 'dot ' + (ok ? 'ok' : 'bad');
    dbgFace.textContent = ok ? 'OK' : 'No face';
  });
  window.App.on('log', (m) => {
    dbgLog.textContent += m + '\n';
    dbgLog.scrollTop = dbgLog.scrollHeight;
  });

  // Feature check
  if (!('mediaDevices' in navigator && 'getUserMedia' in navigator.mediaDevices)) {
    uiStatus.textContent = 'Your browser doesn’t support webcam access. Try Chrome/Edge/Firefox.';
    btnStart.disabled = true;
  }
})();
