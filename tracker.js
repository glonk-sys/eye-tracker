(() => {
  // ---------- DOM ----------
  const video      = document.getElementById('video');
  const eyeCanvas  = document.getElementById('output');
  const eyeCtx     = eyeCanvas.getContext('2d', { alpha: true });
  const fxCanvas   = document.getElementById('fx');
  const handCanvas = document.getElementById('handFx');
  const handCtx    = handCanvas.getContext('2d', { alpha: true });
  const gazeDot    = document.getElementById('gazeDot');

  // ---------- State ----------
  let stream = null, running = false;
  let faceMesh = null, hands = null, handsReady = false;
  let faceBusy = false, handsBusy = false, handsEnabled = false;

  // Eye movement (for debug)
  let prevAvgX = null, velX = 0;

  // FPS
  let lastTs = performance.now(), fpsSm = 0;

  // ---------- Simple event bus for UI ----------
  const listeners = {};
  function emit(evt, data){ (listeners[evt]||[]).forEach(fn => { try{fn(data);}catch{} }); }
  function on(evt, fn){ (listeners[evt] = listeners[evt] || []).push(fn); }

  // Public API
  window.App = {
    on,
    start,
    stop,
    toggleHands,
    isRunning: () => running,
    isHandsEnabled: () => handsEnabled,
    debugOnce: () => {
      const THRESH = 0.002;
      let text = 'nochange';
      if (velX >  THRESH) text = 'eyemovedright';
      if (velX < -THRESH) text = 'eyemovedleft';
      if (window.overlayManager) window.overlayManager.flashMessage(text, 1000);
      emit('log', 'Debug: ' + text);
    }
  };

  // ---------- Utils ----------
  function sizeCanvases() {
    if (!video.videoWidth) return;
    const W = video.videoWidth, H = video.videoHeight;
    if (eyeCanvas.width  !== W || eyeCanvas.height  !== H) { eyeCanvas.width  = W; eyeCanvas.height  = H; }
    if (fxCanvas.width   !== W || fxCanvas.height   !== H) { fxCanvas.width   = W; fxCanvas.height   = H; }
    if (handCanvas.width !== W || handCanvas.height !== H) { handCanvas.width = W; handCanvas.height = H; }
  }
  const avg = (arr)=>({ x:arr.reduce((a,b)=>a+b.x,0)/arr.length, y:arr.reduce((a,b)=>a+b.y,0)/arr.length });

  // ---------- Minimal draw helpers (no external deps) ----------
  const HAND_CONNS = (window.HAND_CONNECTIONS) || [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [0,9],[9,10],[10,11],[11,12],
    [0,13],[13,14],[14,15],[15,16],
    [0,17],[17,18],[18,19],[19,20]
  ];
  function drawConnectors(ctx, landmarks, connections, color, lw){
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath();
    for (const [i,j] of connections) {
      const a = landmarks[i], b = landmarks[j]; if (!a || !b) continue;
      ctx.moveTo(a.x * ctx.canvas.width, a.y * ctx.canvas.height);
      ctx.lineTo(b.x * ctx.canvas.width, b.y * ctx.canvas.height);
    }
    ctx.stroke(); ctx.restore();
  }
  function drawDots(ctx, landmarks, color, r){
    ctx.save(); ctx.fillStyle = color;
    for (const p of landmarks) { ctx.beginPath(); ctx.arc(p.x*ctx.canvas.width, p.y*ctx.canvas.height, r, 0, Math.PI*2); ctx.fill(); }
    ctx.restore();
  }

  // ---------- Models ----------
  function setupFaceMesh() {
    faceMesh = new FaceMesh({
      locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/${f}`
    });
    faceMesh.setOptions({
      maxNumFaces: 1,
      refineLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    faceMesh.onResults(onFaceResults);
  }
  function ensureHands() {
    if (handsReady) return;
    hands = new Hands({
      locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/${f}`
    });
    hands.setOptions({
      selfieMode: false, // we mirror in draw code
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    hands.onResults(onHandResults);
    handsReady = true;
  }

  // ---------- Results ----------
  function onFaceResults(res) {
    sizeCanvases();
    eyeCtx.clearRect(0,0,eyeCanvas.width, eyeCanvas.height);

    if (res.multiFaceLandmarks && res.multiFaceLandmarks.length) {
      const lm = res.multiFaceLandmarks[0];
      const rIris = [468,469,470,471,472].map(i=>lm[i]).filter(Boolean);
      const lIris = [473,474,475,476,477].map(i=>lm[i]).filter(Boolean);
      const r = avg(rIris), l = avg(lIris);

      // pupils (video/canvas are mirrored by CSS)
      eyeCtx.fillStyle = '#ffffff';
      eyeCtx.beginPath(); eyeCtx.arc(r.x*eyeCanvas.width, r.y*eyeCanvas.height, 3, 0, Math.PI*2); eyeCtx.fill();
      eyeCtx.beginPath(); eyeCtx.arc(l.x*eyeCanvas.width, l.y*eyeCanvas.height, 3, 0, Math.PI*2); eyeCtx.fill();

      // movement smoothing (for debug)
      const avgX = (r.x + l.x)/2;
      if (prevAvgX == null) prevAvgX = avgX;
      const dx = avgX - prevAvgX; velX = 0.85*velX + 0.15*dx; prevAvgX = avgX;

      gazeDot.style.left = (avgX*innerWidth).toFixed(1)+'px';
      gazeDot.style.top  = (((r.y + l.y)/2)*innerHeight).toFixed(1)+'px';

      emit('face', { ok: true });
    } else {
      emit('face', { ok: false });
    }

    if (window.overlayManager) {
      window.overlayManager.update({ size: { w: eyeCanvas.width, h: eyeCanvas.height }, mirrored: true });
      window.overlayManager.render(fxCanvas.getContext('2d'), fxCanvas);
    }
  }

  function onHandResults(res) {
    sizeCanvases();
    handCtx.clearRect(0,0,handCanvas.width, handCanvas.height);

    const w = handCanvas.width, h = handCanvas.height;
    const list = res.multiHandLandmarks || [];
    emit('handsCount', list.length);

    if (list.length === 0) return;

    // mirror drawing so it aligns with mirrored video
    handCtx.save(); handCtx.translate(w, 0); handCtx.scale(-1, 1);

    for (const lm of list) {
      // big wrist dot
      const wrist = lm[0];
      handCtx.beginPath(); handCtx.arc(wrist.x*w, wrist.y*h, 12, 0, Math.PI*2);
      handCtx.fillStyle = '#22d3ee'; handCtx.globalAlpha = 0.9; handCtx.fill();

      // bones & joints
      drawConnectors(handCtx, lm, HAND_CONNS, '#39ff14', 5);
      drawDots(handCtx, lm, '#ff2a6d', 3);
    }
    handCtx.restore();
  }

  // ---------- Main loop ----------
  function loop() {
    if (!running) return;

    // FPS
    const now = performance.now(), dt = now - lastTs; lastTs = now;
    const inst = dt > 0 ? 1000/dt : 0; fpsSm = fpsSm ? (fpsSm*0.9 + inst*0.1) : inst;
    emit('fps', Math.round(fpsSm));

    if (faceMesh && !faceBusy) {
      faceBusy = true;
      faceMesh.send({ image: video }).catch(e => emit('log', 'Face err: '+e)).finally(()=>{ faceBusy = false; });
    }
    if (handsEnabled && hands && !handsBusy) {
      handsBusy = true;
      hands.send({ image: video }).catch(e => emit('log', 'Hands err: '+e)).finally(()=>{ handsBusy = false; });
    }
    requestAnimationFrame(loop);
  }

  // ---------- Controls (called by UI) ----------
  async function start() {
    if (running) return;
    running = true;
    emit('status','Starting camera…');

    setupFaceMesh();

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
        audio: false
      });
    } catch (e) {
      running = false; emit('status','Camera error: '+(e?.message || e)); return;
    }

    video.srcObject = stream;
    await video.play();
    sizeCanvases();
    emit('status','Camera started.');
    loop();
  }

  function stop() {
    running = false;
    emit('status','Stopped.');
    try { if (stream) for (const t of stream.getTracks()) t.stop(); } catch {}
    eyeCtx.clearRect(0,0,eyeCanvas.width,eyeCanvas.height);
    handCtx.clearRect(0,0,handCanvas.width,handCanvas.height);
    fxCanvas.getContext('2d').clearRect(0,0,fxCanvas.width,fxCanvas.height);
    prevAvgX = null; velX = 0;
    emit('handsCount', 0);
  }

  function toggleHands() {
    if (!handsEnabled) {
      ensureHands(); handsEnabled = true; emit('status','Hand tracking enabled.');
    } else {
      handsEnabled = false; emit('status','Hand tracking disabled.');
      handCtx.clearRect(0,0,handCanvas.width,handCanvas.height);
      emit('handsCount', 0);
    }
  }
})();
