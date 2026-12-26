// Camera and gesture recognition. It only tells the Workspace what the hands are doing.
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const { HandLandmarker, FilesetResolver } = await import(VISION + '/vision_bundle.mjs');

export class HandController {
  constructor(workspace, video, cursor) {
    Object.assign(this, { workspace, video, cursor, mode: null, lost: 0, smooth: null, lastTime: -1 });
    // One dot per hand, between the thumb and index finger
    this.dots = Array.from({ length: 2 }, () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;width:16px;height:16px;margin:-8px;box-sizing:border-box;' +
        'border-radius:50%;border:2px solid #fff;display:none;pointer-events:none;z-index:9';
      document.body.append(dot);
      return dot;
    });
    // A line from thumb to index finger for each hand
    const svg = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(svg, 'svg');
    layer.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:8';
    this.links = this.dots.map(() => {
      const line = document.createElementNS(svg, 'polyline');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#d3d3d3');          // light gray
      line.setAttribute('stroke-width', '1.5');         // thin
      line.setAttribute('stroke-dasharray', '6 6');     // broken: 6px dash, 6px gap
      line.setAttribute('stroke-linecap', 'round');
      layer.append(line);
      return line;
    });
    document.body.append(layer);
    // Fills up while a peace sign is held over a table
    this.ring = document.createElement('div');
    this.ring.style.cssText = 'position:fixed;width:52px;height:52px;margin:-26px;border-radius:50%;display:none;pointer-events:none;z-index:9;' +
      'mask:radial-gradient(closest-side,#0000 78%,#000 80%);-webkit-mask:radial-gradient(closest-side,#0000 78%,#000 80%)';
    document.body.append(this.ring);
  }
  async start() {
    const files = await FilesetResolver.forVisionTasks(VISION + '/wasm');
    this.landmarker ??= await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath:
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        delegate: 'GPU' },                // use the graphics card: much faster
      runningMode: 'VIDEO', numHands: 2
    });
    this.video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360, frameRate: { ideal: 60 } } });
    await this.video.play();
    this.loop();
  }
  stop() {
    cancelAnimationFrame(this.request);
    this.video.srcObject?.getTracks().forEach(track => track.stop());   // turns the camera light off
    this.video.srcObject = null;
    this.workspace.cancel();                        // drop any unfinished gesture
    this.endPeace();
    this.mode = this.smooth = null;
    this.lastTime = -1;
    [...this.dots, ...this.links].forEach(el => el.style.display = 'none');
    this.cursor.style.display = 'none';
  }

  // ---- Reading hand shapes ----
  distance(a, b) { return Math.hypot((a.x - b.x) * this.video.videoWidth, (a.y - b.y) * this.video.videoHeight); }
  pinch(h) { return this.distance(h[4], h[8]) / this.distance(h[0], h[9]); }
  isFist(h) {
    return [8, 12, 16, 20].every(tip => this.distance(h[tip], h[0]) < this.distance(h[tip - 2], h[0])) &&
      this.distance(h[8], h[0]) < this.distance(h[5], h[0]) * 1.2;
  }
  // Index and middle finger up and apart, the other two folded
  isPeace(h) {
    const reach = i => this.distance(h[i], h[0]);
    return [8, 12].every(tip => reach(tip) > reach(tip - 2) * 1.1) && [16, 20].every(tip => reach(tip) < reach(tip - 2)) &&
      this.distance(h[8], h[12]) > this.distance(h[0], h[9]) * 0.25 && this.pinch(h) > 0.5;
  }
  peacePoint(h) { return this.screenPoint({ x: (h[8].x + h[12].x) / 2, y: (h[8].y + h[12].y) / 2 }); }
  pinchPoint(h) {
    return this.screenPoint({ x: (h[4].x + h[8].x) / 2, y: (h[4].y + h[8].y) / 2 });
  }
  // Turns a camera point (0 to 1) into the same spot you see on the video
  screenPoint(p) {
    const box = this.video.getBoundingClientRect();
    const { videoWidth: w, videoHeight: h } = this.video;
    const scale = Math.max(box.width / w, box.height / h);      // matches object-fit: cover
    return { x: box.left + (box.width - w * scale) / 2 + (1 - p.x) * w * scale,    // 1 - x mirrors it
             y: box.top + (box.height - h * scale) / 2 + p.y * h * scale };
  }

  // ---- Deciding what to do ----
  update(hands) {
    const peace = !this.mode && hands.find(h => this.isPeace(h));
    if (peace || this.peace) return this.holdPeace(peace);
    const limit = this.mode === 'frame' ? 0.6 : 0.4;
    const twoFists = this.mode !== 'frame' && hands.length === 2 && hands.every(h => this.isFist(h));
    if (twoFists) this.zoomHands(hands);
    else if (this.mode === 'zoom') {
      if (++this.lost > 8) this.mode = 'wait';
    } else if (this.mode === 'wait') {       // open your hands before the next gesture
      if (hands.every(h => !this.isFist(h) && this.pinch(h) > 0.5)) this.mode = this.smooth = null;
    } else if (hands.length === 2 && hands.every(h => this.pinch(h) < limit)) this.twoHands(hands);
    else if (this.mode === 'frame') this.finishFrame(hands.length === 2);
    else if (hands.length) this.oneHand(hands[0]);
    else {
      if (this.mode) this.workspace.cancel();
      this.mode = this.smooth = null;
      this.cursor.style.display = 'none';
    }
  }
  // Holding a peace sign over a table for a moment flips it, once
  holdPeace(h) {
    this.peace ??= { lost: 0, progress: 0 };
    const p = this.peace, now = performance.now();
    if (!h) {
      if (++p.lost <= 5) return;                       // the camera can miss a few frames
      this.endPeace();
      if (p.done) this.mode = 'wait';                  // so closing your hand doesn't grab the table
      return;
    }
    p.lost = 0;
    p.hand = h;
    p.point = this.peacePoint(h);
    this.smooth = null;
    if (p.done) return;
    const name = this.workspace.aim(p.point);
    if (name !== p.name) Object.assign(p, { name, since: now });
    p.progress = name ? Math.min(1, (now - p.since) / 500) : 0;
    if (p.progress < 1) return;
    p.done = true;
    this.workspace.aim(null);
    this.workspace.flip(name);
  }
  endPeace() {
    this.peace = null;
    this.workspace.aim(null);
    this.ring.style.display = 'none';
  }
  twoHands(hands) {
    const [a, b] = hands.map(h => this.pinchPoint(h));
    if (this.mode !== 'frame') this.workspace.startFrame(a, b);
    this.mode = 'frame';
    this.lost = 0;
    this.workspace.updateFrame(a, b);
    this.cursor.style.display = 'none';
  }
  zoomHands(hands) {
    const [a, b] = hands.map(h => this.pinchPoint(h));
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const spread = Math.max(40, Math.hypot(a.x - b.x, a.y - b.y));
    const view = this.workspace;
    if (this.mode !== 'zoom') {
      view.cancel();
      this.mode = 'zoom';
      this.start = { spread, zoom: view.zoom, anchor: view.toWorld(middle) };
    }
    this.lost = 0;
    view.zoomTo(this.start.zoom * spread / this.start.spread, this.start.anchor, middle);
    this.cursor.style.display = 'none';
  }
  finishFrame(bothVisible) {
    if (++this.lost <= (bothVisible ? 3 : 10)) return;
    if (bothVisible) this.workspace.endFrame(); else this.workspace.cancel();
    this.mode = this.smooth = null;
  }
  oneHand(h) {
    const target = this.pinchPoint(h);
    this.smooth ??= target;
    // Small shakes are smoothed, but big movements are followed almost instantly
    const follow = Math.min(1, 0.35 + Math.hypot(target.x - this.smooth.x, target.y - this.smooth.y) / 60);
    this.smooth.x += (target.x - this.smooth.x) * follow;
    this.smooth.y += (target.y - this.smooth.y) * follow;
    const point = { ...this.smooth };
    // A pinch already being held stays a pinch, even if the other fingers curl
    const holding = this.mode === 'pinch' && this.pinch(h) < 0.5;
    const seen = holding ? 'pinch' : this.isFist(h) ? 'fist' : this.pinch(h) < 0.3 ? 'pinch' : null;

    if (this.mode && seen === this.mode) {
      this.lost = 0;
      this.workspace.move(point);
    } else if (this.mode) {
      if (++this.lost > 3) { this.workspace.release(point, this.mode === 'pinch'); this.mode = null; }
    } else if (seen) {
      this.mode = seen;
      this.lost = 0;
      this.workspace.press(point, seen === 'fist');
    }
    Object.assign(this.cursor.style, { width: '10px', height: '10px', margin: '-5px', display: 'block', left: point.x + 'px', top: point.y + 'px',
      background: this.mode === 'pinch' ? '#3ddc97' : this.mode === 'fist' ? '#4cc9f0' : '#ff5c8a' });
  }
  drawDots(hands) {
    this.cursor.style.display = 'none';       // the dots replace the old cursor
    if (this.peace?.point) {
      const { point, progress, done } = this.peace;
      Object.assign(this.ring.style, { display: 'block', left: point.x + 'px', top: point.y + 'px',
        background: done ? '#3ddc97' : `conic-gradient(#ffd166 ${progress * 360}deg, #ffffff55 0)` });
    }
    const oneHanded = !['frame', 'zoom', 'wait'].includes(this.mode);
    this.dots.forEach((dot, i) => {
      const hand = hands[i];
      const line = this.links[i];
      if (!hand) { dot.style.display = line.style.display = 'none'; return; }
      if (hand === this.peace?.hand) {                 // a peace sign points with its two fingertips
        line.style.display = 'none';
        Object.assign(dot.style, { display: 'block', left: this.peace.point.x + 'px', top: this.peace.point.y + 'px', background: '#ffd166' });
        return;
      }
      // The first hand's dot is exactly where its pinch lands
      const p = i === 0 && oneHanded && this.smooth ? this.smooth : this.pinchPoint(hand);
      const color = this.isFist(hand) ? '#4cc9f0' : this.pinch(hand) < 0.4 ? '#3ddc97' : '#ff5c8a';
      Object.assign(dot.style, { display: 'block', left: p.x + 'px', top: p.y + 'px', background: color });
      const points = [this.screenPoint(hand[4]), p, this.screenPoint(hand[8])];   // thumb, dot, index
      line.setAttribute('points', points.map(q => q.x + ',' + q.y).join(' '));
      line.style.display = '';
    });
  }
  loop() {
    if (this.video.currentTime !== this.lastTime) {
      this.lastTime = this.video.currentTime;
      const hands = this.landmarker.detectForVideo(this.video, performance.now()).landmarks;
      this.update(hands);
      this.drawDots(hands);
    }
    this.request = requestAnimationFrame(() => this.loop());
  }
}