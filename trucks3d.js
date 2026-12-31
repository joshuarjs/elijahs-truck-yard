/* 3D trucks for the truck yard. Needs three.js (r128) loaded first; if it is missing, T3.ok stays false
   and the page falls back to its flat drawings. Every truck is built from simple solids, faces +X, sits on y = 0. */
(function () {
  'use strict';
  const T3 = window.T3 = { ok: false };
  const THREE = window.THREE;
  if (!THREE) return;

  let GROUND = {}, renderer, scene, camera, ground, props, sun, sky, hemi, stage, sc = null; // sc: the story scene on show, if any
  let cur = null, host = null, raf = 0, base = 0.75, dragging = false, opts = {}, ro = null, kickAt = -99;
  const cache = {}, thumbs = {}, M = {};
  const lin = hex => new THREE.Color(hex).convertSRGBToLinear(); // this three.js version wants paint colours in linear light
  const std = (color, rough, metal, extra) => { const o = Object.assign({ color: lin(color), roughness: rough, metalness: metal, envMapIntensity: .7 }, extra || {}); if (o.emissive != null) o.emissive = lin(o.emissive); return new THREE.MeshStandardMaterial(o); };

  /* ---------- small builders ---------- */
  // Support legs (outriggers): they slide out and press down when the machine stands still, and tuck in when it drives.
  function bigFoot(par, x, y, z, mat, pr, h) { // the end of a big outrigger: a jack housing, a chrome ram and a wide round pad. go(d): 0 = drawn up, 1 = pressed on the ground
    rbox(par, .36, h, .36, mat, x, y + .12, z, .05); box(par, .38, .08, .38, M.black, x, y + .12 - h / 2, z); const ft = new THREE.Group(); ft.position.set(x, 0, z); par.add(ft); cyl(ft, .11, y + .1, M.chrome, 0, (y + .1) / 2 + .06, 0, 'y');
    const pad = new THREE.Group(); ft.add(pad); cyl(pad, pr, .08, M.steel, 0, .05, 0, 'y'); cyl(pad, pr * .5, .12, M.black, 0, .13, 0, 'y'); cyl(pad, pr + .03, .03, M.yellow, 0, .025, 0, 'y'); return (d, up) => { ft.position.y = (1 - d) * up; const w = .42 + .58 * d; pad.scale.set(w, 1, w); };
  }
  function beamLegs(g, xs, o) { // mega crane outriggers: a box beam slides out of each side, a second one slides out of that, then the jack presses down. Left and right beams sit side by side so they can pass each other
    const L = []; xs.forEach(x => { box(g, .92, .56, 2.36, o.m2, x, o.y, 0); [1, -1].forEach(s => { const a = new THREE.Group(); a.position.set(x + s * .21, 0, 0); g.add(a); box(a, .36, .42, 2.2, o.m1, 0, o.y, s * .1); box(a, .38, .44, .08, M.black, 0, o.y, s * 1.17); const b = new THREE.Group(); a.add(b); box(b, .28, .33, 2.0, o.m2, 0, o.y, s * .2);
      for (let i = 0; i < 4; i++) box(b, .29, .34, .16, i % 2 ? M.white : M.red2, 0, o.y, s * (.42 + i * .16)); L.push({ a, b, s, f: bigFoot(b, 0, o.y, s * 1.3, o.m1, o.pr, .74) }); }); });
    g.userData.legs = k => { const out = Math.min(1, k / .65), e = out * out * (3 - 2 * out); L.forEach(q => { q.a.position.z = q.s * e * o.r1; q.b.position.z = q.s * e * o.r2; q.f(Math.max(0, Math.min(1, (k - .62) / .38)), .42); }); }; g.userData.legs(0); g.userData.reach = 1.3 + o.r1 + o.r2 + o.pr;
  }
  function swingLegs(g, list, o) { // concrete pump outriggers: folded along the side of the truck, they swing round and out, stretch, and press down
    const L = []; list.forEach(q => [1, -1].forEach(s => { const a = new THREE.Group(); a.position.set(q.x, 0, s * q.z); g.add(a); cyl(g, .2, .62, M.black, q.x, o.y, s * q.z, 'y'); rbox(a, q.len, .36, .26, o.m, q.len / 2, o.y, 0, .04); box(a, q.len * .55, .06, .27, M.red2, q.len * .5, o.y, 0); const b = new THREE.Group(); a.add(b); box(b, q.len, .26, .18, M.steel, q.len / 2 + .06, o.y, 0); L.push({ a, b, s, q, f: bigFoot(b, q.len + .16, o.y, 0, o.m, o.pr, .7) }); }));
    g.userData.legs = k => { const w = Math.max(0, Math.min(1, k / .6)), e = w * w * (3 - 2 * w), st = Math.max(0, Math.min(1, (k - .3) / .4)), d = Math.max(0, Math.min(1, (k - .68) / .32)); L.forEach(n => { n.a.rotation.y = -n.s * (n.q.a0 + (n.q.a1 - n.q.a0) * e); n.b.position.x = st * n.q.ext; n.f(d, .92); }); }; g.userData.legs(0); g.userData.reach = 4.3;
  }
  function legSet(g, xs, o) {
    const L = []; xs.forEach(x => [1, -1].forEach(s => { const arm = new THREE.Group(); arm.position.set(x, 0, 0); g.add(arm); box(arm, o.bx, o.by, o.bw, o.bm, 0, 1.0, s * o.zb); const ft = new THREE.Group(); arm.add(ft); cyl(ft, .085, .9, M.chrome, 0, .5, s * o.zo, 'y'); cyl(ft, o.pr, .05, M.steel, 0, .03, s * o.zo, 'y'); L.push({ arm, ft, s }); }));
    g.userData.legs = k => L.forEach(q => { q.ft.position.y = (1 - Math.min(1, k * 2)) * .42; q.arm.position.z = -q.s * (1 - Math.max(0, k * 2 - 1)) * o.slide; }); // going out: slide first, then press down
  }
  function mesh(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; }
  function box(g, w, h, d, mat, x, y, z) { const m = mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); g.add(m); return m; }
  function rbox(g, w, h, d, mat, x, y, z, r = 0.08) { // box with rounded, bevelled edges
    const b = 0.03, hw = w / 2 - b, hh = h / 2 - b; r = Math.min(r, hw, hh);
    const s = new THREE.Shape();
    s.moveTo(-hw + r, -hh); s.lineTo(hw - r, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + r); s.lineTo(hw, hh - r); s.quadraticCurveTo(hw, hh, hw - r, hh);
    s.lineTo(-hw + r, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - r); s.lineTo(-hw, -hh + r); s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    const geo = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 6 });
    geo.translate(0, 0, -(d - 2 * b) / 2); const m = mesh(geo, mat, x, y, z); g.add(m); return m;
  }
  function prof(g, pts, d, mat, x = 0, y = 0, z = 0, bev = 0.03) { // side outline pushed out to a width
    const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bev, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 2 });
    geo.translate(0, 0, -(d - 2 * bev) / 2); const m = mesh(geo, mat, x, y, z); g.add(m); return m;
  }
  function cyl(g, r, len, mat, x, y, z, axis = 'z', r2) {
    const geo = new THREE.CylinderGeometry(r2 == null ? r : r2, r, len, 28);
    if (axis === 'z') geo.rotateX(Math.PI / 2); if (axis === 'x') geo.rotateZ(Math.PI / 2);
    const m = mesh(geo, mat, x, y, z); g.add(m); return m;
  }
  function strut(g, a, b, r, mat) { // rod between two points
    const va = new THREE.Vector3(a[0], a[1], a[2]), d = new THREE.Vector3(b[0], b[1], b[2]).sub(va), len = d.length();
    const m = mesh(new THREE.CylinderGeometry(r, r, len, 12), mat); m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(m); return m;
  }
  function ram(g, a, b, r) { const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; strut(g, a, mid, r, M.black); strut(g, mid, b, r * 0.55, M.chrome); }
  function wheel(root, r, w, x, z, rim) {
    const grp = new THREE.Group(); grp.position.set(x, r, z);
    const pts = [[r * .58, -w / 2], [r * .9, -w / 2], [r, -w / 2 + w * .14], [r, w / 2 - w * .14], [r * .9, w / 2], [r * .58, w / 2]].map(p => new THREE.Vector2(p[0], p[1]));
    const tire = mesh(new THREE.LatheGeometry(pts, 30), M.rubber); tire.rotation.x = Math.PI / 2; grp.add(tire);
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, c = mesh(new THREE.BoxGeometry(r * .13, r * .06, w * .9), M.rubber, Math.cos(a) * r, Math.sin(a) * r, 0); c.rotation.z = a + Math.PI / 2; grp.add(c); }
    cyl(grp, r * .6, w * .8, rim || M.rim, 0, 0, 0); cyl(grp, r * .64, w * .7, M.black, 0, 0, 0); cyl(grp, r * .5, w * .86, rim || M.rim, 0, 0, 0); cyl(grp, r * .22, w * 1.04, M.steel, 0, 0, 0); cyl(grp, r * .1, w * 1.1, M.chrome, 0, 0, 0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; cyl(grp, r * .045, w * .88, M.chrome, Math.cos(a) * r * .4, Math.sin(a) * r * .4, 0); }
    root.add(grp); (root.userData.wheels = root.userData.wheels || []).push(grp); return grp;
  }
  function track(g, len, h, w, x, z) { // crawler track with cleats and rollers
    const grp = new THREE.Group(); grp.position.set(x, 0, z); const r = h / 2, L = len / 2 - r, t = 0.09;
    const loop = (rr, y0, y1) => { const p = new THREE.Shape(); p.moveTo(-L, y0); p.lineTo(L, y0); p.absarc(L, r, rr, -Math.PI / 2, Math.PI / 2, false); p.lineTo(-L, y1); p.absarc(-L, r, rr, Math.PI / 2, Math.PI * 1.5, false); return p; };
    const s = loop(r, 0, h); s.holes.push(loop(r - t, t, h - t));
    const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 10 }); geo.translate(0, 0, -w / 2); grp.add(mesh(geo, M.track));
    // cleats ride round the loop: along the ground, up over the front sprocket, back along the top, down over the rear idler
    const per = 4 * L + 2 * Math.PI * r, n = Math.max(8, Math.round(per / 0.24)), cleats = [], R = r + .01; for (let i = 0; i < n; i++) cleats.push(box(grp, .11, .05, w * 1.05, M.track, 0, 0, 0));
    grp.userData.roll = d => { for (let i = 0; i < n; i++) { let q = ((i * per / n + d) % per + per) % per; const c = cleats[i];
      if (q < 2 * L) { c.position.set(-L + q, -.01, 0); c.rotation.z = 0; } else if ((q -= 2 * L) < Math.PI * r) { const a = -Math.PI / 2 + q / r; c.position.set(L + Math.cos(a) * R, r + Math.sin(a) * R, 0); c.rotation.z = a + Math.PI / 2; }
      else if ((q -= Math.PI * r) < 2 * L) { c.position.set(L - q, h + .01, 0); c.rotation.z = 0; } else { const a = Math.PI / 2 + (q - 2 * L) / r; c.position.set(-L + Math.cos(a) * R, r + Math.sin(a) * R, 0); c.rotation.z = a + Math.PI / 2; } } };
    grp.userData.roll(0);
    box(grp, 2 * L, h * .34, w * .55, M.black, 0, r, 0);
    cyl(grp, r - t - .02, w * .7, M.steel, L, r, 0); cyl(grp, r - t - .02, w * .7, M.steel, -L, r, 0); cyl(grp, .1, w * .76, M.yellowD, L, r, 0); cyl(grp, .1, w * .76, M.yellowD, -L, r, 0);
    for (let i = 0; i < 5; i++) cyl(grp, .13, w * .7, M.steel, -L * .7 + i * L * .35, t + .13, 0);
    g.add(grp); return grp;
  }
  function bucket(g, w, sc, mat, teeth = true) { // digging bucket, opening toward +X
    const k = sc, P = a => a.map(p => [p[0] * k, p[1] * k]);
    prof(g, P([[-.1, .75], [-.45, .3], [-.35, -.15], [0, -.3], [.95, -.3], [.95, -.24], [.02, -.22], [-.27, -.1], [-.36, .3], [-.04, .72]]), w, mat, 0, 0, 0, 0.01);
    [1, -1].forEach(s => prof(g, P([[-.1, .75], [-.45, .3], [-.35, -.15], [0, -.3], [.95, -.3]]), .05, mat, 0, 0, s * (w / 2 - .025), 0.005));
    if (teeth) { const n = Math.max(3, Math.round(w / .45)); for (let i = 0; i < n; i++) box(g, .22 * k, .05, .1, M.steel, 1.02 * k, -.27 * k, -w / 2 + .15 + i * (w - .3) / (n - 1)); }
  }
  function opCab(g, w, h, d, x, y, z, mat) { // operator cab: glass, pillars, roof, and the things inside and on it
    if (ANC && !ANC.cab) ANC.cab = { p: g, x, y: y + h + .04, z, w, d };
    box(g, w, .28, d, mat, x, y + .14, z); box(g, w - .1, h - .3, d - .1, M.glass, x, y + .28 + (h - .3) / 2, z);
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(c => box(g, .09, h - .28, .09, M.black, x + c[0] * (w / 2 - .045), y + .28 + (h - .28) / 2, z + c[1] * (d / 2 - .045)));
    rbox(g, w + .12, .12, d + .12, mat, x, y + h + .04, z, .05); box(g, .45, .5, .45, M.black, x - w * .12, y + .5, z);
    box(g, .1, Math.min(.6, h * .4), .42, M.black, x - w * .12 - .2, y + .95, z); // seat back
    cyl(g, .025, .34, M.black, x + w * .2, y + .62, z, 'y'); const sw = mesh(new THREE.TorusGeometry(.13, .025, 6, 14), M.black, x + w * .2, y + .8, z); sw.rotation.y = Math.PI / 2; sw.rotation.z = .5; g.add(sw);
    [1, -1].forEach(s => { cyl(g, .02, .26, M.black, x + w * .05, y + .68, z + s * .2, 'y'); g.add(mesh(new THREE.SphereGeometry(.035, 8, 6), M.red2, x + w * .05, y + .83, z + s * .2));
      box(g, .03, h - .5, .014, M.seam, x - w * .05, y + .3 + (h - .5) / 2, z + s * (d / 2 + .004)); box(g, .12, .035, .03, M.chrome, x + w * .12, y + h * .42, z + s * (d / 2 + .012)); // door seam and handle
      box(g, .1, .08, .14, M.lamp, x + w / 2 + .02, y + h - .02, z + s * (d / 2 - .2)); box(g, .05, .22, .14, M.black, x + w / 2 + .1, y + h * .62, z + s * (d / 2 + .16)); strut(g, [x + w / 2, y + h * .6, z + s * (d / 2 - .02)], [x + w / 2 + .1, y + h * .62, z + s * (d / 2 + .14)], .014, M.black); });
    box(g, .1, .08, .14, M.lamp, x - w / 2 - .02, y + h - .02, z); const wp = box(g, .012, h * .34, .02, M.black, x + w / 2 - .03, y + .3 + h * .2, z + .1); wp.rotation.x = .5;
    strut(g, [x + w / 2 - .02, y + .32, z + d / 2 + .05], [x + w / 2 - .02, y + h * .7, z + d / 2 + .05], .016, M.chrome); box(g, .34, .04, .2, M.steel, x + w * .1, y - .16, z + d / 2 + .08);
  }
  function beacon(g, x, y, z) { cyl(g, .09, .05, M.black, x, y, z, 'y'); cyl(g, .08, .13, M.amber, x, y + .09, z, 'y'); }
  let ROADOPT = null, RAIL = null, PGRP = null;
  function hoodCab(c, o) { // a cab with the engine out front under a hood, like most American trucks
    const m = o.cab; prof(c, [[1.55, 1.0], [1.55, 3.0], [2.72, 3.0], [3.08, 2.2], [3.08, 1.0]], 2.25, m, 0, 0, 0, .06); prof(c, [[1.76, 2.26], [1.76, 2.86], [2.64, 2.86], [2.9, 2.26]], 2.29, M.glass, 0, 0, 0, 0);
    const ws = box(c, .84, .05, 1.95, M.pane, 2.93, 2.62, 0); ws.rotation.z = Math.atan2(-.8, .36); box(c, .03, .84, .05, M.black, 2.95, 2.63, 0).rotation.z = Math.atan2(-.8, .36) + Math.PI / 2;
    rbox(c, 1.82, .98, 1.62, m, 3.95, 1.62, 0, .14); box(c, 1.5, .03, .04, M.seam, 3.95, 2.115, 0); box(c, .06, .78, 1.22, M.black, 4.87, 1.6, 0); for (let i = 0; i < 5; i++) box(c, .03, .045, 1.16, M.chrome, 4.9, 1.3 + i * .15, 0); box(c, .05, .07, 1.3, M.chrome, 4.88, 2.03, 0);
    rbox(c, .3, .34, 2.42, M.steel, 4.98, .92, 0, .08); box(c, .02, .14, .42, M.white, 5.14, .92, 0);
    [1, -1].forEach(s => { prof(c, [[3.22, 1.08], [3.4, 1.55], [4.5, 1.55], [4.68, 1.08], [4.5, 1.42], [3.4, 1.42]], .5, m, 0, 0, s * 1.04, .02); box(c, .08, .2, .26, M.lamp, 4.7, 1.36, s * 1.04); box(c, .06, .1, .1, M.amber, 4.7, 1.2, s * 1.04);
      box(c, .06, .44, .2, M.black, 3.0, 2.5, s * 1.33); strut(c, [2.9, 2.45, s * 1.1], [3.0, 2.55, s * 1.33], .02, M.black); box(c, .02, 1.3, .012, M.seam, 2.85, 1.72, s * 1.132); box(c, .02, 1.3, .012, M.seam, 1.8, 1.72, s * 1.132); box(c, .16, .04, .03, M.chrome, 2.6, 1.95, s * 1.14);
      box(c, .5, .06, .26, M.steel, 2.3, .72, s * 1.08); box(c, .5, .02, .22, M.steel, 2.3, .46, s * 1.1); const w = box(c, .012, .46, .02, M.black, 3.0, 2.5, s * .45); w.rotation.z = Math.atan2(-.8, .36); w.rotation.x = .3; });
    for (let i = -2; i <= 2; i++) box(c, .06, .05, .1, M.amber, 2.62, 3.04, i * .4);
  }
  function shield(g, x0, y0, x1, y1, w) { // a windshield laid just outside a sloping body panel that runs from (x0,y0) down to (x1,y1)
    const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0), m = box(g, L * .86, .05, w, M.pane, (x0 + x1) / 2 - Math.sin(a) * .1, (y0 + y1) / 2 + Math.cos(a) * .1, 0); m.rotation.z = a;
    [1, -1].forEach(s => { const wp = box(g, .012, L * .5, .02, M.black, (x0 + x1) / 2 - Math.sin(a) * .135, (y0 + y1) / 2 + Math.cos(a) * .135, s * w * .22); wp.rotation.z = a + Math.PI / 2; wp.rotation.x = .3; }); return m;
  }
  function visBox(root) { // the box around what can be seen; hidden spray and loads do not count
    const bb = new THREE.Box3(), b2 = new THREE.Box3(); root.updateMatrixWorld(true); (function walk(o) { if (!o.visible) return; if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b2.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); bb.union(b2); } o.children.forEach(walk); })(root); return bb;
  }
  function roadBase(root, o) { // frame, axles, wheels and a cab-over cab at the front
    o = Object.assign({ cab: M.yellow, axles: [2.35, -1.7, -2.85], len: 7.0 }, o, ROADOPT || {});
    if (o.hood) { o.axles = o.axles.map((x, i) => i === 0 && x > 1 ? 3.95 : x); box(root, 1.9, .24, .95, M.black, 3.9, .98, 0); }
    if (ANC) { ANC.road = { p: root, front: o.hood ? 4.98 : 3.8 }; ANC.cab = { p: root, x: o.hood ? 2.1 : 2.15, y: o.hood ? 3.02 : 3.07, z: 0, w: 1.1, d: 2.25 }; }
    const back = -o.len / 2 - 0.2;
    box(root, o.len - .5, .24, .95, M.black, -.2, .98, 0);
    o.axles.forEach(x => { [1, -1].forEach(s => { if (x > 1) wheel(root, .55, .38, x, s * 1.04); else { wheel(root, .55, .33, x, s * .85); wheel(root, .55, .33, x, s * 1.2); } }); cyl(root, .09, 2.2, M.steel, x, .55, 0); });
    const c = new THREE.Group(); root.add(c);
    if (o.hood) hoodCab(c, o); else {
    prof(c, [[1.55, 1.0], [1.55, 3.05], [2.75, 3.05], [3.3, 2.2], [3.62, 2.1], [3.62, 1.0]], 2.25, o.cab, 0, 0, 0, 0.06);
    prof(c, [[1.78, 2.28], [1.78, 2.9], [2.66, 2.9], [3.06, 2.28]], 2.29, M.glass, 0, 0, 0, 0);
    const ws = box(c, 1.0, .04, 1.95, M.glass, 3.06, 2.65, 0); ws.rotation.z = Math.atan2(-.85, .55);
    box(c, .06, .7, 1.5, M.black, 3.64, 1.55, 0); for (let i = 0; i < 4; i++) box(c, .03, .04, 1.4, M.chrome, 3.68, 1.3 + i * .17, 0);
    rbox(c, .3, .34, 2.42, M.steel, 3.7, .92, 0, .08);
    [1, -1].forEach(s => { box(c, .06, .2, .34, M.lamp, 3.67, 1.24, s * .9); box(c, .06, .44, .2, M.black, 3.02, 2.55, s * 1.33); strut(c, [2.95, 2.5, s * 1.1], [3.02, 2.6, s * 1.33], .02, M.black);
      box(c, .02, 1.3, .012, M.seam, 2.68, 1.72, s * 1.132); box(c, .02, 1.3, .012, M.seam, 1.8, 1.72, s * 1.132); box(c, .16, .04, .03, M.chrome, 2.5, 1.95, s * 1.14);
      box(c, .5, .06, .26, M.steel, 2.25, .72, s * 1.08); prof(c, [[1.7, 1.12], [1.78, 1.25], [2.92, 1.25], [3.0, 1.12], [2.92, 1.18], [1.78, 1.18]], .5, M.black, 0, 0, s * 1.02, 0.01); });
    beacon(c, 2.55, 3.08, 0);
    for (let i = -2; i <= 2; i++) box(c, .06, .05, .1, M.amber, 2.74, 3.09, i * .4); prof(c, [[2.74, 3.02], [3.1, 2.86], [3.12, 2.9], [2.74, 3.07]], 2.1, M.black, 0, 0, 0, .005);
    [.55, -.55].forEach(z => { cyl(c, .035, .5, M.chrome, 2.2, 3.12, z, 'x'); cyl(c, .06, .08, M.chrome, 2.47, 3.12, z, 'x'); const w = box(c, .012, .5, .02, M.black, 3.2, 2.45, z + .12); w.rotation.z = Math.atan2(-.85, .55); w.rotation.x = .35; });
    box(c, .02, .14, .42, M.white, 3.86, .92, 0); [1, -1].forEach(s => { box(c, .04, .1, .1, M.amber, 3.66, 1.24, s * 1.1); box(c, .5, .02, .22, M.steel, 2.25, .46, s * 1.1); box(c, .04, .5, .02, M.chrome, 2.25, 1.6, s * 1.142); });
    }
    cyl(root, .07, 2.3, M.chrome, 1.4, 2.4, .86, 'y'); cyl(root, .3, 1.15, M.steel, .55, .82, 1.02, 'x'); box(root, .5, .5, .5, M.black, .5, .8, -1.0);
    const last = Math.min.apply(null, o.axles);
    [1, -1].forEach(s => { box(root, .03, .5, .74, M.rubber, last - .72, .55, s * 1.03); box(root, .05, .14, .28, M.red, back + .28, 1.0, s * .36); box(root, .05, .1, .1, M.amber, back + .28, 1.0, s * .6); box(root, .5, .06, .04, M.amber, -.2, .98, s * .49); }); box(root, .02, .14, .4, M.white, back + .27, .82, 0); box(root, .12, .1, 2.0, M.steel, back + .26, .68, 0);
    return c;
  }

  /* ---------- the ten machines ---------- */
  const BUILD = {
    dump() {
      const g = new THREE.Group(); roadBase(g, {});
      const bed = new THREE.Group(); bed.position.set(-3.35, 1.14, 0); g.add(bed);
      box(bed, 4.7, .14, 2.3, M.yellow, 2.35, .07, 0);
      [1, -1].forEach(s => { box(bed, 4.7, 1.3, .1, M.yellow, 2.35, .78, s * 1.15); for (let i = 0; i < 6; i++) box(bed, .12, 1.22, .07, M.yellowD, .35 + i * .8, .76, s * 1.22); box(bed, 4.76, .12, .17, M.yellowD, 2.35, 1.45, s * 1.17); });
      box(bed, .12, 2.0, 2.3, M.yellow, 4.65, 1.0, 0); box(bed, 1.05, .1, 2.3, M.yellow, 5.12, 2.03, 0); box(bed, .1, .3, 2.3, M.yellowD, 5.6, 1.9, 0);
      const gate = new THREE.Group(); gate.position.set(0, 1.42, 0); bed.add(gate); box(gate, .1, 1.28, 2.26, M.yellowD, 0, -.64, 0);
      const load = mesh(new THREE.SphereGeometry(1, 22, 14), M.dirt, 2.35, .8, 0); load.scale.set(2.15, .85, 1.02); bed.add(load); let noLoad = false;
      strut(bed, [3.7, -.22, 0], [3.7, .02, 0], .13, M.chrome);
      g.userData.label = { a: [-3.1, 1.36, 1.3], b: [1.2, 2.5, 1.3] };
      return { g, phys: { body: [-3.5, 3.8, 1.25], cont: [{ obj: bed, min: [.16, .14, -1.06], max: [4.56, 1.9, 1.06], open: () => bed.rotation.z > .1 ? 'x-' : '' }] }, physLoad(b) { noLoad = b; }, parts: [{ label: 'Bed', v: 0, set(v) { const a = v * .78; bed.rotation.z = a; gate.rotation.z = -a * .95; load.visible = !noLoad; load.material = M.dirt; load.scale.y = .85 * Math.max(.05, 1 - a / .6); load.position.x = 2.35 - a * 2.2; } }], update(t, act) { const asp = /asphalt/.test(act || ''); let a = 0; if (act == null || act === 'tip') a = Math.pow(Math.max(0, Math.sin(t * .7)), 2) * .78; if (/Tip$/.test(act || '')) a = .72;
        load.visible = act !== 'empty' && !noLoad; load.material = asp ? M.asphalt : M.dirt; bed.rotation.z = a; gate.rotation.z = -a * .95; load.scale.y = .85 * Math.max(.05, 1 - a / .6); load.position.x = 2.35 - a * 2.2; } };
    },
    loader() {
      const g = new THREE.Group(); [1.5, -1.5].forEach(x => [1, -1].forEach(s => wheel(g, .85, .62, x, s * 1.2, M.rimY)));
      box(g, 2.5, .5, 1.5, M.black, -1.5, 1.0, 0); rbox(g, 2.7, 1.15, 1.7, M.yellow, -1.6, 1.8, 0, .16); box(g, .06, .8, 1.3, M.black, -2.96, 1.8, 0);
      rbox(g, .5, .95, 2.3, M.yellowD, -3.05, 1.3, 0, .12); cyl(g, .07, .9, M.chrome, -2.1, 2.75, .45, 'y'); cyl(g, .12, .35, M.black, -1.3, 2.5, -.45, 'y');
      opCab(g, 1.35, 1.5, 1.5, -.3, 2.0, 0, M.yellow); beacon(g, -.3, 3.6, 0);
      [1, -1].forEach(s => { box(g, 1.7, .08, .6, M.yellow, -1.5, 1.82, s * 1.2); box(g, 1.5, .08, .6, M.yellow, 1.5, 1.82, s * 1.2); strut(g, [-.9, 1.0, s * .9], [-.5, 2.0, s * .8], .03, M.black); });
      rbox(g, 1.5, 1.0, 1.3, M.yellow, 1.1, 1.3, 0, .1); cyl(g, .18, 1.0, M.steel, .32, 1.3, 0, 'y');
      const arm = new THREE.Group(); arm.position.set(.9, 2.0, 0); g.add(arm);
      [1, -1].forEach(s => prof(arm, [[0, -.14], [0, .14], [1.5, .3], [3.0, -.75], [2.85, -.98], [1.5, 0]], .16, M.yellow, 0, 0, s * .8, .02));
      box(arm, .18, .18, 1.6, M.yellowD, 1.5, .12, 0); ram(arm, [.2, -.55, .45], [1.7, -.05, .45], .09); ram(arm, [.2, -.55, -.45], [1.7, -.05, -.45], .09);
      const bk = new THREE.Group(); bk.position.set(2.95, -.85, 0); arm.add(bk); bucket(bk, 2.8, 1.05, M.yellowD); ram(arm, [1.5, .25, 0], [2.7, -.2, 0], .07);
      for (let i = 0; i < 5; i++) box(g, .02, .06, 1.2, M.yellowD, -2.99, 1.5 + i * .15, 0); box(g, .3, .14, .4, M.black, -3.35, .95, 0);
      [1, -1].forEach(s => { box(g, .06, .16, .22, M.red, -3.31, 1.55, s * .9); box(g, .06, .12, .22, M.amber, -3.31, 1.72, s * .9); for (let i = 0; i < 3; i++) box(g, .02, .3, .16, M.black, -3.31, 1.02, s * (.3 + i * .32)); for (let i = 0; i < 4; i++) box(g, .05, .6, .02, M.black, -2.4 + i * .15, 1.95, s * .86); box(g, .02, .9, .02, M.seam, -1.6, 1.8, s * .856); box(g, .1, .05, .03, M.chrome, -1.45, 1.9, s * .86);
        for (let i = 0; i < 3; i++) box(g, .44, .05, .26, M.steel, -.1, 1.0 + i * .34, s * .95); strut(g, [.15, 1.05, s * 1.06], [.3, 2.3, s * .82], .025, M.black); rbox(g, .7, .4, .3, M.yellowD, -.3, 1.35, s * .62, .06); box(g, .1, .2, .26, M.lamp, 1.86, 1.62, s * .45); box(g, .3, .12, .5, M.black, 1.5, 1.9, s * 1.2); });
      [.45, -.45].forEach(z => strut(arm, [.1, .2, z], [1.4, .36, z], .03, M.black)); cyl(arm, .1, 1.8, M.steel, 0, 0, 0); cyl(arm, .08, 1.8, M.steel, 2.95, -.85, 0);
      return { g, bkG: bk, phys: { body: [-3.3, 2.7, 1.35], cont: [{ obj: bk, min: [-.36, -.3, -1.38], max: [1.0, .78, 1.38], open: () => 'x+' }] }, parts: [{ label: 'Arm', v: .3, set(v) { arm.rotation.z = -.27 + v * .9; } }, { label: 'Bucket', v: .68, set(v) { bk.rotation.z = -1.3 + v * 1.9; } }], update(t, act) { if (act === 'low') { arm.rotation.z = .02; bk.rotation.z = 0; return; } if (act === 'high') { arm.rotation.z = .55; bk.rotation.z = .25 + Math.sin(t * 1.5) * .04; return; } const u = Math.sin(t * .8) * .5 + .5; arm.rotation.z = .02 + u * .55; bk.rotation.z = -u * .1 + Math.sin(t * .8 + 1) * .25; } };
    },
    bulldozer() {
      const g = new THREE.Group(); [1, -1].forEach(s => track(g, 4.0, 1.0, .6, 0, s * 1.15));
      box(g, 3.2, .5, 1.7, M.black, 0, .78, 0); rbox(g, 1.9, .95, 1.5, M.yellow, .8, 1.68, 0, .12); box(g, .06, .7, 1.2, M.black, 1.77, 1.68, 0);
      rbox(g, 1.5, .62, 1.9, M.yellow, -.95, 1.48, 0, .1); opCab(g, 1.3, 1.4, 1.5, -.75, 1.78, 0, M.yellow); beacon(g, -.75, 3.28, 0);
      cyl(g, .07, 1.0, M.chrome, 1.15, 2.6, .4, 'y'); cyl(g, .11, .4, M.black, .6, 2.32, -.42, 'y');
      const bl = new THREE.Group(); bl.position.set(.4, .85, 0); g.add(bl);
      [1, -1].forEach(s => { box(bl, 2.3, .18, .14, M.yellowD, 1.15, -.05, s * 1.55); ram(bl, [.9, .95, s * .85], [2.25, .2, s * .85], .07); });
      prof(bl, [[2.35, -.75], [2.62, -.78], [2.5, -.2], [2.5, .3], [2.64, .78], [2.5, .8], [2.36, .3], [2.36, -.2]], 3.6, M.yellow, 0, 0, 0, .02);
      box(bl, .16, .1, 3.62, M.steel, 2.56, -.8, 0); [1, -1].forEach(s => box(bl, .3, 1.5, .06, M.yellow, 2.5, 0, s * 1.8));
      box(g, .5, .3, 1.2, M.black, -2.2, .95, 0); [1, -1].forEach(s => prof(g, [[-2.3, 1.05], [-2.62, 1.05], [-2.78, .2], [-2.55, .04], [-2.5, .5]], .12, M.steel, 0, 0, s * .35, .01));
      for (let i = 0; i < 5; i++) box(g, .02, .05, 1.1, M.yellowD, 1.8, 1.4 + i * .14, 0); rbox(g, .5, .8, 1.6, M.yellow, -1.9, 1.6, 0, .08); cyl(g, .1, .06, M.black, -1.9, 2.02, .5, 'y'); box(g, .3, .06, 1.2, M.black, 1.85, 1.18, 0);
      [1, -1].forEach(s => { for (let i = 0; i < 5; i++) box(g, .05, .5, .02, M.black, .3 + i * .17, 1.75, s * .76); box(g, .02, .8, .02, M.seam, 1.2, 1.68, s * .756); box(g, .1, .14, .2, M.lamp, 1.72, 2.24, s * .5); box(g, 2.5, .05, .34, M.yellow, -.3, 1.08, s * 1.02); strut(g, [1.65, 2.15, s * .7], [-.1, 3.12, s * .74], .035, M.black); box(g, .06, .14, .2, M.red, -2.16, 1.75, s * .6); box(g, .4, .05, .3, M.steel, -.1, 1.12, s * 1.3); strut(g, [.1, 1.15, s * 1.4], [.0, 1.9, s * .95], .025, M.black);
        cyl(bl, .14, .2, M.steel, .05, -.05, s * 1.55); box(bl, .3, .3, .2, M.yellowD, 2.2, -.05, s * 1.55); box(bl, .1, .5, .3, M.steel, 2.62, -.55, s * 1.72); });
      [-1.2, 0, 1.2].forEach(z => box(bl, .12, 1.3, .1, M.yellowD, 2.3, 0, z)); box(bl, .1, .1, 3.5, M.yellowD, 2.3, .55, 0);
      return { g, phys: { body: [-2.2, 2.0, 1.5], push: [{ obj: bl, min: [2.3, -.85, -1.85], max: [2.72, .85, 1.85] }] }, parts: [{ label: 'Blade', v: .3, set(v) { bl.rotation.z = -.08 + v * .34; } }], tracked: true, update(t, act) { bl.rotation.z = act ? 0 : Math.sin(t) * .08 + .04; } };
    },
    excavator() {
      const g = new THREE.Group(); [1, -1].forEach(s => track(g, 4.0, .85, .6, 0, s * 1.2));
      box(g, 2.2, .4, 2.0, M.black, 0, .62, 0); cyl(g, .78, .3, M.steel, 0, .98, 0, 'y');
      const up = new THREE.Group(); up.position.y = 1.13; g.add(up);
      box(up, 3.7, .18, 2.5, M.black, -.55, .09, 0); rbox(up, 2.6, 1.2, 2.4, M.yellow, -.9, .78, 0, .16); rbox(up, .75, 1.05, 2.5, M.yellowD, -2.35, .72, 0, .22);
      box(up, .9, .5, .05, M.black, -1.2, .8, 1.21); cyl(up, .07, .8, M.chrome, -1.5, 1.75, -.7, 'y');
      opCab(up, 1.5, 1.55, .95, .78, .18, .75, M.yellow); beacon(up, .6, 1.85, .75);
      const boom = new THREE.Group(); boom.position.set(.9, .6, -.25); up.add(boom);
      prof(boom, [[0, -.2], [0, .25], [2.2, 2.55], [4.3, 2.3], [4.35, 1.95], [2.3, 2.0], [.35, -.25]], .45, M.yellow, 0, 0, 0, .03);
      [1, -1].forEach(s => ram(boom, [.55, -.45, s * .3], [1.85, 1.65, s * .3], .09)); ram(boom, [2.45, 2.72, 0], [4.15, 2.62, 0], .08);
      const stick = new THREE.Group(); stick.position.set(4.3, 2.12, 0); boom.add(stick);
      prof(stick, [[-.25, .25], [.22, .3], [.2, -2.4], [-.1, -2.45], [-.35, -.3]], .36, M.yellow, 0, 0, 0, .03); ram(stick, [.38, -.25, 0], [.42, -1.9, 0], .07);
      const bk = new THREE.Group(); bk.position.set(.05, -2.42, 0); stick.add(bk); const sc = new THREE.Group(); sc.rotation.y = Math.PI; sc.rotation.z = -.5; bk.add(sc); bucket(sc, 1.1, .85, M.black);
      const mud = mesh(new THREE.SphereGeometry(.42, 14, 10), M.mud, .28, .05, 0); mud.scale.set(1.2, .8, 1.1); sc.add(mud);
      return { g, bkG: bk, scG: sc, phys: { body: [-2.1, 2.1, 1.55], cont: [{ obj: sc, min: [-.3, -.26, -.52], max: [.82, .62, .52], open: () => 'x+' }] }, parts: [{ label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * Math.PI * 2; } }, { label: 'Boom', v: .45, set(v) { boom.rotation.z = -.3 + v * .65; } }, { label: 'Stick', v: .4, set(v) { stick.rotation.z = -.25 + v; } }, { label: 'Bucket', v: .4, set(v) { bk.rotation.z = -.6 + v * 1.6; mud.visible = false; } }], tracked: true, update(t, act) {
        let sl = 0, b = 0, st = .2, k = 0; mud.visible = false;
        if (act == null) { sl = Math.sin(t * .35) * .5; b = Math.sin(t * .7) * .14; st = .25 + Math.sin(t * .7 + 1.2) * .4; k = Math.sin(t * .7 + 2.2) * .5; }
        else if (act === 'dig') { const u = t * 1.2; b = -.1 + Math.sin(u) * .16; st = .15 + Math.sin(u + 1.2) * .45; k = Math.sin(u + 2.2) * .6; mud.visible = Math.sin(u + 2.2) > .3; }
        else if (act === 'hold') { sl = Math.sin(t * .5) * .12; b = .14; st = .55; k = .95; mud.visible = true; }
        else if (act === 'dumpside') { const c = Math.sin(t * 1.3); sl = -1.45; b = .3; st = .3; k = .25 + c * .7; mud.visible = c > 0; }
        up.rotation.y = sl; boom.rotation.z = b; stick.rotation.z = st; bk.rotation.z = k; } };
    },
    mixer() {
      const g = new THREE.Group(); roadBase(g, {});
      const tilt = new THREE.Group(); tilt.position.set(1.15, 1.95, 0); tilt.rotation.z = 1.361; g.add(tilt);
      const drum = new THREE.Group(); tilt.add(drum);
      const pts = [[.35, 0], [.95, .35], [1.2, 1.3], [1.2, 2.6], [.85, 3.7], [.5, 4.3]].map(p => new THREE.Vector2(p[0], p[1]));
      drum.add(mesh(new THREE.LatheGeometry(pts, 40), M.drumPaint)); cyl(drum, .5, .08, M.black, 0, 4.3, 0, 'y'); cyl(drum, 1.22, .12, M.steel, 0, 1.0, 0, 'y');
      box(g, .5, .9, 1.4, M.yellowD, 1.05, 1.5, 0); prof(g, [[-2.2, 1.1], [-2.75, 2.5], [-2.95, 2.5], [-2.9, 1.1]], 1.9, M.yellowD, 0, 0, 0, .02); [1, -1].forEach(s => cyl(g, .16, .2, M.steel, -2.6, 2.05, s * .85));
      cyl(g, .3, .55, M.yellowD, -3.3, 3.35, 0, 'y', .6); prof(g, [[-3.1, 2.45], [-3.25, 2.5], [-3.95, 1.25], [-3.8, 1.2]], .5, M.steel, 0, 0, 0, .01);
      [1, -1].forEach(s => strut(g, [-3.5, 1.0, s * .5], [-3.2, 3.0, s * .5], .03, M.black)); for (let i = 0; i < 5; i++) strut(g, [-3.46 + i * .06, 1.3 + i * .38, -.5], [-3.46 + i * .06, 1.3 + i * .38, .5], .025, M.black);
      cyl(g, .28, .9, M.steel, .2, 1.45, 0, 'z');
      return { g, parts: [{ label: 'Drum', v: .5, set() {} }], tick(dt) { drum.rotation.y += dt * this.parts[0].v * 5; }, update(t) { drum.rotation.y = t * 1.3; } };
    },
    garbage() {
      const g = new THREE.Group(); roadBase(g, { cab: M.white });
      rbox(g, 4.3, 2.25, 2.35, M.green, -1.0, 2.32, 0, .12); for (let i = 0; i < 6; i++)[1, -1].forEach(s => box(g, .1, 2.1, .05, M.greenD, -2.9 + i * .76, 2.32, s * 1.19));
      [1, -1].forEach(s => { box(g, 4.3, .12, .08, M.greenD, -1.0, 3.38, s * 1.16); ram(g, [-1.8, 1.9, s * 1.24], [-3.5, 1.6, s * 1.24], .07); });
      const tg = new THREE.Group(); tg.position.set(-3.15, 3.42, 0); g.add(tg);
      prof(tg, [[0, 0], [-1.1, -.5], [-1.28, -2.3], [-.3, -2.48], [0, -2.3]], 2.35, M.greenD, 0, 0, 0, .04);
      const op = box(tg, .05, 1.05, 1.9, M.black, -1.22, -1.5, 0); op.rotation.z = .08; [1, -1].forEach(s => box(tg, .05, .16, .3, M.red, -1.31, -2.2, s * .9)); box(tg, .3, .1, 2.3, M.steel, -1.2, -2.42, 0);
      box(g, 1.3, .06, 1.7, M.black, .35, 3.46, 0); [1, -1].forEach(s => box(g, 1.4, .2, .08, M.greenD, .35, 3.5, s * .88)); box(g, .08, .2, 1.84, M.greenD, 1.05, 3.5, 0); box(g, .08, .2, 1.84, M.greenD, -.35, 3.5, 0); // the open hopper on top, behind the cab
      const arm = new THREE.Group(); arm.position.set(.35, 3.3, 1.26); g.add(arm); box(g, .5, .3, .2, M.black, .35, 3.25, 1.22); box(arm, .16, 2.3, .14, M.black, 0, -1.15, .12); box(arm, .5, .12, .14, M.steel, 0, -2.2, .2); const grip = [1, -1].map(s => box(arm, .08, .12, .62, M.steel, s * .32, -2.2, .5));
      const bin = new THREE.Group(); bin.position.set(0, -2.75, .56); arm.add(bin); cyl(bin, .26, .85, M.greenD, 0, .45, 0, 'y', .32); const lid = cyl(bin, .35, .08, M.black, 0, .9, 0, 'y'); const junk = [0, 1, 2, 3].map(i => box(bin, .16, .16, .16, i % 2 ? M.white : M.brick, 0, 1.1, 0));
      let av = 0; const armSet = (v, show) => { av = v; arm.rotation.x = -v * 2.85; bin.visible = !!show && v > .04; lid.visible = v < .7; junk.forEach((m, i) => { const k = Math.max(0, (v - .78) / .22); m.visible = bin.visible && k > 0 && k < 1; m.position.set((i - 1.5) * .12, 1.0 + k * (.5 + i * .25), 0); }); };
      return { g, parts: [{ label: 'Arm', v: 0, set(v) { armSet(v, g.userData.at); } }, { label: 'Back', v: 0, set(v) { tg.rotation.z = -v * .5; } }], update(t, act) { tg.rotation.z = act === 'idle' ? 0 : -Math.pow(Math.max(0, Math.sin(t * (act ? 1.1 : .6))), 2) * .5; if (!act) armSet(Math.max(0, Math.min(1, Math.sin(t * .8) * .7 + .5)), 1); } };
    },
    roller() {
      const g = new THREE.Group();
      const dr = [1.65, -1.65].map(x => { const d = new THREE.Group(); d.position.set(x, .8, 0); cyl(d, .8, 1.9, M.drum, 0, 0, 0); cyl(d, .5, 1.94, M.black, 0, 0, 0); cyl(d, .12, 2.25, M.steel, 0, 0, 0); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; cyl(d, .06, 1.96, M.yellowD, Math.cos(a) * .35, Math.sin(a) * .35, 0); }
        g.add(d); [1, -1].forEach(s => box(g, .2, 1.0, .12, M.yellow, x, 1.25, s * 1.1)); box(g, .32, .22, 2.32, M.yellow, x, 1.75, 0); box(g, .05, .2, 1.9, M.black, x + (x > 0 ? -.86 : .86), 1.0, 0); return d; });
      box(g, 1.6, .5, 1.2, M.black, 0, .98, 0); rbox(g, 2.5, 1.0, 1.7, M.yellow, 0, 1.65, 0, .16); [1, -1].forEach(s => box(g, .7, .55, .04, M.black, -.6, 1.65, s * .86));
      box(g, .5, .5, .5, M.black, -.25, 2.4, 0); box(g, .12, .6, .5, M.black, -.5, 2.75, 0); strut(g, [.25, 2.15, 0], [.4, 2.75, 0], .03, M.black);
      const sw = mesh(new THREE.TorusGeometry(.2, .03, 8, 22), M.black, .4, 2.78, 0); sw.rotation.y = Math.PI / 2; sw.rotation.z = .5; g.add(sw);
      [[.8, .78], [.8, -.78], [-.8, .78], [-.8, -.78]].forEach(p => box(g, .1, 1.5, .1, M.black, p[0], 2.9, p[1])); rbox(g, 1.95, .12, 1.85, M.yellow, 0, 3.68, 0, .05); beacon(g, 0, 3.76, 0);
      cyl(g, .07, .7, M.chrome, -1.0, 2.5, .6, 'y');
      [1.65, -1.65].forEach(x => { const d = x > 0 ? 1 : -1; cyl(g, .035, 1.9, M.steel, x - d * .5, 1.58, 0); for (let i = 0; i < 5; i++) box(g, .05, .1, .05, M.black, x - d * .5, 1.51, -.8 + i * .4); for (let i = 0; i < 4; i++) box(g, .34, .24, .26, M.black, x, 1.75, -.9 + i * .6); });
      [1, -1].forEach(s => { box(g, .06, .16, .24, M.lamp, 1.27, 1.95, s * .55); box(g, .06, .16, .2, M.red, -1.27, 1.95, s * .6); for (let i = 0; i < 4; i++) box(g, .6, .035, .02, M.yellowD, -.6, 1.48 + i * .11, s * .885); box(g, .5, .05, .26, M.steel, .4, 1.14, s * .98); strut(g, [.15, 1.2, s * .92], [.15, 2.5, s * .82], .025, M.black); strut(g, [.15, 2.5, s * .82], [-.45, 2.5, s * .82], .025, M.black); box(g, .02, .8, .02, M.seam, .75, 1.65, s * .856); box(g, .12, .05, .03, M.chrome, .95, 1.75, s * .86); strut(g, [.8, 3.3, s * .8], [1.1, 3.2, s * 1.1], .02, M.black); box(g, .05, .26, .18, M.black, 1.12, 3.1, s * 1.12); });
      cyl(g, .13, .06, M.black, .8, 2.17, -.45, 'y'); cyl(g, .1, .06, M.chrome, -.95, 2.17, -.5, 'y'); rbox(g, .3, .4, .6, M.yellowD, .42, 2.32, 0, .04); [.28, -.28].forEach(z => { strut(g, [.05, 2.15, z], [.12, 2.55, z], .02, M.black); g.add(mesh(new THREE.SphereGeometry(.05, 8, 6), M.red2, .12, 2.58, z)); }); box(g, .2, .12, .3, M.black, -1.3, 1.25, 0); [.4, -.4].forEach(z => box(g, .1, .1, .16, M.lamp, .9, 3.6, z));
      return { g, parts: [], tick(dt, d) { dr.forEach(x => x.rotation.z = -d / .8); }, update(t, act) { if (act === 'still') return; dr.forEach(d => d.rotation.z = act === 'roll' ? -g.position.x / .8 : -t * 1.5); if (!act) g.position.y = Math.sin(t * 38) * .004; } };
    },
    sweeper() {
      const g = new THREE.Group(); [1.35, -1.45].forEach(x => [1, -1].forEach(s => wheel(g, .42, .3, x, s * .95)));
      box(g, 3.6, .25, 1.4, M.black, -.3, .6, 0); rbox(g, 3.3, 1.9, 2.0, M.white, -.85, 1.65, 0, .25); box(g, 3.32, .22, 2.02, M.orange, -.85, 1.25, 0);
      prof(g, [[.9, .65], [.9, 2.55], [2.0, 2.55], [2.55, 1.6], [2.62, .65]], 1.9, M.white, 0, 0, 0, .06); prof(g, [[1.1, 1.5], [1.1, 2.42], [1.95, 2.42], [2.42, 1.62], [2.42, 1.5]], 1.94, M.pane, 0, 0, 0, 0); shield(g, 2.0, 2.55, 2.55, 1.6, 1.7);
      const ws = box(g, 1.08, .04, 1.7, M.glass, 2.3, 2.08, 0); ws.rotation.z = Math.atan2(-.95, .55); rbox(g, .2, .3, 2.0, M.steel, 2.66, .78, 0, .06); [1, -1].forEach(s => box(g, .05, .16, .3, M.lamp, 2.64, 1.2, s * .7));
      beacon(g, 1.5, 2.6, 0); cyl(g, .45, .25, M.black, -1.2, 2.7, 0, 'y'); box(g, .9, .3, 1.6, M.black, -2.1, .55, 0);
      const br = [1, -1].map(s => { const b = new THREE.Group(); b.position.set(2.25, .16, s * .95); b.rotation.x = s * .12; const cone = mesh(new THREE.CylinderGeometry(.26, .6, .24, 26, 1, true), M.bristle); b.add(cone); cyl(b, .27, .06, M.steel, 0, .14, 0, 'y'); g.add(b); strut(g, [1.7, .8, s * .7], [2.25, .34, s * .95], .04, M.black); return b; });
      const rb = cyl(g, .3, 1.7, M.bristle, -.2, .32, 0);
      const sk = [1, -1].map(s => box(g, 1.5, .34, .06, M.rubber, -.2, .27, s * .9)), jets = [1, -1].map(s => { const j = mesh(new THREE.ConeGeometry(.22, .5, 10, 1, true), M.glass, 2.25, .5, s * .95); g.add(j); return j; });
      return { g, parts: [{ label: 'Brush', v: 1, set(v) { const up = (1 - v) * .5; br.forEach((b, i) => { b.position.y = .16 + up; b.rotation.x = (i ? -1 : 1) * (.12 + (1 - v) * .5); }); rb.position.y = .32 + up * .7; sk.forEach(m => m.position.y = .27 + up * .7); jets.forEach(j => j.visible = v > .5); } }], tick(dt) { const v = this.parts[0].v; br.forEach((b, i) => b.rotation.y += dt * v * 9 * (i ? -1 : 1)); rb.rotation.z -= dt * v * 8; }, update(t) { br.forEach((b, i) => b.rotation.y = t * 6 * (i ? -1 : 1)); rb.rotation.z = -t * 5; } };
    },
    crane() {
      const g = new THREE.Group(); roadBase(g, { axles: [2.9, 1.6, -1.5, -2.8], len: 7.6 });
      box(g, 5.2, .36, 2.3, M.yellow, -1.2, 1.3, 0);
      [.55, -3.4].forEach(x => box(g, .34, .3, 2.3, M.yellowD, x, 1.0, 0)); legSet(g, [.55, -3.4], { bx: .28, by: .24, bw: 1.5, bm: M.yellowD, zb: 1.45, zo: 2.1, pr: .3, slide: .95 });
      const up = new THREE.Group(); up.position.set(-1.6, 1.48, 0); g.add(up); cyl(up, .8, .2, M.steel, 0, .1, 0, 'y');
      rbox(up, 2.2, 1.0, 1.4, M.yellow, -.6, .8, -.15, .12); rbox(up, .75, 1.1, 2.2, M.black, -1.75, .78, 0, .12); opCab(up, 1.1, 1.3, .8, .55, .22, .88, M.yellow);
      const boom = new THREE.Group(); boom.position.set(-.9, 1.5, -.1); up.add(boom);
      rbox(boom, 4.6, .55, .55, M.yellow, 2.3, 0, 0, .06); rbox(boom, 2.6, .43, .43, M.yellowD, 5.5, 0, 0, .05); rbox(boom, 1.9, .32, .32, M.yellow, 7.4, 0, 0, .04); box(boom, .4, .5, .42, M.black, 8.4, -.06, 0); ram(boom, [.7, -1.05, 0], [2.6, -.3, 0], .12);
      const hk = new THREE.Group(); hk.position.set(8.45, -.3, 0); boom.add(hk);
      const cg = new THREE.CylinderGeometry(.022, .022, 1, 8); cg.translate(0, -.5, 0); const cable = mesh(cg, M.black); hk.add(cable);
      const blk = new THREE.Group(); hk.add(blk); rbox(blk, .34, .45, .22, M.orange, 0, -.2, 0, .06); const hook = mesh(new THREE.TorusGeometry(.16, .045, 8, 18, Math.PI * 1.4), M.steel, 0, -.58, 0); hook.rotation.z = Math.PI * .8; blk.add(hook);
      const pay = new THREE.Group(); pay.position.y = -1.75; blk.add(pay); cyl(pay, .36, 4.2, M.pipe, 0, 0, 0, 'z'); [1, -1].forEach(s => { cyl(pay, .3, .02, M.hole, 0, 0, s * 2.11, 'z'); strut(pay, [0, 1.05, 0], [0, .36, s * 1.3], .02, M.black); });
      const pay2 = new THREE.Group(); pay2.position.y = -1.75; blk.add(pay2); box(pay2, .4, .06, 4.4, M.steel, 0, .2, 0); box(pay2, .08, .4, 4.4, M.steel, 0, 0, 0); box(pay2, .4, .06, 4.4, M.steel, 0, -.2, 0); [1, -1].forEach(s => strut(pay2, [0, 1.05, 0], [0, .23, s * 1.3], .02, M.black));
      const cr = { a: .58, l: .3, go() { boom.rotation.z = cr.a; hk.rotation.z = -cr.a; const L = .8 + cr.l * (2.73 + 8.45 * Math.sin(cr.a) - 1.9); cable.scale.y = L; blk.position.y = -L; pay.visible = pay2.visible = false; } };
      return { g, parts: [{ label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * Math.PI * 2; } }, { label: 'Boom', v: .45, set(v) { cr.a = .2 + v * .9; cr.go(); } }, { label: 'Hook', v: .3, set(v) { cr.l = v; cr.go(); } }], update(t, act) {
        let a = .58, L = 2.6, sl = 0, sw = Math.sin(t * 1.1) * .03; pay.visible = pay2.visible = false; const P = /B$/.test(act || '') ? pay2 : pay; if (act) act = act.replace(/B$/, '');
        if (act == null) { sl = Math.sin(t * .3) * .3; a = .58 + Math.sin(t * .5) * .1; }
        else if (act === 'boom') a = .5 + Math.sin(t * .7) * .22;
        else if (act !== 'idle') { const rest = 2.73 + 8.45 * Math.sin(a) - 2.11; // cable length that sets the pipe on the ground
          if (act === 'lower') { L = rest + .95; sw = 0; } if (act === 'lift') { L = rest - ((t * .22) % 1) * 3.8; P.visible = true; }
          if (act === 'hang') { L = rest - 3.2; P.visible = true; } if (act === 'place') { const u = Math.sin(t * .6) * .5 + .5; L = rest - 2.6 * (1 - u) + (P === pay ? .7 : -.35) * u; P.visible = true; sw = 0; } }
        up.rotation.y = sl; boom.rotation.z = a; hk.rotation.z = -a + sw; cable.scale.y = L; blk.position.y = -L; } };
    },
    bucket() { // forestry bucket truck: hooded cab under a steel canopy, tool cabinets, a tipping chip bin at the back, and an over-centre boom that folds forward over the cab
      const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.2], len: 6.6, hood: true });
      rbox(g, 1.3, 1.25, 2.3, M.white, .8, 1.75, 0, .05); [1, -1].forEach(s => { box(g, .02, 1.1, .012, M.seam, .8, 1.75, s * 1.156); [.55, 1.05].forEach(x => box(g, .04, .14, .03, M.chrome, x, 1.8, s * 1.16)); box(g, 3.8, .05, .06, M.black, 3.2, 3.3, s * 1.05); box(g, .06, 2.25, .06, M.black, 5.08, 2.2, s * 1.05); box(g, .06, .35, .06, M.black, 1.6, 3.14, s * 1.05); });
      for (let i = 0; i < 9; i++) box(g, .04, .04, 2.1, M.black, 1.3 + i * .475, 3.3, 0); [-.5, 0, .5].forEach(z => box(g, 3.8, .03, .03, M.black, 3.2, 3.3, z)); box(g, .05, .05, 2.1, M.black, 5.08, 1.15, 0);
      cyl(g, .42, .3, M.steel, .8, 2.5, 0, 'y'); cyl(g, .3, 1.6, M.white, .8, 3.2, 0, 'y');
      const bin = new THREE.Group(); bin.position.set(-3.45, 1.3, 0); g.add(bin); rbox(bin, 3.5, 1.9, 2.3, M.white, 1.75, .98, 0, .06); box(bin, 3.52, .1, 2.32, M.orange, 1.75, .14, 0); [1, -1].forEach(s => { [0, 1, 2].forEach(i => box(bin, .5, .14, .02, M.black, 1.0 + i * .8, 1.68, s * 1.156)); box(bin, .02, 1.7, .012, M.seam, 1.75, .98, s * 1.156); });
      const door = new THREE.Group(); door.position.set(0, 1.92, 0); bin.add(door); box(door, .06, 1.8, 2.2, M.white, -.04, -.92, 0); box(door, .02, 1.7, .02, M.seam, -.08, -.92, 0); [1, -1].forEach(s => box(door, .03, .3, .14, M.red, -.08, -1.5, s * .9));
      const b1 = new THREE.Group(); b1.position.set(.8, 3.95, 0); g.add(b1); rbox(b1, 3.9, .36, .36, M.white, -1.95, 0, 0, .05); ram(b1, [-.1, -.7, 0], [-1.6, -.2, 0], .08);
      const b2 = new THREE.Group(); b2.position.set(-3.8, .45, 0); b1.add(b2); cyl(b2, .22, .5, M.steel, 0, -.2, 0); rbox(b2, 5.8, .3, .3, M.white, 2.9, 0, 0, .04); box(b2, 1.2, .33, .33, M.orange, 4.5, 0, 0);
      const bk = new THREE.Group(); bk.position.set(5.8, 0, 0); b2.add(bk);
      const bx = .34, by = -.55; box(bk, .9, .06, .9, M.white, bx, by - .5, .62);[[.45, 0, .06, .9], [-.45, 0, .06, .9], [0, .45, .9, .06], [0, -.45, .9, .06]].forEach(p => box(bk, p[2], 1.0, p[3], M.white, bx + p[0], by, .62 + p[1])); box(bk, .5, .12, .3, M.steel, .1, -.1, .25);
      cyl(bk, .2, .75, M.vest, bx, by + .25, .62, 'y'); const head = mesh(new THREE.SphereGeometry(.15, 16, 12), M.skin, bx, by + .78, .62); bk.add(head);
      const hat = mesh(new THREE.SphereGeometry(.17, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.yellow, bx, by + .82, .62); bk.add(hat); cyl(bk, .2, .02, M.yellow, bx + .04, by + .83, .62, 'y');
      let a1 = 0, a2 = 0, bv = 0; const pose = () => { const A = Math.max(a1, bv * .8); b1.rotation.z = -A; b2.rotation.z = A + a2; bk.rotation.z = -a2; bin.rotation.z = bv * .75; door.rotation.z = -bv * .75; }; // the boom lifts out of the way when the bin tips
      return { g, parts: [{ label: 'Arm 1', v: 0, set(v) { a1 = v * 1.1; pose(); } }, { label: 'Arm 2', v: 0, set(v) { a2 = v * 1.9; pose(); } }, { label: 'Bin', v: 0, set(v) { bv = v; pose(); } }], update(t, act) { const u = act === 'down' ? 0 : act === 'up' ? 1 : act === 'rise' ? Math.min(1, ((t * .2) % 1) * 1.5) : null; bv = 0;
        if (u == null) { a1 = .2 + Math.sin(t * .5) * .04; a2 = .4 + Math.sin(t * .5 + 1) * .1; } else { a1 = u * .5 + Math.sin(t * .8) * .01; a2 = .05 + u * .45; } pose(); } };
    }
  };

  BUILD.forklift = function () {
    const g = new THREE.Group(); [[.8, .62], [.8, -.62], [-.8, .56], [-.8, -.56]].forEach(p => wheel(g, .38, .28, p[0], p[1]));
    rbox(g, 1.5, .75, 1.15, M.yellow, -.2, .88, 0, .12); rbox(g, .5, .95, 1.22, M.black, -1.1, .9, 0, .16); box(g, .45, .12, .5, M.black, -.45, 1.3, 0); box(g, .1, .5, .5, M.black, -.68, 1.55, 0);
    [[.42, .5], [.42, -.5], [-.8, .5], [-.8, -.5]].forEach(p => box(g, .07, 1.15, .07, M.black, p[0], 1.8, p[1])); rbox(g, 1.4, .08, 1.16, M.yellow, -.19, 2.4, 0, .04);
    strut(g, [.2, 1.25, 0], [.38, 1.7, 0], .025, M.black); const sw = mesh(new THREE.TorusGeometry(.14, .025, 8, 18), M.black, .4, 1.72, 0); sw.rotation.y = Math.PI / 2; sw.rotation.z = .6; g.add(sw);
    [1, -1].forEach(s => box(g, .1, 2.7, .1, M.steel, 1.12, 1.45, s * .4)); box(g, .08, .1, .9, M.steel, 1.12, 2.78, 0); box(g, .08, .1, .9, M.steel, 1.12, .5, 0);
    const fk = new THREE.Group(); g.add(fk); box(fk, .06, .8, 1.0, M.black, 1.2, .45, 0); [1, -1].forEach(s => box(fk, 1.15, .06, .14, M.steel, 1.78, .03, s * .3));
    box(fk, 1.0, .1, 1.0, M.wood, 1.8, .11, 0); for (let l = 0; l < 3; l++) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) rbox(fk, .3, .16, .46, M.brick, 1.48 + i * .32, .25 + l * .17, -.24 + j * .48, .02);
    // what joins it together: mast mounts and tilt rams, lift ram and chains, a dash, a floor, fenders, the gas bottle on the back
    [1, -1].forEach(s => { box(g, .62, .16, .12, M.black, .84, .5, s * .4); ram(g, [.45, 1.15, s * .46], [1.08, 1.75, s * .42], .05); box(g, .12, .12, .1, M.black, 1.12, 1.78, s * .42); strut(g, [1.2, .55, s * .22], [1.2, 2.72, s * .22], .018, M.black);
      prof(g, [[.3, .62], [.42, 1.02], [1.16, 1.02], [1.28, .62], [1.16, .92], [.42, .92]], .34, M.yellow, 0, 0, s * .62, .02); box(g, .1, .1, .16, M.lamp, .44, 2.3, s * .46); box(g, .05, .12, .14, M.red, -1.36, 1.1, s * .44); box(g, .5, .05, .22, M.steel, -.1, .52, s * .6); });
    cyl(g, .06, 2.1, M.chrome, 1.08, 1.5, 0, 'y'); cyl(g, .09, 1.1, M.steel, 1.08, 1.0, 0, 'y'); for (let i = 0; i < 3; i++) box(g, .06, .06, .9, M.steel, 1.12, 1.0 + i * .6, 0);
    rbox(g, .34, .55, 1.0, M.yellow, .36, 1.4, 0, .06); box(g, .02, .3, .5, M.black, .2, 1.5, 0); box(g, 1.0, .05, 1.0, M.black, -.1, 1.27, 0); [1, -1].forEach(s => strut(g, [-.1, 1.3, s * .52], [.1, 1.62, s * .52], .02, M.black));
    for (let i = 0; i < 5; i++) box(g, 1.3, .03, .04, M.black, -.19, 2.45, -.44 + i * .22); beacon(g, -.7, 2.44, 0);
    cyl(g, .2, .78, M.tankS, -1.12, 1.58, 0, 'z'); [1, -1].forEach(s => { cyl(g, .21, .04, M.steel, -1.12, 1.58, s * .26, 'z'); box(g, .3, .22, .04, M.black, -1.12, 1.46, s * .3); }); cyl(g, .05, .12, M.chrome, -1.12, 1.58, .45, 'z'); box(g, .1, .16, .3, M.steel, -1.4, .62, 0);
    for (let i = 0; i < 5; i++) box(fk, .03, .7, .03, M.black, 1.22, .95, -.44 + i * .22); box(fk, .04, .04, .96, M.black, 1.22, 1.3, 0); [1, -1].forEach(s => box(fk, .1, .5, .06, M.steel, 1.16, .5, s * .47));
    const P = [{ label: 'Forks', v: .2, set(v) { fk.position.y = .2 + v * 1.5; } }]; return mk(g, P, t => P[0].set(Math.sin(t * .9) * .5 + .5));
  };
  BUILD.flatbed = function () {
    const g = new THREE.Group(); roadBase(g, {}); box(g, 5.0, .16, 2.3, M.black, -1.25, 1.2, 0); box(g, .1, 1.1, 2.3, M.black, 1.3, 1.8, 0);
    const cg = new THREE.Group(); g.add(cg); g.userData.cargo = cg;
    for (let l = 0; l < 2; l++) for (let i = 0; i < 4 - l; i++) { const z = -.75 + i * .5 + l * .25, y = 1.42 + l * .3; box(cg, 4.7, .05, .34, M.steel, -1.3, y - .1, z); box(cg, 4.7, .2, .06, M.steel, -1.3, y, z); box(cg, 4.7, .05, .34, M.steel, -1.3, y + .1, z); }
    [-2.8, -1.3, .2].forEach(x => { box(cg, .08, .02, 2.2, M.orange, x, 1.86, 0); [1, -1].forEach(s => box(cg, .08, .6, .02, M.orange, x, 1.56, s * 1.1)); });
    return mk(g, []);
  };

  /* ---------- kit for the bigger fleet ---------- */
  function tank(g, r, len, mat, x, y, z) { z = z || 0; cyl(g, r, len, mat, x, y, z, 'x'); [1, -1].forEach(s => { const m = mesh(new THREE.SphereGeometry(r, 22, 12), mat, x + s * len / 2, y, z); m.scale.x = .32; g.add(m); }); [-.3, 0, .3].forEach(k => cyl(g, r + .02, .09, M.steel, x + k * len, y, z, 'x')); }
  function car(g, x, y, z, mat, ry) { const c = new THREE.Group(); c.position.set(x, y, z); c.rotation.y = ry || 0; rbox(c, 1.9, .36, .95, mat, 0, .39, 0, .1); rbox(c, 1.02, .3, .84, M.pane, -.1, .72, 0, .1); rbox(c, .8, .05, .8, mat, -.1, .885, 0, .02); box(c, .05, .3, .86, mat, -.12, .72, 0);
    [[.6, .44], [.6, -.44], [-.6, .44], [-.6, -.44]].forEach(p => { cyl(c, .2, .16, M.rubber, p[0], .2, p[1]); cyl(c, .11, .17, M.rim, p[0], .2, p[1]); }); box(c, .05, .1, .92, M.black, .965, .27, 0); box(c, .05, .1, .92, M.black, -.965, .27, 0); box(c, .03, .1, .4, M.black, .96, .42, 0);
    [1, -1].forEach(sd => { box(c, .04, .09, .2, M.lamp, .955, .44, sd * .33); box(c, .04, .09, .2, M.red, -.955, .44, sd * .33); box(c, .02, .26, .012, M.seam, -.1, .42, sd * .478); box(c, .08, .03, .02, M.chrome, .12, .5, sd * .48); box(c, .06, .07, .1, mat, .38, .62, sd * .5); });
    box(c, .02, .06, .2, M.white, -.97, .3, 0); g.add(c); return c; }
  function logs(g, x, y, len, n, r, z0) { r = r || .22; z0 = z0 || 0; let k = 0; for (let l = 0; l < 4 && k < n; l++) for (let i = 0; i < 4 - l && k < n; i++, k++) { const z = z0 + (i - (3 - l) / 2) * r * 2.05, yy = y + r + l * r * 1.78; cyl(g, r, len, M.bark, x, yy, z, 'x'); cyl(g, r * .82, len + .02, M.wood, x, yy, z, 'x'); } }
  function crate(g, x, y, z, mat, L) { L = L || 6; const c = new THREE.Group(); c.position.set(x, y, z); box(c, L, 2.5, 2.4, mat, 0, 1.25, 0); for (let i = 0; i < L * 2 - 1; i++) box(c, .08, 2.3, 2.46, M.seam, -L / 2 + .5 + i * .5, 1.25, 0); box(c, L + .04, .12, 2.44, M.black, 0, 2.5, 0); g.add(c); return c; }
  function drops(g, n, mat, size) { const ps = []; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(size || .09, 6, 5), mat); m.visible = false; g.add(m); ps.push(m); } return ps; }
  function arc(ps, t, on, o, vx, vy, vz, T) { ps.forEach((m, i) => { m.visible = on; const u = ((t * .9 + i / ps.length) % 1) * T; m.position.set(o[0] + vx * u + Math.sin(i * 5) * .1 * u, Math.max(.05, o[1] + vy * u - 4.9 * u * u), o[2] + vz * u + Math.cos(i * 7) * .12 * u); }); }
  function lightbar(g, x, y, z, w) { // red and blue roof lights. The returned function flashes them; pass on = false to switch them off
    const a = box(g, .3, .14, w / 2, M.red, x, y, z + w / 4), b = box(g, .3, .14, w / 2, M.blueL, x, y, z - w / 4), glow = (c, zz) => { const m = new THREE.Mesh(new THREE.SphereGeometry(.42, 12, 10), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); m.position.set(x, y + .1, zz); m.visible = false; g.add(m); return m; }, ga = glow(0xff2a1a, z + w / 4), gb = glow(0x2f6bff, z - w / 4);
    return (t, on) => { if (on === false) { a.material = M.red; b.material = M.blueL; ga.visible = gb.visible = false; return; } const k = Math.sin(t * 11) > 0; a.material = k ? M.redOn : M.red; b.material = k ? M.blueL : M.blueOn; ga.visible = k; gb.visible = !k; const s = 1 + .25 * Math.abs(Math.sin(t * 22)); ga.scale.setScalar(s); gb.scale.setScalar(s); }; }
  // demo(t) moves the parts by itself (stories, garage). fx(t, on) runs sprays, lights and spinning bits (also in the sandbox).
  function mk(g, parts, demo, fx, extra) {
    const o = Object.assign({ g, parts: parts || [], update(t, act) { if (act === 'idle') { if (fx) fx(t, false); return; } if (demo) demo(t); else o.parts.forEach(p => p.set(p.v)); if (fx) fx(t, true); }, tick(dt) { o.tt = (o.tt || 0) + dt; if (fx) fx(o.tt, true); } }, extra || {});
    return o;
  }

  BUILD.tanker = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.white }); tank(g, 1.05, 4.5, M.tankS, -1.15, 2.3); box(g, 4.6, .1, .6, M.steel, -1.15, 3.38, 0); [1, -1].forEach(s => { box(g, 4.6, .3, .2, M.black, -1.15, 1.25, s * .9); strut(g, [-3.5, 1.1, s * .3], [-3.5, 3.4, s * .3], .03, M.steel); });
    for (let i = 0; i < 6; i++) strut(g, [-3.5, 1.4 + i * .36, -.3], [-3.5, 1.4 + i * .36, .3], .02, M.steel); cyl(g, .1, 2.6, M.black, -1.2, 1.35, 1.18, 'x'); box(g, .02, .45, .45, M.orange, -3.52, 2.3, .75);
    return mk(g, []);
  };
  BUILD.water = function () {
    const g = new THREE.Group(); roadBase(g, {}); tank(g, 1.05, 4.3, M.blueT, -1.2, 2.3); box(g, .14, .14, 2.6, M.steel, -3.6, .9, 0); const ps = drops(g, 20, M.water, .08);
    const P = [{ label: 'Spray', v: 1, set() {} }];
    return mk(g, P, null, (t, on) => ps.forEach((m, i) => { const u = ((t * 1.4 + i * .37) % 1) * .45; m.visible = on && P[0].v > .3; m.position.set(-3.65 - 2.6 * u, Math.max(.05, .9 + .5 * u - 4.9 * u * u), (i / (ps.length - 1) - .5) * 2.6 * (1 + u)); }));
  };
  function brokenTruck(g, mat) { // a box truck that will not run, for the heavy wrecker to tow; about 5.6 long, facing +x
    const c = new THREE.Group(); rbox(c, 3.6, 1.9, 2.0, M.white, -.9, 1.75, 0, .06); box(c, 3.62, .2, 2.02, mat, -.9, 1.1, 0); box(c, 5.2, .2, .9, M.black, 0, .7, 0); rbox(c, 1.5, 1.5, 1.9, mat, 1.95, 1.4, 0, .1); rbox(c, .9, .6, 1.94, M.pane, 2.3, 1.75, 0, .04); box(c, .08, .5, 1.5, M.black, 2.72, 1.0, 0); rbox(c, .16, .22, 2.0, M.black, 2.78, .6, 0, .04); rbox(c, .16, .22, 2.0, M.black, -2.75, .6, 0, .04);
    [1, -1].forEach(sd => { wheel(c, .42, .3, 1.9, sd * .9); wheel(c, .42, .28, -1.7, sd * .75); wheel(c, .42, .28, -1.7, sd * 1.02); box(c, .05, .12, .22, M.lamp, 2.73, 1.0, sd * .75); box(c, .05, .16, .2, M.red, -2.72, 1.0, sd * .8); for (let i = 0; i < 4; i++) box(c, .02, 1.7, .012, M.seam, -2.3 + i * .9, 1.75, sd * 1.006); }); g.add(c); return c;
  }
  BUILD.towtruck = function () { // tow truck: a pickup cab with a short wrecker body, a boom and a wheel lift that picks up the front of a car
    const g = new THREE.Group(), C = M.white, D = M.blueT; if (ANC) ANC.cab = { p: g, x: -.05, y: 2.16, z: 0, w: 1.5, d: 1.7 };
    [[1.75, .88], [1.75, -.88], [-1.65, .88], [-1.65, -.88]].forEach(p => wheel(g, .47, .3, p[0], p[1]));
    rbox(g, 5.5, .62, 1.9, C, 0, .98, 0, .12); rbox(g, 1.6, .42, 1.84, C, 1.92, 1.42, 0, .1); box(g, 1.3, .03, .04, M.seam, 1.9, 1.635, 0);
    prof(g, [[-.9, 1.25], [-.82, 2.12], [.75, 2.12], [1.28, 1.5], [1.28, 1.25]], 1.8, C, 0, 0, 0, .06); prof(g, [[-.72, 1.52], [-.68, 2.02], [.7, 2.02], [1.06, 1.56], [1.06, 1.52]], 1.94, M.pane, 0, 0, 0, 0); box(g, .09, .52, 1.95, C, .0, 1.77, 0); shield(g, .75, 2.12, 1.28, 1.5, 1.6); box(g, .05, .44, 1.5, M.pane, -.94, 1.8, 0);
    box(g, .06, .62, 1.5, M.black, 2.76, 1.22, 0); for (let i = 0; i < 4; i++) box(g, .03, .06, 1.44, M.chrome, 2.79, 1.02 + i * .14, 0); box(g, .05, .07, 1.6, M.chrome, 2.78, 1.56, 0); rbox(g, .24, .28, 1.96, M.chrome, 2.82, .74, 0, .06); rbox(g, .22, .26, 1.96, M.black, -2.82, .74, 0, .06);
    rbox(g, 1.95, .62, 1.94, D, -1.85, 1.56, 0, .06); box(g, 1.95, .06, 1.96, M.steel, -1.85, 1.89, 0); box(g, 5.52, .12, 1.92, D, 0, 1.2, 0);
    [1, -1].forEach(sd => { box(g, .07, .36, .3, M.lamp, 2.76, 1.32, sd * .77); box(g, .06, .1, .3, M.amber, 2.76, 1.08, sd * .77); box(g, .05, .42, .14, M.red, -2.83, 1.5, sd * .87);
      prof(g, [[1.12, .86], [1.28, 1.38], [2.22, 1.38], [2.38, .86], [2.22, 1.27], [1.28, 1.27]], .12, M.black, 0, 0, sd * .93, .01); prof(g, [[-2.28, .86], [-2.12, 1.38], [-1.18, 1.38], [-1.02, .86], [-1.18, 1.27], [-2.12, 1.27]], .12, M.black, 0, 0, sd * .93, .01);
      box(g, 1.95, .06, .22, M.steel, .15, .6, sd * 1.0); box(g, .02, .62, .012, M.seam, 1.05, 1.0, sd * .958); box(g, .02, .9, .012, M.seam, .0, 1.2, sd * .958); box(g, .02, .62, .012, M.seam, -.88, 1.0, sd * .958); [.55, -.42].forEach(x => box(g, .14, .04, .03, M.chrome, x, 1.32, sd * .965));
      strut(g, [1.05, 1.6, sd * .92], [1.12, 1.68, sd * 1.14], .02, M.black); box(g, .06, .24, .18, M.black, 1.14, 1.72, sd * 1.16); [-2.3, -1.4].forEach(x => { box(g, .02, .46, .012, M.seam, x + .45, 1.58, sd * .975); box(g, .16, .04, .03, M.chrome, x + .2, 1.66, sd * .98); }); box(g, .1, .9, .1, M.black, -1.0, 2.3, sd * .8); });
    box(g, .12, .12, 1.7, M.black, -1.0, 2.78, 0); const bcs = [.5, 0, -.5].map(z => { const b = box(g, .2, .12, .3, M.amber, -1.0, 2.9, z); return b; });
    const bm = new THREE.Group(); bm.position.set(-1.2, 2.05, 0); g.add(bm); rbox(bm, 1.9, .26, .34, M.black, -.95, 0, 0, .05); rbox(bm, 1.0, .2, .26, M.steel, -2.1, 0, 0, .04);
    const hk = new THREE.Group(); hk.position.set(-2.55, 0, 0); bm.add(hk); strut(hk, [0, 0, 0], [0, -.7, 0], .02, M.black); rbox(hk, .18, .22, .15, M.yellow, 0, -.8, 0, .04);
    box(g, 1.3, .1, .36, M.black, -3.3, .46, 0); box(g, .16, .1, 1.5, M.black, -3.9, .46, 0); [1, -1].forEach(sd => { strut(g, [-3.9, .48, sd * .45], [-4.3, .4, sd * .45], .04, M.black); box(g, .4, .07, .42, M.steel, -4.15, .38, sd * .68); });
    const tow = car(g, -5.05, .16, 0, M.carA, 0); tow.rotation.z = .13; tow.scale.setScalar(1.2); g.userData.tow = tow;
    const P = [{ label: 'Boom', v: .4, set(v) { bm.rotation.z = -(.1 + v * .55); hk.rotation.z = -bm.rotation.z; } }];
    return mk(g, P, t => P[0].set(.4 + Math.sin(t * .7) * .3), (t, on) => { bcs.forEach((b, i) => b.material = on && Math.sin(t * 9 + i * 2.1) > 0 ? M.lamp : M.amber); });
  };
  BUILD.wrecker = function () { // rotator: a heavy wrecker whose boom sits on a turntable and spins all the way round. Long-nose cab with a sleeper, five axles, big outriggers, and an under-lift that tows a broken truck
    const g = new THREE.Group(); roadBase(g, { cab: M.red2, axles: [2.35, .9, -1.9, -3.0, -4.1], len: 8.6, hood: true });
    rbox(g, 1.1, 2.0, 2.24, M.red2, .42, 2.1, 0, .1); box(g, .05, .6, .4, M.pane, .42, 2.5, 1.13); box(g, .05, .6, .4, M.pane, .42, 2.5, -1.13); [1, -1].forEach(s => { cyl(g, .1, 2.5, M.chrome, -.25, 2.2, s * 1.0, 'y'); /* low enough for the boom to pass over */ cyl(g, .13, .5, M.chrome, -.25, 1.5, s * 1.0, 'y'); });
    rbox(g, 4.5, .9, 2.3, M.red2, -2.75, 1.6, 0, .08); box(g, 4.52, .22, 2.32, M.black, -2.75, 1.26, 0); box(g, 4.52, .08, 2.32, M.busY, -2.75, 1.42, 0); for (let i = 0; i < 4; i++)[1, -1].forEach(s => { box(g, .02, .5, .012, M.seam, -4.4 + i * 1.1, 1.75, s * 1.156); box(g, .2, .05, .02, M.chrome, -4.0 + i * 1.1, 1.85, s * 1.16); }); box(g, 4.5, .08, 2.3, M.steel, -2.75, 2.08, 0);
    [1, -1].forEach(s => { prof(g, [[-4.75, .98], [-4.6, 1.3], [-1.4, 1.3], [-1.25, .98], [-1.4, 1.2], [-4.6, 1.2]], .14, M.chrome, 0, 0, s * 1.2, .01); beacon(g, -4.8, 2.12, s * .9); box(g, .06, .3, .2, M.red, -5.02, 1.6, s * .95); });
    beamLegs(g, [-.5, -4.98], { y: 1.0, m1: M.red2, m2: M.black, r1: 1.2, r2: 1.2, pr: .55 });
    cyl(g, 1.05, .16, M.black, -2.7, 2.18, 0, 'y'); const tt = new THREE.Group(); tt.position.set(-2.7, 2.26, 0); g.add(tt); cyl(tt, .95, .16, M.steel, 0, .08, 0, 'y'); rbox(tt, 2.3, .3, 1.7, M.red2, .1, .3, 0, .06); box(tt, 2.32, .07, 1.72, M.busY, .1, .3, 0);
    [1, -1].forEach(s => { prof(tt, [[-.1, .4], [1.2, .4], [1.1, 1.2], [.6, 1.2]], .12, M.red2, 0, 0, s * .42, .02); cyl(tt, .26, .5, M.steel, 1.0, .62, s * .22); cyl(tt, .3, .05, M.black, 1.0, .62, s * .5); }); cyl(tt, .12, 1.1, M.chrome, .8, 1.0, 0); /* turntable, boom bracket, two winch drums and the pivot pin */
    const bm = new THREE.Group(); bm.position.set(.8, 1.0, 0); tt.add(bm); rbox(bm, 4.0, .5, .56, M.red2, -1.95, 0, 0, .06); box(bm, 3.6, .1, .58, M.busY, -1.95, 0, 0); box(bm, .12, .56, .62, M.black, -3.92, 0, 0);
    const b2 = new THREE.Group(); bm.add(b2); rbox(b2, 3.8, .36, .4, M.steel, -2.0, 0, 0, .05); box(b2, .4, .5, .46, M.black, -3.95, .02, 0); cyl(b2, .2, .3, M.steel, -4.1, .16, 0);
    const un = new THREE.CylinderGeometry(1, 1, 1, 12); un.translate(0, .5, 0); const R = [1, -1].map(s => [mesh(un, M.black), mesh(un, M.chrome), s * .2]); R.forEach(q => { tt.add(q[0]); tt.add(q[1]); q[0].scale.set(.12, 1, .12); q[1].scale.set(.07, 1, .07); });
    const hk = new THREE.Group(); hk.position.set(-4.15, -.05, 0); b2.add(hk); const cg = new THREE.CylinderGeometry(.03, .03, 1, 8); cg.translate(0, -.5, 0); const cb = mesh(cg, M.black); hk.add(cb); const blk = new THREE.Group(); hk.add(blk); g.userData.tool = rbox(blk, .34, .44, .24, M.yellow, 0, -.2, 0, .06); const ho = mesh(new THREE.TorusGeometry(.15, .045, 8, 18, Math.PI * 1.4), M.steel, 0, -.56, 0); ho.rotation.z = Math.PI * .8; blk.add(ho);
    const cr = { a: .5, e: .2, l: .4, go() { const a = cr.a; bm.rotation.z = -a; hk.rotation.z = a; b2.position.x = -.3 - cr.e * 2.6; const px = -.95, py = .42, qx = .8 - Math.cos(a) * 2.3 + Math.sin(a) * -.2, qy = 1.0 + Math.sin(a) * 2.3 - Math.cos(a) * .2, dx = qx - px, dy = qy - py, L = Math.hypot(dx, dy); R.forEach(q => { q[0].position.set(px, py, q[2]); q[1].position.set(px, py, q[2]); q[0].rotation.z = q[1].rotation.z = Math.atan2(dy, dx) - Math.PI / 2; q[0].scale.y = Math.min(L, 1.15) * .85; q[1].scale.y = L; });
      const tip = 3.26 + Math.sin(a) * (4.45 + cr.e * 2.6), n = .5 + cr.l * Math.max(.2, tip - 1.5); cb.scale.y = n; blk.position.y = -n; } };
    box(g, 2.2, .14, .5, M.black, -5.5, .55, 0); box(g, .2, .14, 2.0, M.black, -6.5, .55, 0); const tow = brokenTruck(g, M.carB); tow.position.set(-9.95, .12, 0); tow.rotation.z = .1; g.userData.tow = tow; strut(g, [-6.5, .6, .5], [-7.05, .5, .5], .05, M.black); strut(g, [-6.5, .6, -.5], [-7.05, .5, -.5], .05, M.black); box(g, .12, .12, 1.5, M.steel, -7.05, .5, 0);
    const lb = lightbar(g, 2.1, 3.1, 0, 1.6);
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { tt.rotation.y = (v - .5) * Math.PI * 2; } }, { label: 'Boom', v: .3, set(v) { cr.a = .28 + v * .8; cr.go(); } }, { label: 'Extend', v: .2, set(v) { cr.e = v; cr.go(); } }, { label: 'Hook', v: .4, set(v) { cr.l = v; cr.go(); } }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .35) * .1); P[1].set(.35 + Math.sin(t * .5) * .2); P[2].set(.3 + Math.sin(t * .4) * .3); P[3].set(.4 + Math.sin(t * .7) * .15); }, (t, on) => { if (on) lb(t); });
  };
  BUILD.fire = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.red2, axles: [2.35, -2.3] });
    rbox(g, 1.5, 1.95, 2.25, M.red2, .8, 2.05, 0, .08); [1, -1].forEach(s => { box(g, .9, .6, .02, M.glass, .8, 2.55, s * 1.14); box(g, .9, 1.0, .03, M.steel, -.4, 2.0, s * 1.16); [0, 1, 2].forEach(i => cyl(g, .09, .04, M.chrome, -.65 + i * .25, 2.2, s * 1.18)); strut(g, [-3.4, 2.5, s * 1.2], [-.9, 2.5, s * 1.2], .03, M.steel); strut(g, [-3.4, 2.85, s * 1.2], [-.9, 2.85, s * 1.2], .03, M.steel); for (let i = 0; i < 8; i++) strut(g, [-3.3 + i * .33, 2.5, s * 1.2], [-3.3 + i * .33, 2.85, s * 1.2], .015, M.steel); });
    rbox(g, 3.6, 1.6, 2.3, M.red2, -1.75, 1.95, 0, .08); box(g, 5.1, .12, 2.33, M.white, -.95, 1.72, 0); box(g, 3.0, .2, 1.6, M.yellow, -1.9, 2.82, 0); rbox(g, .3, .3, 2.4, M.chrome, -3.65, .95, 0, .06);
    cyl(g, .12, .3, M.steel, -.4, 3.0, 0, 'y'); const gun = new THREE.Group(); gun.position.set(-.4, 3.2, 0); gun.rotation.z = .5; g.add(gun); cyl(gun, .07, .9, M.chrome, .45, 0, 0, 'x');
    const ps = drops(g, 24, M.water, .1), lb = lightbar(g, 2.3, 3.14, 0, 1.7);
    const P = [{ label: 'Lights', v: 1, set() {} }, { label: 'Water', v: 1, set() {} }];
    return mk(g, P, null, (t, on) => { lb(t, on && P[0].v > .3); arc(ps, t, on && P[1].v > .3, [.4, 3.65, 0], 7, 5, 0, 1.4); });
  };
  BUILD.ladder = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.red2, axles: [2.35, -1.9, -3.0], len: 7.4 });
    rbox(g, 5.0, 1.0, 2.3, M.red2, -1.3, 1.65, 0, .08); box(g, 5.0, .12, 2.33, M.white, -1.3, 1.5, 0); cyl(g, .5, .9, M.red2, -2.6, 2.55, 0, 'y');
    legSet(g, [.9, -3.6], { bx: .25, by: .2, bw: 1.0, bm: M.steel, zb: 1.5, zo: 1.95, pr: .25, slide: .8 });
    const tt = new THREE.Group(); tt.position.set(-2.6, 3.05, 0); g.add(tt); cyl(tt, .6, .2, M.steel, 0, 0, 0, 'y'); const ld = new THREE.Group(); ld.position.y = .3; tt.add(ld);
    const rail = (grp, L, w, mat) => { [1, -1].forEach(s => { box(grp, L, .1, .06, mat, L / 2, 0, s * w / 2); box(grp, L, .06, .05, mat, L / 2, .3, s * w / 2); for (let i = 0; i < L - .5; i++) strut(grp, [i + .2, 0, s * w / 2], [i + .7, .3, s * w / 2], .015, mat); }); for (let i = 0; i < L / .45 - 1; i++) box(grp, .05, .05, w, mat, .2 + i * .45, 0, 0); };
    rail(ld, 6.2, .9, M.steel); const l2 = new THREE.Group(); ld.add(l2); rail(l2, 6.0, .7, M.chrome);
    const lb = lightbar(g, 2.3, 3.14, 0, 1.7);
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { tt.rotation.y = (v - .5) * Math.PI * 2; } }, { label: 'Raise', v: .05, set(v) { ld.rotation.z = .03 + v * 1.2; } }, { label: 'Extend', v: 0, set(v) { l2.position.x = .3 + v * 5.2; } }];
    return mk(g, P, t => { const u = Math.sin(t * .5) * .5 + .5; P[0].set(.5); P[1].set(.15 + u * .6); P[2].set(u); }, (t, on) => { if (on) lb(t); });
  };
  BUILD.logging = function () {
    const g = new THREE.Group(); roadBase(g, { len: 7.4, axles: [2.35, -1.7, -2.9] }); box(g, .12, 2.0, 2.3, M.black, 1.3, 2.1, 0);
    [-3.2, -1.6, 0].forEach(x => { box(g, .2, .2, 2.4, M.black, x, 1.2, 0); [1, -1].forEach(s => box(g, .14, 2.1, .12, M.black, x, 2.25, s * 1.14)); });
    logs(g, -1.6, 1.3, 4.8, 9, .26); [-2.6, -.6].forEach(x => box(g, .06, .02, 2.2, M.orange, x, 2.78, 0));
    return mk(g, []);
  };
  const CARDECK = [[-13.4, .72], [-12.7, .8], [-11.7, 1.14], [-9.7, 1.14], [-8.3, .74], [-4.2, .58]]; // the car carrier's lower deck: low at the front, up over the trailer's wheels, and down again at the tail
  const along = (P, x) => { if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const a = P[i - 1], b = P[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return P[P.length - 1][1]; };
  BUILD.carrier = function () { // car carrier: a long-nosed tractor with a car rack over its own cab, pulling a double-deck trailer on a low hitch
    const g = new THREE.Group(), R = M.red2, W = M.white, K = M.black, S = M.steel, HX = -3.65; box(g, 8.3, .24, .95, K, .55, .92, 0);
    [1, -1].forEach(d => { wheel(g, .55, .38, 3.95, d * 1.04); [-1.7, -2.9].forEach(x => { wheel(g, .55, .33, x, d * .85); wheel(g, .55, .33, x, d * 1.2); }); }); [3.95, -1.7, -2.9].forEach(x => cyl(g, .09, 2.2, S, x, .55, 0));
    const c = new THREE.Group(); g.add(c); hoodCab(c, { cab: W }); if (ANC) { ANC.road = { p: g, front: 4.98 }; ANC.cab = { p: g, x: 2.1, y: 3.02, z: 0, w: 1.0, d: 2.0 }; }
    rbox(c, .1, 1.22, 1.34, M.chrome, 4.86, 1.58, 0, .03); box(c, .04, 1.02, 1.12, K, 4.91, 1.58, 0); for (let i = 0; i < 3; i++) box(c, .03, 1.02, .04, M.chrome, 4.935, 1.58, -.28 + i * .28); rbox(c, .32, .38, 2.44, M.chrome, 5.0, .9, 0, .06); box(c, .02, .14, .42, W, 5.17, .9, 0);
    rbox(c, 1.5, 2.08, 2.26, W, .82, 2.04, 0, .08); [1, -1].forEach(d => { box(c, .5, 1.3, .015, M.seam, .62, 2.0, d * 1.134); box(c, .46, 1.26, .02, W, .62, 2.0, d * 1.134); box(c, .12, .3, .02, M.pane, .62, 2.35, d * 1.15); strut(c, [1.42, 1.3, d * 1.17], [1.42, 2.4, d * 1.17], .025, M.chrome); cyl(g, .34, 1.7, M.chrome, .62, .68, d * .98, 'x'); [.05, 1.2].forEach(x => cyl(g, .35, .05, S, x, .68, d * .98, 'x')); box(g, .62, .34, .3, S, 1.95, .55, d * 1.05); box(g, .66, .04, .4, M.chrome, 1.95, .74, d * 1.08);
      box(c, .08, .55, .26, M.chrome, 3.0, 2.45, d * 1.42); strut(c, [2.7, 2.7, d * 1.12], [3.0, 2.7, d * 1.42], .02, M.chrome); strut(c, [2.7, 2.2, d * 1.12], [3.0, 2.2, d * 1.42], .02, M.chrome); });
    /* a car: 1.6 times the little one, standing on the deck line under its own wheels */
    const put = (q, P, x, mat, back, dx) => { const f = x + .96, r = x - .96, yf = along(P, f), yr = along(P, r), m = car(q, x - (dx || 0), (yf + yr) / 2 + .03, 0, mat, 0), G2 = new THREE.Group(); m.scale.setScalar(1.6); G2.position.copy(m.position); G2.rotation.z = Math.atan2(yf - yr, 1.92); m.position.set(0, 0, 0); if (back) m.rotation.y = Math.PI; q.remove(m); G2.add(m); q.add(G2); return G2; };
    const seg = (q, a, b, h, w, mat, z) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = box(q, L + .04, h, w, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - h / 2, z); m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]); return m; };
    const deck = (q, P, z, dy) => { for (let i = 1; i < P.length; i++) [1, -1].forEach(d => { const a = [P[i - 1][0], P[i - 1][1] + (dy || 0)], b = [P[i][0], P[i][1] + (dy || 0)]; seg(q, a, b, .07, .5, S, d * .62); seg(q, [a[0], a[1] + .05], [b[0], b[1] + .05], .2, .12, R, d * z); const n = Math.max(1, Math.round((b[0] - a[0]) / .45)); for (let k = 0; k < n; k++) { const u = (k + .5) / n; box(q, .06, .03, .48, K, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + .012, d * .62); } }); for (let i = 0; i < P.length; i++) box(q, .14, .12, z * 2, R, P[i][0], P[i][1] + (dy || 0) - .12, 0); };
    /* rack over the cab, sloping down behind it */
    const HR = [[-3.75, 2.78], [-.1, 3.42], [2.6, 3.42], [5.1, 3.3]]; deck(g, HR, 1.18); [1, -1].forEach(d => { const z = d * 1.24; strut(g, [1.45, .75, z], [2.75, 3.3, z], .075, R); ram(g, [2.35, 2.45, z], [4.3, 3.25, z], .07); strut(g, [-.1, .75, z], [-.1, 3.36, z], .08, R); strut(g, [-.42, .75, z], [-.42, 3.3, z], .06, R); for (let i = 0; i < 7; i++) box(g, .32, .05, .06, R, -.26, 1.0 + i * .34, z); ram(g, [-2.9, 1.45, z], [-3.6, 2.7, z], .065); strut(g, [-.42, 2.6, z], [-1.6, 1.4, z], .05, R);
      [2.6, .4, -.1].forEach(x => strut(g, [x, 3.4, z], [x, 4.35, z], .035, R)); [3.75, 4.05, 4.3].forEach(y => { strut(g, [2.6, y, z], [.4, y, z], .012, M.chrome); }); box(g, 3.5, .16, .14, R, -1.85, 1.26, d * 1.16); box(g, .5, .5, .1, R, -3.35, 1.12, d * 1.16); box(g, .05, .12, .24, M.red, -3.62, 1.12, d * 1.05); });
    deck(g, [[-3.6, 1.28], [-.15, 1.28]], 1.0); box(g, .6, .3, .5, K, -3.45, .75, 0); cyl(g, .16, .3, S, HX, .62, 0, 'y');
    put(g, HR, 3.3, M.carA, 1); put(g, HR, -1.62, M.black); put(g, [[-3.6, 1.28], [-.15, 1.28]], -1.88, W);
    /* the trailer, hung on the hitch point; drawn in the same coordinates as the truck */
    const tl = new THREE.Group(); tl.position.x = HX; g.add(tl); g.userData.tl = tl; const tr = new THREE.Group(); tr.position.x = -HX; tl.add(tr); deck(tr, CARDECK, 1.18); box(tr, .75, .2, .5, R, -3.95, .5, 0); [1, -1].forEach(d => strut(tr, [-3.75, .5, 0], [-4.4, .5, d * 1.1], .07, R));
    [-10.15, -11.25].forEach(x => { [1, -1].forEach(d => { wheel(tr, .46, .3, x, d * .82); wheel(tr, .46, .3, x, d * 1.14); }); cyl(tr, .08, 2.2, S, x, .46, 0); });
    [1, -1].forEach(d => { const z = d * 1.24; prof(tr, [[-8.9, .55], [-8.0, .3], [-4.3, .3], [-4.3, .6], [-8.2, .72]], .08, R, 0, 0, z, .01); for (let i = 0; i < 6; i++) box(tr, .32, .13, .03, K, -5.0 - i * .52, .46, z + d * .05); prof(tr, [[-12.1, .85], [-11.9, 1.3], [-9.5, 1.3], [-8.4, .86], [-8.5, .72], [-9.5, 1.08], [-11.8, 1.08], [-13.4, .6], [-13.4, .74]], .08, R, 0, 0, z, .01); for (let i = 0; i < 8; i++) box(tr, .34, .08, .02, i % 2 ? W : M.red, -4.7 - i * .5, .36, z + d * .055);
      box(tr, .05, .16, .3, M.red, -13.46, .66, d * .85); box(tr, .05, .1, .12, M.amber, -13.46, .66, d * .55); box(tr, .1, .14, .1, M.amber, -9.0, .92, z + d * .05); });
    /* top deck of the trailer: hinged at the front, held by posts and rams that follow it */
    const UP = [[-13.3, 2.86], [-9.0, 2.74], [-4.3, 2.62]], top = new THREE.Group(); top.position.set(-4.3, 2.62, 0); tr.add(top); const ti = new THREE.Group(); ti.position.set(4.3, -2.62, 0); top.add(ti); deck(ti, UP, 1.18); [-6.6, -10.4].forEach(x => [1, -1].forEach(d => { strut(ti, [x, 2.75, d * 1.24], [x, 3.6, d * 1.24], .03, R); }));
    [[-5.85, M.tankS], [-9.0, M.carC], [-12.0, W]].forEach((q, i) => put(ti, UP, q[0], q[1], i === 1));
    const cg = new THREE.Group(); tr.add(cg); g.userData.cargo = cg; [[-5.85, M.carB], [-8.95, M.green], [-12.05, M.black]].forEach(q => put(cg, CARDECK, q[0], q[1], q[0] === -12.05));
    const RG = new THREE.CylinderGeometry(1, 1, 1, 12); RG.translate(0, .5, 0); const legs = []; [1, -1].forEach(d => [[-4.75, .6, -4.5, .13], [-7.5, .72, -6.9, .13], [-8.6, .95, -9.4, .13], [-12.9, .8, -12.4, .13]].forEach((q, i) => { const a = mesh(RG, i ? K : R), b = mesh(RG, i ? M.chrome : R); tr.add(a); tr.add(b); legs.push({ a, b, q, z: d * 1.24 }); })); [1, -1].forEach(d => { strut(tr, [-8.2, .75, d * 1.24], [-8.2, 1.75, d * 1.24], .06, R); for (let i = 0; i < 3; i++) box(tr, .3, .05, .06, R, -8.35, 1.0 + i * .3, d * 1.24); strut(tr, [-8.5, .8, d * 1.24], [-8.5, 1.75, d * 1.24], .05, R); });
    const rp = new THREE.Group(); tr.add(rp); g.userData.pics = rp; const rr = [1, -1].map(d => { const q = new THREE.Group(); q.position.set(-13.42, .7, d * .7); rp.add(q); box(q, 2.5, .07, .46, S, -1.25, 0, 0); for (let i = 0; i < 6; i++) box(q, .06, .1, .46, K, -.25 - i * .4, .01, 0); return q; });
    const P = [{ label: 'Ramp', v: 0, set(v) { top.rotation.z = v * .185; const cs = Math.cos(v * .185), sn = Math.sin(v * .185); legs.forEach(n => { const x = n.q[2] + 4.3, y = along(UP, n.q[2]) - 2.62 - .1, bx = -4.3 + x * cs - y * sn, by = 2.62 + x * sn + y * cs, dx = bx - n.q[0], dy = by - n.q[1], L = Math.hypot(dx, dy); [n.a, n.b].forEach((m, i) => { m.position.set(n.q[0], n.q[1], n.z); m.rotation.z = Math.atan2(dy, dx) - Math.PI / 2; m.scale.set(i ? .045 : .075, i ? L : Math.min(L * .95, 1.0), i ? .045 : .075); }); }); } }];
    return mk(g, P, t => { const u = Math.max(0, Math.sin(t * .6)); P[0].set(u * .16); rr.forEach(q => q.rotation.z = -1.35 + Math.min(1, u * 2.2) * 1.62); });
  };
  BUILD.box = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.3] }); rbox(g, 4.8, 2.7, 2.4, M.white, -1.2, 2.6, 0, .08); box(g, 4.82, .3, 2.42, M.orange, -1.2, 1.9, 0);
    for (let i = 0; i < 5; i++) box(g, .02, .03, 2.0, M.seam, -3.61, 1.6 + i * .5, 0); [1, -1].forEach(s => box(g, .08, 1.3, .08, M.steel, -3.68, .85, s * 1.0));
    const gate = new THREE.Group(); gate.position.set(-3.7, 1.25, 0); g.add(gate); box(gate, 1.0, .08, 2.2, M.steel, -.5, 0, 0); rbox(gate, .75, .75, .75, M.wood, -.5, .42, 0, .04);
    box(g, .03, 2.34, 2.12, M.black, -3.625, 2.72, 0); [[2.0, .5], [2.0, -.45], [2.78, .1]].forEach(q => rbox(g, .06, .72, .78, M.wood, -3.64, q[0], q[1], .02)); box(g, .06, .1, 2.2, M.steel, -3.66, 3.92, 0);
    const door = new THREE.Group(); door.position.set(-3.67, 3.89, 0); g.add(door); box(door, .04, 2.34, 2.12, M.tankS, 0, -1.17, 0); for (let i = 1; i < 12; i++) box(door, .045, .02, 2.1, M.seam, 0, -i * .195, 0); box(door, .08, .08, .5, M.black, -.03, -2.24, 0);
    const P = [{ label: 'Gate', v: 1, set(v) { gate.position.y = .12 + v * 1.13; } }, { label: 'Shutter', v: 0, set(v) { door.scale.y = Math.max(.06, 1 - v * .94); } }];
    return mk(g, P, t => { P[0].set(Math.sin(t * .8) * .5 + .5); P[1].set(Math.max(0, Math.sin(t * .5))); });
  };
  BUILD.semi = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.blueC, axles: [2.35, -.4, -1.5], len: 4.6 }); rbox(g, 1.3, 1.9, 2.2, M.blueC, .85, 2.1, 0, .1); cyl(g, .07, 2.6, M.chrome, 1.42, 2.5, -.86, 'y'); box(g, 1.4, .1, 1.2, M.black, -.95, 1.15, 0);
    rbox(g, 9.6, 2.8, 2.5, M.white, -5.0, 2.75, 0, .06); for (let i = 0; i < 12; i++)[1, -1].forEach(s => box(g, .03, 2.6, .012, M.seam, -9.4 + i * .8, 2.75, s * 1.256)); box(g, 9.62, .12, 2.52, M.blueC, -5.0, 1.4, 0);
    [-8.9, -7.75].forEach(x => { [1, -1].forEach(s => { wheel(g, .55, .33, x, s * .85); wheel(g, .55, .33, x, s * 1.2); }); cyl(g, .09, 2.2, M.steel, x, .55, 0); });
    [1, -1].forEach(s => { box(g, .1, 1.0, .1, M.steel, -2.7, .75, s * .9); box(g, .3, .05, .3, M.steel, -2.7, .25, s * .9); }); box(g, .1, .12, 2.3, M.red, -9.82, .8, 0);
    return mk(g, []);
  };
  BUILD.plow = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.orange, axles: [2.35, -2.1] });
    box(g, 3.9, .14, 2.3, M.orange, -1.4, 1.2, 0); [1, -1].forEach(s => box(g, 3.9, 1.1, .1, M.orange, -1.4, 1.8, s * 1.15)); box(g, .1, 1.5, 2.3, M.orange, .5, 2.0, 0); box(g, .1, 1.1, 2.3, M.orange, -3.35, 1.8, 0);
    const salt = mesh(new THREE.SphereGeometry(1, 16, 10), M.snow, -1.4, 2.1, 0); salt.scale.set(1.8, .55, 1.0); g.add(salt); const spin = cyl(g, .45, .06, M.steel, -3.75, .55, 0, 'y'); box(g, .3, .6, .3, M.steel, -3.6, .9, 0);
    const pl = new THREE.Group(); pl.position.set(3.75, .95, 0); g.add(pl); const bl = new THREE.Group(); bl.rotation.y = -.42; pl.add(bl);
    prof(bl, [[.5, -.75], [.82, -.78], [.68, -.2], [.68, .25], [.86, .7], [.72, .72], [.56, .25], [.56, -.2]], 3.9, M.yellow, 0, 0, 0, .02); box(bl, .16, .1, 3.92, M.black, .74, -.8, 0); [1, -1].forEach(s => strut(pl, [0, 0, s * .5], [.5, -.2, s * .8], .06, M.black));
    const ps = drops(g, 16, M.snow, .05);
    const P = [{ label: 'Plow', v: 0, set(v) { pl.rotation.z = v * .3; } }];
    return mk(g, P, t => P[0].set(0), (t, on) => { spin.rotation.y = on ? t * 9 : 0; ps.forEach((m, i) => { const u = (t * 1.6 + i * .31) % 1, a = i * 2.4; m.visible = on; m.position.set(-3.75 + Math.cos(a) * u * 2.2, Math.max(.04, .55 - u * .5), Math.sin(a) * u * 2.2); }); }, { phys: { body: [-3.5, 3.8, 1.25], push: [{ obj: bl, min: [.5, -.85, -1.95], max: [.9, .8, 1.95] }] } });
  };
  BUILD.vacuum = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.white }); tank(g, 1.1, 3.6, M.white, -1.7, 2.35); cyl(g, 1.12, .1, M.orange, -3.5, 2.35, 0, 'x'); rbox(g, 1.0, 1.3, 2.0, M.steel, .75, 1.9, 0, .08); cyl(g, .3, .6, M.black, .75, 2.8, 0, 'y');
    const tt = new THREE.Group(); tt.position.set(-.3, 3.5, 0); g.add(tt); cyl(tt, .3, .3, M.steel, 0, 0, 0, 'y'); const bm = new THREE.Group(); tt.add(bm); cyl(bm, .17, 4.6, M.black, 2.3, .15, 0, 'x'); for (let i = 0; i < 9; i++) cyl(bm, .19, .06, M.seam, .4 + i * .5, .15, 0, 'x');
    const hose = new THREE.Group(); hose.position.set(4.6, .15, 0); bm.add(hose); cyl(hose, .17, 3.4, M.black, 0, -1.7, 0, 'y');
    const P = [{ label: 'Swing', v: .5, set(v) { tt.rotation.y = (v - .5) * 3.2; } }, { label: 'Boom', v: .3, set(v) { bm.rotation.z = -.05 + v * .5; hose.rotation.z = -bm.rotation.z; } }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .4) * .12); P[1].set(.2 + Math.sin(t * .9) * .12); });
  };
  BUILD.pump = function () { // concrete pump truck: a turntable behind the cab, a four-piece boom that folds up side by side over the back to drive, and a hopper at the rear for the mixer to pour into
    const g = new THREE.Group(), W = M.white, R = M.red2, K = M.black, S = M.steel; roadBase(g, { cab: W, axles: [2.9, 1.6, -1.6, -2.8], len: 7.6 }); const pin = (q, x, y, z, w, d) => { cyl(q, d || .13, w, S, x, y, z); cyl(q, (d || .13) * .6, w + .05, K, x, y, z); };
    rbox(g, 4.9, .22, 2.3, W, -1.45, 1.32, 0, .04); box(g, 4.92, .07, 2.32, R, -1.45, 1.24, 0); for (let i = 0; i < 9; i++) box(g, .3, .02, .7, M.seam, -3.4 + i * .42, 1.44, .72); // deck with grip strips
    swingLegs(g, [{ x: 1.0, z: 1.12, len: 1.75, ext: 1.4, a0: Math.PI, a1: .95 }, { x: -3.55, z: 1.12, len: 2.0, ext: 1.1, a0: 0, a1: 2.15 }], { y: 1.34, m: W, pr: .5 });
    /* the pump: two long cylinders that push in turn, the hydraulic tank, a water tank, tool lockers, steps */
    [.2, -.2].forEach(z => { cyl(g, .13, 2.5, S, -2.35, 1.62, z, 'x'); [-3.3, -2.5, -1.4].forEach(x => cyl(g, .16, .1, K, x, 1.62, z, 'x')); cyl(g, .07, .7, M.chrome, -.85, 1.62, z, 'x'); }); box(g, .5, .34, .7, R, -.45, 1.62, 0); rbox(g, .9, .62, .5, W, -1.0, 1.78, -.82, .05); cyl(g, .07, .06, K, -1.0, 2.12, -.82, 'y'); box(g, .3, .2, .02, M.pane, -1.0, 1.8, -1.075);
    cyl(g, .3, 1.3, M.blueC, -2.4, 1.78, -.8, 'x'); [-2.85, -1.95].forEach(x => cyl(g, .315, .06, S, x, 1.78, -.8, 'x')); [1, -1].forEach(d => { rbox(g, 1.05, .5, .4, W, -.35, .86, d * .98, .04); box(g, .02, .4, .012, M.seam, -.35, .86, d * 1.185); [-.6, -.1].forEach(x => box(g, .12, .05, .03, M.chrome, x, .95, d * 1.19)); [0, 1].forEach(i => box(g, .5, .05, .26, S, .42, .62 + i * .34, d * 1.05));
      for (let i = 0; i < 6; i++) box(g, .36, .1, .02, i % 2 ? W : R, -3.0 + i * .5, 1.12, d * 1.17); });
    box(g, .34, .5, .16, M.yellow, -3.35, 1.72, .98); [0, 1, 2].forEach(i => cyl(g, .035, .03, [M.red, M.green, K][i], -3.45 + i * .1, 1.85, 1.07)); /* control box */
    /* hopper: a steel trough with a grate, a turning mixer shaft and rubber splash guard */
    prof(g, [[-3.85, 1.85], [-4.95, 1.85], [-4.7, .95], [-4.05, .95]], 1.7, W, 0, 0, 0, .03); box(g, 1.0, .03, 1.56, M.wet, -4.4, 1.86, 0); [-4.93, -3.87].forEach(x => box(g, .08, .12, 1.8, R, x, 1.9, 0)); [.86, -.86].forEach(z => box(g, 1.14, .12, .08, R, -4.4, 1.9, z)); for (let i = 0; i < 7; i++) box(g, 1.04, .03, .035, S, -4.4, 1.93, -.72 + i * .24); [-4.65, -4.15].forEach(x => box(g, .035, .03, 1.6, S, x, 1.935, 0));
    const ag = new THREE.Group(); ag.position.set(-4.4, 1.62, 0); g.add(ag); cyl(ag, .05, 1.9, S, 0, 0, 0); for (let i = 0; i < 5; i++) { const b = box(ag, .06, .6, .12, R, 0, 0, -.6 + i * .3); b.rotation.z = i * .7; } [1, -1].forEach(d => { cyl(g, .13, .14, K, -4.4, 1.62, d * .98); box(g, .04, .2, .22, M.red, -5.0, 1.15, d * .62); box(g, .04, .1, .22, M.amber, -5.0, 1.32, d * .62); }); prof(g, [[-3.86, 1.95], [-3.86, 2.5], [-3.92, 2.5], [-3.92, 1.95]], 1.7, M.rubber, 0, 0, 0, .01);
    /* delivery pipe: from the hopper, along the deck and up into the turntable */
    const pipe = (q, a, b, d) => { strut(q, a, b, d || .075, S); }; pipe(g, [-3.7, 1.6, .42], [-3.3, 1.6, .75]); pipe(g, [-3.3, 1.6, .75], [-.2, 1.6, .75]); pipe(g, [-.2, 1.6, .75], [.35, 1.75, .2]); [-3.0, -2.2, -1.4, -.6].forEach(x => { cyl(g, .11, .08, K, x, 1.6, .75, 'x'); box(g, .06, .16, .06, S, x, 1.5, .75); });
    /* turntable and its post */
    cyl(g, .72, .2, K, .6, 1.52, 0, 'y'); for (let i = 0; i < 12; i++) cyl(g, .04, .05, S, .6 + Math.cos(i * .5236) * .64, 1.64, Math.sin(i * .5236) * .64, 'y'); const tt = new THREE.Group(); tt.position.set(.6, 1.62, 0); g.add(tt); cyl(tt, .5, .5, W, 0, .25, 0, 'y', .6); cyl(tt, .52, .06, R, 0, .42, 0, 'y');
    const Z = [-.54, -.18, .18, .54], PV = 1.4; [Z[0] - .24, Z[0] + .24].forEach(z => prof(tt, [[-.45, .4], [.45, .4], [.24, PV + .2], [-.24, PV + .2]], .09, W, 0, 0, z, .015)); box(tt, .9, .3, 1.0, W, 0, .5, -.18); pin(tt, 0, PV, Z[0], .66, .15); [.3, .1].forEach(y => box(tt, .3, .05, .3, K, -.4, y + .3, .3)); pipe(tt, [0, .4, .12], [0, PV, .02]);
    /* boom pieces: box beams that get thinner, with joint plates, rams, warning bands and the pipe clipped along the top */
    const LN = [5.0, 4.8, 4.5, 3.5], H = [.4, .34, .28, .22], B = []; let par = tt; LN.forEach((L, i) => { const b = new THREE.Group(), h = H[i], w = Math.min(.26, h * .8); b.position.set(i ? LN[i - 1] : 0, i ? 0 : PV, i ? Z[i] - Z[i - 1] : Z[0]); par.add(b); par = b; B.push(b);
      prof(b, [[-.1, -h * .5], [-.1, h * .5], [L * .55, h * .5], [L + .08, h * .34], [L + .08, -h * .34], [L * .5, -h * .62]], w, W, 0, 0, 0, .025); box(b, L * .3, .05, w + .06, R, L * .3, 0, 0); [L * .62, L * .68, L * .74].forEach((x, k) => box(b, .16, h * .5, w + .055, k % 2 ? W : K, x, 0, 0)); [0, L].forEach(x => { [1, -1].forEach(d => cyl(b, h * .5, .035, S, x, 0, d * (w / 2 + .04))); }); pin(b, L, 0, i < 3 ? .18 : 0, i < 3 ? .66 : .34, .09);
      cyl(b, .06, L - .3, S, L / 2, h * .5 + .1, 0, 'x'); for (let x = .5; x < L - .2; x += .85) { cyl(b, .085, .06, K, x, h * .5 + .1, 0, 'x'); box(b, .05, .12, .05, S, x, h * .5 + .03, 0); }
      if (i < 3) { strut(b, [L * .5, -h * .5 - .1, 0], [L * .8, -h * .42 - .06, 0], .075, K); strut(b, [L * .8, -h * .42 - .06, 0], [L - .12, -h * .3, 0], .04, M.chrome); strut(b, [L, h * .5 + .1, 0], [L, h * .4, .36], .06, S); } });
    const RG = new THREE.CylinderGeometry(1, 1, 1, 14); RG.translate(0, .5, 0); const R1 = mesh(RG, K), R2 = mesh(RG, M.chrome); tt.add(R1); tt.add(R2);
    const hs = new THREE.Group(); hs.position.set(LN[3], 0, 0); B[3].add(hs); cyl(hs, .11, .3, S, 0, -.12, 0, 'y'); cyl(hs, .095, 2.1, M.rubber, 0, -1.25, 0, 'y'); [-.5, -1.2, -1.9].forEach(y => cyl(hs, .108, .05, R, 0, y, 0, 'y')); cyl(hs, .115, .12, S, 0, -2.3, 0, 'y'); const ps = drops(g, 12, M.wet, .12);
    /* the rest the folded boom sits on, and the work lights */
    [1, -1].forEach(d => strut(g, [-3.45, 1.4, d * .8], [-3.45, 2.62, d * .72], .05, S)); box(g, .16, .1, 1.7, S, -3.45, 2.66, 0); [1, -1].forEach(d => box(g, .16, .22, .08, S, -3.45, 2.78, d * .8)); box(g, .14, .05, 1.5, M.rubber, -3.45, 2.73, 0); [1, -1].forEach(d => { box(g, .1, .14, .2, M.lamp, -3.55, 2.5, d * .62); }); beacon(g, -3.45, 2.86, .8);
    const c01 = x => Math.max(0, Math.min(1, x)), sm = x => { x = c01(x); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k, cr = { sp: .5, a: .9, b: -1, c: -.2, k: 0, go() { const k = cr.k, up = sm(k / .35), bk = sm((k - .55) / .45); let sp = cr.sp - .5; sp -= Math.round(sp);
      tt.rotation.y = mix(sp, 0, sm(k / .5)) * Math.PI * 2; const a = mix(mix(cr.a, 1.5, up), Math.PI, bk), b = mix(cr.b, -Math.PI, sm((k - .22) / .5)), c = mix(cr.c, Math.PI, sm(k / .45)), d = mix(cr.c * .6 - .1, -Math.PI, sm(k / .4)); B[0].rotation.z = a; B[1].rotation.z = b; B[2].rotation.z = c; B[3].rotation.z = d; hs.rotation.z = mix(-(a + b + c + d), -Math.PI / 2, sm((k - .3) / .5));
      const p = [.42, .55], q = [Math.cos(a) * 1.35 + Math.sin(a) * .22, PV + Math.sin(a) * 1.35 - Math.cos(a) * .22], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); [R1, R2].forEach((m, i) => { m.position.set(p[0], p[1], Z[0]); m.rotation.z = Math.atan2(dy, dx) - Math.PI / 2; m.scale.set(i ? .055 : .09, i ? L : Math.min(L * .9, .85), i ? .055 : .09); }); } };
    g.userData.stow = k => { cr.k = k; cr.go(); };
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { cr.sp = v; cr.go(); } }, { label: 'Arm 1', v: .6, set(v) { cr.a = .15 + v * 1.3; cr.go(); } }, { label: 'Arm 2', v: .5, set(v) { cr.b = -v * 2.0; cr.go(); } }, { label: 'Arm 3', v: .5, set(v) { cr.c = .5 - v * 1.4; cr.go(); } }];
    return mk(g, P, t => { cr.k = 0; P[0].set(.5 + Math.sin(t * .25) * .03); P[1].set(.62 + Math.sin(t * .4) * .1); P[2].set(.5 + Math.sin(t * .4 + 1) * .1); P[3].set(.5 + Math.sin(t * .5) * .15); }, (t, on) => { on = on && cr.k < .02; ag.rotation.z = on ? t * 2 : 0; if (on) { g.updateMatrixWorld(true); hs.getWorldPosition(_a); g.worldToLocal(_a); } ps.forEach((m, i) => { const u = ((t * 1.1 + i / ps.length) % 1) * .9; m.visible = on; if (on) m.position.set(_a.x, Math.max(.1, _a.y - 2.4 - 4.9 * u * u), _a.z); }); });
  };
  BUILD.bus = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, .52, .36, 3.1, s * 1.05); wheel(g, .52, .32, -2.7, s * .86); wheel(g, .52, .32, -2.7, s * 1.2); });
    rbox(g, 7.8, 2.3, 2.45, M.busY, -.9, 2.05, 0, .22); rbox(g, 7.4, .1, 2.1, M.white, -.9, 3.2, 0, .04); rbox(g, 1.5, 1.15, 2.2, M.busY, 3.7, 1.5, 0, .2); box(g, 1.2, .03, .04, M.seam, 3.75, 2.08, 0);
    box(g, .08, .62, 1.5, M.black, 4.46, 1.45, 0); for (let i = 0; i < 4; i++) box(g, .03, .04, 1.4, M.chrome, 4.5, 1.24 + i * .14, 0); rbox(g, .28, .32, 2.5, M.black, 4.52, .85, 0, .06); rbox(g, .28, .32, 2.5, M.black, -4.87, .85, 0, .06); box(g, .02, .14, .4, M.white, 4.67, .85, 0);
    box(g, 7.2, .2, 1.2, M.black, -.9, .82, 0); cyl(g, .26, 1.3, M.steel, .6, .78, -.95, 'x'); cyl(g, .06, 1.6, M.steel, -3.6, .62, .9, 'x'); box(g, .9, .5, .3, M.black, -1.0, .8, 1.0);
    [1, -1].forEach(s => { for (let i = 0; i < 8; i++) { box(g, .7, .62, .03, M.pane, -4.1 + i * .86, 2.55, s * 1.228); box(g, .7, .03, .035, M.black, -4.1 + i * .86, 2.55, s * 1.232); } [1.35, 1.75, 2.05].forEach(y => box(g, 7.8, .07, .02, M.black, -.9, y, s * 1.235));
      box(g, .07, .2, .3, M.lamp, 4.47, 1.2, s * .8); box(g, .06, .12, .14, M.amber, 4.47, 1.2, s * 1.02); box(g, .05, .22, .3, M.red, -4.82, 1.5, s * .85); box(g, .05, .16, .2, M.amber, -4.82, 1.85, s * .85);
      prof(g, [[2.45, .95], [2.62, 1.42], [3.58, 1.42], [3.75, .95], [3.58, 1.3], [2.62, 1.3]], .2, M.black, 0, 0, s * 1.12, .01); prof(g, [[-3.38, .95], [-3.2, 1.42], [-2.2, 1.42], [-2.02, .95], [-2.2, 1.3], [-3.2, 1.3]], .08, M.black, 0, 0, s * 1.2, .01);
      strut(g, [4.2, 2.0, s * 1.0], [4.5, 2.6, s * 1.25], .025, M.black); cyl(g, .16, .04, M.black, 4.5, 2.62, s * 1.25, 'x'); cyl(g, .13, .02, M.chrome, 4.47, 2.62, s * 1.25, 'x'); strut(g, [3.0, 2.3, s * 1.2], [3.1, 2.5, s * 1.48], .02, M.black); box(g, .06, .5, .22, M.black, 3.1, 2.6, s * 1.5);
      box(g, .1, .2, .28, M.amber, 2.98, 3.02, s * .5); box(g, .1, .2, .28, M.amber, -4.8, 3.02, s * .5); });
    box(g, .05, .26, 1.3, M.black, 3.0, 3.03, 0); box(g, .05, .26, 1.3, M.black, -4.81, 3.03, 0); [-.5, -2.6].forEach(x => rbox(g, .8, .08, .8, M.busY, x, 3.28, 0, .03));
    box(g, .05, .82, 2.1, M.pane, 3.03, 2.6, 0); box(g, .06, .84, .06, M.black, 3.04, 2.6, 0); [.5, -.5].forEach(z => { const w = box(g, .012, .5, .02, M.black, 3.07, 2.45, z); w.rotation.x = .35; });
    box(g, .05, 1.5, .8, M.busY, -4.81, 2.0, 0); box(g, .04, .55, .6, M.pane, -4.83, 2.5, 0); box(g, .03, 1.5, .02, M.seam, -4.82, 2.0, .41); box(g, .03, 1.5, .02, M.seam, -4.82, 2.0, -.41); box(g, .04, .05, .2, M.chrome, -4.84, 1.9, .28); [.75, -.75].forEach(z => box(g, .04, .5, .45, M.pane, -4.82, 2.55, z));
    const fl = [[2.98, 3.02, .88], [2.98, 3.02, -.88], [-4.8, 3.02, .88], [-4.8, 3.02, -.88]].map(p => box(g, .1, .2, .28, M.red, p[0], p[1], p[2]));
    // the stop arm (driver's side) and the crossing gate (front bumper) swing out together
    const arm = new THREE.Group(); arm.position.set(1.5, 2.0, -1.26); g.add(arm); box(arm, .1, .16, .06, M.black, 0, 0, -.02); const sg = new THREE.CylinderGeometry(.4, .4, .04, 8); sg.rotateY(Math.PI / 8); sg.rotateX(Math.PI / 2); arm.add(mesh(sg, M.white, -.46, 0, -.04)); const sg2 = new THREE.CylinderGeometry(.35, .35, .05, 8); sg2.rotateY(Math.PI / 8); sg2.rotateX(Math.PI / 2); arm.add(mesh(sg2, M.red2, -.46, 0, -.045));
    box(arm, .46, .1, .012, M.white, -.46, 0, -.075); box(arm, .46, .1, .012, M.white, -.46, 0, -.012); const al = [.24, -.24].map(y => box(arm, .1, .1, .07, M.red, -.46, y, -.05));
    const gate = new THREE.Group(); gate.position.set(4.66, .9, 1.2); g.add(gate); box(gate, .05, .08, 2.2, M.busY, 0, 0, -1.1); for (let i = 0; i < 4; i++) box(gate, .055, .085, .2, M.black, 0, 0, -.35 - i * .5);
    const door = new THREE.Group(); door.position.set(2.3, 1.75, 1.24); g.add(door); box(door, .9, 1.7, .04, M.pane, 0, 0, 0); box(door, .03, 1.7, .05, M.black, 0, 0, .005); box(door, .92, .04, .05, M.black, 0, .86, .005); box(door, .92, .04, .05, M.black, 0, -.86, .005); box(g, .9, .06, .3, M.steel, 2.3, .72, 1.18);
    let out = 0; const stopSet = k => { out = k; arm.rotation.y = -k * 1.57; gate.rotation.y = -k * 1.57; };
    g.userData.legs = stopSet; // the same signal that lowers a crane's legs: 1 when standing still, 0 when driving
    const P = [{ label: 'Door', v: 0, set(v) { door.position.x = 2.3 - v * .85; } }];
    return mk(g, P, t => { const u = Math.sin(t * .7) > 0 ? 1 : 0; stopSet(u); P[0].set(u); }, (t, on) => { const k = on && out > .5 && Math.sin(t * 9) > 0; fl.forEach((m, i) => m.material = on && out > .5 && Math.sin(t * 9 + (i % 2) * 3.14) > 0 ? M.redOn : M.red); al.forEach((m, i) => m.material = (i ? !k : k) && out > .5 ? M.redOn : M.red); });
  };
  BUILD.arff = function () { // airport crash tender: six big wheels, a glass-fronted cab ahead of the body, shutters, a turret on a boom over the roof and a small one on the bumper
    const g = new THREE.Group(), L = M.lime, D = M.limeD, K = M.black, AX = [3.0, -.95, -2.8];
    AX.forEach(x => { [1, -1].forEach(sd => wheel(g, .82, .62, x, sd * 1.22)); cyl(g, .13, 2.3, M.steel, x, .82, 0); box(g, .5, .4, .7, K, x, .95, 0); });
    box(g, 8.7, .42, 1.6, K, -.2, 1.15, 0); [1, -1].forEach(sd => { box(g, 1.3, .5, .34, K, 1.05, 1.1, sd * 1.25); cyl(g, .3, 1.1, M.steel, .95, 1.0, sd * 1.2, 'x'); });
    prof(g, [[-4.5, 1.38], [-4.5, 3.2], [-3.95, 3.78], [1.5, 3.78], [1.5, 1.38]], 2.86, L, 0, 0, 0, .08);                       // body, sloped at the back
    prof(g, [[1.5, 1.38], [1.5, 3.72], [3.15, 3.72], [4.5, 2.55], [4.78, 1.95], [4.7, 1.38]], 2.86, L, 0, 0, 0, .08);         // cab
    prof(g, [[1.92, 2.25], [1.92, 3.56], [3.1, 3.56], [4.32, 2.5], [4.32, 2.25]], 3.05, M.pane, 0, 0, 0, 0); shield(g, 3.15, 3.72, 4.5, 2.55, 2.62); box(g, .05, 1.35, .05, K, 3.86, 3.2, 0).rotation.z = Math.atan2(-1.17, 1.35) + Math.PI / 2;
    prof(g, [[4.42, 1.3], [4.42, 2.52], [4.86, 2.0], [4.94, 1.3]], 2.74, K, 0, 0, 0, .03); rbox(g, .38, .46, 3.02, K, 4.95, 1.14, 0, .08); for (let i = 0; i < 3; i++) box(g, .03, .07, 1.5, L, 4.97, 1.5 + i * .15, 0);
    cyl(g, .13, .22, K, 5.12, 1.48, 0, 'y'); const bt = cyl(g, .06, .55, M.chrome, 5.36, 1.62, 0, 'x'); bt.rotation.z += .12; box(g, .02, .14, .42, M.white, 5.15, 1.02, 0);
    rbox(g, 5.3, .1, 2.3, D, -1.35, 3.85, 0, .04); [-3.1, -1.7].forEach(x => { cyl(g, .36, .08, K, x, 3.94, 0, 'y'); cyl(g, .05, .1, M.chrome, x, 4.0, .2, 'y'); }); box(g, 2.3, .08, .06, M.red, 2.2, 3.76, 1.4); box(g, 2.3, .08, .06, M.red, 2.2, 3.76, -1.4);
    [1, -1].forEach(sd => { const zf = sd * 1.515;
      prof(g, [[2.0, 1.3], [2.2, 2.02], [3.8, 2.02], [4.0, 1.3], [3.82, 1.84], [2.18, 1.84]], .22, K, 0, 0, sd * 1.4, .01); prof(g, [[-3.82, 1.3], [-3.62, 2.02], [-.12, 2.02], [.08, 1.3], [-.1, 1.84], [-3.64, 1.84]], .22, K, 0, 0, sd * 1.4, .01);
      const shutter = (x, y, w, h) => { box(g, w, h, .03, D, x, y, zf); for (let i = 1; i < Math.floor(h / .13); i++) box(g, w - .06, .012, .035, M.seam, x, y - h / 2 + i * .13, zf + .003); box(g, w + .06, .06, .05, K, x, y + h / 2 + .03, zf); box(g, w * .5, .04, .05, M.chrome, x, y - h / 2 + .1, zf + .015); };
      shutter(.78, 2.55, 1.2, 2.1); shutter(-1.0, 2.95, 1.9, 1.3); shutter(-3.1, 2.95, 1.9, 1.3);
      box(g, 4.2, .14, .02, K, -2.3, 2.16, zf); const ch = box(g, .6, .14, .02, K, .05, 1.98, zf); ch.rotation.z = -.62; for (let i = 0; i < 4; i++) { const c = box(g, .4, .1, .02, K, -4.0 + i * .2, 2.6, zf); c.rotation.z = 1.0; }
      box(g, .09, .9, .03, M.blueOn, 1.72, 3.0, zf); box(g, .09, .7, .03, M.blueOn, -4.3, 2.8, zf); box(g, .02, 2.1, .012, M.seam, 2.05, 2.45, zf); box(g, .02, 1.0, .012, M.seam, 3.1, 1.9, zf); box(g, .05, .3, .03, K, 2.2, 2.2, zf + .01);
      box(g, .9, .06, .32, M.steel, 1.9, 1.0, sd * 1.55); box(g, .9, .06, .32, M.steel, 1.9, 1.38, sd * 1.5); rbox(g, .5, .42, .5, L, 4.86, 1.22, sd * 1.24, .08); const hl = box(g, .08, .12, .56, M.lamp, 4.93, 1.9, sd * 1.05); hl.rotation.y = -sd * .25; box(g, .06, .1, .14, M.amber, 4.9, 1.72, sd * 1.3);
      strut(g, [3.9, 3.6, sd * 1.3], [4.75, 3.35, sd * 1.82], .035, K); strut(g, [4.75, 3.35, sd * 1.82], [4.78, 2.75, sd * 1.82], .03, K); box(g, .08, .55, .26, K, 4.8, 2.95, sd * 1.82);
      box(g, .06, .3, .3, M.red, -4.56, 1.7, sd * 1.15); box(g, .06, .16, .3, M.amber, -4.56, 2.0, sd * 1.15); box(g, .06, .2, .34, M.red, -4.2, 3.55, sd * 1.2); });
    for (let i = -4; i <= 4; i++) { if (!i) continue; const c = box(g, .03, .8, .19, i % 2 ? M.red2 : L, -4.6, 1.95, i * .3); c.rotation.x = (i < 0 ? -1 : 1) * .62; } box(g, .04, 1.0, 1.4, D, -4.57, 2.95, 0); [.4, -.4].forEach(z => strut(g, [-4.62, 1.5, z - .9], [-4.3, 3.7, z - .9], .025, M.steel)); for (let i = 0; i < 6; i++) strut(g, [-4.6 + i * .05, 1.7 + i * .36, -1.3], [-4.6 + i * .05, 1.7 + i * .36, -.5], .02, M.steel);
    rbox(g, .34, .34, 2.9, K, -4.68, 1.2, 0, .06);
    const tr = new THREE.Group(); tr.position.set(.5, 3.9, 0); g.add(tr); cyl(tr, .36, .3, K, 0, .12, 0, 'y'); cyl(tr, .22, .2, M.steel, 0, .34, 0, 'y'); const nz = new THREE.Group(); nz.position.y = .42; nz.rotation.z = .1; tr.add(nz);
    rbox(nz, 2.5, .3, .34, L, 1.25, 0, 0, .05); rbox(nz, 1.4, .2, .24, K, 2.2, -.02, 0, .04); box(nz, .46, .4, .44, K, 3.0, 0, 0); cyl(nz, .09, .7, M.chrome, 3.5, .02, 0, 'x'); cyl(nz, .13, .1, K, 3.85, .02, 0, 'x'); ram(nz, [.3, -.1, 0], [1.4, -.12, 0], .06);
    const lb = lightbar(g, 2.75, 3.8, 0, 2.2), ps = drops(g, 28, M.foam, .13); beacon(g, 1.9, 3.74, -.9);
    const P = [{ label: 'Turret', v: .5, set(v) { tr.rotation.y = (v - .5) * 2.4; } }, { label: 'Foam', v: 1, set() {} }];
    return mk(g, P, t => P[0].set(.5 + Math.sin(t * .6) * .25), (t, on) => { if (on) lb(t); const a = tr.rotation.y; arc(ps, t, on && P[1].v > .3, [.5 + Math.cos(a) * 3.9, 4.75, -Math.sin(a) * 3.9], Math.cos(a) * 9, 4.2, -Math.sin(a) * 9, 1.6); });
  };
  BUILD.deicer = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.2], len: 6.6 }); rbox(g, 4.3, 1.5, 2.3, M.white, -1.3, 1.95, 0, .1); box(g, 4.32, .25, 2.32, M.orange, -1.3, 1.5, 0);
    cyl(g, .42, .9, M.white, -2.4, 3.0, 0, 'y'); const b1 = new THREE.Group(); b1.position.set(-2.4, 3.4, 0); g.add(b1); rbox(b1, 4.4, .34, .34, M.white, 2.2, 0, 0, .05);
    const b2 = new THREE.Group(); b2.position.set(4.4, 0, 0); b1.add(b2); rbox(b2, 3.2, .26, .26, M.white, 1.6, 0, 0, .04); const bk = new THREE.Group(); bk.position.set(3.2, 0, 0); b2.add(bk);
    rbox(bk, 1.2, 1.5, 1.1, M.white, .5, -.5, 0, .1); box(bk, 1.0, .8, 1.14, M.glass, .55, -.2, 0); cyl(bk, .06, .9, M.chrome, 1.4, -1.0, 0, 'x'); const ps = drops(g, 24, M.glycol, .1);
    const lv = () => { bk.rotation.z = -(b1.rotation.z + b2.rotation.z); };
    const P = [{ label: 'Arm 1', v: .5, set(v) { b1.rotation.z = .08 + v * .9; lv(); } }, { label: 'Arm 2', v: .4, set(v) { b2.rotation.z = -.1 + v * .7; lv(); } }, { label: 'Spray', v: 1, set() {} }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .5) * .1); P[1].set(.3 + Math.sin(t * .5 + 1) * .15); }, (t, on) => { g.updateMatrixWorld(true); bk.getWorldPosition(_a); g.worldToLocal(_a); arc(ps, t, on && P[2].v > .3, [_a.x + 1.9, _a.y - 1.0, _a.z], 4, -1, 0, 1.0); });
  };
  BUILD.rolloff = function () {
    const g = new THREE.Group(); roadBase(g, {}); const fr = new THREE.Group(); fr.position.set(-3.4, 1.14, 0); g.add(fr); [1, -1].forEach(s => box(fr, 4.8, .16, .16, M.black, 2.4, .08, s * .6)); box(fr, .2, 1.4, .3, M.black, 4.6, .8, 0);
    const bin = new THREE.Group(); fr.add(bin); box(bin, 4.4, .1, 2.2, M.greenD, 2.3, .22, 0); [1, -1].forEach(s => { box(bin, 4.4, 1.4, .08, M.green, 2.3, .95, s * 1.1); for (let i = 0; i < 6; i++) box(bin, .08, 1.4, .05, M.greenD, .3 + i * .8, .95, s * 1.15); });
    box(bin, .08, 1.4, 2.2, M.green, 4.5, .95, 0); box(bin, .08, 1.4, 2.2, M.green, .1, .95, 0); [[1, .6, M.wood], [2.2, .8, M.brick], [3.3, .5, M.seam], [2.8, 1.2, M.wood]].forEach((q, i) => { const b = box(bin, .9, .7, 1.2, q[2], q[0], q[1] + .5, (i % 2 - .5) * .7); b.rotation.set(i * .4, i, i * .3); });
    const P = [{ label: 'Tilt', v: 0, set(v) { fr.rotation.z = v * .7; bin.position.x = -Math.max(0, v - .5) * 4.2; } }];
    return mk(g, P, t => P[0].set(Math.pow(Math.max(0, Math.sin(t * .5)), 1.5)));
  };
  BUILD.grapple = function () {
    const g = new THREE.Group(); roadBase(g, { len: 7.4, axles: [2.35, -1.8, -3.0] });
    box(g, 3.9, .14, 2.3, M.yellow, -1.9, 1.2, 0); [1, -1].forEach(s => box(g, 3.9, 1.6, .1, M.yellow, -1.9, 2.0, s * 1.15)); box(g, .1, 1.6, 2.3, M.yellow, -3.85, 2.0, 0); box(g, .1, 1.6, 2.3, M.yellow, .05, 2.0, 0);
    const br = mesh(new THREE.SphereGeometry(1, 14, 10), M.leafG, -1.9, 2.5, 0); br.scale.set(1.7, .7, .95); g.add(br);
    const tt = new THREE.Group(); tt.position.set(.75, 1.3, 0); g.add(tt); cyl(tt, .35, 1.6, M.black, 0, .8, 0, 'y'); const b1 = new THREE.Group(); b1.position.y = 1.7; tt.add(b1); rbox(b1, 3.4, .3, .3, M.black, 1.7, 0, 0, .05);
    const b2 = new THREE.Group(); b2.position.set(3.4, 0, 0); b1.add(b2); rbox(b2, 2.8, .24, .24, M.black, 1.4, 0, 0, .04); const gr = new THREE.Group(); gr.position.set(2.8, 0, 0); b2.add(gr); strut(gr, [0, 0, 0], [0, -.6, 0], .05, M.steel);
    const jaws = [1, -1].map(s => { const j = new THREE.Group(); j.position.y = -.6; gr.add(j); prof(j, [[0, 0], [s * .7, -.3], [s * .75, -.9], [s * .3, -1.2], [s * .5, -.85], [s * .45, -.4]], .7, M.steel, 0, 0, 0, .02); return j; });
    const P = [{ label: 'Spin', v: .25, wrap: true, set(v) { tt.rotation.y = (v - .5) * 6.283; } }, { label: 'Boom', v: .5, set(v) { b1.rotation.z = -.2 + v * 1.2; b2.rotation.z = -1.9 + v * .9; gr.rotation.z = -(b1.rotation.z + b2.rotation.z); } }, { label: 'Claw', v: .5, set(v) { jaws[0].rotation.z = v * .7; jaws[1].rotation.z = -v * .7; } }];
    return mk(g, P, t => { P[0].set(.25 + (Math.sin(t * .4) * .5 + .5) * .25); P[1].set(.5 + Math.sin(t * .8) * .25); P[2].set(Math.sin(t * .8 + 1) * .5 + .5); });
  };
  BUILD.hauler = function () {
    const g = new THREE.Group(), R = 1.55; [1, -1].forEach(s => { wheel(g, R, 1.0, 2.6, s * 2.3, M.rimY); wheel(g, R, .9, -2.4, s * 1.75, M.rimY); wheel(g, R, .9, -2.4, s * 2.75, M.rimY); });
    box(g, 8.2, .8, 2.2, M.black, .1, 2.2, 0); rbox(g, 2.6, 1.9, 4.2, M.yellow, 3.6, 2.9, 0, .2); box(g, .08, 1.5, 3.2, M.black, 4.92, 2.9, 0); box(g, 3.0, .12, 6.0, M.yellow, 3.4, 3.9, 0);
    opCab(g, 1.5, 1.6, 1.6, 3.2, 3.95, -1.9, M.yellow); [1, -1].forEach(s => strut(g, [5.0, .9, 1.4 + s * .3], [4.9, 3.9, 2.6 + s * .3], .04, M.steel)); for (let i = 0; i < 7; i++) strut(g, [4.99 - i * .014, 1.2 + i * .42, 1.3 + i * .17], [4.99 - i * .014, 1.2 + i * .42, 1.9 + i * .17], .03, M.steel);
    [[4.85, 2.9], [4.85, .4], [2.0, 2.9]].forEach(q => strut(g, [q[0], 3.95, q[1]], [q[0], 4.8, q[1]], .03, M.steel)); strut(g, [4.85, 4.8, .4], [4.85, 4.8, 2.9], .03, M.steel); strut(g, [4.85, 4.8, 2.9], [2.0, 4.8, 2.9], .03, M.steel);
    [1, -1].forEach(s => { for (let i = 0; i < 6; i++) box(g, .05, .1, 3.0, M.black, 4.95, 2.2 + i * .26, 0); box(g, .1, .34, .7, M.lamp, 4.95, 2.1, s * 1.75); rbox(g, .5, .7, 1.2, M.yellowD, 4.9, 1.5, s * 1.5, .08); cyl(g, .6, 1.5, M.yellowD, .1, 1.9, s * 1.5, 'x'); box(g, .08, 1.5, 1.9, M.black, -4.15, 1.6, s * 2.25); box(g, .2, .2, 1.0, M.steel, -4.0, 2.1, s * 2.25); box(g, .1, .3, .5, M.red, -4.2, 2.5, s * 1.3); cyl(g, .5, .5, M.steel, -2.4, 1.55, s * 1.0); strut(g, [4.9, 3.95, s * 2.9], [5.3, 5.0, s * 3.2], .04, M.black); box(g, .08, .6, .4, M.black, 5.32, 5.2, s * 3.25); });
    rbox(g, .5, .5, 4.6, M.black, 5.05, 1.05, 0, .1); box(g, 1.2, 1.1, 1.6, M.black, -2.4, 1.6, 0); cyl(g, .12, 1.4, M.chrome, 2.3, 4.6, 1.6, 'y'); [.9, 1.7, 2.5].forEach(z => box(g, .2, .16, .3, M.lamp, 4.9, 4.08, z)); beacon(g, 3.2, 5.6, -1.9);
    const bed = new THREE.Group(); bed.position.set(-3.6, 3.0, 0); g.add(bed); box(bed, 2.2, .2, 5.6, M.yellow, 3.5, .1, 0); const tail = box(bed, 2.48, .2, 5.6, M.yellow, 1.2, .35, 0); tail.rotation.z = -.205; const fr = box(bed, 2.72, .2, 5.6, M.yellow, 5.1, 1.32, 0); fr.rotation.z = 1.19; const can = box(bed, 3.35, .18, 5.6, M.yellow, 7.25, 2.76, 0); can.rotation.z = .12; box(bed, .14, .3, 5.6, M.yellowD, 8.9, 2.86, 0);
    [1, -1].forEach(s => { prof(bed, [[0, .5], [2.4, 0], [4.6, 0], [5.62, 2.5], [5.8, 2.72], [0, 1.75]], .16, M.yellow, 0, 0, s * 2.8, .02); const rail = box(bed, 5.9, .18, .26, M.yellowD, 2.9, 2.28, s * 2.84); rail.rotation.z = .167; for (let i = 0; i < 5; i++) box(bed, .16, 1.2 + i * .22, .1, M.yellowD, .6 + i * 1.05, .95 + i * .13, s * 2.92); [0, 1, 2].forEach(i => box(bed, .14, .5, 5.5, M.yellowD, 6.2 + i * 1.0, 2.5 + i * .12, 0).scale.set(1, .4, 1)); });
    [1.2, 3.2].forEach(x => box(bed, .2, .3, 5.4, M.yellowD, x, x < 2 ? .16 : -.12, 0));
    const load = mesh(new THREE.SphereGeometry(1, 20, 12), M.dirt, 2.9, 1.3, 0); load.scale.set(2.5, 1.1, 2.5); bed.add(load); let noLoad = false;
    const P = [{ label: 'Bed', v: 0, set(v) { const a = v * .8; bed.rotation.z = a; load.visible = !noLoad; load.scale.y = 1.1 * Math.max(.05, 1 - a / .6); load.position.x = 2.9 - a * 3; } }];
    return mk(g, P, t => P[0].set(Math.pow(Math.max(0, Math.sin(t * .6)), 2)), null, { phys: { body: [-4, 5, 3], cont: [{ obj: bed, min: [.1, .3, -2.7], max: [5.0, 2.2, 2.7], open: () => bed.rotation.z > .1 ? 'x-' : '' }] }, physLoad(b) { noLoad = b; load.visible = !b; } });
  };
  BUILD.artic = function () {
    const g = new THREE.Group(), R = .8; [1, -1].forEach(s => { wheel(g, R, .6, 2.6, s * 1.25, M.rimY); wheel(g, R, .6, -.9, s * 1.25, M.rimY); wheel(g, R, .6, -2.7, s * 1.25, M.rimY); });
    rbox(g, 2.4, 1.2, 2.0, M.yellow, 2.9, 1.7, 0, .15); box(g, .06, .9, 1.5, M.black, 4.12, 1.7, 0); opCab(g, 1.4, 1.5, 1.7, 2.0, 2.3, 0, M.yellow); cyl(g, .2, .9, M.steel, 1.0, 1.2, 0, 'y'); box(g, 4.4, .4, 1.4, M.black, -1.6, 1.25, 0);
    const bed = new THREE.Group(); bed.position.set(-3.7, 1.5, 0); g.add(bed); box(bed, 4.3, .16, 2.4, M.yellow, 2.15, .08, 0); [1, -1].forEach(s => box(bed, 4.3, 1.3, .12, M.yellow, 2.15, .75, s * 1.2)); box(bed, .12, 1.7, 2.4, M.yellow, 4.3, .95, 0);
    const ch = box(bed, 1.0, .14, 2.4, M.yellow, -.4, .25, 0); ch.rotation.z = -.4; const load = mesh(new THREE.SphereGeometry(1, 18, 12), M.dirt, 2.15, .8, 0); load.scale.set(2.0, .75, 1.05); bed.add(load); let noLoad = false;
    for (let i = 0; i < 5; i++) box(g, .02, .06, 1.4, M.yellowD, 4.16, 1.4 + i * .15, 0); rbox(g, .3, .4, 2.1, M.black, 4.2, 1.0, 0, .06); cyl(g, .08, 1.0, M.chrome, 3.4, 2.8, -.8, 'y'); cyl(g, .14, .4, M.black, 3.6, 2.5, .75, 'y'); box(g, .9, .1, 2.4, M.yellow, .65, 3.42, 0).rotation.z = .0;
    [1, -1].forEach(s => { box(g, .08, .2, .3, M.lamp, 4.13, 2.15, s * .75); box(g, 2.0, .08, .66, M.yellow, 2.6, 1.72, s * 1.25); for (let i = 0; i < 5; i++) box(g, .05, .7, .02, M.black, 3.0 + i * .17, 1.8, s * 1.01); box(g, .02, 1.0, .02, M.seam, 3.9, 1.7, s * 1.006); for (let i = 0; i < 3; i++) box(g, .4, .05, .25, M.steel, 1.45, 1.0 + i * .36, s * 1.0); strut(g, [1.25, 1.1, s * 1.1], [1.3, 2.4, s * .9], .025, M.black);
      for (let i = 0; i < 5; i++) box(bed, .12, 1.2, .08, M.yellowD, .5 + i * .85, .75, s * 1.28); box(bed, 4.3, .12, .2, M.yellowD, 2.15, 1.42, s * 1.2); box(g, .05, .7, .6, M.black, -3.65, 1.0, s * 1.25); box(g, .06, .2, .3, M.red, -3.82, 1.3, s * .45); box(g, 2.6, .3, .16, M.yellowD, -1.8, .8, s * .86); });
    box(bed, .16, .2, 2.5, M.yellowD, 4.3, 1.82, 0); [-.8, 0, .8].forEach(z => box(bed, .08, 1.5, .1, M.yellowD, 4.38, .95, z)); box(bed, 4.0, .1, .14, M.yellowD, 2.15, -.02, 0);
    const P = [{ label: 'Bed', v: 0, set(v) { const a = v * .85; bed.rotation.z = a; load.visible = !noLoad; load.scale.y = .75 * Math.max(.05, 1 - a / .6); load.position.x = 2.15 - a * 2.2; } }];
    return mk(g, P, t => P[0].set(Math.pow(Math.max(0, Math.sin(t * .6)), 2)), null, { phys: { body: [-3.6, 4.1, 1.3], cont: [{ obj: bed, min: [.1, .16, -1.12], max: [4.22, 1.7, 1.12], open: () => bed.rotation.z > .1 ? 'x-' : '' }] }, physLoad(b) { noLoad = b; load.visible = !b; } });
  };
  BUILD.backhoe = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, .48, .34, 1.7, s * .95, M.rimY); wheel(g, .82, .55, -1.0, s * 1.05, M.rimY); });
    rbox(g, 1.9, .8, 1.2, M.yellow, 1.3, 1.35, 0, .12); box(g, .06, .6, .9, M.black, 2.27, 1.35, 0); box(g, 3.2, .4, 1.1, M.black, .3, .95, 0); opCab(g, 1.5, 1.6, 1.5, -.5, 1.4, 0, M.yellow);
    const la = new THREE.Group(); la.position.set(.5, 1.75, 0); g.add(la); [1, -1].forEach(s => prof(la, [[0, -.1], [0, .1], [1.5, .15], [2.7, -.75], [2.58, -.92], [1.5, -.1]], .12, M.yellow, 0, 0, s * .8, .02)); const lb = new THREE.Group(); lb.position.set(2.65, -.82, 0); la.add(lb); bucket(lb, 2.1, .8, M.black);
    const rear = new THREE.Group(); rear.position.set(-1.9, 1.1, 0); rear.rotation.y = Math.PI; g.add(rear); const sw = new THREE.Group(); rear.add(sw); const bm = new THREE.Group(); sw.add(bm);
    prof(bm, [[0, -.15], [0, .2], [1.4, 1.75], [2.7, 1.6], [2.72, 1.35], [1.45, 1.4], [.25, -.18]], .3, M.yellow, 0, 0, 0, .02); const st = new THREE.Group(); st.position.set(2.7, 1.47, 0); bm.add(st); prof(st, [[-.15, .15], [.15, .2], [.13, -1.7], [-.08, -1.72], [-.22, -.2]], .24, M.yellow, 0, 0, 0, .02);
    const bk = new THREE.Group(); bk.position.set(.02, -1.7, 0); st.add(bk); const s2 = new THREE.Group(); s2.rotation.y = Math.PI; s2.rotation.z = -.5; bk.add(s2); bucket(s2, .7, .6, M.black);
    const stab = [1, -1].map(s => { const q = new THREE.Group(); q.position.set(-1.8, 1.0, s * .7); g.add(q); strut(q, [0, 0, 0], [-.3, -.9, s * .8], .07, M.black); ram(q, [0, .1, -s * .25], [-.2, -.55, s * .5], .05); box(q, .4, .06, .4, M.steel, -.3, -.96, s * .8); q.userData.s = s; return q; }); g.userData.legs = k => stab.forEach(q => { q.rotation.x = -q.userData.s * 2.0 * (1 - k); });
    const P = [{ label: 'Loader', v: .15, set(v) { la.rotation.z = v * .7; lb.rotation.z = -v * .2; } }, { label: 'Boom', v: .5, set(v) { bm.rotation.z = -.35 + v * .8; } }, { label: 'Stick', v: .4, set(v) { st.rotation.z = -.2 + v; bk.rotation.z = -.4 + v * 1.2; } }, { label: 'Swing', v: .5, set(v) { sw.rotation.y = (v - .5) * 2.4; } }];
    return mk(g, P, t => { P[0].set(.15 + Math.max(0, Math.sin(t * .5)) * .5); P[1].set(.5 + Math.sin(t * .9) * .2); P[2].set(.4 + Math.sin(t * .9 + 1.2) * .35); P[3].set(.5); }, null, { phys: { body: [-1.9, 2.3, 1.2], cont: [{ obj: lb, min: [-.3, -.26, -1.05], max: [.8, .6, 1.05], open: () => 'x+' }] } });
  };
  BUILD.skid = function () {
    const g = new THREE.Group(); [[.6, .75], [.6, -.75], [-.6, .75], [-.6, -.75]].forEach(p => wheel(g, .4, .32, p[0], p[1]));
    rbox(g, 1.9, .9, 1.15, M.yellow, -.05, 1.0, 0, .12); [[.5, .5], [.5, -.5], [-.7, .5], [-.7, -.5]].forEach(p => box(g, .07, 1.0, .07, M.black, p[0], 1.9, p[1])); rbox(g, 1.4, .08, 1.15, M.yellow, -.1, 2.42, 0, .04); box(g, .4, .5, .5, M.black, -.3, 1.6, 0);
    const arm = new THREE.Group(); arm.position.set(-.85, 1.95, 0); g.add(arm); [1, -1].forEach(s => prof(arm, [[0, -.08], [0, .08], [1.6, .05], [2.25, -1.25], [2.1, -1.35], [1.5, -.12]], .12, M.yellow, 0, 0, s * .72, .02));
    const bk = new THREE.Group(); bk.position.set(2.2, -1.3, 0); arm.add(bk); bucket(bk, 1.6, .62, M.black);
    const P = [{ label: 'Arm', v: .1, set(v) { arm.rotation.z = v * .95; } }, { label: 'Bucket', v: .5, set(v) { bk.rotation.z = -.6 + v * 1.2 - arm.rotation.z * .6; } }];
    return mk(g, P, t => { const u = Math.sin(t * .9) * .5 + .5; P[0].set(u * .8); P[1].set(.5 + Math.sin(t * .9 + 1) * .2); }, null, { tracked: true, bkG: bk, phys: { body: [-1, 1, .95], cont: [{ obj: bk, min: [-.22, -.2, -.8], max: [.6, .47, .8], open: () => 'x+' }] } });
  };
  BUILD.telehandler = function () { // telehandler: a thick boom hinged at the back that slides out in three pieces, an open cab beside it, a fork carriage, and two legs that swing down at the front
    const g = new THREE.Group(), Y = M.yellow, K = M.black, S = M.steel, BZ = -.18; [[1.6, 1.08], [1.6, -1.08], [-1.6, 1.08], [-1.6, -1.08]].forEach(p => wheel(g, .76, .52, p[0], p[1], M.rimY)); [1.6, -1.6].forEach(x => { cyl(g, .14, 1.8, K, x, .76, 0); rbox(g, .5, .5, .5, K, x, .8, 0, .08); });
    prof(g, [[-2.75, .75], [-2.75, 1.35], [-1.2, 1.2], [2.3, 1.2], [2.55, .95], [2.5, .6], [-2.3, .6]], .95, Y, 0, 0, 0, .03); box(g, 1.5, .42, 2.1, K, 0, .85, 0); /* frame and belly */
    /* the engine sits on the far side of the boom, under a low hood */
    prof(g, [[-.78, .8], [-.78, 1.62], [.45, 1.62], [.82, 1.42], [.82, .8]], .62, Y, 0, 0, -.93, .04); for (let i = 0; i < 6; i++) box(g, .05, .42, .02, K, -.55 + i * .16, 1.3, -1.26); cyl(g, .05, .7, M.chrome, -.62, 1.95, -1.0, 'y'); cyl(g, .06, .05, K, -.62, 2.3, -1.0, 'y'); box(g, .3, .05, .03, M.chrome, .5, 1.25, -1.265);
    /* cab: a black frame with big windows, a seat and a wheel */
    const cz = .82, w = .84; rbox(g, 1.56, .34, w, K, .0, 1.02, cz, .05); [[-.76, -.62], [.74, .52]].forEach(q => [1, -1].forEach(d => strut(g, [q[0], 1.1, cz + d * (w / 2 - .04)], [q[1], 2.78, cz + d * (w / 2 - .04)], .045, K))); rbox(g, 1.36, .12, w + .1, K, -.05, 2.82, cz, .04); rbox(g, 1.0, .05, w - .1, Y, -.05, 2.9, cz, .02);
    prof(g, [[-.7, 1.2], [-.6, 2.74], [.5, 2.74], [.7, 1.2]], .02, M.tintF || M.glass, 0, 0, cz - w / 2 + .02, 0); prof(g, [[.0, 1.75], [.0, 2.7], [.5, 2.7], [.62, 1.75]], .02, M.tintF || M.glass, 0, 0, cz + w / 2 - .03, 0); box(g, .04, 1.62, .04, K, .0, 1.95, cz + w / 2 - .03); box(g, .72, .04, .04, K, .35, 1.75, cz + w / 2 - .03);
    const ws = box(g, .02, 1.6, w - .1, M.tintF || M.glass, .64, 1.96, cz); ws.rotation.z = .13; rbox(g, .46, .12, .46, M.seam, -.28, 1.42, cz, .04); const sb = rbox(g, .12, .6, .44, M.seam, -.5, 1.75, cz, .04); sb.rotation.z = .12; strut(g, [.55, 1.2, cz], [.36, 1.72, cz], .03, K); const sw = mesh(new THREE.TorusGeometry(.15, .022, 8, 18), K, .34, 1.75, cz); sw.rotation.y = Math.PI / 2; sw.rotation.x = -.5; g.add(sw); [0, 1].forEach(i => box(g, .42, .05, .22, S, .1, .48 + i * .3, cz + w / 2 + .06));
    beacon(g, -.45, 2.93, cz); [1, -1].forEach(d => { box(g, .1, .13, .16, M.lamp, .66, 2.78, cz + d * .28); box(g, .06, .15, .2, M.red, -2.8, 1.2, d * .36); }); strut(g, [.6, 2.5, cz + .42], [.8, 2.4, cz + .62], .02, K); box(g, .05, .34, .2, K, .82, 2.3, cz + .64); if (ANC) ANC.cab = { p: g, x: -.05, y: 2.93, z: cz, w: 1.2, d: .8 };
    /* mudguards and the tower that holds the boom */
    [1, -1].forEach(d => { prof(g, [[-2.42, 1.35], [-2.2, 1.68], [-1.1, 1.68], [-.86, 1.35], [-1.12, 1.6], [-2.18, 1.6]], .46, K, 0, 0, d * 1.08, .01); prof(g, [[-2.95, 1.0], [-1.5, 1.0], [-2.0, 2.72], [-2.62, 2.72]], .1, Y, 0, 0, BZ + d * .4, .02); }); cyl(g, .13, 1.0, S, -2.3, 2.5, BZ); cyl(g, .16, .06, K, -2.3, 2.5, BZ + .5); cyl(g, .16, .06, K, -2.3, 2.5, BZ - .5); rbox(g, .4, .8, 1.5, Y, -2.75, 1.05, 0, .08);
    /* boom: three box beams, one inside the next */
    const bm = new THREE.Group(); bm.position.set(-2.3, 2.5, BZ); g.add(bm); rbox(bm, 4.6, .62, .5, Y, 1.95, 0, 0, .05); box(bm, .3, .7, .58, Y, 4.1, 0, 0); box(bm, .06, .72, .6, K, 3.92, 0, 0); box(bm, 2.4, .06, .52, K, 1.9, -.2, 0); cyl(bm, .035, 3.4, K, 2.0, .36, .12, 'x'); cyl(bm, .035, 3.4, K, 2.0, .36, -.12, 'x'); [.6, 1.7, 2.8].forEach(x => box(bm, .08, .1, .36, K, x, .34, 0));
    const e1 = new THREE.Group(); bm.add(e1); rbox(e1, 4.0, .48, .38, Y, 2.35, 0, 0, .04); box(e1, .2, .56, .46, Y, 4.42, 0, 0); box(e1, .05, .58, .48, K, 4.31, 0, 0); const ex = new THREE.Group(); e1.add(ex); rbox(ex, 3.9, .36, .28, Y, 2.6, 0, 0, .03); prof(ex, [[4.3, .24], [4.75, .2], [5.1, -.75], [5.05, -1.12], [4.8, -1.12], [4.72, -.7], [4.3, -.26]], .34, Y, 0, 0, 0, .03); cyl(ex, .09, .46, K, 4.93, -.98, 0);
    /* carriage and forks: always level */
    const hd = new THREE.Group(); hd.position.set(4.93, -.98, 0); ex.add(hd); [.5, -.5].forEach(z => box(hd, .1, .86, .1, K, .2, .02, z)); [.36, -.02, -.36].forEach(y => box(hd, .12, .12, 1.5, K, .24, y, 0)); [.24, -.24].forEach(z => prof(hd, [[-.12, -.16], [-.12, .2], [.2, .42], [.2, -.4]], .07, K, 0, 0, z, .01)); box(hd, .07, .07, 1.5, K, .24, .98, 0); for (let i = 0; i < 9; i++) box(hd, .05, .62, .05, K, .24, .68, -.72 + i * .18); ram(hd, [-.1, .1, 0], [.2, -.3, 0], .05);
    const fk = new THREE.Group(); hd.add(fk); [.36, -.36].forEach(z => { box(fk, .07, .8, .14, K, .34, -.06, z); prof(fk, [[.3, -.48], [.3, -.4], [1.2, -.42], [1.72, -.47]], .14, K, 0, 0, z, .005); }); g.userData.tool = fk;
    const dm = new THREE.Group(); hd.add(dm); box(dm, 1.1, .1, 1.05, M.wood, .98, -.36, 0); for (let l = 0; l < 3; l++) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) rbox(dm, .33, .17, .48, M.brick, .64 + i * .34, -.21 + l * .18, -.25 + j * .5, .02); g.userData.demo = dm;
    const RG = new THREE.CylinderGeometry(1, 1, 1, 14); RG.translate(0, .5, 0); const rod = (par, rad, mat) => { const m = mesh(RG, mat); par.add(m); return { set(a, b, f) { const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(); m.position.set(a[0], a[1], a[2]); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); m.scale.set(rad, Math.max(.05, L * (f || 1)), rad); } }; }, L1 = rod(g, .11, K), L2 = rod(g, .06, M.chrome);
    /* front legs */
    rbox(g, .5, .85, 1.0, Y, 2.5, .98, 0, .06); box(g, .06, .3, .6, K, 2.77, 1.0, 0); [.32, -.32].forEach(z => box(g, .06, .16, .2, M.lamp, 2.78, 1.25, z)); const lg = [1, -1].map(d => { const q = new THREE.Group(); q.position.set(2.55, .85, d * .42); g.add(q); prof(q, [[0, -.17], [0, .17], [1.5, .1], [1.5, -.1]], .34, Y, 0, 0, 0, .02).rotation.y = -d * Math.PI / 2; cyl(q, .12, .42, S, 0, 0, 0, 'x'); const f = new THREE.Group(); f.position.set(0, 0, d * 1.5); q.add(f); box(f, .3, .2, .24, Y, 0, -.04, 0); prof(f, [[-.3, -.22], [-.3, -.17], [-.12, -.1], [.12, -.1], [.3, -.17], [.3, -.22]], .46, Y, 0, 0, 0, .01); cyl(f, .06, .4, S, 0, 0, 0, 'x'); return { d, q, f, a: rod(g, .085, K), b: rod(g, .05, M.chrome) }; });
    g.userData.legs = k => { k = k * k * (3 - 2 * k); lg.forEach(n => { const th = -1.15 + k * 1.51; n.q.rotation.x = n.d * th; n.f.rotation.x = -n.d * th; const A = [2.55, 1.32, n.d * .26], B = [2.55, .85 - Math.sin(th) * .95 + .12, n.d * (.42 + Math.cos(th) * .95)]; n.a.set(A, B, .6); n.b.set(A, B); }); }; g.userData.legs(0); g.userData.reach = 2.4;
    let rv = .2, xv = .1; const go = () => { const a = Math.max(-.2 + rv * 1.2, Math.asin(-.97 / (4.93 + xv * 4.9))); /* the forks never go under the ground */ e1.position.x = xv * 2.5; ex.position.x = xv * 2.4; bm.rotation.z = a; hd.rotation.z = -a; const A = [-1.0, 1.15, BZ], B = [-2.3 + Math.cos(a) * 2.0 + Math.sin(a) * .3, 2.5 + Math.sin(a) * 2.0 - Math.cos(a) * .3, BZ]; L1.set(A, B, .62); L2.set(A, B); }; const P = [{ label: 'Raise', v: .2, set(v) { rv = v; go(); } }, { label: 'Extend', v: .1, set(v) { xv = v; go(); } }];
    return mk(g, P, t => { const u = Math.sin(t * .6) * .5 + .5; P[0].set(.2 + u * .5); P[1].set(u * .8); });
  };
  BUILD.grader = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, .62, .4, 4.0, s * 1.1, M.rimY); wheel(g, .68, .5, -1.8, s * 1.15, M.rimY); wheel(g, .68, .5, -3.3, s * 1.15, M.rimY); });
    rbox(g, 3.0, 1.0, 1.5, M.yellow, -2.9, 1.6, 0, .14); box(g, .06, .7, 1.1, M.black, -4.42, 1.6, 0); opCab(g, 1.4, 1.6, 1.4, -.9, 1.5, 0, M.yellow); cyl(g, .07, .9, M.chrome, -2.2, 2.5, .5, 'y');
    prof(g, [[-.3, 1.5], [-.3, 1.9], [1.5, 2.2], [4.1, 1.35], [4.1, 1.05], [1.5, 1.85]], .4, M.yellow, 0, 0, 0, .03); box(g, .3, .5, 1.9, M.yellow, 4.0, .85, 0);
    const ci = new THREE.Group(); ci.position.set(1.6, 1.0, 0); g.add(ci); cyl(ci, .7, .12, M.black, 0, 0, 0, 'y'); const bl = new THREE.Group(); ci.add(bl); prof(bl, [[-.12, -.75], [.12, -.78], [.02, -.3], [.02, 0], [.14, .3], [0, .32], [-.1, 0], [-.1, -.3]], 3.8, M.yellow, 0, -.15, 0, .02); box(bl, .12, .08, 3.82, M.steel, 0, -.93, 0);
    [1, -1].forEach(s => ram(g, [1.5, 2.0, s * .5], [1.6, 1.1, s * .9], .06));
    for (let i = 0; i < 4; i++) box(g, .02, .06, .9, M.yellowD, -4.45, 1.35 + i * .15, 0); box(g, .3, .3, 1.6, M.yellowD, -4.6, .9, 0); [-.6, 0, .6].forEach(z => prof(g, [[-4.6, .8], [-4.9, .8], [-5.0, .3], [-4.8, .2], [-4.75, .6]], .1, M.steel, 0, 0, z, .01)); strut(g, [4.0, 1.15, 0], [1.9, 1.25, 0], .07, M.yellowD); cyl(g, .2, .5, M.steel, -.25, 1.3, 0, 'y'); cyl(g, .12, .4, M.black, -3.4, 2.3, -.45, 'y');
    const ring = mesh(new THREE.TorusGeometry(.7, .07, 6, 22), M.yellowD, 0, .06, 0); ring.rotation.x = Math.PI / 2; ci.add(ring); [1, -1].forEach(s => box(bl, .3, .5, .12, M.yellowD, .1, -.2, s * 1.2));
    [1, -1].forEach(s => { box(g, .06, .16, .22, M.red, -4.43, 2.0, s * .6); for (let i = 0; i < 5; i++) box(g, .05, .6, .02, M.black, -3.7 + i * .17, 1.7, s * .76); box(g, .02, .8, .02, M.seam, -2.6, 1.6, s * .756); box(g, 3.3, .07, .5, M.yellow, -2.55, 1.46, s * 1.15); box(g, 1.9, .4, .2, M.yellowD, -2.55, .7, s * .84); box(g, .12, .16, .22, M.lamp, 4.15, 1.5, s * .3); for (let i = 0; i < 2; i++) box(g, .5, .05, .25, M.steel, -.9, .85 + i * .33, s * .86); strut(g, [-.55, .9, s * .95], [-.4, 1.9, s * .75], .025, M.black); strut(g, [4.0, .85, s * .6], [3.5, 1.2, s * .2], .04, M.black); });
    const P = [{ label: 'Blade', v: 0, set(v) { ci.position.y = 1.0 + v * .45; } }, { label: 'Angle', v: .3, set(v) { ci.rotation.y = (v - .5) * 1.4; } }];
    return mk(g, P, t => { P[0].set(0); P[1].set(.3 + Math.sin(t * .4) * .1); }, null, { phys: { body: [-4.4, -.4, 1.2], push: [{ obj: bl, min: [-.15, -1.0, -1.9], max: [.2, .2, 1.9] }] } });
  };
  BUILD.scraper = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, 1.0, .75, 3.4, s * 1.35, M.rimY); wheel(g, 1.0, .75, -3.4, s * 1.35, M.rimY); });
    rbox(g, 2.6, 1.3, 2.0, M.yellow, 3.9, 1.9, 0, .15); box(g, .06, 1.0, 1.5, M.black, 5.22, 1.9, 0); opCab(g, 1.3, 1.5, 1.3, 3.0, 2.55, .2, M.yellow); prof(g, [[2.3, 2.4], [2.3, 2.9], [.6, 3.5], [-.4, 3.0], [-.4, 2.6], [.5, 3.05]], .5, M.yellow, 0, 0, 0, .03);
    const bw = new THREE.Group(); bw.position.set(-3.4, 1.0, 0); g.add(bw); box(bw, 4.6, .14, 2.9, M.yellow, 2.3, -.5, 0); [1, -1].forEach(s => { prof(bw, [[0, -.6], [0, 1.2], [3.2, 1.6], [4.9, .4], [4.6, -.6]], .14, M.yellow, 0, 0, s * 1.5, .02); box(bw, 3.6, .3, .2, M.yellow, 3.0, 1.5, s * 1.5); });
    box(bw, .14, 1.8, 2.9, M.yellow, 0, .3, 0); box(bw, .3, .08, 2.92, M.steel, 4.7, -.56, 0); const ap = box(bw, .12, 1.3, 2.8, M.yellowD, 4.3, .5, 0); const load = mesh(new THREE.SphereGeometry(1, 16, 10), M.dirt, 2.2, .2, 0); load.scale.set(1.9, .8, 1.3); bw.add(load);
    for (let i = 0; i < 6; i++) box(g, .02, .06, 1.4, M.yellowD, 5.26, 1.5 + i * .15, 0); rbox(g, .3, .4, 2.1, M.black, 5.3, 1.15, 0, .06); cyl(g, .09, 1.1, M.chrome, 4.6, 3.1, -.7, 'y'); cyl(g, .15, .4, M.black, 4.9, 2.75, .7, 'y'); for (let i = 0; i < 3; i++) box(g, .3, .05, .4, M.steel, 2.25, 1.3 + i * .42, -.75);
    [1, -1].forEach(s => { box(g, .08, .2, .3, M.lamp, 5.23, 2.4, s * .75); box(g, 2.2, .08, .8, M.yellow, 3.4, 2.1, s * 1.35); for (let i = 0; i < 5; i++) box(g, .05, .8, .02, M.black, 4.2 + i * .17, 1.95, s * 1.01); box(g, .02, 1.1, .02, M.seam, 3.95, 1.9, s * 1.006); for (let i = 0; i < 3; i++) box(bw, .12, 1.5, .08, M.yellowD, .8 + i * 1.0, .4, s * 1.59); box(bw, .06, .2, .3, M.red, -.08, 1.0, s * 1.1); box(bw, 1.7, .12, .1, M.yellowD, 3.7, 1.25, s * 1.4); cyl(bw, .16, .1, M.steel, 2.9, 1.3, s * 1.6); box(bw, 2.2, .08, .9, M.yellow, .2, .98, s * 1.4).position.y = .52; });
    rbox(bw, .5, .8, 1.6, M.yellowD, -.4, .1, 0, .06); box(bw, .1, .14, 2.9, M.yellowD, 0, 1.22, 0);
    const P = [{ label: 'Bowl', v: .5, set(v) { bw.rotation.z = -.12 + v * .2; } }, { label: 'Apron', v: .2, set(v) { ap.position.y = .5 + v * .9; } }];
    return mk(g, P, t => { P[0].set(.2 + Math.sin(t * .5) * .15); P[1].set(.5 + Math.sin(t * .5) * .3); });
  };
  BUILD.paver = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 3.0, .7, .45, -.2, s * 1.05)); rbox(g, 3.0, 1.0, 2.4, M.yellow, -.4, 1.2, 0, .1);
    box(g, 1.8, .1, 2.6, M.black, 2.0, .75, 0); const wings = [1, -1].map(s => { const w = new THREE.Group(); w.position.set(2.0, .8, s * 1.3); g.add(w); box(w, 1.8, .9, .08, M.yellow, 0, .45, 0); return w; }); box(g, .1, .9, 2.6, M.yellow, 1.12, 1.25, 0);
    const hot = mesh(new THREE.SphereGeometry(1, 14, 10), M.asphalt, 2.0, .95, 0); hot.scale.set(.85, .32, 1.2); g.add(hot);
    box(g, 1.6, .08, 2.4, M.black, -1.2, 1.75, 0); [[-.5, 1.1], [-.5, -1.1], [-1.9, 1.1], [-1.9, -1.1]].forEach(p => box(g, .07, 1.5, .07, M.black, p[0], 2.5, p[1])); rbox(g, 1.8, .08, 2.5, M.yellow, -1.2, 3.28, 0, .04); box(g, .4, .5, .4, M.black, -1.3, 2.05, .5);
    [1, -1].forEach(s => { box(g, .8, .3, 1.5, M.steel, -2.5, .22, s * .75); strut(g, [-.4, .8, s * 1.25], [-2.3, .4, s * 1.25], .06, M.black); }); const ext = [1, -1].map(s => box(g, .7, .28, 1.2, M.black, -2.55, .22, s * 2.0)); const mat = box(g, 5.0, .06, 3.0, M.asphalt, -5.4, .05, 0); mat.castShadow = false;
    const P = [{ label: 'Hopper', v: 0, set(v) { wings[0].rotation.x = -v * .9; wings[1].rotation.x = v * .9; } }, { label: 'Screed', v: .5, set(v) { ext.forEach((e, i) => e.position.z = (i ? -1 : 1) * (1.4 + v)); mat.scale.z = (3.0 + v * 2.0) / 3.0; } }];
    return mk(g, P, t => { P[0].set(Math.max(0, Math.sin(t * .4)) * .8); P[1].set(.6); }, null, { tracked: true });
  };
  BUILD.trencher = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 2.6, .7, .4, .2, s * .75)); rbox(g, 2.4, .9, 1.3, M.orange, .3, 1.2, 0, .1); box(g, .06, .6, .9, M.black, 1.52, 1.2, 0); box(g, .5, .5, .5, M.black, -.4, 1.9, 0);
    [[.1, .55], [.1, -.55], [-.9, .55], [-.9, -.55]].forEach(p => box(g, .06, 1.2, .06, M.black, p[0], 2.2, p[1])); rbox(g, 1.3, .07, 1.3, M.orange, -.4, 2.82, 0, .04); box(g, .3, .3, 1.6, M.steel, -.9, .6, 0);
    const bm = new THREE.Group(); bm.position.set(-1.0, 1.1, 0); g.add(bm); const pts = []; for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 + i * Math.PI / 8; pts.push([-3.0 + Math.cos(a) * .28, Math.sin(a) * .28]); } for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 8; pts.push([Math.cos(a) * .28, Math.sin(a) * .28]); }
    prof(bm, pts, .2, M.black, 0, 0, 0, .01); const teeth = []; for (let i = 0; i < 16; i++) teeth.push(box(bm, .1, .14, .26, M.steel, 0, 0, 0));
    for (let i = 0; i < 4; i++) box(g, .02, .05, .8, M.orange, 1.55, 1.0 + i * .13, 0); box(g, .1, .5, 1.7, M.orange, 2.0, .45, 0); box(g, .06, .06, 1.72, M.steel, 2.02, .18, 0); box(g, .1, .5, .5, M.black, -.68, 2.2, 0); rbox(g, .3, .4, .7, M.orange, .0, 1.95, 0, .04); cyl(g, .1, .05, M.black, .9, 1.68, -.35, 'y');
    const aug = cyl(g, .1, 2.0, M.steel, -1.15, .5, 0); for (let i = 0; i < 9; i++) { const f = box(g, .04, .56, .04, M.steel, -1.15, .5, -.9 + i * .225); f.rotation.z = i * .7; }
    [1, -1].forEach(s => { for (let i = 0; i < 5; i++) box(g, .04, .5, .02, M.black, .6 + i * .15, 1.25, s * .66); box(g, .5, .08, .08, M.black, 1.75, .5, s * .6); box(g, 2.3, .05, .2, M.orange, .2, .76, s * .62); box(g, .06, .12, .18, M.lamp, 1.53, 1.56, s * .4); strut(g, [-.1, 1.7, s * .3], [0, 2.3, s * .3], .02, M.black); strut(g, [-.6, 1.6, s * .3], [-1.2, 1.2, s * .2], .03, M.black); box(g, .02, .7, .02, M.seam, .9, 1.2, s * .656); [-.6, -1.6, -2.6].forEach(x => box(bm, .05, .3, .05, M.orange, x, .5, s * .12)); });
    box(bm, 2.4, .06, .3, M.orange, -1.6, .66, 0);
    const P = [{ label: 'Boom', v: .7, set(v) { bm.rotation.z = -.5 + v; } }];
    return mk(g, P, t => P[0].set(.75), (t, on) => teeth.forEach((m, i) => { const u = (i / 16 + (on ? t * .6 : 0)) % 1; if (u < .5) m.position.set(-3 * u * 2, .33, 0); else m.position.set(-3 * (1 - (u - .5) * 2), -.33, 0); }), { tracked: true });
  };
  BUILD.compactor = function () {
    const g = new THREE.Group(); const dw = [[1.6, 1.2], [1.6, -1.2], [-1.6, 1.2], [-1.6, -1.2]].map(p => { const d = new THREE.Group(); d.position.set(p[0], .85, p[1]); cyl(d, .8, .8, M.drum, 0, 0, 0); cyl(d, .35, .84, M.yellow, 0, 0, 0);
      for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; [-.2, .2].forEach(z => { const c = box(d, .16, .2, .14, M.steel, Math.cos(a + z) * .86, Math.sin(a + z) * .86, z); c.rotation.z = a + z; }); } g.add(d); return d; });
    g.userData.wheels = dw; box(g, 2.6, .5, 1.5, M.black, -1.4, 1.1, 0); rbox(g, 2.8, 1.2, 1.8, M.yellow, -1.6, 1.9, 0, .16); opCab(g, 1.35, 1.5, 1.5, -.2, 2.1, 0, M.yellow); rbox(g, 1.5, 1.0, 1.4, M.yellow, 1.2, 1.4, 0, .1); cyl(g, .18, 1.0, M.steel, .35, 1.3, 0, 'y');
    const bl = new THREE.Group(); bl.position.set(1.4, 1.0, 0); g.add(bl); [1, -1].forEach(s => box(bl, 1.6, .16, .14, M.yellowD, .8, 0, s * 1.5)); prof(bl, [[1.6, -.8], [1.85, -.82], [1.75, -.2], [1.75, .5], [1.6, .5]], 3.6, M.yellow, 0, 0, 0, .02);
    for (let i = 0; i < 8; i++) box(bl, .06, .9, .06, M.black, 1.68, .95, -1.6 + i * .46); box(bl, .06, .06, 3.5, M.black, 1.68, 1.4, 0);
    const P = [{ label: 'Blade', v: .2, set(v) { bl.rotation.z = -.05 + v * .35; } }];
    return mk(g, P, t => P[0].set(.2 + Math.sin(t) * .1), null, { phys: { body: [-3, 1.9, 1.5], push: [{ obj: bl, min: [1.55, -.85, -1.85], max: [1.9, .9, 1.85] }] } });
  };
  BUILD.feller = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 3.8, .9, .65, 0, s * 1.2)); box(g, 2.2, .4, 2.0, M.black, 0, .66, 0); cyl(g, .78, .3, M.steel, 0, 1.03, 0, 'y');
    const up = new THREE.Group(); up.position.y = 1.18; g.add(up); box(up, 3.2, .18, 2.4, M.black, -.5, .09, 0); rbox(up, 2.2, 1.3, 2.3, M.farmG, -1.0, .85, 0, .16); opCab(up, 1.4, 1.6, 1.0, .5, .18, .7, M.farmG); [.0, .45, .9].forEach(x => strut(up, [x, .5, 1.22], [x, 1.75, 1.22], .02, M.black));
    const bm = new THREE.Group(); bm.position.set(.8, .7, -.3); up.add(bm); prof(bm, [[0, -.2], [0, .25], [1.8, 2.1], [3.4, 1.9], [3.42, 1.6], [1.9, 1.65], [.3, -.22]], .4, M.farmG, 0, 0, 0, .03);
    const st = new THREE.Group(); st.position.set(3.4, 1.75, 0); bm.add(st); prof(st, [[-.2, .2], [.2, .25], [.17, -1.3], [-.1, -1.32], [-.28, -.2]], .32, M.farmG, 0, 0, 0, .03);
    const hd = new THREE.Group(); hd.position.set(.05, -1.3, 0); st.add(hd); box(hd, .3, 1.9, .9, M.black, .25, -.3, 0); rbox(hd, 1.5, .18, 1.6, M.black, .8, -1.12, 0, .05); const saw = cyl(hd, .7, .05, M.chrome, .8, -1.24, 0, 'y'); box(saw, .2, .06, .1, M.steel, .7, 0, 0);
    [.35, -.45].forEach(y => [1, -1].forEach(s => box(hd, .95, .12, .1, M.yellow, .8, y, s * .3)));
    const tree = new THREE.Group(); tree.position.set(.8, -1.2, 0); hd.add(tree); cyl(tree, .22, 6.5, M.bark, 0, 3.25, 0, 'y', .12); [[2.8, 1.5, 3.2], [4.4, 1.2, 2.8], [5.8, .85, 2.2]].forEach(p => tree.add(mesh(new THREE.ConeGeometry(p[1], p[2], 12), M.pine, 0, p[0], 0)));
    let tl = 0; const lv = () => { hd.rotation.z = -(bm.rotation.z + st.rotation.z) - tl * 1.35; };
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * 6.283; } }, { label: 'Boom', v: .5, set(v) { bm.rotation.z = -.3 + v * .6; lv(); } }, { label: 'Stick', v: .5, set(v) { st.rotation.z = -.2 + v * .9; lv(); } }, { label: 'Tilt', v: 0, set(v) { tl = v; lv(); } }];
    return mk(g, P, t => { const u = Math.pow(Math.max(0, Math.sin(t * .5)), 2); P[0].set(.5 + u * .12); P[1].set(.5); P[2].set(.45); P[3].set(u); }, (t, on) => { saw.rotation.y = on ? t * 20 : 0; }, { tracked: true });
  };
  BUILD.skidder = function () {
    const g = new THREE.Group(); [[1.6, 1.25], [1.6, -1.25], [-1.6, 1.25], [-1.6, -1.25]].forEach(p => wheel(g, .9, .75, p[0], p[1], M.rimY));
    rbox(g, 2.2, 1.1, 1.5, M.yellow, 1.6, 1.7, 0, .14); box(g, .06, .8, 1.1, M.black, 2.72, 1.7, 0); opCab(g, 1.4, 1.5, 1.5, .1, 2.1, 0, M.yellow); box(g, 2.6, .6, 1.3, M.black, -1.2, 1.3, 0); cyl(g, .18, 1.0, M.steel, .75, 1.3, 0, 'y'); box(g, .14, .8, 2.6, M.yellow, 3.0, .75, 0);
    const ar = new THREE.Group(); ar.position.set(-1.9, 2.0, 0); g.add(ar); [1, -1].forEach(s => prof(ar, [[0, -.5], [0, 0], [-1.4, .9], [-1.9, .6], [-1.4, .55]], .16, M.yellow, 0, 0, s * .7, .02)); box(ar, .2, .2, 1.4, M.yellow, -1.65, .7, 0);
    const gp = new THREE.Group(); gp.position.set(-1.7, .6, 0); ar.add(gp); strut(gp, [0, 0, 0], [0, -.7, 0], .05, M.steel); const jw = new THREE.Group(); jw.rotation.y = Math.PI / 2; gp.add(jw);
    [1, -1].forEach(s => prof(jw, [[0, -.7], [s * .8, -.9], [s * .9, -1.6], [s * .35, -1.9], [s * .6, -1.5], [s * .55, -1.0]], .5, M.steel, 0, 0, 0, .02));
    const tilt = new THREE.Group(); tilt.position.y = -1.35; tilt.rotation.z = .26; gp.add(tilt); logs(tilt, -2.7, -.45, 6.0, 6, .2);
    for (let i = 0; i < 5; i++) box(g, .02, .06, 1.0, M.yellowD, 2.75, 1.4 + i * .15, 0); cyl(g, .07, .9, M.chrome, 2.0, 2.7, .45, 'y'); cyl(g, .12, .35, M.black, 2.3, 2.42, -.45, 'y'); box(g, .16, .08, 2.62, M.steel, 3.02, .34, 0); [-.8, 0, .8].forEach(z => box(g, .1, .7, .1, M.yellowD, 2.9, .78, z));
    rbox(g, .9, .5, 1.36, M.yellowD, -1.0, 1.85, 0, .06); cyl(g, .1, .06, M.black, -1.0, 2.12, .4, 'y'); cyl(g, .3, .8, M.steel, -2.2, 1.75, 0); cyl(g, .36, .05, M.black, -2.2, 1.75, .42); cyl(g, .36, .05, M.black, -2.2, 1.75, -.42); cyl(ar, .07, 1.3, M.steel, -1.75, .9, 0);
    for (let i = 0; i < 4; i++) box(g, .03, 1.2, .03, M.black, -.63, 2.9, -.6 + i * .4); for (let j = 0; j < 3; j++) box(g, .03, .03, 1.3, M.black, -.63, 2.5 + j * .4, 0);
    [1, -1].forEach(s => { box(g, .08, .16, .24, M.lamp, 2.72, 2.12, s * .5); for (let i = 0; i < 5; i++) box(g, .05, .6, .02, M.black, 1.2 + i * .17, 1.8, s * .76); box(g, .02, .9, .02, M.seam, 2.2, 1.7, s * .756); strut(g, [2.6, 2.3, s * .7], [.85, 3.62, s * .74], .04, M.black); box(g, .7, .12, .12, M.yellowD, 2.7, .8, s * 1.0); box(g, 1.9, .07, .8, M.yellow, 1.6, 1.86, s * 1.25); box(g, 1.9, .07, .8, M.yellow, -1.6, 1.86, s * 1.25); box(g, .5, .05, .3, M.steel, .35, .95, s * .85); box(g, .06, .16, .22, M.red, -2.52, 1.4, s * .5); });
    const P = [{ label: 'Arch', v: .5, set(v) { ar.rotation.z = .25 - v * .5; gp.rotation.z = -ar.rotation.z; } }];
    return mk(g, P, t => P[0].set(.5 + Math.sin(t * .6) * .3));
  };
  BUILD.forwarder = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, .78, .6, 2.6, s * 1.15, M.rimY); wheel(g, .62, .55, -1.0, s * 1.15, M.rimY); wheel(g, .62, .55, -2.4, s * 1.15, M.rimY); });
    rbox(g, 1.6, 1.0, 1.5, M.farmG, 3.0, 1.6, 0, .14); opCab(g, 1.5, 1.6, 1.6, 1.7, 1.9, 0, M.farmG); box(g, 6.6, .4, 1.2, M.black, -.3, 1.15, 0);
    box(g, .12, 1.8, 2.2, M.black, .2, 2.2, 0); [-3.4, -2.2, -1.0].forEach(x => { box(g, .16, .16, 2.3, M.black, x, 1.4, 0); [1, -1].forEach(s => box(g, .1, 1.5, .1, M.black, x, 2.15, s * 1.1)); }); logs(g, -2.1, 1.5, 3.6, 9, .22);
    const tt = new THREE.Group(); tt.position.set(.55, 1.4, 0); g.add(tt); cyl(tt, .28, 1.2, M.farmG, 0, .6, 0, 'y'); const b1 = new THREE.Group(); b1.position.y = 1.3; tt.add(b1); rbox(b1, 3.0, .26, .26, M.farmG, 1.5, 0, 0, .04); const b2 = new THREE.Group(); b2.position.set(3.0, 0, 0); b1.add(b2); rbox(b2, 2.6, .2, .2, M.farmG, 1.3, 0, 0, .04);
    const gr = new THREE.Group(); gr.position.set(2.6, 0, 0); b2.add(gr); strut(gr, [0, 0, 0], [0, -.6, 0], .04, M.steel); cyl(gr, .2, 3.0, M.bark, 0, -.95, 0, 'x'); [1, -1].forEach(s => prof(gr, [[0, -.6], [.1, -.6], [.1, -1.2], [0, -1.2]], .08, M.steel, -.05, 0, s * .26, .01));
    box(g, .06, .7, 1.1, M.black, 3.82, 1.6, 0); for (let i = 0; i < 4; i++) box(g, .02, .05, 1.0, M.farmG, 3.86, 1.38 + i * .15, 0); rbox(g, .2, .5, 2.3, M.black, 3.95, .9, 0, .05); cyl(g, .06, .8, M.chrome, 3.3, 2.5, -.5, 'y'); beacon(g, 1.7, 3.52, 0);
    for (let i = 0; i < 5; i++) box(g, .03, 1.7, .05, M.steel, .12, 2.2, -.9 + i * .45); for (let j = 0; j < 3; j++) box(g, .03, .05, 2.1, M.steel, .12, 1.7 + j * .5, 0);
    [1, -1].forEach(s => { box(g, .08, .14, .24, M.lamp, 3.83, 2.02, s * .5); for (let i = 0; i < 4; i++) box(g, .05, .5, .02, M.black, 2.9 + i * .17, 1.7, s * .76); box(g, 1.7, .07, .62, M.farmG, 2.6, 1.66, s * 1.15); box(g, 2.9, .07, .58, M.black, -1.7, 1.3, s * 1.15); box(g, 1.5, .3, .14, M.farmG, -1.7, .62, s * .8); box(g, .4, .05, .3, M.steel, 1.35, .95, s * .95); box(g, .4, .05, .3, M.steel, 1.35, 1.3, s * .95); [-3.4, -2.2, -1.0].forEach(x => box(g, .14, .1, .14, M.yellow, x, 2.93, s * 1.1)); box(g, .06, .16, .22, M.red, -3.62, 1.2, s * .45); });
    strut(b1, [.2, .2, 0], [2.8, .2, 0], .025, M.black); ram(b1, [.1, -.7, 0], [1.3, -.14, 0], .06); ram(b2, [-.7, .25, 0], [.8, .12, 0], .05); cyl(gr, .12, .24, M.black, 0, -.5, 0, 'y');
    const P = [{ label: 'Spin', v: .75, wrap: true, set(v) { tt.rotation.y = (v - .5) * 6.283; } }, { label: 'Boom', v: .5, set(v) { b1.rotation.z = .1 + v * .9; b2.rotation.z = -1.7 + v * .8; gr.rotation.z = -(b1.rotation.z + b2.rotation.z); } }];
    return mk(g, P, t => { const u = Math.sin(t * .45) * .5 + .5; P[0].set(.75 + u * .25); P[1].set(.5 + Math.sin(t * .9) * .25); });
  };
  BUILD.stacker = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, .85, .5, 2.4, s * 1.2, M.rimY); wheel(g, .85, .5, 2.4, s * 1.85, M.rimY); wheel(g, .85, .6, -2.4, s * 1.4, M.rimY); });
    rbox(g, 6.2, 1.1, 2.6, M.red2, 0, 1.6, 0, .15); rbox(g, 1.2, 1.3, 3.0, M.black, -3.0, 1.7, 0, .15); opCab(g, 1.4, 1.45, 1.3, -.4, 2.15, 0, M.red2); [1, -1].forEach(s => { box(g, .6, 2.4, .3, M.red2, -2.4, 3.3, s * .9); ram(g, [-.9, 2.2, s * .95], [-1.3, 4.05, s * .62], .1); }); cyl(g, .16, 2.1, M.steel, -2.4, 4.35, 0);
    const bm = new THREE.Group(); bm.position.set(-2.4, 4.35, 0); g.add(bm); rbox(bm, 6.0, .7, .9, M.red2, 3.0, 0, 0, .08); const ex = new THREE.Group(); bm.add(ex); rbox(ex, 5.6, .5, .7, M.black, 3.4, 0, 0, .06);
    const hd = new THREE.Group(); hd.position.set(6.2, 0, 0); ex.add(hd); box(hd, .5, .8, .6, M.black, 0, -.5, 0); g.userData.tool = box(hd, .5, .3, 6.2, M.yellow, 0, -1.0, 0); const ct = crate(hd, 0, -3.68, 0, M.blueC); ct.rotation.y = Math.PI / 2; g.userData.demo = ct;
    const P = [{ label: 'Raise', v: .35, set(v) { bm.rotation.z = .15 + v * .85; hd.rotation.z = -bm.rotation.z; } }, { label: 'Extend', v: .3, set(v) { ex.position.x = v * 3.6; } }];
    return mk(g, P, t => { const u = Math.sin(t * .5) * .5 + .5; P[0].set(.25 + u * .45); P[1].set(.3 + u * .5); });
  };
  BUILD.straddle = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { [-2.7, -1.5, 1.5, 2.7].forEach(x => wheel(g, .55, .4, x, s * 2.0)); box(g, 6.6, .5, .5, M.orange, 0, 1.2, s * 2.0); [-2.4, 2.4].forEach(x => box(g, .45, 6.4, .45, M.orange, x, 4.6, s * 2.0)); box(g, 6.6, .5, .5, M.orange, 0, 7.9, s * 2.0); });
    [-2.4, 2.4].forEach(x => box(g, .4, .4, 4.0, M.orange, x, 7.9, 0)); opCab(g, 1.3, 1.4, 1.4, 3.2, 7.2, 1.1, M.orange); rbox(g, 1.6, .9, 1.6, M.black, -1.5, 8.6, 0, .1);
    const sp = new THREE.Group(); g.add(sp); g.userData.tool = box(sp, 6.1, .3, 2.2, M.yellow, 0, 0, 0); const cables = [[-2.8, 1], [2.8, 1], [-2.8, -1], [2.8, -1]].map(p => cyl(sp, .02, 1, M.black, p[0], .5, p[1], 'y')); g.userData.demo = crate(sp, 0, -2.65, 0, M.carA);
    const P = [{ label: 'Hoist', v: .3, set(v) { const y = 2.72 + v * 4.2; sp.position.y = y; cables.forEach(c => { c.scale.y = 7.6 - y; c.position.y = (7.6 - y) / 2; }); } }];
    return mk(g, P, t => P[0].set(.1 + (Math.sin(t * .5) * .5 + .5) * .7));
  };
  BUILD.tractor = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, 1.0, .6, -1.0, s * 1.05, M.rimY); wheel(g, .55, .36, 1.7, s * .95, M.rimY); });
    rbox(g, 2.2, .85, .95, M.farmG, 1.2, 1.55, 0, .14); box(g, .06, .6, .7, M.black, 2.32, 1.55, 0); box(g, 3.4, .4, .8, M.black, .5, 1.0, 0); opCab(g, 1.4, 1.6, 1.5, -.7, 1.6, 0, M.farmG); cyl(g, .06, 1.0, M.chrome, 1.5, 2.4, .35, 'y');
    [1, -1].forEach(s => prof(g, [[-2.0, 1.6], [-1.6, 2.15], [-.4, 2.15], [0, 1.6], [-.1, 1.6], [-.45, 2.05], [-1.55, 2.05], [-1.9, 1.6]], .7, M.farmG, 0, 0, s * 1.05, .02));
    const hi = new THREE.Group(); hi.position.set(-1.8, .9, 0); g.add(hi); [1, -1].forEach(s => box(hi, 1.2, .1, .1, M.black, -.6, 0, s * .5)); box(hi, .2, .2, 3.2, M.red2, -1.3, 0, 0); for (let i = 0; i < 7; i++) prof(hi, [[-1.3, 0], [-1.5, -.75], [-1.2, -.85], [-1.15, 0]], .06, M.steel, 0, 0, -1.4 + i * .47, .01);
    for (let i = 0; i < 4; i++) box(g, .02, .05, .6, M.farmG, 2.35, 1.35 + i * .13, 0); for (let k = -2; k < 3; k++) box(g, .3, .4, .12, M.black, 2.55, .95, k * .15); box(g, .16, .16, 1.9, M.black, 1.7, .55, 0); beacon(g, -.7, 3.28, 0); cyl(g, .1, .3, M.black, .9, 2.15, -.3, 'y'); cyl(g, .09, .03, M.chrome, 1.5, 2.92, .35, 'y').rotation.z = .5;
    [1, -1].forEach(s => { box(g, .06, .12, .16, M.lamp, 2.32, 1.82, s * .3); box(g, 1.2, .3, .06, M.steel, 1.3, 1.12, s * .43); for (let i = 0; i < 4; i++) box(g, .04, .4, .02, M.black, .6 + i * .14, 1.6, s * .485); box(g, .02, .7, .02, M.seam, 1.5, 1.55, s * .48); box(g, .4, .05, .3, M.steel, .3, .8, s * .64); box(g, .4, .05, .3, M.steel, .3, 1.15, s * .64); strut(g, [.52, .85, s * .78], [.2, 1.7, s * .78], .025, M.black); box(g, .08, .14, .2, M.red, -2.02, 1.75, s * 1.05); box(g, .08, .12, .2, M.amber, -2.02, 1.92, s * 1.05); rbox(g, .6, .36, .26, M.farmG, .7, 1.25, -s * .0 + s * .55, .05); });
    for (let i = 0; i < 7; i++) cyl(hi, .22, .03, M.steel, -.95, -.5, -1.4 + i * .47); box(hi, .1, .1, 3.0, M.black, -.95, -.2, 0); cyl(g, .08, .3, M.steel, -2.1, 1.0, 0, 'x');
    const P = [{ label: 'Plow', v: 0, set(v) { hi.rotation.z = -v * .5; } }];
    return mk(g, P, t => P[0].set(0), null, { hiG: hi });
  };
  BUILD.combine = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, 1.0, .7, 1.6, s * 1.45, M.rimY); wheel(g, .55, .4, -2.3, s * 1.2, M.rimY); });
    rbox(g, 4.8, 2.3, 2.5, M.farmG, -.6, 2.5, 0, .25); box(g, 4.82, .2, 2.52, M.yellow, -.6, 1.6, 0); rbox(g, 2.6, .6, 2.2, M.farmG, -1.2, 3.85, 0, .15); opCab(g, 1.5, 1.7, 1.9, 2.4, 2.3, 0, M.farmG); prof(g, [[1.6, 1.2], [1.9, 2.0], [3.6, 1.0], [3.4, .6]], 1.3, M.farmG, 0, 0, 0, .03);
    [1, -1].forEach(s => { box(g, 5.2, .26, .3, M.black, -.7, 1.24, s * .7); box(g, .5, .5, .5, M.black, 1.6, 1.0, s * .95); cyl(g, .3, .12, M.yellowD, 1.6, 1.0, s * 1.82); cyl(g, .16, .1, M.yellowD, -2.3, .55, s * 1.42); /* frame rails, final drives, hub caps */
      strut(g, [-2.3, .6, s * .95], [-2.3, 1.2, s * .7], .07, M.black); strut(g, [-1.5, 1.2, s * .7], [-2.2, .6, s * .5], .05, M.steel); /* the rear axle hangs from the frame on a centre pivot, with a steering ram each side */
      box(g, 1.5, 1.2, .05, M.black, -2.1, 2.9, s * 1.26); for (let i = 0; i < 5; i++) box(g, 1.4, .04, .07, M.steel, -2.1, 2.45 + i * .22, s * 1.27); /* engine screens */
      box(g, 1.3, .04, .04, M.black, -.2, 3.0, s * 1.27); box(g, 1.3, .04, .04, M.black, -.2, 2.0, s * 1.27); [-.85, .45].forEach(x => box(g, .04, 1.0, .04, M.black, x, 2.5, s * 1.27)); box(g, .12, .05, .06, M.steel, .3, 2.5, s * 1.28); /* service door */
      box(g, .1, .14, .3, M.winLit, 3.18, 3.92, s * .6); box(g, .06, .16, .22, M.red, -3.99, 1.95, s * .9); box(g, .06, .16, .22, M.amber, -4.01, 2.14, s * .9); });
    box(g, .7, .34, 1.9, M.black, 1.6, 1.0, 0); box(g, .32, .26, 2.5, M.black, -2.3, .55, 0); box(g, .6, .7, .7, M.black, -2.3, .95, 0); cyl(g, .12, .9, M.steel, -2.3, .78, 0, 'x'); /* front axle housing; rear steering axle, its pivot block and pin */
    prof(g, [[-3.0, 3.5], [-3.0, 1.9], [-3.9, 1.5], [-4.0, 2.3]], 2.2, M.farmG, 0, 0, 0, .05); box(g, .5, .08, 2.0, M.black, -3.75, 1.5, 0); [1, -1].forEach(s => { const d = cyl(g, .42, .06, M.steel, -3.6, 1.38, s * .55, 'y'); d.userData.sp = 1; }); /* straw hood and the two spreader discs under it */
    rbox(g, 1.5, .34, 2.0, M.farmG, -2.2, 3.82, 0, .1); cyl(g, .1, 1.3, M.steel, -2.6, 4.5, -.85, 'y'); cyl(g, .13, .3, M.black, -2.6, 4.2, -.85, 'y'); cyl(g, .16, .5, M.black, -1.9, 4.2, -.85, 'y'); cyl(g, .22, .16, M.steel, -1.9, 4.5, -.85, 'y'); /* engine cover, exhaust, air cleaner */
    box(g, 2.64, .1, 2.24, M.yellow, -.6, 4.16, 0); box(g, 2.4, .12, 2.0, M.grain, -.6, 4.2, 0); beacon(g, 2.4, 4.08, -.7); /* grain tank rim, grain showing */
    box(g, .9, .07, .7, M.black, 3.0, 2.22, 1.3); [[3.42, 1.0], [3.42, 1.6], [2.58, 1.62]].forEach(q => box(g, .04, .8, .04, M.yellow, q[0], 2.62, q[1])); box(g, .88, .04, .04, M.yellow, 3.0, 3.0, 1.62); box(g, .04, .04, .64, M.yellow, 3.42, 3.0, 1.3); /* cab platform and rail */
    [1.05, 1.55].forEach(z => strut(g, [3.42, 2.2, z], [3.42, .75, z + .25], .03, M.black)); for (let i = 0; i < 4; i++) box(g, .16, .04, .52, M.black, 3.42, 1.0 + i * .33, 1.3 + .25 * (1 - i / 3.6) + .0); /* ladder */
    box(g, .9, .05, 1.34, M.yellow, 2.6, 1.32, 0).rotation.z = -.52; /* stripe across the feeder house */
    const hd = new THREE.Group(); hd.position.set(3.5, .8, 0); g.add(hd); box(hd, 1.2, .12, 6.4, M.farmG, .5, -.35, 0);
    const ag = new THREE.Group(); ag.position.set(.35, .0, 0); hd.add(ag); cyl(ag, .16, 6.2, M.steel, 0, 0, 0); for (let i = 0; i < 22; i++) { const z = -2.95 + i * .28, d = cyl(ag, .3, .03, M.yellowD, 0, 0, z); d.rotation.x = z < 0 ? .3 : -.3; } /* the auger that pulls the crop to the middle */
    box(hd, .05, .04, 6.4, M.steel, 1.12, -.28, 0); for (let i = 0; i < 26; i++) box(hd, .16, .03, .05, M.steel, 1.2, -.28, -3.1 + i * .248); [1, -1].forEach(s => { prof(hd, [[1.25, -.42], [1.25, -.1], [1.9, -.42]], .14, M.yellow, 0, 0, s * 3.2, .01); box(hd, .1, .1, .1, M.amber, -.05, .56, s * 3.1); }); box(hd, .14, .14, 6.2, M.black, -.12, .3, 0); /* cutter bar and fingers, crop dividers, back tube */
 box(hd, .12, .9, 6.4, M.farmG, -.05, .05, 0); [1, -1].forEach(s => prof(hd, [[0, -.4], [0, .5], [1.3, -.2], [1.3, -.4]], .1, M.farmG, 0, 0, s * 3.2, .01));
    const reel = new THREE.Group(); reel.position.set(.9, .35, 0); hd.add(reel); cyl(reel, .06, 6.2, M.steel, 0, 0, 0); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; box(reel, .05, .05, 6.2, M.yellow, Math.cos(a) * .55, Math.sin(a) * .55, 0); [1, -1, 0].forEach(s => strut(reel, [0, 0, s * 3.0], [Math.cos(a) * .55, Math.sin(a) * .55, s * 3.0], .015, M.yellow)); }
    const au = new THREE.Group(); au.position.set(-.2, 3.9, 1.0); g.add(au); cyl(au, .2, 4.2, M.farmG, -2.1, 0, 0, 'x'); cyl(au, .2, .5, M.farmG, -4.2, -.2, 0, 'y'); const ps = drops(g, 14, M.grain, .07);
    const P = [{ label: 'Header', v: 0, set(v) { hd.rotation.z = v * .35; } }, { label: 'Spout', v: 0, set(v) { au.rotation.y = v * 1.6; } }];
    return mk(g, P, t => { P[0].set(0); P[1].set(Math.max(0, Math.sin(t * .4))); }, (t, on) => { reel.rotation.z = on ? -t * 2.5 : 0; ag.rotation.z = on ? -t * 4 : 0; const th = au.rotation.y; arc(ps, t, on && th > 1.0, [-.2 - 4.2 * Math.cos(th), 3.5, 1.0 + 4.2 * Math.sin(th)], 0, 0, 0, .8); });
  };
  BUILD.driller = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 4.0, .9, .7, 0, s * 1.3)); box(g, 2.4, .4, 2.2, M.black, 0, .68, 0); cyl(g, .8, .3, M.steel, 0, 1.05, 0, 'y');
    const up = new THREE.Group(); up.position.y = 1.2; g.add(up); rbox(up, 3.4, 1.4, 2.6, M.yellow, -1.0, .9, 0, .16); rbox(up, .8, 1.2, 2.7, M.black, -2.9, .8, 0, .15); opCab(up, 1.4, 1.6, 1.0, 1.0, .2, .8, M.yellow);
    const mast = new THREE.Group(); mast.position.set(2.6, .2, -.2); up.add(mast); box(mast, .5, 10.0, .5, M.yellow, 0, 5.0, 0); for (let i = 0; i < 12; i++) box(mast, .52, .06, .52, M.yellowD, 0, .6 + i * .8, 0); box(mast, .9, .3, .9, M.black, .2, 10.1, 0); strut(up, [-.6, 1.6, -.2], [2.5, 6.2, -.2], .1, M.black);
    const hd = new THREE.Group(); hd.position.x = .7; mast.add(hd); rbox(hd, .9, .9, .9, M.black, 0, 0, 0, .1); const au = new THREE.Group(); hd.add(au); cyl(au, .09, 6.0, M.steel, 0, -3.3, 0, 'y'); for (let i = 0; i < 16; i++) { const d = cyl(au, .45, .05, M.steel, 0, -6.2 + i * .36, 0, 'y'); d.rotation.z = .22; d.rotation.y = i * .9; }
    const P = [{ label: 'Drill', v: .3, set(v) { hd.position.y = 9.4 - v * 5.6; } }, { label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * 6.283; } }];
    return mk(g, P, t => { P[0].set(.3 + (Math.sin(t * .4) * .5 + .5) * .7); P[1].set(.5); }, (t, on) => { au.rotation.y = on ? t * 4 : 0; }, { tracked: true });
  };
  BUILD.snowcat = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 4.0, .8, 1.15, 0, s * 1.25)); rbox(g, 3.2, .7, 2.0, M.red2, 0, 1.15, 0, .1); prof(g, [[-.2, 1.5], [-.2, 2.7], [1.0, 2.7], [1.8, 1.9], [1.9, 1.5]], 2.2, M.red2, 0, 0, 0, .08); prof(g, [[0, 1.9], [0, 2.6], [.95, 2.6], [1.6, 1.95], [1.6, 1.9]], 2.24, M.pane, 0, 0, 0, 0);
    const w = shield(g, 1.0, 2.7, 1.8, 1.9, 2.0); rbox(g, 1.6, .7, 2.0, M.black, -1.0, 1.75, 0, .1); [-.7, -.25, .25, .7].forEach(z => box(g, .1, .14, .2, M.lamp, 1.0, 2.8, z));
    const bl = new THREE.Group(); bl.position.set(1.9, .9, 0); g.add(bl); [1, -1].forEach(s => box(bl, 1.3, .14, .14, M.black, .65, 0, s * .8)); [0, 1, -1].forEach(k => { const b = prof(bl, [[1.3, -.6], [1.55, -.62], [1.45, -.1], [1.45, .35], [1.6, .6], [1.45, .62], [1.3, .3]], k ? 1.5 : 2.4, M.red2, 0, 0, k * 1.9, .02); if (k) b.rotation.y = -k * .25; });
    const tl = new THREE.Group(); tl.position.set(-2.1, .9, 0); g.add(tl); [1, -1].forEach(s => box(tl, 1.0, .12, .12, M.black, -.5, 0, s * .8)); const rl = cyl(tl, .3, 5.0, M.black, -1.1, -.45, 0); for (let i = 0; i < 10; i++) box(rl, .08, .66, .08, M.seam, 0, 0, -2.25 + i * .5); box(tl, .9, .06, 5.0, M.red2, -1.7, -.6, 0);
    beacon(g, .4, 2.72, 0); cyl(g, .012, 1.0, M.black, -.1, 3.2, -.9, 'y'); cyl(g, .07, .6, M.chrome, -1.5, 2.35, .7, 'y'); rbox(g, .6, .3, 1.2, M.red2, -1.1, 2.24, -.2, .05); [.5, -.5].forEach(z => strut(g, [1.75, 1.95, z], [1.25, 2.45, z - .2], .012, M.black));
    [1, -1].forEach(s => { strut(g, [1.2, 2.3, s * 1.12], [1.5, 2.4, s * 1.45], .02, M.black); box(g, .06, .34, .2, M.black, 1.52, 2.35, s * 1.47); box(g, .02, 1.0, .02, M.seam, .35, 2.1, s * 1.125); box(g, .12, .05, .03, M.chrome, .5, 1.85, s * 1.13); for (let i = 0; i < 5; i++) box(g, 1.2, .03, .02, M.seam, -1.0, 1.55 + i * .09, s * 1.005); box(g, 4.0, .05, .3, M.red2, 0, .86, s * 1.05); box(g, 3.2, .1, .02, M.white, 0, 1.3, s * 1.005); box(g, .06, .14, .24, M.lamp, 1.61, 1.3, s * .75); box(g, .06, .14, .2, M.red, -1.81, 1.6, s * .8);
      ram(bl, [.1, .5, s * .5], [1.25, .2, s * .5], .05); cyl(tl, .34, .12, M.steel, -1.1, -.45, s * 2.55); });
    [-.8, 0, .8].forEach(z => box(bl, .1, 1.0, .08, M.black, 1.28, 0, z)); box(bl, .08, .06, 2.4, M.steel, 1.5, -.62, 0); for (let i = 0; i < 12; i++) box(tl, .3, .02, .3, M.black, -2.2, -.62, -2.31 + i * .42); box(tl, .1, .1, 5.0, M.black, -.9, -.1, 0);
    const P = [{ label: 'Blade', v: .2, set(v) { bl.rotation.z = -.1 + v * .4; } }, { label: 'Tiller', v: 0, set(v) { tl.rotation.z = -v * .4; } }];
    return mk(g, P, t => { P[0].set(.2 + Math.sin(t * .8) * .1); P[1].set(0); }, (t, on) => { rl.rotation.z = on ? t * 8 : 0; }, { tracked: true, phys: { body: [-2, 2, 1.9], push: [{ obj: bl, min: [1.3, -.7, -2.6], max: [1.65, .7, 2.6] }] } });
  };
  BUILD.zamboni = function () {
    const g = new THREE.Group(); [[1.2, .85], [1.2, -.85], [-1.2, .85], [-1.2, -.85]].forEach(p => wheel(g, .4, .3, p[0], p[1]));
    rbox(g, 3.8, 1.0, 2.0, M.white, 0, 1.0, 0, .15); box(g, 3.82, .25, 2.02, M.blueC, 0, .75, 0); const tk = new THREE.Group(); tk.position.set(2.0, 1.5, 0); g.add(tk); rbox(tk, 2.4, 1.0, 1.9, M.blueC, -1.2, .5, 0, .12);
    box(g, .5, .5, .5, M.black, -1.2, 1.75, -.5); box(g, .1, .6, .5, M.black, -1.45, 2.1, -.5); strut(g, [-.9, 1.5, -.5], [-.8, 2.1, -.5], .03, M.black); const sw = mesh(new THREE.TorusGeometry(.18, .03, 8, 18), M.black, -.78, 2.12, -.5); sw.rotation.y = Math.PI / 2; sw.rotation.z = .6; g.add(sw);
    rbox(g, .7, .35, 2.3, M.steel, -2.2, .25, 0, .06); box(g, .5, .02, 2.2, M.white, -2.75, .03, 0); const wet = box(g, 5.0, .02, 2.2, M.iceWet, -5.4, .025, 0); wet.castShadow = false;
    const P = [{ label: 'Tank', v: 0, set(v) { tk.rotation.z = -v; } }];
    return mk(g, P, t => P[0].set(0));
  };
  BUILD.pipelayer = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 4.0, 1.0, .6, 0, s * 1.2)); box(g, 3.2, .5, 1.8, M.black, 0, .78, 0); rbox(g, 1.9, .95, 1.5, M.yellow, .8, 1.68, 0, .12); box(g, .06, .7, 1.2, M.black, 1.77, 1.68, 0); opCab(g, 1.3, 1.4, 1.5, -.75, 1.78, 0, M.yellow); cyl(g, .07, 1.0, M.chrome, 1.15, 2.6, .4, 'y');
    [0, 1, 2].forEach(i => rbox(g, 1.6, .35, .5, M.black, 0, 1.3 + i * .37, -1.85, .05)); [.55, -.55].forEach(x => { box(g, .16, .2, 1.3, M.yellow, x, 1.22, -1.25); box(g, .12, 1.25, .1, M.yellow, x, 1.75, -1.56); box(g, .3, .36, .6, M.black, x * 1.64, 1.0, 1.4); cyl(g, .12, .4, M.steel, x * 1.64, 1.1, 1.55, 'x'); }); cyl(g, .2, .5, M.steel, -.2, 2.0, .95, 'x'); strut(g, [-.2, 2.0, .95], [0, 1.2, 1.5], .03, M.black);
    const bm = new THREE.Group(); bm.position.set(0, 1.1, 1.55); g.add(bm); [1, -1].forEach(s => strut(bm, [s * .9, 0, 0], [0, 5.2, 0], .1, M.yellow)); box(bm, .5, .3, .3, M.black, 0, 5.25, 0); [1.6, 3.2].forEach(y => strut(bm, [.9 * (1 - y / 5.2), y, 0], [-.9 * (1 - y / 5.2), y, 0], .05, M.yellow)); cyl(bm, .16, .3, M.steel, 0, 5.2, 0, 'x');
    const hk = new THREE.Group(); hk.position.y = 5.2; bm.add(hk); const cg = new THREE.CylinderGeometry(.025, .025, 1, 8); cg.translate(0, -.5, 0); const cable = mesh(cg, M.black); hk.add(cable); const blk = new THREE.Group(); hk.add(blk); rbox(blk, .3, .35, .25, M.orange, 0, -.15, 0, .05); cyl(blk, .32, 5.0, M.pipe, 0, -.9, 0, 'x'); [1, -1].forEach(s => cyl(blk, .27, .02, M.hole, s * 2.51, -.9, 0, 'x'));
    const P = [{ label: 'Boom', v: .5, set(v) { bm.rotation.x = .15 + v * .9; hk.rotation.x = -bm.rotation.x; } }, { label: 'Hook', v: .4, set(v) { const L = .6 + v * 4.6; cable.scale.y = L; blk.position.y = -L; } }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .4) * .15); P[1].set(.45 + Math.sin(t * .6) * .3); }, null, { tracked: true });
  };

  /* ---------- more machines from the Truck Tunes list ---------- */
  BUILD.police = function () { // patrol SUV: black and white, push bumper, light bar, spotlights
    const g = new THREE.Group(), K = M.black; if (ANC) ANC.cab = { p: g, x: -.8, y: 2.18, z: 0, w: 2.2, d: 1.7 };
    [[1.6, .92], [1.6, -.92], [-1.55, .92], [-1.55, -.92]].forEach(p => { wheel(g, .46, .3, p[0], p[1]); cyl(g, .2, .31, K, p[0], .46, p[1]); });
    rbox(g, 5.0, .74, 1.95, K, 0, 1.0, 0, .16); rbox(g, 2.15, .76, 1.97, M.white, -.3, 1.0, 0, .1); rbox(g, 1.5, .3, 1.88, K, 1.72, 1.4, 0, .1);
    prof(g, [[-2.38, 1.34], [-2.1, 2.14], [.5, 2.14], [1.25, 1.36]], 1.84, K, 0, 0, 0, .06); prof(g, [[-2.12, 1.46], [-1.95, 2.03], [.44, 2.03], [.98, 1.46]], 1.97, M.pane, 0, 0, 0, 0); [-.42, -1.4].forEach(x => box(g, .1, .6, 1.98, K, x, 1.75, 0)); rbox(g, 2.2, .06, 1.6, M.white, -.8, 2.17, 0, .02);
    shield(g, .5, 2.14, 1.25, 1.36, 1.62); const rw = box(g, .78, .05, 1.6, M.pane, -2.3, 1.76, 0); rw.rotation.z = 1.235; box(g, .5, .05, 1.7, K, -2.25, 2.14, 0);
    box(g, .06, .4, 1.3, M.seam, 2.52, 1.12, 0); for (let i = 0; i < 3; i++) box(g, .02, .03, 1.24, K, 2.55, 1.02 + i * .1, 0); rbox(g, .22, .26, 1.98, K, 2.52, .72, 0, .06); rbox(g, .22, .26, 1.98, K, -2.52, .72, 0, .06); box(g, .02, .14, .4, M.white, -2.64, .72, 0);
    [1, -1].forEach(sd => { box(g, .06, .14, .44, M.lamp, 2.51, 1.3, sd * .72); box(g, .05, .1, .16, M.amber, 2.5, 1.14, sd * .86); box(g, .06, .36, .16, M.red, -2.5, 1.5, sd * .86); strut(g, [2.62, .55, sd * .42], [2.72, 1.5, sd * .42], .04, K); strut(g, [2.52, .9, sd * .42], [2.7, .9, sd * .42], .03, K);
      cyl(g, .08, .12, M.chrome, 1.02, 1.72, sd * 1.02, 'x'); cyl(g, .06, .02, M.lamp, 1.09, 1.72, sd * 1.02, 'x'); strut(g, [.95, 1.6, sd * .92], [1.02, 1.72, sd * 1.02], .015, K); box(g, .06, .2, .16, K, .92, 1.58, sd * 1.06);
      box(g, 1.9, .03, .03, K, -.8, 2.22, sd * .78); box(g, .02, .62, .012, M.seam, .7, 1.0, sd * .99); box(g, .02, .62, .012, M.seam, -.38, 1.0, sd * .99); box(g, .02, .62, .012, M.seam, -1.36, 1.0, sd * .99); [.2, -.85].forEach(x => box(g, .14, .04, .03, M.chrome, x, 1.3, sd * .995));
      const st = new THREE.CylinderGeometry(.2, .2, .02, 6); st.rotateX(Math.PI / 2); g.add(mesh(st, M.busY, -.05, 1.0, sd * .992)); box(g, 2.15, .05, .012, M.busY, -.3, .72, sd * .99);
      prof(g, [[1.0, .86], [1.16, 1.36], [2.04, 1.36], [2.2, .86], [2.04, 1.25], [1.16, 1.25]], .1, K, 0, 0, sd * .97, .01); prof(g, [[-2.15, .86], [-1.99, 1.36], [-1.11, 1.36], [-.95, .86], [-1.11, 1.25], [-1.99, 1.25]], .1, K, 0, 0, sd * .97, .01); });
    strut(g, [2.72, 1.5, -.42], [2.72, 1.5, .42], .04, K); strut(g, [2.7, 1.1, -.42], [2.7, 1.1, .42], .035, K); cyl(g, .012, .8, K, -1.9, 2.55, .5, 'y');
    const drs = [1, -1].map(sd => { box(g, 1.0, 1.0, .02, M.black, .16, 1.42, sd * .985); box(g, .5, .3, .3, M.seam, -.1, 1.15, sd * .8); const d = new THREE.Group(); d.position.set(.7, 0, sd * 1.0); g.add(d); rbox(d, 1.08, .74, .07, M.white, -.54, 1.0, 0, .03); box(d, .9, .5, .05, M.pane, -.6, 1.7, 0); box(d, 1.0, .06, .07, K, -.54, 1.4, 0); box(d, .06, .56, .07, K, -1.05, 1.7, 0); box(d, .14, .04, .03, M.chrome, -.85, 1.3, sd * .045); const st = new THREE.CylinderGeometry(.2, .2, .02, 6); st.rotateX(Math.PI / 2); d.add(mesh(st, M.busY, -.5, 1.0, sd * .04)); return d; }); // front doors on hinges, with the dark inside of the car behind them
    const lb = lightbar(g, -.4, 2.26, 0, 1.4), P = [{ label: 'Lights', v: 1, set() {} }, { label: 'Doors', v: 0, set(v) { drs.forEach((d, i) => d.rotation.y = (i ? -1 : 1) * v * 1.15); } }];
    return mk(g, P, null, (t, on) => { lb(t, on && P[0].v > .3); });
  };
  BUILD.hammer = function () { // high-reach demolition machine: a three-piece arm that works far overhead, a caged cab and a heavy counterweight
    const t = BUILD.excavator(), bk = t.bkG, stick = bk.parent, boom = stick.parent, up = boom.parent; t.scG.visible = false; boom.children.forEach(c => { if (c !== stick) c.visible = false; }); stick.children.forEach(c => { if (c !== bk) c.visible = false; });
    prof(boom, [[0, -.25], [-.1, .3], [3.35, 3.95], [3.75, 3.55], [.4, -.3]], .46, M.yellow, 0, 0, 0, .03); prof(boom, [[3.3, 3.78], [3.62, 3.46], [7.6, 6.82], [7.36, 7.1]], .36, M.yellow, 0, 0, 0, .03); cyl(boom, .3, .56, M.black, 3.5, 3.72, 0); cyl(boom, .2, .46, M.black, 7.45, 6.96, 0);
    [1, -1].forEach(sd => ram(boom, [.6, -.45, sd * .32], [2.3, 2.2, sd * .32], .09)); ram(boom, [2.3, 3.0, 0], [4.6, 5.0, 0], .08); ram(boom, [5.2, 5.45, 0], [7.2, 7.15, 0], .06); stick.position.set(7.45, 6.96, 0);
    prof(stick, [[-.2, .2], [.2, .22], [.15, -3.2], [-.1, -3.22], [-.26, -.2]], .28, M.yellow, 0, 0, 0, .03); ram(stick, [.3, -.25, 0], [.28, -2.6, 0], .05); bk.position.set(.03, -3.2, 0);
    const h = new THREE.Group(); bk.add(h); rbox(h, .42, 1.1, .42, M.black, 0, -.5, 0, .08); box(h, .5, .12, .5, M.steel, 0, .02, 0); const tip = cyl(h, .08, .9, M.chrome, 0, -1.4, 0, 'y');
    rbox(up, 1.0, 1.35, 2.7, M.yellowD, -3.15, .82, 0, .22); for (let i = -3; i <= 3; i++) { const c = box(up, .02, .5, .16, i % 2 ? M.black : M.yellow, -3.66, .6, i * .34); c.rotation.x = .6; }
    for (let i = 0; i < 6; i++) { box(up, .035, 1.5, .035, M.black, 1.58, 1.0, .3 + i * .18); box(up, 1.5, .035, .035, M.black, .8, 1.82, .3 + i * .18); } [.3, 1.0, 1.7].forEach(y => box(up, .035, .035, .96, M.black, 1.58, y, .75)); // falling-debris guard over the cab
    t.phys = { body: [-2.7, 2.1, 1.55] }; const P = t.parts; P[3].label = 'Hammer'; P[1].set = v => { boom.rotation.z = -.55 + v * .75; }; P[2].set = v => { stick.rotation.z = -.95 + v * 1.4; }; P[3].set = v => { bk.rotation.z = -.5 + v * 1.2; };
    t.update = (time, act) => { const on = act !== 'idle'; P[0].set(.5 + (on ? Math.sin(time * .3) * .04 : 0)); P[1].set(on ? .3 + Math.sin(time * .6) * .06 : .62); P[2].set(on ? .42 : .3); P[3].set(.42); tip.position.y = -1.4 - (on ? Math.abs(Math.sin(time * 28)) * .12 : 0); };
    t.tick = dt => { t.tt = (t.tt || 0) + dt; tip.position.y = -1.4 - Math.abs(Math.sin(t.tt * 28)) * .12; }; return t;
  };
  BUILD.catering = function () { // airport catering truck: the whole box rides up on scissor legs; its front platform sits above the cab roof and reaches the plane's door
    const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.steel, -1.2, 1.2, 0); legSet(g, [.6, -3.2], { bx: .2, by: .2, bw: 1.2, bm: M.steel, zb: 1.3, zo: 1.75, pr: .24, slide: .6 });
    const sc = scissor(g, -1.2, 1.3, 4.2, .9, 2), bx = new THREE.Group(); g.add(bx);
    rbox(bx, 5.0, 3.0, 2.4, M.white, -1.2, 1.6, 0, .1); box(bx, 5.02, .3, 2.42, M.blueC, -1.2, .55, 0); box(bx, 5.02, .08, 2.42, M.busY, -1.2, .82, 0); box(bx, 5.0, .12, 2.3, M.steel, -1.2, .06, 0);
    box(bx, 2.0, .1, 2.0, M.steel, 2.25, 1.8, 0); box(bx, .1, .5, 1.9, M.steel, 1.36, 1.55, 0); [1, -1].forEach(sd => { [1.35, 2.25, 3.2].forEach(x => box(bx, .05, 1.0, .05, M.busY, x, 2.3, sd * .98)); box(bx, 1.9, .05, .05, M.busY, 2.27, 2.8, sd * .98); box(bx, 1.9, .05, .05, M.busY, 2.27, 2.3, sd * .98); box(bx, .04, .16, .3, M.red, -3.71, 2.2, sd * .9); strut(bx, [1.32, 1.1, sd * .8], [2.9, 1.76, sd * .8], .04, M.steel); });
    box(bx, .04, 1.2, 1.3, M.tankS, 1.31, 2.45, 0); for (let i = 1; i < 6; i++) box(bx, .045, .02, 1.3, M.seam, 1.315, 1.85 + i * .2, 0); [1, -1].forEach(sd => { box(bx, 1.2, .8, .03, M.blueC, -1.2, 2.1, sd * 1.21); const f = box(bx, .9, .12, .035, M.white, -1.2, 2.1, sd * 1.215); f.rotation.z = .5; });
    const P = [{ label: 'Lift', v: 0, set(v) { const h = .1 + v * 2.5; sc(h); bx.position.y = 1.3 + h; } }];
    return mk(g, P, t => P[0].set((Math.sin(t * .5 - 1.2) * .5 + .5) * .95));
  };
  BUILD.scissor = function () { // scissor lift truck: a railed work deck that goes straight up from the back of a truck
    const g = new THREE.Group(); roadBase(g, { cab: M.orange, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.steel, -1.2, 1.2, 0); box(g, 4.6, .12, 1.9, M.black, -1.2, 1.32, 0); legSet(g, [.6, -3.2], { bx: .2, by: .2, bw: 1.2, bm: M.steel, zb: 1.3, zo: 1.75, pr: .24, slide: .6 });
    [1, -1].forEach(sd => { for (let i = 0; i < 6; i++) box(g, .4, .14, .02, i % 2 ? M.black : M.busY, -3.3 + i * .82, 1.2, sd * 1.16); box(g, .05, .2, .2, M.red, -3.71, 1.2, sd * .95); });
    const sc = scissor(g, -1.2, 1.4, 4.0, .75, 3), dk = new THREE.Group(); g.add(dk); box(dk, 4.7, .12, 2.2, M.steel, -1.2, 0, 0);
    [1, -1].forEach(sd => { [-3.5, -2.35, -1.2, -.05, 1.1].forEach(x => box(dk, .05, 1.1, .05, M.orange, x, .6, sd * 1.07)); [.55, 1.12].forEach(y => box(dk, 4.65, .05, .05, M.orange, -1.2, y, sd * 1.07)); box(dk, 4.65, .14, .03, M.busY, -1.2, .12, sd * 1.09); });
    [-3.5, 1.1].forEach(x => [.55, 1.12].forEach(y => box(dk, .05, .05, 2.14, M.orange, x, y, 0))); rbox(dk, .3, .4, .4, M.black, .8, 1.0, -.7, .04); cyl(dk, .03, .14, M.red2, .8, 1.28, -.7, 'y'); rbox(dk, .7, .4, .5, M.red2, -3.0, .26, .6, .04);
    const P = [{ label: 'Lift', v: 0, set(v) { const h = .2 + v * 5.0; sc(h); dk.position.y = 1.46 + h; } }];
    return mk(g, P, t => P[0].set((Math.sin(t * .6 - 1.2) * .5 + .5) * .9));
  };
  BUILD.conetruck = function () { // cone truck: a robot arm on an overhead rail lifts cones off the deck and sets them on the road
    const g = new THREE.Group(); roadBase(g, { cab: M.busY, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.busY, -1.2, 1.2, 0); [1, -1].forEach(sd => box(g, 5.0, .3, .06, M.busY, -1.2, 1.42, sd * 1.14));
    for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) for (let k = 0; k < 6; k++) { const c = mesh(new THREE.CylinderGeometry(.04, .2, .62, 14), k % 2 ? M.orange : M.orange, -.3 - a * .62, 1.6 + k * .11, -.35 + b * .6); g.add(c); if (k === 5) g.add(mesh(new THREE.CylinderGeometry(.09, .125, .12, 14), M.white, -.3 - a * .62, 1.65 + k * .11, -.35 + b * .6)); }
    box(g, .12, 2.6, .12, M.steel, -2.4, 2.55, 1.0); box(g, .12, 2.6, .12, M.steel, -2.4, 2.55, -1.0); box(g, .12, .12, 2.1, M.steel, -2.4, 3.8, 0);
    const bd = new THREE.Group(); bd.position.set(-3.5, 2.5, 0); g.add(bd); box(bd, .1, 2.0, 2.3, M.busY, 0, 0, 0); [.6, -.6].forEach(r => { const x = box(bd, .06, 2.5, .22, M.busY, -.06, 0, 0); x.rotation.x = r; }); for (let i = 0; i < 6; i++) { box(bd, .11, .32, .3, i % 2 ? M.white : M.red2, 0, -.84 + i * .34, 1.0); box(bd, .11, .32, .3, i % 2 ? M.red2 : M.white, 0, -.84 + i * .34, -1.0); }
    const lamps = []; [[.75, .9], [.75, -.9], [-.75, .9], [-.75, -.9], [0, .9], [0, -.9], [.75, 0], [-.75, 0]].forEach(q => lamps.push(cyl(bd, .1, .05, M.amber, -.08, q[0], q[1], 'x')));
    const arm = new THREE.Group(); arm.position.set(-2.4, 3.86, 0); g.add(arm); box(arm, .14, .14, 3.4, M.red2, 0, 0, 1.2); const car2 = new THREE.Group(); arm.add(car2); box(car2, .3, .24, .3, M.busY, 0, -.1, 0); const drp = new THREE.Group(); car2.add(drp); cyl(drp, .04, 1.0, M.steel, 0, -.6, 0, 'y'); box(drp, .3, .1, .3, M.red2, 0, -1.12, 0);
    const held = new THREE.Group(); held.position.y = -1.75; drp.add(held); held.add(mesh(new THREE.CylinderGeometry(.04, .2, .62, 14), M.orange, 0, .3, 0)); held.add(mesh(new THREE.CylinderGeometry(.09, .125, .12, 14), M.white, 0, .34, 0)); box(held, .44, .04, .44, M.orange, 0, 0, 0);
    let out = 0; const P = [{ label: 'Arm', v: 0, set(v) { out = v; car2.position.z = .3 + v * 2.3; } }];
    const anim = (t, on) => { const k = on && out > .5 ? (Math.sin(t * 2.2) * .5 + .5) : 0; drp.position.y = -k * 1.0; drp.scale.y = 1; held.visible = !(on && out > .5) || Math.cos(t * 2.2) > -.2; lamps.forEach((m, i) => m.material = on && Math.sin(t * 6 + i) > 0 ? M.lamp : M.amber); };
    return mk(g, P, t => P[0].set(Math.sin(t * .5) > 0 ? 1 : 0), anim);
  };
  BUILD.attenuator = function () { // attenuator truck: a big crush cushion folds down behind it to protect road crews, under a flashing arrow
    const g = new THREE.Group(); roadBase(g, { cab: M.busY, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.busY, -1.2, 1.2, 0); rbox(g, 1.6, .9, 2.1, M.busY, .3, 1.75, 0, .06); rbox(g, 2.2, .5, 2.0, M.steel, -1.9, 1.52, 0, .05); [1, -1].forEach(sd => { for (let i = 0; i < 5; i++) box(g, .5, .16, .02, i % 2 ? M.red2 : M.white, -3.3 + i * .5, 1.2, sd * 1.16); });
    const mast = new THREE.Group(); mast.position.set(-2.3, 1.8, 0); g.add(mast); box(mast, .14, 1.6, .14, M.steel, 0, .8, .7); box(mast, .14, 1.6, .14, M.steel, 0, .8, -.7); const bd = new THREE.Group(); mast.add(bd); const lamps = arrowBoard(bd, 0, 1.3, 0);
    const cu = new THREE.Group(); cu.position.set(-3.75, 1.05, 0); g.add(cu); rbox(cu, 2.7, .95, 2.25, M.busY, -1.4, 0, 0, .08); [1, -1].forEach(sd => { cyl(cu, .09, 2.3, M.blueT, -1.3, .2, sd * 1.14, 'x'); for (let i = 0; i < 4; i++) box(cu, .04, .9, .02, M.seam, -.5 - i * .6, 0, sd * 1.135); }); box(cu, .4, .3, 1.6, M.steel, .05, -.1, 0);
    for (let i = -3; i <= 3; i++) { if (!i) continue; const c = box(cu, .03, .7, .26, i % 2 ? M.red2 : M.white, -2.77, 0, i * .32); c.rotation.x = (i < 0 ? -1 : 1) * .6; } [1, -1].forEach(sd => box(cu, .05, .3, .16, M.red, -2.78, .0, sd * 1.05));
    let dn = 0; const P = [{ label: 'Cushion', v: 1, set(v) { dn = 1 - v; cu.rotation.z = -v * 1.45; } }, { label: 'Board', v: 1, set(v) { bd.position.y = v * 1.0; } }];
    return mk(g, P, t => { P[0].set(Math.sin(t * .5) >= 0 ? 0 : 1); P[1].set(1); }, (t, on) => { const n = Math.floor(t * 3) % 6; lamps.forEach((m, i) => m.material = on && (i < 5 ? i <= n : n >= 4) ? M.lamp : M.amber); });
  };
  BUILD.tug = function () { // pushback tug: low, wide and very heavy, with a tow bar that hooks to a plane's nose wheel
    const g = new THREE.Group(), C = M.busY; [[1.45, 1.02], [1.45, -1.02], [-1.45, 1.02], [-1.45, -1.02]].forEach(q => wheel(g, .6, .5, q[0], q[1]));
    rbox(g, 5.0, .62, 1.5, C, 0, .95, 0, .1); rbox(g, 1.3, .62, 2.6, C, 0, .95, 0, .1); rbox(g, .7, .5, 2.6, C, 2.35, .88, 0, .1); rbox(g, .7, .5, 2.6, C, -2.35, .88, 0, .1); rbox(g, 1.9, .3, 1.5, M.black, -1.3, 1.36, 0, .06); for (let i = 0; i < 5; i++) box(g, 1.6, .03, .04, M.steel, -1.3, 1.52, -.5 + i * .25);
    [1, -1].forEach(sd => { prof(g, [[.72, .98], [.9, 1.5], [2.0, 1.5], [2.18, .98]], .5, C, 0, 0, sd * 1.05, .04); prof(g, [[-2.18, .98], [-2.0, 1.5], [-.9, 1.5], [-.72, .98]], .5, C, 0, 0, sd * 1.05, .04); for (let i = 0; i < 6; i++) box(g, .03, .3, .2, i % 2 ? M.black : M.busY, -2.71, .88, sd * (.15 + i * .2)); box(g, .05, .12, .24, M.lamp, 2.71, .98, sd * 1.0); box(g, .05, .12, .24, M.red, -2.72, 1.08, sd * 1.15); });
    rbox(g, 1.3, 1.0, 1.25, C, .9, 1.75, .55, .08); rbox(g, 1.34, .52, 1.29, M.pane, .9, 1.9, .55, .04); rbox(g, 1.4, .08, 1.35, C, .9, 2.28, .55, .03); [[.28, 1.15], [1.52, 1.15], [.28, -.05], [1.52, -.05]].forEach(q => box(g, .08, .56, .08, C, q[0], 1.9, q[1])); rbox(g, 1.2, .3, 1.0, M.black, .9, 1.4, -.65, .05);
    if (ANC) ANC.cab = { p: g, x: .9, y: 2.32, z: .55, w: 1.1, d: 1.1 }; const bc = cyl(g, .12, .2, M.amber, .9, 2.42, .55, 'y'); rbox(g, .3, .3, .5, M.black, 2.7, .7, 0, .04);
    const bar = new THREE.Group(); bar.position.set(2.8, .7, 0); g.add(bar); for (let i = 0; i < 6; i++) cyl(bar, .08, .5, i % 2 ? M.white : M.red2, .25 + i * .5, 0, 0, 'x'); box(bar, .3, .12, .6, M.steel, 3.1, 0, 0); [1, -1].forEach(sd => { box(bar, .5, .12, .1, M.steel, 3.4, 0, sd * .3); cyl(bar, .16, .1, M.rubber, 1.6, -.18, sd * .2); });
    const P = [{ label: 'Bar', v: 0, set(v) { bar.rotation.z = (1 - v) * 1.25; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .6) + .5))), (t, on) => { bc.material = on && Math.sin(t * 8) > 0 ? M.lamp : M.amber; }, { phys: { body: [-2.6, 2.6, 1.2] } });
  };
  function bag(g, x, y, z, i, ry) { const m = [M.red2, M.blueT, M.green, M.black, M.orange, M.pink][i % 6], b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = ry || 0; rbox(b, .62, .4, .42, m, 0, .2, 0, .06); box(b, .2, .05, .04, M.black, 0, .43, 0); box(b, .64, .03, .44, M.seam, 0, .2, 0); g.add(b); return b; }
  BUILD.baggage = function () { // baggage tug: a small tractor that pulls a train of carts full of suitcases
    const g = new THREE.Group(), C = M.white; [[.75, .62], [.75, -.62], [-.75, .62], [-.75, -.62]].forEach(q => wheel(g, .4, .3, q[0], q[1]));
    rbox(g, 2.5, .5, 1.3, C, 0, .78, 0, .08); rbox(g, 1.0, .5, 1.2, C, .7, 1.2, 0, .1); box(g, .04, .3, .9, M.black, 1.21, 1.2, 0); for (let i = 0; i < 3; i++) box(g, .02, .03, .84, M.chrome, 1.23, 1.1 + i * .1, 0); rbox(g, .16, .2, 1.4, M.black, 1.28, .62, 0, .04); rbox(g, .16, .2, 1.4, M.black, -1.28, .62, 0, .04);
    rbox(g, .5, .16, 1.0, M.black, -.5, 1.1, 0, .04); rbox(g, .14, .6, 1.0, M.black, -.82, 1.38, 0, .04); cyl(g, .03, .5, M.black, .15, 1.45, .25, 'y').rotation.z = -.5; cyl(g, .2, .04, M.black, .05, 1.68, .25, 'x').rotation.z = -.5;
    [[.2, .6], [.2, -.6], [-1.05, .6], [-1.05, -.6]].forEach(q => box(g, .06, 1.35, .06, M.steel, q[0], 1.7, q[1])); rbox(g, 1.6, .08, 1.4, M.blueC, -.42, 2.4, 0, .03); if (ANC) ANC.cab = { p: g, x: -.42, y: 2.44, z: 0, w: 1.3, d: 1.2 };
    [1, -1].forEach(sd => { box(g, .04, .1, .2, M.lamp, 1.22, .9, sd * .45); box(g, .04, .1, .18, M.red, -1.26, .9, sd * .5); box(g, 2.4, .1, .02, M.blueC, 0, .8, sd * .655); }); const bc = cyl(g, .09, .16, M.amber, -.9, 2.52, 0, 'y');
    const curt = []; [-3.6, -6.7].forEach((cx, n) => { const c = new THREE.Group(); c.position.set(cx, 0, 0); g.add(c); [[.95, .6], [.95, -.6], [-.95, .6], [-.95, -.6]].forEach(q => wheel(c, .28, .2, q[0], q[1])); box(c, 2.7, .14, 1.5, M.steel, 0, .62, 0); cyl(c, .04, 1.0, M.steel, 1.8, .5, 0, 'x'); box(c, .06, 1.5, 1.5, M.blueC, -1.32, 1.4, 0);
      [[1.3, .72], [1.3, -.72], [-1.3, .72], [-1.3, -.72]].forEach(q => box(c, .06, 1.5, .06, M.steel, q[0], 1.4, q[1])); rbox(c, 2.8, .08, 1.6, M.blueC, 0, 2.16, 0, .03); for (let i = 0; i < 6; i++) bag(c, -.75 + (i % 3) * .72, .69 + (i > 2 ? .42 : 0), i % 2 ? .25 : -.25, i + n * 2, (i % 3 - 1) * .2); bag(c, 0, 1.11 + .42, 0, n + 3, 1.2);
      [1, -1].forEach(sd => { const k = new THREE.Group(); k.position.set(0, 2.12, sd * .76); c.add(k); box(k, 2.56, 1.4, .03, M.tankS, 0, -.7, 0); for (let i = 1; i < 5; i++) box(k, .02, 1.4, .04, M.seam, -1.28 + i * .51, -.7, 0); curt.push(k); }); });
    const P = [{ label: 'Covers', v: 0, set(v) { curt.forEach(k => k.scale.y = Math.max(.08, 1 - v * .92)); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .6) + .5))), (t, on) => { bc.material = on && Math.sin(t * 8) > 0 ? M.lamp : M.amber; }, { phys: { body: [-1.3, 1.3, .7] } });
  };
  BUILD.belt = function () { // belt loader: a long conveyor belt that tilts up to the plane's cargo hatch and carries the bags in
    const g = new THREE.Group(), C = M.white; [[1.5, .78], [1.5, -.78], [-1.5, .78], [-1.5, -.78]].forEach(q => wheel(g, .4, .3, q[0], q[1]));
    rbox(g, 4.6, .46, 1.8, C, 0, .74, 0, .08); box(g, 4.62, .12, 1.82, M.blueC, 0, .62, 0); rbox(g, .16, .22, 1.9, M.black, 2.34, .6, 0, .04); rbox(g, .16, .22, 1.9, M.black, -2.34, .6, 0, .04);
    rbox(g, .5, .14, .6, M.black, .9, 1.04, .55, .04); rbox(g, .12, .5, .6, M.black, .62, 1.3, .55, .04); cyl(g, .03, .5, M.black, 1.5, 1.2, .55, 'y').rotation.z = -.5; cyl(g, .17, .04, M.black, 1.4, 1.42, .55, 'x').rotation.z = -.5; rbox(g, .5, .3, .5, C, 1.85, 1.05, .55, .05);
    [1, -1].forEach(sd => { box(g, .04, .1, .2, M.lamp, 2.31, .82, sd * .7); box(g, .04, .1, .18, M.red, -2.31, .82, sd * .72); }); const bc = cyl(g, .09, .16, M.amber, -2.0, 1.1, .7, 'y'); if (ANC) ANC.cab = { p: g, x: -1.2, y: 1.0, z: .6, w: .8, d: .6 };
    const bg = new THREE.Group(); bg.position.set(-2.5, 1.12, -.3); g.add(bg); box(bg, 6.6, .16, .9, M.black, 3.3, 0, 0); [1, -1].forEach(sd => { box(bg, 6.7, .26, .06, C, 3.3, .02, sd * .48); box(bg, 6.2, .04, .04, M.busY, 3.3, .5, sd * .5); for (let i = 0; i < 6; i++) box(bg, .04, .5, .04, M.busY, .4 + i * 1.16, .26, sd * .5); }); cyl(bg, .12, .96, M.steel, 0, 0, 0); cyl(bg, .12, .96, M.steel, 6.6, 0, 0); rbox(bg, .3, .16, 1.0, M.rubber, 6.78, 0, 0, .04);
    for (let i = 0; i < 16; i++) box(bg, .03, .02, .84, M.seam, .2 + i * .42, .09, 0); const ram = cyl(bg, .07, 1.3, M.chrome, 3.6, -.6, 0, 'y'), bags = [0, 1, 2, 3].map(i => bag(bg, 0, .08, 0, i + 1, .1 * i));
    let up = 0; const P = [{ label: 'Belt', v: 0, set(v) { up = v; const a = .03 + v * .42; bg.rotation.z = a; ram.rotation.z = -a; ram.scale.y = .2 + v * 1.6; ram.position.y = -.1 - (.2 + v * 1.6) * .65; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .5) + .6))), (t, on) => { bc.material = on && Math.sin(t * 8) > 0 ? M.lamp : M.amber; bags.forEach((b, i) => { const k = on && up > .3 ? ((t * .22 + i / 4) % 1) : i / 4 * .8 + .1; b.position.x = .4 + k * 5.9; }); }, { phys: { body: [-2.3, 2.3, .9] } });
  };
  BUILD.stairs = function () { // passenger stairs truck: a covered stairway on the back of a truck that rises to the plane's door, over the cab
    const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.steel, -1.2, 1.2, 0); box(g, 5.02, .2, 2.32, M.blueC, -1.2, 1.2, 0); legSet(g, [.6, -3.2], { bx: .2, by: .2, bw: 1.2, bm: M.steel, zb: 1.3, zo: 1.75, pr: .24, slide: .6 });
    rbox(g, 1.3, 1.5, 1.9, M.white, .2, 2.0, 0, .06); box(g, 1.32, .3, 1.92, M.blueC, .2, 1.6, 0); [1, -1].forEach(sd => { box(g, .12, .5, .12, M.steel, -3.5, 1.5, sd * .85); box(g, .05, .2, .2, M.red, -3.71, 1.2, sd * .95); });
    const st = new THREE.Group(); st.position.set(-3.5, 1.6, 0); g.add(st); const lvl = [], L = 6.4;
    [1, -1].forEach(sd => { box(st, L, .3, .08, M.white, L / 2, .0, sd * .82); box(st, L, .06, .06, M.steel, L / 2, 1.05, sd * .82); box(st, L, .5, .03, M.blueC, L / 2, .5, sd * .83); for (let i = 0; i <= 6; i++) box(st, .05, 1.05, .05, M.steel, i * L / 6, .52, sd * .82); });
    for (let i = 0; i < 15; i++) { const sp = new THREE.Group(); sp.position.set(.25 + i * .42, .04, 0); st.add(sp); box(sp, .44, .05, 1.58, i % 2 ? M.steel : M.tankS, 0, 0, 0); box(sp, .03, .05, 1.58, M.busY, .21, .01, 0); lvl.push(sp); }
    const top = new THREE.Group(); top.position.set(L, 0, 0); st.add(top); lvl.push(top); box(top, 1.5, .1, 1.9, M.steel, .7, .04, 0); box(top, .12, .1, 1.9, M.rubber, 1.5, .04, 0); [1, -1].forEach(sd => { [0, 1.4].forEach(x => box(top, .06, 2.0, .06, M.white, x, 1.05, sd * .92)); box(top, 1.4, .9, .04, M.blueC, .7, .5, sd * .93); box(top, 1.4, .05, .05, M.steel, .7, 1.05, sd * .93); }); rbox(top, 1.7, .1, 2.0, M.white, .7, 2.1, 0, .04);
    const post = new THREE.Group(); post.position.set(3.6, 0, 0); st.add(post); lvl.push(post); [1, -1].forEach(sd => cyl(post, .08, 1.9, M.chrome, 0, -.95, sd * .7, 'y'));
    const P = [{ label: 'Stairs', v: 0, set(v) { const a = .36 + v * .1; st.rotation.z = a; lvl.forEach(q => q.rotation.z = -a); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .6) + .5))));
  };
  function megaLoad(ld, kind) { // what the mega hauler's trailer carries; the deck top is at y = 1.5 and the deck runs from x = -5.2 to -15.8
    ld.userData.still = true; while (ld.children.length) ld.remove(ld.children[0]); const cx = -10.5, y0 = 1.5;
    if (kind === 'blade') { prof(ld, [[-4.6, y0 + .5], [-5.4, y0 + 2.5], [-9, y0 + 2.75], [-16, y0 + 2.2], [-23.5, y0 + 1.5], [-23.6, y0 + 1.3], [-15, y0 + .8], [-8, y0 + .4]], .55, M.white, 0, 0, 0, .12); cyl(ld, 1.05, .8, M.white, -4.6, y0 + 1.5, 0, 'x'); cyl(ld, 1.1, .12, M.red2, -4.25, y0 + 1.5, 0, 'x');
      [-6.5, -14.5].forEach(x => { box(ld, .5, .5, 2.6, M.busY, x, y0 + .25, 0); [1, -1].forEach(sd => box(ld, .3, 2.6, .16, M.busY, x, y0 + 1.3, sd * .6)); }); box(ld, .1, 1.0, .1, M.steel, -19.5, y0 - .2, 0); [1, -1].forEach(sd => { wheel(ld, .4, .3, -19.5, sd * .7); }); box(ld, 4.2, .2, .5, M.steel, -17.6, y0 - .1, 0); box(ld, .06, .5, .9, M.red2, -23.62, y0 + 1.4, 0); return; }
    if (kind === 'tank') { cyl(ld, 1.55, 9.0, M.white, cx, y0 + 1.85, 0, 'x'); [1, -1].forEach(sd => { const e = mesh(new THREE.SphereGeometry(1.55, 20, 14), M.white, cx + sd * 4.5, y0 + 1.85, 0); e.scale.x = .5; ld.add(e); }); [-2.6, 0, 2.6].forEach(dx => { cyl(ld, 1.58, .22, M.blueC, cx + dx, y0 + 1.85, 0, 'x'); prof(ld, [[cx + dx - .5, y0], [cx + dx - .35, y0 + .9], [cx + dx + .35, y0 + .9], [cx + dx + .5, y0]], 2.4, M.steel, 0, 0, 0, .02); });
      cyl(ld, .3, .5, M.steel, cx + 1.5, y0 + 3.5, 0, 'y'); cyl(ld, .4, .08, M.steel, cx + 1.5, y0 + 3.78, 0, 'y'); cyl(ld, .22, .4, M.steel, cx - 2, y0 + 3.45, 0, 'y'); for (let i = 0; i < 5; i++) box(ld, .06, .5, .06, M.steel, cx - 3.5 + i * .5, y0 + 3.55, .5); box(ld, 2.2, .05, .06, M.steel, cx - 2.5, y0 + 3.8, .5); return; }
    if (kind === 'house') { rbox(ld, 7.2, 2.7, 2.9, M.white, cx, y0 + 1.5, 0, .04); prof(ld, [[cx - 3.9, y0 + 2.8], [cx, y0 + 4.5], [cx + 3.9, y0 + 2.8]], 3.3, M.roof, 0, 0, 0, .04); box(ld, .6, .9, .6, M.brick, cx - 2, y0 + 4.2, .5); [1, -1].forEach(sd => { box(ld, .9, 1.7, .05, M.red2, cx + 2.2, y0 + 1.0, sd * 1.46); [-2.2, 0].forEach(dx => { box(ld, 1.1, 1.0, .05, M.pane, cx + dx, y0 + 1.6, sd * 1.46); box(ld, 1.2, .08, .08, M.white, cx + dx, y0 + 1.6, sd * 1.48); box(ld, .08, 1.0, .08, M.white, cx + dx, y0 + 1.6, sd * 1.48); }); });
      [-3.2, 3.2].forEach(dx => box(ld, .3, .3, 3.3, M.steel, cx + dx, y0 + .1, 0)); box(ld, 7.6, .16, .3, M.steel, cx, y0 + .1, 1.2); box(ld, 7.6, .16, .3, M.steel, cx, y0 + .1, -1.2); return; }
    rbox(ld, 6.4, 2.7, 2.5, M.tankS, cx, y0 + 1.5, 0, .1); [1, -1].forEach(sd => { for (let i = 0; i < 9; i++) box(ld, .5, 2.0, .12, M.seam, cx - 2.4 + i * .6, y0 + 1.4, sd * 1.38); }); [-1.6, 0, 1.6].forEach(dx => { cyl(ld, .16, 1.0, M.brick, cx + dx, y0 + 3.3, .3, 'y'); for (let k = 0; k < 4; k++) cyl(ld, .26, .06, M.white, cx + dx, y0 + 3.0 + k * .2, .3, 'y'); }); // a transformer for a power station
    cyl(ld, .5, 1.6, M.tankS, cx + 1.8, y0 + 3.3, -.6, 'x'); rbox(ld, 1.0, 1.4, 1.6, M.steel, cx + 3.7, y0 + .85, 0, .05); [-2.6, 2.6].forEach(dx => [1, -1].forEach(sd => strut(ld, [cx + dx, y0 + 2.7, sd * 1.2], [cx + dx * 1.5, y0 + .05, sd * 1.4], .035, M.black)));
  }
  BUILD.megahauler = function () { // mega hauler: a four-axle heavy tractor with a ballast box, pulling a platform trailer on rows and rows of wheels
    const g = new THREE.Group(); roadBase(g, { cab: M.red2, axles: [2.35, .9, -1.2, -2.4], len: 6.0 }); rbox(g, 2.9, 1.5, 2.3, M.busY, -1.2, 2.0, 0, .08); box(g, 2.96, .16, 2.36, M.black, -1.2, 1.3, 0); box(g, 2.96, .1, 2.36, M.black, -1.2, 2.72, 0);
    [1, -1].forEach(sd => { for (let k = 0; k < 7; k++) { const st = box(g, .18, 1.2, .02, M.black, -2.4 + k * .4, 2.0, sd * 1.16); st.rotation.z = -.5; } cyl(g, .08, 2.4, M.chrome, .15, 2.6, sd * .95, 'y'); beacon(g, 2.2, 3.1, sd * .7); box(g, .5, .5, .3, M.steel, -3.0, 1.4, sd * .7); });
    rbox(g, .3, 1.1, 2.3, M.steel, 3.85, 1.2, 0, .06); [.6, 1.0, 1.4].forEach(y => box(g, .1, .08, 2.2, M.black, 4.0, y, 0)); box(g, .5, .2, .4, M.black, -3.3, 1.0, 0);
    const tr = new THREE.Group(); g.add(tr); strut(tr, [-3.4, 1.0, 0], [-5.3, 1.1, 0], .09, M.steel); strut(tr, [-4.4, 1.05, 0], [-5.3, 1.1, .9], .06, M.steel); strut(tr, [-4.4, 1.05, 0], [-5.3, 1.1, -.9], .06, M.steel);
    for (let i = 0; i < 6; i++) { const x = -6.2 - i * 1.72; [.62, 1.28].forEach(z => [1, -1].forEach(sd => wheel(tr, .45, .34, x, sd * z))); cyl(tr, .08, 2.9, M.steel, x, .45, 0); box(tr, .5, .5, 2.4, M.black, x, .85, 0); }
    const dk = new THREE.Group(); tr.add(dk); box(dk, 10.8, .4, 3.0, M.red2, -10.5, 1.3, 0); box(dk, 10.84, .1, 3.04, M.busY, -10.5, 1.12, 0); for (let i = 0; i < 12; i++) [1, -1].forEach(sd => box(dk, .5, .2, .02, i % 2 ? M.white : M.red, -15.5 + i * .9, 1.36, sd * 1.52)); rbox(dk, 1.0, .9, 1.8, M.steel, -5.5, 1.95, 0, .05); cyl(dk, .12, .5, M.black, -5.5, 2.6, .5, 'y');
    box(dk, .1, .5, 2.8, M.busY, -15.95, 1.5, 0); [1, -1].forEach(sd => { box(dk, .06, .2, .3, M.red, -15.96, 1.2, sd * 1.2); beacon(dk, -15.7, 1.52, sd * 1.3); });
    const ld = new THREE.Group(); dk.add(ld); g.userData.load = ld; megaLoad(ld, '');
    const P = [{ label: 'Deck', v: 0, set(v) { dk.position.y = v * .4; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.sin(t * .6)) ));
  };
  function lowLoad(dz, kind) { // what rides on the lowboy's deck; the deck is 6.6 long and 2.6 wide, with its top at y = 0 here and its middle at x = 0
    dz.userData.still = true; while (dz.children.length) dz.remove(dz.children[0]); const tracks = (len) => [1, -1].forEach(sd => { rbox(dz, len, .8, .55, M.track, 0, .4, sd * .95, .3); for (let i = 0; i < 5; i++) cyl(dz, .22, .58, M.steel, -len / 2 + .5 + i * (len - 1) / 4, .32, sd * .95); });
    if (kind === 'excavator') { tracks(3.8); cyl(dz, .7, .25, M.black, 0, .95, 0, 'y'); rbox(dz, 3.0, 1.0, 2.2, M.orange, -.3, 1.6, 0, .1); rbox(dz, 1.3, 1.3, 1.0, M.orange, .5, 2.3, .55, .06); rbox(dz, 1.34, .8, 1.04, M.pane, .5, 2.45, .55, .03); rbox(dz, 1.2, .5, 2.1, M.black, -1.4, 2.3, 0, .08);
      prof(dz, [[.6, 1.9], [1.6, 3.3], [2.7, 2.6], [2.9, 2.3], [2.5, 2.2], [1.7, 2.8], [1.0, 1.8]], .42, M.orange, 0, 0, -.45, .03); prof(dz, [[2.6, 2.6], [3.0, 2.5], [3.15, .9], [2.85, .9]], .32, M.orange, 0, 0, -.45, .03); prof(dz, [[2.7, 1.0], [3.2, 1.0], [3.3, .25], [2.5, .2], [2.4, .6]], .8, M.steel, 0, 0, -.45, .03); cyl(dz, .07, 1.4, M.chrome, 1.7, 2.5, -.45, 'x').rotation.z = -.9; return; }
    if (kind === 'roller') { cyl(dz, .85, 2.1, M.drum, 1.5, .85, 0); [1, -1].forEach(sd => { box(dz, .5, .9, .12, M.yellow, 1.5, 1.2, sd * 1.12); wheel(dz, .75, .6, -1.5, sd * .8); }); rbox(dz, 2.6, 1.0, 1.9, M.yellow, -.6, 1.7, 0, .1); box(dz, 2.4, .2, 2.3, M.yellow, 1.3, 1.75, 0); rbox(dz, 1.2, .25, 1.4, M.black, -.5, 2.35, 0, .05); rbox(dz, .25, .7, 1.3, M.black, -1.05, 2.7, 0, .05); [[.3, .8], [.3, -.8], [-1.4, .8], [-1.4, -.8]].forEach(q => box(dz, .08, 1.3, .08, M.black, q[0], 2.9, q[1])); rbox(dz, 2.1, .1, 2.0, M.yellow, -.55, 3.58, 0, .04); cyl(dz, .03, .5, M.black, .1, 2.6, 0, 'y'); return; }
    if (kind === 'boat') { [-1.8, 1.4].forEach(x => { box(dz, .3, .2, 2.4, M.steel, x, .1, 0); [1, -1].forEach(sd => { const b = box(dz, .3, 1.1, .2, M.steel, x, .65, sd * .95); b.rotation.x = sd * .35; }); }); prof(dz, [[-3.1, 1.9], [-3.0, .9], [-1.0, .45], [1.8, .5], [3.2, 1.3], [3.6, 1.95]], 2.2, M.white, 0, 0, 0, .25); prof(dz, [[-3.12, 1.6], [-3.05, 1.2], [3.3, 1.45], [3.5, 1.75]], 2.26, M.blueC, 0, 0, 0, .25); box(dz, 6.2, .08, 2.0, M.wood, .1, 1.98, 0);
      rbox(dz, 2.2, 1.1, 1.6, M.white, -.3, 2.55, 0, .1); rbox(dz, 2.24, .5, 1.64, M.pane, -.3, 2.7, 0, .04); rbox(dz, 2.5, .1, 1.8, M.blueC, -.3, 3.15, 0, .04); cyl(dz, .03, 1.2, M.steel, -.3, 3.7, 0, 'y'); box(dz, .4, .25, .02, M.red2, -.52, 4.15, 0); [1, -1].forEach(sd => { for (let i = 0; i < 5; i++) box(dz, .04, .4, .04, M.chrome, 1.2 + i * .5, 2.2, sd * (.95 - i * .12)); }); cyl(dz, .3, .3, M.black, -3.2, 1.0, 0, 'x'); return; }
    if (kind === 'pipes') { [[-1.6, .85, .0], [-1.6, .85, 0]].slice(0, 1); [[0, .72, -.62], [0, .72, .62], [0, 1.82, 0]].forEach(q => { const o = mesh(new THREE.CylinderGeometry(.6, .6, 5.6, 24, 1, true), M.concrete, q[0], q[1], q[2]); o.rotation.z = Math.PI / 2; o.material.side = THREE.DoubleSide; dz.add(o); [1, -1].forEach(sd => { const r = mesh(new THREE.RingGeometry(.46, .6, 24), M.concrete, q[0] + sd * 2.8, q[1], q[2]); r.rotation.y = sd * Math.PI / 2; dz.add(r); const c = mesh(new THREE.CylinderGeometry(.46, .46, 5.58, 20, 1, true), M.seam, q[0], q[1], q[2]); c.rotation.z = Math.PI / 2; c.material.side = THREE.DoubleSide; dz.add(c); }); });
      [-2.0, 0, 2.0].forEach(x => { box(dz, .2, .12, 2.5, M.wood, x, .06, 0); [1, -1].forEach(sd => { const w = box(dz, .2, .3, .3, M.wood, x, .2, sd * 1.15); w.rotation.x = sd * .6; }); box(dz, .08, .03, 2.6, M.orange, x, 2.44, 0); [1, -1].forEach(sd => box(dz, .08, 2.3, .03, M.orange, x, 1.25, sd * 1.25)); }); return; }
    tracks(3.6); rbox(dz, 2.9, .8, 1.5, M.yellow, .1, 1.1, 0, .08); rbox(dz, 1.4, .6, 1.2, M.yellow, .9, 1.75, 0, .08); rbox(dz, 1.3, 1.2, 1.4, M.yellow, -.6, 2.05, 0, .06); rbox(dz, 1.34, .7, 1.44, M.pane, -.6, 2.2, 0, .03); rbox(dz, 1.5, .08, 1.6, M.black, -.6, 2.7, 0, .02); cyl(dz, .06, .7, M.black, 1.1, 2.35, .35, 'y');
    prof(dz, [[2.2, .1], [2.5, .5], [2.45, 1.3], [2.2, 1.35], [2.3, .7]], 2.7, M.steel, 0, 0, 0, .03); [1, -1].forEach(sd => strut(dz, [.8, .9, sd * 1.05], [2.25, .6, sd * 1.05], .07, M.yellow));
  }
  BUILD.lowboy = function () { // lowboy: a semi tractor with a trailer whose deck drops close to the road, carrying a bulldozer; the ramps at the back fold down
    const g = new THREE.Group(); roadBase(g, { cab: M.orange, axles: [2.35, -.4, -1.5], len: 4.6 }); rbox(g, 1.3, 1.9, 2.2, M.orange, .85, 2.1, 0, .1); [1, -1].forEach(sd => cyl(g, .07, 2.6, M.chrome, 1.42, 2.5, sd * .86, 'y')); box(g, 1.4, .1, 1.2, M.black, -.95, 1.15, 0);
    const tr = new THREE.Group(); g.add(tr); box(tr, 3.4, .34, 2.3, M.black, -2.1, 1.42, 0); box(tr, 3.0, .1, 2.34, M.busY, -2.2, 1.62, 0); prof(tr, [[-3.2, 1.6], [-3.2, .5], [-4.4, .5], [-3.9, 1.6]], 2.3, M.black, 0, 0, 0, .03);
    box(tr, 6.6, .24, 2.6, M.black, -7.1, .62, 0); for (let i = 0; i < 9; i++) box(tr, .68, .06, 2.5, M.wood, -4.2 - i * .72, .77, 0); prof(tr, [[-10.4, .5], [-10.9, 1.3], [-13.6, 1.3], [-13.6, .95], [-10.4, .5]], 2.6, M.black, 0, 0, 0, .03); for (let i = 0; i < 4; i++) box(tr, .62, .05, 2.5, M.wood, -11.25 - i * .66, 1.33, 0);
    [-11.0, -12.1, -13.2].forEach(x => { [.85, 1.2].forEach(z => [1, -1].forEach(sd => wheel(tr, .45, .32, x, sd * z))); cyl(tr, .08, 2.3, M.steel, x, .45, 0); });
    [1, -1].forEach(sd => { for (let i = 0; i < 8; i++) box(tr, .4, .14, .02, i % 2 ? M.white : M.red, -4.3 - i * .8, .62, sd * 1.31); box(tr, .06, .16, .3, M.red, -13.62, 1.1, sd * 1.05); }); box(tr, .05, .4, 2.0, M.busY, -13.64, .7, 0);
    const ramps = [1, -1].map(sd => { const r = new THREE.Group(); r.position.set(-13.6, 1.3, sd * .8); tr.add(r); box(r, 2.4, .1, .7, M.steel, -1.2, 0, 0); for (let i = 0; i < 6; i++) box(r, .08, .13, .7, M.black, -.3 - i * .38, 0, 0); return r; });
    const dz = new THREE.Group(); dz.position.set(-7.2, .8, 0); tr.add(dz); g.userData.load = dz; lowLoad(dz, ''); [1, -1].forEach(sd => { strut(tr, [-5.2, 1.75, sd * .9], [-4.2, .85, sd * 1.25], .03, M.black); strut(tr, [-9.0, 1.75, sd * .9], [-10.0, .85, sd * 1.25], .03, M.black); });
    const P = [{ label: 'Ramps', v: 0, set(v) { ramps.forEach(r => r.rotation.z = -1.45 + v * 1.9); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .6) + .5))));
  };
  BUILD.mobilecrane = function () { // mobile crane: a five-axle carrier with a low cab, a turning top with its own cab, and a boom that slides out like a telescope
    const g = new THREE.Group(), Y = M.yellow, D = M.yellowD; [3.5, 2.2, -1.7, -2.95, -4.2].forEach(x => { [1, -1].forEach(sd => wheel(g, .62, .5, x, sd * 1.02)); cyl(g, .1, 2.0, M.steel, x, .62, 0); });
    rbox(g, 10.6, .62, 2.4, Y, -.7, 1.15, 0, .08); box(g, 10.62, .1, 2.42, M.black, -.7, .86, 0); [1, -1].forEach(sd => { prof(g, [[1.4, .95], [1.6, 1.5], [4.2, 1.5], [4.3, .95]], .2, D, 0, 0, sd * 1.16, .02); prof(g, [[-4.95, .95], [-4.8, 1.5], [-1.0, 1.5], [-.85, .95]], .2, D, 0, 0, sd * 1.16, .02); for (let i = 0; i < 4; i++) { const st = box(g, .02, .5, .16, i % 2 ? M.white : M.red2, 5.38, 1.2, sd * (.55 + i * .17)); st.rotation.x = sd * .6; } box(g, .05, .14, .3, M.lamp, 5.38, 1.55, sd * .95); box(g, .05, .2, .2, M.red, -6.02, 1.2, sd * 1.0); beacon(g, 4.5, 2.5, sd * 1.0); strut(g, [5.0, 1.9, sd * 1.25], [5.2, 2.0, sd * 1.5], .02, M.black); box(g, .06, .3, .2, M.black, 5.22, 2.1, sd * 1.52); });
    rbox(g, 1.9, 1.75, 2.5, Y, 4.4, 1.55, 0, .1); box(g, 1.92, .12, 2.52, M.black, 4.4, .78, 0); box(g, .05, .6, 2.2, M.pane, 5.36, 2.05, 0); box(g, .08, .62, .08, Y, 5.37, 2.05, 0); [1, -1].forEach(sd => { box(g, 1.15, .58, .04, M.pane, 4.65, 2.05, sd * 1.255); box(g, .02, 1.2, .03, M.seam, 4.0, 1.75, sd * 1.255); box(g, .02, 1.2, .03, M.seam, 5.2, 1.5, sd * 1.255); box(g, .16, .05, .04, M.chrome, 4.2, 1.6, sd * 1.26); box(g, .5, .08, .3, M.steel, 4.6, .85, sd * 1.3); }); rbox(g, .3, .4, 2.5, M.black, 5.5, .9, 0, .06); if (ANC) ANC.cab = { p: g, x: 4.4, y: 2.46, z: 0, w: 1.6, d: 2.2 };
    [1.1, -5.3].forEach(x => box(g, .4, .34, 2.4, D, x, 1.0, 0)); legSet(g, [1.1, -5.3], { bx: .3, by: .26, bw: 1.6, bm: D, zb: 1.5, zo: 2.5, pr: .34, slide: 1.2 });
    const up = new THREE.Group(); up.position.set(-2.6, 1.46, 0); g.add(up); cyl(up, 1.0, .22, M.steel, 0, .11, 0, 'y'); rbox(up, 4.4, .3, 2.3, Y, -.6, .37, 0, .06); rbox(up, 2.6, 1.0, 1.2, Y, -.9, 1.0, -.55, .1); for (let i = 0; i < 5; i++) box(up, .04, .7, .02, M.black, -1.9 + i * .45, 1.0, -1.16);
    rbox(up, 1.0, 1.5, 2.6, M.black, -3.0, 1.1, 0, .12); box(up, .04, .3, 2.2, M.busY, -3.52, .7, 0); cyl(up, .5, 1.0, M.black, -1.9, 1.2, .5); cyl(up, .58, .06, M.steel, -1.9, 1.2, 1.0); cyl(up, .58, .06, M.steel, -1.9, 1.2, 0);
    opCab(up, 1.3, 1.4, .95, 1.0, .52, .85, Y);
    const boom = new THREE.Group(); boom.position.set(-1.9, 2.1, -.15); up.add(boom); rbox(boom, 6.6, .8, .8, Y, 3.3, 0, 0, .08); for (let i = 0; i < 7; i++) box(boom, .05, .82, .82, D, .6 + i * .9, 0, 0); ram(boom, [1.2, -1.3, 0], [3.4, -.42, 0], .16);
    const s2 = new THREE.Group(); boom.add(s2); rbox(s2, 5.9, .62, .62, D, 2.95, 0, 0, .06); const s3 = new THREE.Group(); boom.add(s3); rbox(s3, 5.6, .46, .46, Y, 2.8, 0, 0, .05); box(s3, .5, .62, .56, M.black, 5.75, -.06, 0); cyl(s3, .2, .6, M.steel, 5.85, -.3, 0);
    [1, -1].forEach(sd => { for (let i = 0; i < 3; i++) box(boom, .5, .3, .02, i % 2 ? M.white : M.red2, 5.0 + i * .5, 0, sd * .41); });
    const hk = new THREE.Group(); s3.add(hk); hk.position.set(5.85, -.4, 0); const cg = new THREE.CylinderGeometry(.03, .03, 1, 8); cg.translate(0, -.5, 0); const cable = mesh(cg, M.black); hk.add(cable);
    const blk = new THREE.Group(); hk.add(blk); g.userData.tool = rbox(blk, .5, .6, .3, M.red2, 0, -.28, 0, .08); const hook = mesh(new THREE.TorusGeometry(.2, .055, 8, 18, Math.PI * 1.4), M.steel, 0, -.78, 0); hook.rotation.z = Math.PI * .8; blk.add(hook);
    const cr = { a: .3, e: 0, l: .3, go() { boom.rotation.z = cr.a; s2.position.x = 1.0 + cr.e * 4.9; s3.position.x = 1.7 + cr.e * 9.6; hk.rotation.z = -cr.a; const tip = s3.position.x + 5.85, L = .7 + cr.l * Math.max(.4, 3.4 + tip * Math.sin(cr.a) - 1.9); cable.scale.y = L; blk.position.y = -L; } };
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * Math.PI * 2; } }, { label: 'Boom', v: .25, set(v) { cr.a = .1 + v * 1.15; cr.go(); } }, { label: 'Extend', v: 0, set(v) { cr.e = v; cr.go(); } }, { label: 'Hook', v: .3, set(v) { cr.l = v; cr.go(); } }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .25) * .06); P[1].set(.45 + Math.sin(t * .5) * .25); P[2].set(Math.max(0, Math.sin(t * .4 - .5)) * .8); P[3].set(.35 + Math.sin(t * .8) * .2); });
  };
  BUILD.citybus = function () { // city bus: long, low and flat-fronted, with big windows and two sliding doors on the kerb side
    const g = new THREE.Group(), C = M.white, B = M.blueC; if (ANC) ANC.cab = { p: g, x: 0, y: 3.42, z: 0, w: 6, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .52, .36, 3.3, sd * 1.05); wheel(g, .52, .3, -3.0, sd * .88); wheel(g, .52, .3, -3.0, sd * 1.18); });
    rbox(g, 11.0, 2.75, 2.55, C, 0, 2.0, 0, .14); box(g, 11.02, .5, 2.57, B, 0, .95, 0); box(g, 11.02, .12, 2.57, B, 0, 3.05, 0); rbox(g, 3.2, .3, 1.6, C, -2.6, 3.5, 0, .1); rbox(g, 1.6, .25, 1.4, M.tankS, 2.4, 3.47, 0, .08);
    rbox(g, .1, 1.5, 2.3, M.pane, 5.48, 2.2, 0, .04); box(g, .08, .34, 1.7, M.black, 5.5, 3.12, 0); box(g, .05, .22, 1.3, M.amber, 5.54, 3.12, 0); rbox(g, .3, .3, 2.5, M.black, 5.5, .85, 0, .06); rbox(g, .25, .3, 2.5, M.black, -5.5, .85, 0, .06); box(g, .08, .9, 2.0, M.pane, -5.5, 2.4, 0); for (let i = 0; i < 4; i++) box(g, .06, .05, 1.6, M.steel, 5.75, 1.0 + i * .14, 0);
    [1, -1].forEach(sd => { box(g, 9.2, 1.1, .04, M.pane, -.4, 2.45, sd * 1.285); for (let i = 0; i < 8; i++) box(g, .08, 1.1, .05, C, -4.6 + i * 1.2, 2.45, sd * 1.29); box(g, .06, .16, .3, M.lamp, 5.5, 1.4, sd * .95); box(g, .06, .3, .2, M.red, -5.52, 1.5, sd * 1.0); strut(g, [5.3, 2.9, sd * 1.25], [5.55, 2.7, sd * 1.55], .025, M.black); box(g, .06, .5, .22, M.black, 5.57, 2.5, sd * 1.57);
      prof(g, [[2.6, .95], [2.75, 1.55], [3.85, 1.55], [4.0, .95]], .1, M.black, 0, 0, sd * 1.25, .01); prof(g, [[-3.7, .95], [-3.55, 1.55], [-2.45, 1.55], [-2.3, .95]], .1, M.black, 0, 0, sd * 1.25, .01); });
    const drs = [[4.4, 1], [.2, 1]].map(q => { box(g, 1.3, 2.1, .04, M.black, q[0], 1.85, 1.305); const a = box(g, .62, 2.05, .05, M.pane, q[0] - .32, 1.85, 1.335), b = box(g, .62, 2.05, .05, M.pane, q[0] + .32, 1.85, 1.335); [a, b].forEach(m => box(g, .04, 2.05, .06, B, m.position.x, 1.85, 1.345).userData.dr = m); return [a, b, q[0]]; }), frames = g.children.filter(c => c.userData.dr);
    const P = [{ label: 'Doors', v: 0, set(v) { drs.forEach(d => { d[0].position.x = d[2] - .32 - v * .6; d[1].position.x = d[2] + .32 + v * .6; }); frames.forEach(f => f.position.x = f.userData.dr.position.x); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))));
  };
  const PM = {}; // colours for the people in Vanny's story
  function person(who, o) { // 'eli': Elijah as he looks in the rest of the game (black spiky hair, glasses, red shirt, orange vest); 'angie': the grown-up who drives. Faces +x. o.sit: sitting, with the hips at the origin; standing: feet at the origin
    o = o || {}; const c = (h, q) => PM[h] || (PM[h] = std(h, q == null ? .8 : q, 0)), kid = who === 'eli', g = new THREE.Group(), SK = c(kid ? 0xb5723c : 0xb8794a), HR = c(kid ? 0x101014 : 0x2a1710, .5), TOPC = c(kid ? 0xc62828 : 0x1f8a8a), LEG = c(kid ? 0x33415c : 0x2f4a78), SH = c(0x22252b), k = kid ? 1 : 1.32, hw = kid ? .165 : .18, L = kid ? .46 : .84, T = kid ? .4 : .58, hip = o.sit ? 0 : L;
    [1, -1].forEach(s => { const z = s * hw * .5; if (o.sit) { rbox(g, L * .52, .13 * k, .13 * k, LEG, L * .26, .07, z, .05); rbox(g, .12 * k, L * .5, .12 * k, LEG, L * .5, -L * .2, z, .04); rbox(g, .21 * k, .08, .11 * k, SH, L * .5 + .04, -L * .46, z, .03); } else { rbox(g, .13 * k, L, .13 * k, LEG, 0, L / 2 + .03, z, .05); rbox(g, .23 * k, .09, .12 * k, SH, .04, .045, z, .03); } });
    rbox(g, .2 * k, T, hw * 2, TOPC, 0, hip + T / 2 + .02, 0, .07); const sh = hip + T, hy = sh + (kid ? .2 : .235), R = kid ? .185 : .16; cyl(g, .05 * k, .12, SK, 0, sh + .04, 0, 'y');
    if (kid) { const V = c(0xf26a1b), Y = c(0xf6b416, .5); [1, -1].forEach(s => { box(g, .218, T * .94, .115, V, 0, hip + T / 2 + .02, s * .112); box(g, .226, .045, .118, Y, 0, hip + .13, s * .112); box(g, .226, .3, .03, Y, 0, hip + T - .15, s * .112); }); }
    const arms = [1, -1].map(s => { const a = new THREE.Group(); a.position.set(0, sh - .05, s * (hw + .035)); g.add(a); const len = T * .82; rbox(a, .1 * k, len * .62, .1 * k, TOPC, 0, -len * .28, 0, .04); rbox(a, .08 * k, len * .5, .08 * k, kid ? TOPC : SK, 0, -len * .72, 0, .035); a.add(mesh(new THREE.SphereGeometry(.055 * k, 14, 10), SK, 0, -len - .02, 0)); return a; });
    const h = new THREE.Group(); h.position.set(0, hy, 0); g.add(h); const sk = mesh(new THREE.SphereGeometry(R, 26, 20), SK); sk.scale.set(.94, 1.0, .96); h.add(sk); [1, -1].forEach(s => { const e = mesh(new THREE.SphereGeometry(R * .2, 12, 10), SK, -.01, -.01, s * R * .97); e.scale.set(.7, 1.1, .6); h.add(e); });
    const cap = mesh(new THREE.SphereGeometry(R * 1.07, 26, 14, 0, Math.PI * 2, 0, Math.PI * .5), HR, -R * .08, R * .12, 0); cap.rotation.z = .28; h.add(cap); const back = mesh(new THREE.SphereGeometry(R * 1.05, 20, 16), HR, -R * .16, R * .06, 0); back.scale.set(.93, kid ? .92 : 1.0, 1); h.add(back);
    if (o.hat) { const d = mesh(new THREE.SphereGeometry(R * 1.2, 24, 12, 0, Math.PI * 2, 0, Math.PI * .5), M.yellow, -R * .04, R * .34, 0); d.scale.y = .88; h.add(d); const br = cyl(h, R * 1.24, .02, M.yellow, R * .12, R * .36, 0, 'y'); br.scale.z = 1; box(h, R * 1.5, .02, R * .16, M.yellowD, -R * .02, R * 1.38, 0); }
    if (kid) { for (let i = 0; i < 7; i++) { const a = (i - 3) * .3, sp = mesh(new THREE.ConeGeometry(R * .2, R * .5, 7), HR, Math.cos(a) * R * .88, R * .66, Math.sin(a) * R * .93); sp.rotation.set(0, -a, 0); sp.rotateZ(Math.PI * .94); h.add(sp); } if (!o.hat) for (let i = 0; i < 9; i++) { const a = i * 2.4, q = R * (.25 + .5 * ((i * 5) % 9) / 9), sp = mesh(new THREE.ConeGeometry(R * .2, R * .42, 6), HR, Math.cos(a) * q - R * .1, R * 1.12 - q * .22, Math.sin(a) * q); sp.rotation.set(Math.sin(a) * .5, 0, -Math.cos(a) * .5); h.add(sp); } }
    else { [1, -1].forEach(s => { const lk = mesh(new THREE.SphereGeometry(1, 14, 12), HR, -R * .1, -R * .55, s * R * .9); lk.scale.set(R * .5, R * 1.25, R * .3); h.add(lk); const fr = mesh(new THREE.SphereGeometry(1, 14, 10), HR, R * .58, R * .68, s * R * .42); fr.scale.set(R * .42, R * .26, R * .55); fr.rotation.x = s * .5; h.add(fr); }); const bk = mesh(new THREE.SphereGeometry(1, 16, 12), HR, -R * .72, -R * .6, 0); bk.scale.set(R * .5, R * 1.45, R * .95); h.add(bk); }
    const f = R * .94, BK = c(0x15151a, .4), EY = c(0x1c120b, .2), WH = c(0xffffff, .4); [1, -1].forEach(s => { const z = s * R * .4, x = Math.sqrt(f * f - z * z); const w = mesh(new THREE.SphereGeometry(R * .17, 14, 10), WH, x - R * .07, R * .02, z); w.scale.set(.5, 1, 1); h.add(w); const e = mesh(new THREE.SphereGeometry(R * .11, 12, 10), EY, x + R * .01, R * .02, z); e.scale.set(.5, 1.15, 1); h.add(e); h.add(mesh(new THREE.SphereGeometry(R * .035, 8, 6), WH, x + R * .06, R * .07, z + R * .03));
      const br = box(h, .012, R * .07, R * .34, HR, x - R * .02, R * .33, z); br.rotation.x = s * .1; if (kid) { const u = R * .3, v = R * .22, q = new THREE.Group(); q.position.set(x + R * .11, R * .02, z * 1.02); q.rotation.y = -s * .24; h.add(q); [1, -1].forEach(d => { box(q, .016, R * .075, u * 2 + R * .075, BK, 0, d * v, 0); box(q, .016, v * 2, R * .075, BK, 0, 0, d * u); }); strut(h, [x + R * .03, R * .06, z + s * u], [0, R * .06, s * R * .98], R * .035, BK); } });
    if (kid) box(h, .016, R * .07, R * .24, BK, f + R * .1, R * .06, 0); h.add(mesh(new THREE.SphereGeometry(R * .1, 10, 8), SK, f + R * .02, -R * .16, 0)); const mo = mesh(new THREE.TorusGeometry(R * .26, R * .035, 6, 16, Math.PI * .8), c(0x7a2620), f - R * .06, -R * .27, 0); mo.rotation.set(0, Math.PI / 2, 0); mo.rotateZ(Math.PI * 1.1); h.add(mo);
    g.userData.arms = arms; g.userData.head = h; return g;
  }
  BUILD.vanny = function () { // Vanny, the family minivan. The body is one smooth skin worked out from a side outline and a top outline, so it curves the way pressed steel does; windows, lamps and doors are pieces of that same skin. No maker's badge
    const g = new THREE.Group(), C = M.navy; if (ANC) ANC.cab = { p: g, x: -.7, y: 1.97, z: 0, w: 1.7, d: 1.4 };
    const curve = P => { const n = P.length, d = [], t = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0])); for (let i = 0; i < n; i++) t.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])); return x => { x = Math.max(P[0][0], Math.min(P[n - 1][0], x)); let i = 0; while (i < n - 2 && x > P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], u = (x - P[i][0]) / h, a = u * u, b = a * u; return (2 * b - 3 * a + 1) * P[i][1] + (b - 2 * a + u) * h * t[i] + (3 * a - 2 * b) * P[i + 1][1] + (b - a) * h * t[i + 1]; }; };
    const FX = 1.8, RX = -1.56, AR = .475, X0 = -2.5, X1 = 2.58, TOP = curve([[-2.5, 1.74], [-2.3, 1.86], [-1.7, 1.93], [-.7, 1.96], [.2, 1.92], [.7, 1.79], [1.15, 1.55], [1.52, 1.31], [1.9, 1.19], [2.3, 1.05], [2.5, .93], [2.58, .84]]), WID = curve([[-2.5, .9], [-2.2, .96], [-1.5, .99], [1.2, .99], [1.9, .97], [2.3, .89], [2.5, .77], [2.58, .69]]), BELT = curve([[-2.5, 1.3], [-1, 1.25], [1.2, 1.2], [1.52, 1.17], [2.1, 1.0], [2.58, .74]]);
    const LOW = x => { const f = Math.min(Math.abs(x - FX), Math.abs(x - RX)); return f < AR ? .4 + Math.sqrt(AR * AR - f * f) : .3; };
    const row = x => { const T = TOP(x), w = WID(x), b = Math.min(BELT(x), T - .05), lo = LOW(x), h = T - b, tum = Math.min(.2, h * .3), s = lo + (b - lo) * .3, e = Math.min(.09, h * .3); return [[lo, w - .04], [lo + .04, w - .01], [s, w], [lo + (b - lo) * .72, w], [b - .03, w - .015], [b, w - .035], [b + (T - e - b) * .5, w - .04 - tum * .42], [T - e, w - .05 - tum], [T - e * .3, w - .1 - tum], [T, (w - .1 - tum) * .62], [T + .012, 0]]; };
    const at = (x, v) => { const r = row(x), i = Math.min(9, Math.floor(v)), u = v - i; return [r[i][0] + (r[i + 1][0] - r[i][0]) * u, r[i][1] + (r[i + 1][1] - r[i][1]) * u]; };
    const grid = (nu, nv, fn, mat, skip, flip) => { const pos = [], ix = []; for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) pos.push(...fn(i / nu, k / nv)); for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { if (skip && skip((i + .5) / nu, (k + .5) / nv)) continue; const a = i * (nv + 1) + k, b = a + nv + 1; flip ? ix.push(a, b, a + 1, b, b + 1, a + 1) : ix.push(a, a + 1, b, b, a + 1, b + 1); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); q.setIndex(ix); q.computeVertexNormals(); return mesh(q, mat); };
    const IN = std(0x2a2e35, .9, 0), D0 = -1.1, D1 = .08; IN.side = THREE.DoubleSide;
    /* a piece of skin: from x a to x b, from height step v0 to v1 (0 the sill, 5 the bottom of the glass, 7 the roof edge, 10 the middle of the roof), standing out by o. a and b may lean with height */
    const patch = (to, a, b, v0, v1, s, o, mat, n, skip) => { const A = typeof a === 'function' ? a : () => a, B = typeof b === 'function' ? b : () => b, m = grid(n || 14, 12, (i, k) => { const v = v0 + (v1 - v0) * k, x = A(k) + (B(k) - A(k)) * i, p = at(x, v), top = Math.max(0, Math.min(1, (v - 7) / 1.5)); return [x, p[0] + o * top, s * (p[1] + o * (1 - top))]; }, mat, skip, s > 0); to.add(m); return m; };
    const xs = []; for (let i = 0; i <= 150; i++) xs.push(X0 + (X1 - X0) * i / 150); [FX - AR, FX + AR, RX - AR, RX + AR].forEach(q => xs.push(q - .001, q + .001)); xs.push(D0, D1); xs.sort((a, b) => a - b);
    const GL = (x, v) => (v > 5.2 && v < 6.75 && x > D1 + .07 && x < 1.4 - (v - 5.12) / 1.68 * .5) || (v > 8.05 && x > .74 && x < 1.46); /* the front glass is see-through, so there is no panel behind it */
    const vs = []; for (let i = 0; i <= 40; i++) vs.push(i / 4); [1, -1].forEach(s => { g.add(grid(xs.length - 1, 40, (i, k) => { const x = xs[Math.round(i * (xs.length - 1))], p = at(x, vs[Math.round(k * 40)]); return [x, p[0], s * p[1]]; }, C, (i, k) => { const x = xs[Math.floor(i * (xs.length - 1))] + .002, v = k * 10; return (x > D0 && x < D1 && v > .6 && v < 7) || GL(x, v); }, s > 0));
      const ln = grid(120, 40, (i, k) => { const x = X0 + .01 + (1.5 - X0) * i, p = at(x, k * 10), up = k > .75 ? 1 : 0; return [x, p[0] - .03 * up, s * Math.max(0, p[1] - .03)]; }, IN, (i, k) => { const x = X0 + .01 + (1.5 - X0) * i, v = k * 10; return (x > D0 && x < D1 && v > .5 && v < 7) || GL(x, v); }); ln.castShadow = false; g.add(ln); }); /* and a lining inside it, so the far wall and the roof can be seen from the trunk and the doors */
    /* nose and tail: gently bowed faces that close the skin */
    const nose = (u, k, o) => { const y = .3 + (.852 - .3) * k; return [X1 + .1 * (1 - u * u) * (1 - .35 * k) + .05 * Math.sin(Math.PI * k) + o, y, u * (.69 - .035 * (1 - k))]; }, tail = (u, k, o) => { const y = .3 + (1.752 - .3) * k, w = at(X0, 0)[1], hw = y < 1.3 ? .9 - .04 * Math.pow(Math.max(0, (.55 - y) / .25), 2) : .865 - (y - 1.3) / .44 * .2; return [X0 - .12 * (1 - Math.pow(Math.abs(u), 4)) - .16 * Math.sin(Math.PI * Math.min(1, (1 - k) * 1.05)) * (1 - Math.pow(Math.abs(u), 10) * .7) - o, y, u * hw]; };
    const face = (fn, u0, u1, k0, k1, o, mat, to, flip, nu, skip) => { const m = grid(nu || 20, 12, (i, k) => fn(u0 + (u1 - u0) * i, k0 + (k1 - k0) * k, o), mat, skip, flip); (to || g).add(m); return m; };
    face(nose, -1, 1, 0, 1, 0, C, g, false); face(tail, -1, 1, 0, 1, 0, C, g, true, 40, (i, k) => Math.abs(i * 2 - 1) < .8 && k > .34 && k < .98); face(tail, -1, 1, 0, 1, -.025, IN, g, true, 40, (i, k) => Math.abs(i * 2 - 1) < .8 && k > .34 && k < .98);
    /* grille, lower intake, lamps */
    face(nose, -.62, .62, .56, .9, .012, M.black, g, false); [.62, .74, .86].forEach(k => face(nose, -.6 - (k - .62) * .2, .6 + (k - .62) * .2, k, k + .035, .03, M.chrome, g, false)); face(nose, -.7, .7, .1, .34, .012, M.black, g, false); [1, -1].forEach(s => { cyl(g, .06, .04, M.lamp, 2.655, .44, s * .56, 'x'); cyl(g, .085, .03, M.chrome, 2.65, .44, s * .56, 'x');
      patch(g, k => 2.2 + .1 * (1 - k), 2.578, 3.35, 5.6, s, .01, M.black, 10); patch(g, k => 2.27 + .08 * (1 - k), 2.576, 3.55, 5.3, s, .02, M.lamp, 10); patch(g, k => 2.22 + .09 * (1 - k), k => 2.29 + .09 * (1 - k), 3.5, 5.1, s, .022, M.amber, 4); face(nose, s > 0 ? .68 : -.99, s > 0 ? .99 : -.68, .62, .92, .014, M.lamp, g, false, 6); });
    /* glass, bright window line, trim. The side glass stops short of the roof edge so the paint shows above it */
    [1, -1].forEach(s => { const fr = k => 1.42 - k * .5; patch(g, D1 + .06, fr, 5.12, 6.8, s, .008, M.tintF, 18).castShadow = false; patch(g, D1 - .02, D1 + .06, 5.1, 6.82, s, .01, M.black, 3); patch(g, -2.36, D0 - .05, 5.12, 6.8, s, .008, M.tint, 14); patch(g, k => -2.5 + .0 * k, k => -2.36 + .02 * k, 5.1, 7.2, s, .008, M.black, 3);
      patch(g, D1 + .02, 1.46, 4.96, 5.1, s, .016, M.chrome, 18); patch(g, -2.4, D0 - .02, 4.96, 5.1, s, .016, M.chrome, 14); patch(g, D1 + .02, .92, 6.82, 6.94, s, .014, M.chrome, 14); patch(g, -2.4, D0 - .02, 6.82, 6.94, s, .014, M.chrome, 14); patch(g, k => 1.44 - k * .5, k => 1.47 - k * .5, 5.05, 6.9, s, .014, M.chrome, 3);
      [[FX - AR - .1, 1.4], [D1 + .004, 5], [D0 - .012, 5]].forEach(q => patch(g, q[0], q[0] + .01, .3, q[1] === 1.4 ? 4.95 : q[1], s, .004, M.seam, 1)); patch(g, -2.42, D0 - .03, 4.05, 4.12, s, .006, M.black, 14); patch(g, D0 + .02, 1.24, .12, .24, s, .012, M.chrome, 18);
      const hd = x => { const p = at(x + .13, 3.9); rbox(g, .26, .05, .035, M.chrome, x + .13, p[0], s * (p[1] + .025), .02); }; hd(D1 + .05);
      strut(g, [1.22, 1.24, s * .92], [1.2, 1.3, s * 1.06], .028, M.black); const mr = mesh(new THREE.SphereGeometry(1, 18, 12), C, 1.19, 1.35, s * 1.13); mr.scale.set(.1, .095, .15); g.add(mr); box(g, .01, .11, .2, M.chrome, 1.1, 1.35, s * 1.13); box(g, .03, .02, .12, M.amber, 1.27, 1.35, s * 1.16);
      cyl(g, .468, .42, IN, FX, .47, s * .66); cyl(g, .468, .42, IN, RX, .47, s * .66); [FX, RX].forEach(x => { const l = mesh(new THREE.TorusGeometry(AR, .018, 8, 30, Math.PI), C, x, .4, s * .972); g.add(l); });
      patch(g, -2.5, k => -2.24 - .05 * k, 3.02, 4.6, s, .014, M.red, 6); patch(g, -2.5, k => -2.3, 2.76, 3.02, s, .014, M.white, 6); face(tail, s > 0 ? .8 : -.99, s > 0 ? .99 : -.8, .5, .68, .016, M.red, g, true, 6); face(tail, s > 0 ? .8 : -.99, s > 0 ? .99 : -.8, .43, .5, .014, M.white, g, true, 6); });
    { const wx = k => 1.5 - k * .82, o = .014; g.add(grid(16, 24, (i, k) => { const x = wx(i), w = row(x)[8][1] * .985, z = (k * 2 - 1) * w, q = Math.abs(z), r = row(x); let y = r[10][0]; for (let n = 8; n < 10; n++) if (q <= r[n][1] && q >= r[n + 1][1]) y = r[n][0] + (r[n + 1][0] - r[n][0]) * (r[n][1] - q) / (r[n][1] - r[n + 1][1]); return [x + o * .5, y + o, z]; }, M.tintF, null, true)); g.children[g.children.length - 1].castShadow = false; [.3, -.42].forEach(z => { const a = strut(g, [1.5, 1.36, z], [1.18, 1.565, z + .3], .012, M.black); }); box(g, .1, .03, 1.3, M.black, 1.55, 1.315, 0); }
    /* inside: floor, two rows of seats and a dash, seen when the doors are open */
    box(g, 4.0, .06, 1.7, IN, -.35, .42, 0); const seat = (x, z) => { rbox(g, .5, .16, .52, M.tan, x, .74, z, .06); const b = rbox(g, .16, .66, .5, M.tan, x - .27, 1.1, z, .06); b.rotation.z = .16; rbox(g, .12, .18, .28, M.tan, x - .35, 1.52, z, .05); box(g, .4, .24, .4, IN, x, .56, z); }; [[.62, .42], [.62, -.42], [-.42, .46], [-.42, -.46], [-1.4, .42], [-1.4, -.42]].forEach(q => seat(q[0], q[1])); box(g, .3, .5, 1.6, IN, 1.25, 1.0, 0); box(g, .06, .9, 1.7, IN, 1.36, .75, 0);
    const whl = mesh(new THREE.TorusGeometry(.17, .022, 8, 26), M.black, 1.03, 1.17, -.42); whl.rotation.set(0, Math.PI / 2, 0); whl.rotateX(-.35); g.add(whl); strut(g, [1.03, 1.17, -.42], [1.2, 1.05, -.42], .03, M.black);
    const ang = person('angie', { sit: 1 }); ang.scale.setScalar(.9); ang.position.set(.5, .84, -.42); ang.rotation.z = .1; g.add(ang); ang.userData.arms.forEach((a, i) => { a.rotation.z = 1.15; a.rotation.x = (i ? 1 : -1) * -.1; });
    const eli = person('eli', { sit: 1 }); eli.position.set(-.5, .94, .46); g.add(eli); eli.userData.arms.forEach(a => { a.rotation.z = .75; }); rbox(g, .44, .12, .44, M.red2, -.44, .86, .46, .04); strut(eli, [.12, .36, -.12], [.13, .1, .14], .02, M.black); strut(eli, [.12, .08, -.17], [.12, .08, .17], .02, M.black); box(eli, .03, .06, .07, M.red, .135, .09, .1);
    /* sliding doors: the skin that was left out, on its own rail */
    const G2 = C, sl = [1, -1].map(s => { const d = new THREE.Group(); g.add(d); patch(d, D0 + .006, D1 - .006, .55, 7.02, s, .006, G2, 20); patch(d, D0 + .004, D1 - .004, .5, 7.05, s, -.02, IN, 10); patch(d, D0 + .1, D1 - .1, 5.12, 6.8, s, .014, M.tint, 10); patch(d, D0 + .02, D0 + .1, 5.1, 6.82, s, .014, M.black, 2); patch(d, D1 - .1, D1 - .02, 5.1, 6.82, s, .014, M.black, 2); patch(d, D0 + .01, D1 - .01, 4.96, 5.1, s, .02, M.chrome, 14); patch(d, D0 + .01, D1 - .01, 6.82, 6.94, s, .018, M.chrome, 14); const p = at(D1 - .18, 3.9); rbox(d, .26, .05, .035, M.chrome, D1 - .18, p[0], s * (p[1] + .03), .02); return { d, s }; });
    /* cargo space and the hatch, hinged at the roof */
    box(g, .95, .05, 1.66, IN, -2.05, .78, 0); rbox(g, .34, .36, .36, M.wood, -2.34, .99, -.42, .03); rbox(g, .32, .3, .32, M.farmG, -2.34, .96, .02, .05); g.add(mesh(new THREE.SphereGeometry(.16, 18, 12), M.white, -2.36, .97, .44)); rbox(g, .3, .22, .34, M.red2, -2.34, 1.28, -.42, .05);
    const ht = new THREE.Group(), hx = -2.42, hy = 1.76, hf = (u, k, o) => { const p = tail(u, k, o); return [p[0] - hx, p[1] - hy, p[2]]; }; ht.position.set(hx, hy, 0); g.add(ht); face(hf, -.82, .82, .335, .985, .012, G2, ht, true, 24); face(hf, -.78, .78, .35, .97, -.015, IN, ht, true, 12); face(hf, -.76, .76, .69, .95, .022, M.tint, ht, true, 18); face(hf, -.42, .42, .575, .605, .03, M.chrome, ht, true, 12); { const sp = prof(ht, [[.06, .03], [-.24, -.02], [-.25, -.055], [.0, -.03]], 1.36, C, 0, .03, 0, .012); box(ht, .02, .025, .4, M.red, -.265, .0, 0); }
    const plate = (x, y, sd) => { const q = new THREE.Group(); q.position.set(x, y, 0); q.rotation.y = sd * Math.PI / 2; box(q, .52, .2, .02, M.white, 0, 0, 0); if (THREE.TextGeometry && THREE.Font) { LF = LF || new THREE.Font(LFONT); const t = new THREE.TextGeometry('vanny', { font: LF, size: .105, height: .01, curveSegments: 4 }); t.computeBoundingBox(); q.add(mesh(t, M.blueC, -(t.boundingBox.max.x + t.boundingBox.min.x) / 2, -.033, .008)); } return q; };
    g.add(plate(2.755, .5, 1)); ht.add(plate(tail(0, .47, .03)[0] - hx, .3 + 1.452 * .47 - hy, -1)); face(tail, -.7, .7, .03, .09, .014, M.black, g, true, 16); [1, -1].forEach(s => face(tail, s > 0 ? .62 : -.86, s > 0 ? .86 : -.62, .14, .18, .014, M.red, g, true, 6)); cyl(g, .045, .2, M.steel, -2.66, .32, .55, 'x'); prof(g, [[-1.75, 1.94], [-2.0, 1.91], [-1.97, 2.03]], .05, C, 0, 0, 0, .01);
    /* car wheels: a smooth low tire on a five-spoke alloy rim */
    [[FX, .87], [FX, -.87], [RX, .87], [RX, -.87]].forEach(p => { const w = wheel(g, .4, .23, p[0], p[1]); w.children.slice(1).forEach(c => w.remove(c)); w.children[0].scale.set(1, 1, 1); const s = Math.sign(p[1]); cyl(w, .272, .2, M.black, 0, 0, 0); const rg = mesh(new THREE.TorusGeometry(.262, .018, 8, 30), M.chrome, 0, 0, s * .108); w.add(rg); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; [-.13, .13].forEach(d => { const c = box(w, .235, .045, .03, M.rim, Math.cos(a + d) * .145, Math.sin(a + d) * .145, s * .108); c.rotation.z = a + d * .55; }); } cyl(w, .062, .03, M.chrome, 0, 0, s * .118); });
    const P = [{ label: 'Doors', v: 0, set(v) { const o = Math.min(1, v * 5), b = Math.max(0, (v - .12) / .88); sl.forEach(q => { q.d.position.z = q.s * o * .09; q.d.position.x = -b * 1.12; }); } }, { label: 'Hatch', v: 0, set(v) { ht.rotation.z = -v * 1.5; } }];
    return mk(g, P, null, null, { update(t, act) { // act words: open, slide (the doors), out (nobody inside), noeli; no act: show everything moving
      const h = w => (' ' + (act || '') + ' ').includes(' ' + w + ' '); ang.visible = !h('out'); eli.visible = !h('out') && !h('noeli'); ang.userData.head.rotation.y = Math.sin(t * .8) * .18; eli.userData.head.rotation.y = Math.sin(t * .6 + 1) * .3;
      if (act == null || act === 'work') { P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .5))); P[1].set(Math.max(0, Math.min(1, Math.sin(t * .7 - 1) + .4))); } else { P[0].set(h('open') ? 1 : h('slide') ? Math.max(0, Math.min(1, .5 - Math.cos(t * .9) * .8)) : 0); P[1].set(0); } } });
  };
  BUILD.shuttle = function () { // airport shuttle: a van nose with a wide passenger body behind it, a folding door on the kerb side and a luggage door in the back
    const g = new THREE.Group(), C = M.blueC, L = std(0x7ccf2f, .4, .1), D = std(0x1f9a4a, .4, .1); if (ANC) { ANC.cab = { p: g, x: 1.5, y: 3.42, z: 0, w: 1.6, d: 2.2 }; ANC.road = { p: g, front: 4.72 }; }
    [1, -1].forEach(s => { wheel(g, .5, .34, 3.55, s * .98); wheel(g, .5, .28, -2.5, s * .86); wheel(g, .5, .28, -2.5, s * 1.14); }); box(g, 8.4, .2, .9, M.black, 0, .72, 0); cyl(g, .08, 2.0, M.steel, 3.55, .5, 0); cyl(g, .08, 2.0, M.steel, -2.5, .5, 0);
    rbox(g, 6.5, 2.55, 2.55, C, -1.3, 2.1, 0, .14); prof(g, [[1.8, 2.78], [1.8, 3.37], [2.6, 3.37], [2.98, 3.1], [2.98, 2.78]], 2.5, C, 0, 0, 0, .06); /* passenger body, and the brow over the cab that holds the sign */
    prof(g, [[1.85, .72], [1.85, 2.85], [2.45, 2.85], [3.2, 2.02], [4.35, 1.72], [4.56, 1.52], [4.56, .72]], 2.08, C, 0, 0, 0, .06); prof(g, [[2.02, 2.0], [2.02, 2.68], [2.45, 2.68], [3.02, 2.0]], 2.13, M.pane, 0, 0, 0, 0);
    { const a = Math.atan2(-.83, .75), w = box(g, 1.0, .05, 1.84, M.pane, 2.87, 2.45, 0); w.rotation.z = a; [.35, -.45].forEach(z => { const q = box(g, .5, .02, .03, M.black, 2.98, 2.36, z); q.rotation.z = a; q.rotation.y = .3; }); }
    box(g, .08, .34, 1.8, M.black, 3.04, 2.98, 0); { const pl = (x, k, m, side) => { const q = new THREE.Group(); q.position.set(x[0], x[1], x[2]); q.rotation.y = side; q.scale.setScalar(k); g.add(q); box(q, .16, 1.2, .03, m, 0, 0, 0); const w = [1, -1].map(s => { const b = box(q, .7, .2, .03, m, s * .34, .02, 0); b.rotation.z = -s * .45; const t = box(q, .3, .12, .03, m, s * .15, -.48, 0); t.rotation.z = -s * .45; }); }; pl([3.095, 3.0, 0], .26, M.amber, Math.PI / 2); [1, -1].forEach(s => { cyl(g, .56, .03, M.white, -3.75, 2.5, s * 1.285); pl([-3.75, 2.5, s * 1.31], .72, C, s > 0 ? 0 : Math.PI); }); } /* a plane on the sign and on each side */
    [-2, -1, 0, 1, 2].forEach(i => box(g, .12, .07, .16, M.amber, 2.6, 3.4, i * .42));
    box(g, .06, .5, 1.24, M.black, 4.62, 1.28, 0); for (let i = 0; i < 4; i++) box(g, .04, .05, 1.2, M.chrome, 4.66, 1.1 + i * .13, 0); box(g, .05, .06, 1.36, M.chrome, 4.65, 1.56, 0); rbox(g, .26, .3, 2.24, M.chrome, 4.62, .74, 0, .07); box(g, .02, .14, .42, M.white, 4.77, .74, 0); box(g, 1.1, .03, .05, M.seam, 3.8, 1.88, .55).rotation.z = -.255; box(g, 1.1, .03, .05, M.seam, 3.8, 1.88, -.55).rotation.z = -.255;
    [1, -1].forEach(s => { box(g, .08, .3, .32, M.lamp, 4.62, 1.32, s * .83); box(g, .08, .12, .32, M.amber, 4.62, 1.08, s * .83); strut(g, [2.75, 2.05, s * 1.05], [2.85, 2.2, s * 1.36], .03, M.black); rbox(g, .1, .52, .26, M.black, 2.88, 2.3, s * 1.42, .04); box(g, .02, .5, .2, M.chrome, 2.82, 2.3, s * 1.42); box(g, .02, 1.1, .012, M.seam, 2.98, 1.35, s * 1.05); box(g, .18, .05, .03, M.chrome, 2.2, 1.78, s * 1.06); box(g, .8, .06, .24, M.steel, 2.35, .62, s * 1.02);
      prof(g, [[2.9, .7], [3.05, 1.18], [4.05, 1.18], [4.2, .7], [4.02, .7], [3.95, 1.06], [3.15, 1.06], [3.08, .7]], .1, M.black, 0, 0, s * 1.03, .01); prof(g, [[-3.2, .8], [-3.05, 1.24], [-1.95, 1.24], [-1.8, .8]], .06, M.black, 0, 0, s * 1.27, .01);
      const x0 = -3.0, x1 = s > 0 ? .35 : 1.6, n = s > 0 ? 3 : 4, w = (x1 - x0) / n; box(g, x1 - x0 + .1, 1.12, .03, M.black, (x0 + x1) / 2, 2.55, s * 1.28); for (let i = 0; i < n; i++) box(g, w - .1, 1.0, .03, M.pane, x0 + (i + .5) * w, 2.55, s * 1.29); box(g, 6.3, .04, .02, M.chrome, -1.3, 3.2, s * 1.28);
      const y = (x, o) => 1.02 + o + .82 * Math.pow(Math.max(0, (-x - .2) / 4.2), 1.7), band = (o, h, m, d) => { const up = [], dn = []; for (let i = 0; i <= 12; i++) { const x = .5 - i * .415; up.push([x, y(x, o) + h * (.35 + i / 18)]); dn.unshift([x, y(x, o)]); } prof(g, up.concat(dn), .02, m, 0, 0, s * d, 0); }; band(.0, .16, L, 1.292); band(.2, .09, M.white, 1.292); band(.32, .1, D, 1.292); }); /* the ribbon that sweeps up toward the back */
    rbox(g, 1.6, .26, 1.5, M.white, -2.2, 3.48, 0, .08); for (let i = -2; i <= 2; i++) box(g, 1.2, .03, .06, M.steel, -2.2, 3.62, i * .22); rbox(g, .6, .12, .6, M.white, -.1, 3.42, 0, .04);
    box(g, 1.06, 2.05, .03, M.black, 1.2, 1.95, 1.275); [[.4, .62], [.75, .86]].forEach(q => box(g, .96, .06, .22, M.steel, 1.2, q[0] + .3, 1.16 + q[1] * .05)); strut(g, [.78, 1.2, 1.3], [.78, 2.3, 1.3], .02, M.busY);
    const lf = [1, -1].map(k => { const d = new THREE.Group(); d.position.set(1.2 - k * .53, 0, 1.3); g.add(d); box(d, .52, 2.05, .04, C, k * .265, 1.95, 0); box(d, .38, 1.65, .05, M.pane, k * .265, 2.02, .003); box(d, .03, .5, .05, M.busY, k * .46, 1.9, .03); return d; }), step = box(g, .95, .07, .42, M.steel, 1.2, .62, 1.12);
    box(g, .03, 1.75, 1.7, M.black, -4.56, 2.0, 0); [[-.5, 1.42, .6, .55, M.red2], [.12, 1.36, .5, .44, M.farmG], [.58, 1.46, .34, .62, M.amber], [-.42, 1.98, .7, .46, C], [.35, 2.02, .62, .6, M.wood]].forEach(q => { rbox(g, .14, q[3], q[2], q[4], -4.6, q[1], q[0], .05); box(g, .03, .04, q[2] * .4, M.black, -4.69, q[1] + q[3] * .32, q[0]); });
    const bk = new THREE.Group(); bk.position.set(-4.7, 0, .92); g.add(bk); box(bk, .05, 1.85, 1.84, C, 0, 2.0, -.92); box(bk, .07, .62, 1.3, M.pane, 0, 2.5, -.92); box(bk, .05, .06, .2, M.chrome, -.04, 1.8, -1.66); box(bk, .03, .08, 1.84, L, -.02, 1.45, -.92);
    [1, -1].forEach(s => { box(g, .05, .5, .16, M.red, -4.57, 1.6, s * 1.1); box(g, .05, .16, .16, M.amber, -4.57, 2.0, s * 1.1); box(g, .05, .1, .18, M.red, -4.57, 3.2, s * .8); }); rbox(g, .28, .24, 2.4, M.black, -4.66, .78, 0, .06); box(g, .02, .14, .4, M.white, -4.81, .78, 0);
    const P = [{ label: 'Door', v: 0, set(v) { lf[0].rotation.y = -v * 1.5; lf[1].rotation.y = v * 1.5; step.position.z = 1.12 + v * .3; } }, { label: 'Bags', v: 0, set(v) { bk.rotation.y = v * 1.9; } }];
    return mk(g, P, t => { P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .5))); P[1].set(Math.max(0, Math.min(1, Math.sin(t * .7 - 1) + .4))); });
  };
  BUILD.coach = function () { // coach bus: tall, with dark windows high up, three axles and a luggage bay under the floor
    const g = new THREE.Group(), C = M.red2, S = M.tankS; if (ANC) ANC.cab = { p: g, x: 0, y: 3.86, z: 0, w: 6, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .55, .38, 3.9, sd * 1.05); [-2.6, -3.85].forEach(x => { wheel(g, .55, .3, x, sd * .88); wheel(g, .55, .3, x, sd * 1.18); }); });
    rbox(g, 12.2, 3.1, 2.55, S, -.1, 2.3, 0, .16); prof(g, [[6.0, .8], [6.42, 1.1], [6.46, 1.62], [6.02, 3.86], [5.0, 3.86], [5.0, .8]], 2.5, S, 0, 0, 0, .08); { const w = box(g, .06, 2.2, 2.3, M.pane, 6.4, 2.78, 0); w.rotation.z = .194; const d = box(g, .07, .4, 2.4, M.black, 6.6, 1.55, 0); d.rotation.z = .1; [.3, -.5].forEach(z => { const wp = box(g, .02, 1.0, .04, M.black, 6.52, 2.2, z); wp.rotation.z = .194; wp.rotation.x = .5; }); }
    box(g, 12.22, .9, 2.57, C, -.1, 1.3, 0); box(g, 12.22, .1, 2.57, M.white, -.1, 1.8, 0); rbox(g, 2.6, .3, 1.5, S, -3.4, 3.98, 0, .1); rbox(g, .3, .3, 2.5, M.black, 6.25, .82, 0, .06); rbox(g, .25, .3, 2.5, M.black, -6.2, .82, 0, .06); box(g, .06, .8, 1.9, M.pane, -6.21, 3.0, 0);
    [1, -1].forEach(sd => { box(g, 10.6, 1.15, .04, M.pane, -.6, 3.05, sd * 1.285); for (let i = 0; i < 7; i++) box(g, .06, 1.15, .05, M.black, -5.4 + i * 1.6, 3.05, sd * 1.29); box(g, .06, .16, .3, M.lamp, 6.33, 1.25, sd * .9); box(g, .06, .36, .2, M.red, -6.22, 1.6, sd * 1.0);
      strut(g, [6.0, 3.72, sd * 1.2], [6.8, 3.2, sd * 1.5], .06, S); rbox(g, .14, .8, .3, S, 6.82, 2.85, sd * 1.5, .05); box(g, .02, .6, .22, M.pane, 6.745, 2.85, sd * 1.5); prof(g, [[3.2, .9], [3.35, 1.55], [4.45, 1.55], [4.6, .9]], .1, M.black, 0, 0, sd * 1.25, .01); prof(g, [[-4.55, .9], [-4.4, 1.55], [-2.05, 1.55], [-1.9, .9]], .1, M.black, 0, 0, sd * 1.25, .01); });
    box(g, 3.4, .85, .03, M.black, .6, 1.3, 1.27); [0, 1, 2].forEach(i => rbox(g, .7, .5, .5, [M.blueT, M.busY, M.farmG][i], -.4 + i * 1.0, 1.2, .95, .06)); const bay = new THREE.Group(); bay.position.set(.6, 1.74, 1.3); g.add(bay); box(bay, 3.4, .86, .05, C, 0, -.43, 0); box(bay, .4, .05, .04, M.chrome, 0, -.7, .03);
    box(g, .9, 2.3, .03, M.black, 5.0, 1.95, 1.275); const dr = box(g, .9, 2.3, .06, S, 5.0, 1.95, 1.3), dw = box(g, .7, 1.0, .07, M.pane, 5.0, 2.5, 1.3);
    const P = [{ label: 'Door', v: 0, set(v) { dr.position.x = dw.position.x = 5.0 - v * .95; dr.position.z = dw.position.z = 1.3 + Math.min(1, v * 4) * .08; } }, { label: 'Bay', v: 0, set(v) { bay.rotation.x = -v * 1.5; } }];
    return mk(g, P, t => { P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))); P[1].set(Math.max(0, Math.min(1, Math.sin(t * .7 - 1.5) + .4))); });
  };
  BUILD.armored = function () { // armored truck: a flat-fronted steel box on wheels with a snub nose, small thick windows and a heavy back door, for carrying money
    const g = new THREE.Group(), C = M.white, D = M.blueT; if (ANC) ANC.cab = { p: g, x: -.4, y: 3.68, z: 0, w: 3, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .52, .36, 2.2, sd * 1.05); wheel(g, .52, .3, -1.9, sd * .88); wheel(g, .52, .3, -1.9, sd * 1.18); }); box(g, 5.6, .24, 1.0, M.black, -.3, .95, 0);
    rbox(g, 5.4, 2.6, 2.5, C, -.6, 2.35, 0, .08); prof(g, [[2.05, 1.05], [2.05, 2.2], [2.85, 2.0], [3.0, 1.05]], 2.3, C, 0, 0, 0, .06); box(g, 5.42, .12, 2.52, M.black, -.6, 1.08, 0);
    [1, -1].forEach(sd => { const w = box(g, .05, .8, 1.0, M.pane, 2.12, 2.85, sd * .55); w.rotation.z = .06; box(g, .06, .84, .08, C, 2.13, 2.85, sd * 1.1); const wp = box(g, .02, .5, .03, M.black, 2.16, 2.75, sd * .5); wp.rotation.x = sd * .4;
      box(g, .9, .55, .03, M.black, 1.2, 2.85, sd * 1.26); box(g, .78, .43, .035, M.pane, 1.2, 2.85, sd * 1.262); box(g, .02, 1.7, .012, M.seam, .6, 2.1, sd * 1.256); box(g, .02, 1.7, .012, M.seam, 1.85, 2.1, sd * 1.256); box(g, .16, .05, .04, M.chrome, .8, 2.3, sd * 1.265);
      strut(g, [2.0, 2.9, sd * 1.25], [2.15, 3.0, sd * 1.5], .025, M.black); box(g, .08, .5, .22, M.steel, 2.17, 2.75, sd * 1.52); box(g, 1.3, .34, .03, D, -1.9, 2.9, sd * 1.26); for (let i = 0; i < 5; i++) box(g, .05, .34, .035, C, -2.45 + i * .14, 2.9, sd * 1.262);
      box(g, .9, .3, .03, M.black, -.3, 1.45, sd * 1.26); for (let i = 0; i < 4; i++) box(g, .86, .02, .035, M.steel, -.3, 1.36 + i * .07, sd * 1.262); cyl(g, .1, .05, M.black, -3.0, 3.3, sd * 1.26, 'z'); box(g, .06, .26, .3, M.red, -3.31, 1.5, sd * .95);
      box(g, .26, .34, .3, M.black, 2.93, 1.5, sd * .82); box(g, .05, .2, .2, M.lamp, 3.05, 1.56, sd * .82); box(g, .05, .1, .2, M.amber, 3.05, 1.38, sd * .82); prof(g, [[1.5, 1.0], [1.65, 1.62], [2.75, 1.62], [2.9, 1.0]], .1, M.black, 0, 0, sd * 1.22, .01); prof(g, [[-2.6, 1.0], [-2.45, 1.62], [-1.35, 1.62], [-1.2, 1.0]], .1, M.black, 0, 0, sd * 1.25, .01); });
    box(g, .06, .8, .9, M.steel, 2.96, 1.6, 0); for (let i = 0; i < 6; i++) { box(g, .07, .8, .03, M.black, 2.97, 1.6, -.38 + i * .15); box(g, .07, .03, .9, M.black, 2.97, 1.26 + i * .135, 0); } rbox(g, .34, .42, 2.5, D, 3.12, .86, 0, .06); rbox(g, .3, .2, 2.4, M.steel, -3.42, .9, 0, .04); cyl(g, .25, .1, M.tankS, 0, 3.68, 0, 'y'); box(g, .5, .08, .3, M.lamp, 1.6, 3.68, 0);
    box(g, .02, 2.0, 1.5, M.black, -3.32, 2.45, 0); [0, 1, 2].forEach(i => { const b = mesh(new THREE.SphereGeometry(.26, 10, 8), M.conew, -3.0, 1.5 + (i === 2 ? .35 : 0), -.35 + (i % 2) * .5 + (i === 2 ? -.25 : 0)); b.scale.y = .8; g.add(b); });
    const dr = new THREE.Group(); dr.position.set(-3.36, 0, .75); g.add(dr); box(dr, .08, 2.0, 1.5, C, 0, 2.45, -.75); box(dr, .03, .3, .4, M.pane, -.05, 2.95, -.75); box(dr, .04, .3, .08, M.chrome, -.06, 2.35, -1.3); [0, 1, 2].forEach(i => box(dr, .1, .12, .12, M.black, 0, 1.75 + i * .7, -.03));
    const P = [{ label: 'Door', v: 0, set(v) { dr.rotation.y = v * 1.9; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))));
  };
  BUILD.mail = function () { // mail truck: a small, tall, boxy van with a short nose; the driver sits on the right and the side door slides back
    const g = new THREE.Group(), C = M.white; if (ANC) ANC.cab = { p: g, x: -.2, y: 2.9, z: 0, w: 2.4, d: 1.7 }; [[1.45, .85], [1.45, -.85], [-1.4, .85], [-1.4, -.85]].forEach(q => wheel(g, .4, .28, q[0], q[1]));
    rbox(g, 3.6, 2.0, 1.95, C, -.45, 1.85, 0, .1); prof(g, [[1.3, .75], [1.3, 1.9], [1.9, 1.5], [2.3, 1.35], [2.3, .75]], 1.9, C, 0, 0, 0, .08); prof(g, [[1.36, 1.95], [1.36, 2.75], [1.3, 2.8], [1.3, 1.9]], 1.7, M.pane, 0, 0, 0, 0); box(g, .2, .9, 1.7, M.pane, 1.28, 2.3, 0); box(g, 4.2, .5, 1.97, C, -.2, 1.0, 0);
    box(g, 3.62, .14, 1.97, M.blueT, -.45, 1.55, 0); box(g, 3.62, .07, 1.97, M.red2, -.45, 1.42, 0); rbox(g, .16, .22, 1.96, M.black, 2.34, .65, 0, .04); rbox(g, .16, .22, 1.96, M.black, -2.3, .65, 0, .04); box(g, .04, .3, 1.2, M.black, 2.31, 1.05, 0);
    [1, -1].forEach(sd => { box(g, .05, .14, .26, M.lamp, 2.3, 1.2, sd * .72); box(g, .05, .3, .16, M.red, -2.27, 1.3, sd * .8); strut(g, [1.3, 2.4, sd * .95], [1.6, 2.5, sd * 1.25], .02, M.black); box(g, .06, .4, .2, M.black, 1.62, 2.45, sd * 1.27); box(g, .9, .7, .03, M.pane, -1.2, 2.3, -sd * .0 + sd * .985); });
    box(g, .9, 1.7, .03, M.black, .6, 1.85, .975); cyl(g, .18, .04, M.black, .9, 2.0, .7, 'x').rotation.z = -.4; const dr = new THREE.Group(); g.add(dr); box(dr, .92, 1.72, .05, C, .6, 1.85, 1.0); box(dr, .7, .6, .06, M.pane, .6, 2.35, 1.0); box(dr, .92, .14, .06, M.blueT, .6, 1.55, 1.0);
    box(g, .04, 1.5, 1.5, M.seam, -2.27, 1.9, 0); box(g, .05, .5, .9, M.pane, -2.28, 2.4, 0); [0, 1].forEach(i => rbox(g, .5, .4, .5, M.conew, -.9 - i * .6, 1.3, .0, .04));
    for (let i = 0; i < 3; i++) box(g, .03, .04, 1.0, M.seam, 2.32, .92 + i * .1, 0); [.4, -.4].forEach(z => strut(g, [1.44, 1.93, z], [1.38, 2.5, z - .25], .012, M.black)); rbox(g, .6, .08, .5, M.seam, -.6, 2.88, 0, .02); box(g, .22, .08, .22, M.amber, -2.0, 2.89, 0); [-.5, 0, .5].forEach(z => box(g, .05, .05, .12, M.amber, 1.32, 2.83, z));
    box(dr, .05, .14, .05, M.black, .22, 1.9, 1.04); box(g, .05, .1, .3, M.chrome, -2.3, 1.85, 0); box(g, .3, .06, 1.4, M.steel, -2.42, .55, 0); [.55, -.55].forEach(z => [1.3, 2.5].forEach(y => box(g, .05, .12, .06, M.black, -2.29, y, z)));
    [1, -1].forEach(sd => { [1.45, -1.4].forEach(x => prof(g, [[x - .56, .76], [x - .46, 1.26], [x + .46, 1.26], [x + .56, .76], [x + .43, 1.18], [x - .43, 1.18]], .08, M.black, 0, 0, sd * .96, .01)); box(g, .012, 1.9, .02, M.seam, -.55, 1.85, sd * .978); box(g, .14, .08, .02, M.amber, -2.05, 1.12, sd * .99); box(g, .14, .08, .02, M.amber, 1.9, 1.12, sd * .955); box(g, .03, .3, .3, M.black, -1.9, .6, sd * .85); box(g, 3.6, .04, .02, M.seam, -.45, 2.82, sd * .978); });
    box(g, .2, .2, .02, M.seam, -1.95, 1.2, -.99); box(g, .9, .04, .3, M.steel, .6, .78, 1.05);
    const P = [{ label: 'Door', v: 0, set(v) { dr.position.x = -v * .95; dr.position.z = Math.min(1, v * 4) * .06; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))));
  };
  BUILD.linepainter = function () { // line painter truck: paint tanks on the back and spray guns low at the side that leave a bright line on the road
    const g = new THREE.Group(); roadBase(g, { cab: M.busY, axles: [2.35, -2.2], len: 6.6 }); box(g, 5.0, .16, 2.3, M.busY, -1.2, 1.2, 0);
    [[-.3, M.white], [-1.8, M.busY]].forEach(q => { cyl(g, .62, 1.3, q[1], q[0], 1.95, 0, 'y'); cyl(g, .66, .06, M.steel, q[0], 2.62, 0, 'y'); cyl(g, .2, .12, M.black, q[0], 2.7, 0, 'y'); }); rbox(g, 1.0, .9, 1.6, M.steel, -3.1, 1.75, 0, .06); cyl(g, .12, .5, M.black, -3.1, 2.4, .4, 'y'); rbox(g, .5, .5, 2.0, M.tankS, .75, 1.55, 0, .05);
    [1, -1].forEach(sd => { for (let i = 0; i < 6; i++) box(g, .5, .16, .02, i % 2 ? M.black : M.busY, -3.4 + i * .82, 1.2, sd * 1.16); box(g, .05, .2, .2, M.red, -3.71, 1.2, sd * .95); });
    const mast = [1, -1].map(sd => box(g, .12, 1.6, .12, M.steel, -3.5, 2.6, sd * .8)); const lamps = arrowBoard(g, -3.6, 3.4, 0);
    const gun = new THREE.Group(); gun.position.set(-1.0, .9, 0); g.add(gun); box(gun, .12, .12, 1.2, M.steel, 0, 0, 0); box(gun, 1.6, .1, .1, M.steel, 0, 0, 0); [-.6, 0, .6].forEach(x => { cyl(gun, .07, .5, M.black, x, -.2, 0, 'y'); const c = mesh(new THREE.ConeGeometry(.12, .25, 10, 1, true), M.busY, x, -.5, 0); gun.add(c); c.userData.sp = 1; }); [1, -1].forEach(sd => wheel(gun, .16, .1, .9, sd * .3)); const cones = gun.children.filter(c => c.userData.sp);
    let on = 0; const P = [{ label: 'Paint', v: 0, set(v) { on = v; gun.position.y = .9 - Math.min(1, v * 2) * .34; } }];
    return mk(g, P, t => P[0].set(Math.sin(t * .5) > 0 ? 1 : 0), (t, live) => { cones.forEach((c, i) => { c.visible = on > .5; c.scale.y = 1 + .3 * Math.sin(t * 30 + i); }); const n = Math.floor(t * 3) % 6; lamps.forEach((m, i) => m.material = live && (i < 5 ? i <= n : n >= 4) ? M.lamp : M.amber); });
  };
  BUILD.miller = function () { // road milling machine: on four crawler legs, with a toothed drum underneath that grinds off old road and a long belt that throws the pieces forward into a truck
    const g = new THREE.Group(), Y = M.yellow, D = M.yellowD; [[2.3, 1.0], [2.3, -1.0], [-2.3, 1.0], [-2.3, -1.0]].forEach(q => { track(g, 1.9, .8, .5, q[0], q[1]); box(g, .3, 1.0, .3, M.steel, q[0], 1.2, q[1]); });
    rbox(g, 6.6, 1.1, 2.5, Y, 0, 2.0, 0, .1); box(g, 6.62, .14, 2.52, M.black, 0, 1.5, 0); rbox(g, 2.4, .8, 2.3, Y, -1.9, 2.9, 0, .1); for (let i = 0; i < 6; i++) [1, -1].forEach(sd => box(g, .04, .6, .02, M.black, -2.8 + i * .35, 2.9, sd * 1.16));
    box(g, 2.6, .1, 2.2, M.black, .9, 2.6, 0); rbox(g, .5, .5, .6, M.black, .7, 2.95, -.5, .06); box(g, .12, .6, .6, M.black, .42, 3.3, -.5); cyl(g, .03, .5, M.black, 1.3, 2.9, -.5, 'y'); [[2.1, 1.0], [2.1, -1.0], [-.3, 1.0], [-.3, -1.0]].forEach(q => box(g, .07, 1.5, .07, M.black, q[0], 3.4, q[1])); rbox(g, 2.8, .1, 2.4, Y, .9, 4.18, 0, .04); [1, -1].forEach(sd => { box(g, 2.4, .05, .05, D, .9, 3.1, sd * 1.08); beacon(g, -.2, 4.25, sd * .9); box(g, .06, .2, .2, M.red, -3.32, 1.9, sd * 1.0); });
    if (ANC) ANC.cab = { p: g, x: .9, y: 4.22, z: 0, w: 2.4, d: 2.2 };
    const dm = new THREE.Group(); dm.position.set(0, 1.0, 0); g.add(dm); const drum = new THREE.Group(); dm.add(drum); cyl(drum, .6, 2.1, M.steel, 0, 0, 0); for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 6, c = mesh(new THREE.ConeGeometry(.07, .22, 6), M.black, Math.cos(a) * .66, Math.sin(a) * .66, -.95 + i * .07); c.rotation.z = a - Math.PI / 2; drum.add(c); } [1, -1].forEach(sd => box(dm, 1.7, 1.0, .08, D, 0, .2, sd * 1.12)); box(dm, 1.7, .08, 2.3, D, 0, .7, 0);
    const bl = new THREE.Group(); bl.position.set(1.0, 1.3, 0); g.add(bl); box(bl, 2.6, .16, .9, M.black, 1.3, 0, 0); const b2 = new THREE.Group(); b2.position.set(2.5, .0, 0); bl.add(b2); box(b2, 6.4, .16, .8, M.black, 3.2, 0, 0); [1, -1].forEach(sd => { box(b2, 6.5, .3, .06, Y, 3.2, .05, sd * .43); box(bl, 2.6, .3, .06, Y, 1.3, .05, sd * .48); }); rbox(b2, .5, .7, 1.0, Y, 6.3, .25, 0, .06); cyl(b2, .14, .86, M.steel, 0, 0, 0); cyl(b2, .14, .86, M.steel, 6.4, 0, 0); ram(g, [2.9, 1.9, 0], [4.2, 1.5, 0], .1);
    const bits = [0, 1, 2, 3, 4].map(i => { const m = mesh(new THREE.BoxGeometry(.22, .14, .26), M.asphalt, 0, .16, (i % 3 - 1) * .18); b2.add(m); return m; });
    let dn = 0; const P = [{ label: 'Drum', v: 1, set(v) { dn = 1 - v; dm.position.y = .62 + v * .45; } }, { label: 'Belt', v: .5, set(v) { b2.rotation.z = .12 + v * .5; } }];
    return mk(g, P, t => { P[0].set(Math.sin(t * .4) > -.3 ? 0 : 1); P[1].set(.5 + Math.sin(t * .5) * .2); }, (t, live) => { if (live && dn > .5) drum.rotation.z = -t * 9; bits.forEach((m, i) => { m.visible = !!live && dn > .5; m.position.x = ((t * .45 + i / 5) % 1) * 6.2; }); }, { phys: { body: [-3.3, 3.3, 1.25] } });
  };
  function busShell(g, x0, x1, h, C, B, bands) { // the body of a bus between x0 and x1: shell, coloured skirt, and rows of windows with pillars
    const len = x1 - x0, cx = (x0 + x1) / 2; rbox(g, len, h, 2.55, C, cx, .65 + h / 2, 0, .12); box(g, len + .02, .5, 2.57, B, cx, .95, 0);
    bands.forEach(q => [1, -1].forEach(sd => { box(g, len - 1.0, q[1], .04, M.pane, cx, q[0], sd * 1.285); const n = Math.max(2, Math.round((len - 1) / 1.3)); for (let i = 0; i <= n; i++) box(g, .08, q[1], .05, C, x0 + .5 + i * (len - 1) / n, q[0], sd * 1.29); }));
  }
  function busDoors(g, xs, B, y, hh) { // sliding door pairs on the kerb side; returns the function that opens them (0 shut, 1 open)
    const ds = xs.map(x => { box(g, 1.3, hh, .04, M.black, x, y, 1.305); const a = box(g, .62, hh - .05, .05, M.pane, x - .32, y, 1.335), b = box(g, .62, hh - .05, .05, M.pane, x + .32, y, 1.335), fa = box(g, .04, hh - .05, .06, B, x - .32, y, 1.345), fb = box(g, .04, hh - .05, .06, B, x + .32, y, 1.345); return { a, b, fa, fb, x }; });
    return v => ds.forEach(d => { d.a.position.x = d.fa.position.x = d.x - .32 - v * .6; d.b.position.x = d.fb.position.x = d.x + .32 + v * .6; });
  }
  BUILD.bendybus = function () { // articulated bus: two bus bodies joined by a round, folding joint, so the back half swings behind the front
    const g = new THREE.Group(), C = M.white, B = M.farmG; if (ANC) ANC.cab = { p: g, x: 1.5, y: 3.42, z: 0, w: 5, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .52, .36, 3.6, sd * 1.05); wheel(g, .52, .3, -.9, sd * .88); wheel(g, .52, .3, -.9, sd * 1.18); });
    busShell(g, -2.2, 5.5, 2.75, C, B, [[2.45, 1.1]]); box(g, 7.72, .12, 2.57, B, 1.65, 3.05, 0); rbox(g, 2.4, .3, 1.6, C, 1.0, 3.5, 0, .1); rbox(g, .1, 1.5, 2.3, M.pane, 5.48, 2.2, 0, .04); box(g, .08, .34, 1.7, M.black, 5.5, 3.12, 0); box(g, .05, .22, 1.3, M.amber, 5.54, 3.12, 0); rbox(g, .3, .3, 2.5, M.black, 5.5, .85, 0, .06);
    [1, -1].forEach(sd => { box(g, .06, .16, .3, M.lamp, 5.5, 1.4, sd * .95); strut(g, [5.3, 2.9, sd * 1.25], [5.55, 2.7, sd * 1.55], .025, M.black); box(g, .06, .5, .22, M.black, 5.57, 2.5, sd * 1.57); });
    cyl(g, 1.24, 2.5, M.seam, -2.75, 1.95, 0, 'y'); for (let i = 0; i < 7; i++) cyl(g, 1.27, .05, M.black, -2.75, .9 + i * .35, 0, 'y'); cyl(g, 1.3, .1, M.black, -2.75, .7, 0, 'y');
    const rr = new THREE.Group(); g.add(rr); [1, -1].forEach(sd => { wheel(rr, .52, .3, -6.6, sd * .88); wheel(rr, .52, .3, -6.6, sd * 1.18); box(rr, .06, .3, .2, M.red, -9.02, 1.5, sd * 1.0); }); busShell(rr, -9.0, -3.3, 2.75, C, B, [[2.45, 1.1]]); box(rr, 5.72, .12, 2.57, B, -6.15, 3.05, 0); rbox(rr, 2.6, .3, 1.6, C, -6.4, 3.5, 0, .1); rbox(rr, .25, .3, 2.5, M.black, -9.0, .85, 0, .06); box(rr, .08, .9, 2.0, M.pane, -9.0, 2.4, 0);
    const open = busDoors(g, [4.4, .6], B, 1.85, 2.1), open2 = busDoors(rr, [-5.0], B, 1.85, 2.1);
    const P = [{ label: 'Doors', v: 0, set(v) { open(v); open2(v); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))));
  };
  BUILD.doubledecker = function () { // double-decker bus: two floors of seats, with a big window at the front of the top deck
    const g = new THREE.Group(), C = M.red2, B = M.red2; if (ANC) ANC.cab = { p: g, x: 0, y: 4.98, z: 0, w: 6, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .52, .36, 3.2, sd * 1.05); wheel(g, .52, .3, -2.9, sd * .88); wheel(g, .52, .3, -2.9, sd * 1.18); });
    busShell(g, -5.0, 5.0, 4.3, C, B, [[2.3, .95], [4.0, .95]]); box(g, 10.02, .16, 2.57, M.busY, 0, 3.15, 0); box(g, 10.02, .1, 2.57, M.black, 0, .78, 0);
    rbox(g, .1, 1.2, 2.3, M.pane, 4.98, 2.2, 0, .04); rbox(g, .1, 1.05, 2.3, M.pane, 4.98, 4.0, 0, .04); box(g, .08, .34, 1.5, M.black, 5.0, 3.15, 0); box(g, .05, .22, 1.2, M.amber, 5.04, 3.15, 0); rbox(g, .3, .3, 2.5, M.black, 5.0, .85, 0, .06); rbox(g, .25, .3, 2.5, M.black, -5.0, .85, 0, .06); box(g, .08, .8, 2.0, M.pane, -5.0, 4.0, 0); box(g, .08, .8, 2.0, M.pane, -5.0, 2.3, 0);
    [1, -1].forEach(sd => { box(g, .06, .16, .3, M.lamp, 5.0, 1.3, sd * .95); box(g, .06, .3, .2, M.red, -5.02, 1.5, sd * 1.0); strut(g, [4.8, 2.9, sd * 1.25], [5.05, 2.7, sd * 1.55], .025, M.black); box(g, .06, .5, .22, M.black, 5.07, 2.5, sd * 1.57); });
    for (let i = 0; i < 6; i++) box(g, .5, .08, .04, M.steel, -1.6 - i * .28, 1.5 + i * .3, -1.3).rotation.z = 0; rbox(g, 1.6, .25, 1.4, M.tankS, -2.5, 5.05, 0, .08);
    const open = busDoors(g, [4.0, -.6], M.busY, 1.75, 1.9);
    const P = [{ label: 'Doors', v: 0, set(v) { open(v); } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .7) + .4))));
  };
  function flatLoad(cg, kind) { // a load strapped to the flatbed: the deck top is at y = 1.28 and runs from x = -3.7 to 1.15
    while (cg.children.length) cg.remove(cg.children[0]); const cx = -1.3, y0 = 1.28, straps = (xs, h, w) => xs.forEach(x => { box(cg, .08, .02, w + .06, M.orange, x, y0 + h + .01, 0); [1, -1].forEach(sd => box(cg, .08, h, .02, M.orange, x, y0 + h / 2, sd * (w / 2 + .03))); });
    if (kind === 'lumber') { for (let l = 0; l < 3; l++) { for (let i = 0; i < 2; i++) { rbox(cg, 4.4, .42, .95, M.wood, cx, y0 + .27 + l * .52, -.52 + i * 1.04, .02); for (let k = 0; k < 4; k++) box(cg, .02, .1, .97, M.seam, cx + 2.21, y0 + .12 + l * .52 + k * .1, -.52 + i * 1.04); } [-1.5, 1.5].forEach(dx => box(cg, .1, .08, 2.1, M.wood, cx + dx, y0 + .53 + l * .52, 0)); } straps([-2.8, -1.3, .2], 1.62, 2.06); return; }
    if (kind === 'pipes') { [[.58, -.6], [.58, .6], [1.6, 0]].forEach(q => { const o = mesh(new THREE.CylinderGeometry(.56, .56, 4.4, 22, 1, true), M.concrete, cx, y0 + q[0], q[1]); o.rotation.z = Math.PI / 2; o.material.side = THREE.DoubleSide; cg.add(o); [1, -1].forEach(sd => { const r = mesh(new THREE.RingGeometry(.42, .56, 22), M.concrete, cx + sd * 2.2, y0 + q[0], q[1]); r.rotation.y = sd * Math.PI / 2; cg.add(r); }); const c = mesh(new THREE.CylinderGeometry(.42, .42, 4.38, 18, 1, true), M.seam, cx, y0 + q[0], q[1]); c.rotation.z = Math.PI / 2; c.material.side = THREE.DoubleSide; cg.add(c); });
      [-2.8, .2].forEach(x => [1, -1].forEach(sd => { const w = box(cg, .2, .3, .3, M.wood, x, y0 + .14, sd * 1.05); w.rotation.x = sd * .6; })); straps([-2.8, -1.3, .2], 2.2, 2.3); return; }
    if (kind === 'crates') { [[-3.0, 0], [-1.85, 0], [-.7, 0], [.45, 0]].forEach((q, i) => { rbox(cg, 1.05, 1.0, 1.9, M.wood, q[0], y0 + .5, 0, .03); [1, -1].forEach(sd => { box(cg, 1.07, .1, .03, M.seam, q[0], y0 + .5, sd * .96); box(cg, .1, 1.0, .03, M.seam, q[0] - .4, y0 + .5, sd * .96); box(cg, .1, 1.0, .03, M.seam, q[0] + .4, y0 + .5, sd * .96); }); }); rbox(cg, 1.05, .9, 1.5, M.wood, -1.3, y0 + 1.45, 0, .03); box(cg, .5, .3, .02, M.red2, -1.3, y0 + 1.5, .76); straps([-2.45, -.1], 1.02, 1.92); return; }
    if (kind === 'container') { rbox(cg, 4.7, 2.1, 2.2, M.blueC, cx, y0 + 1.05, 0, .04); for (let i = 0; i < 14; i++) [1, -1].forEach(sd => box(cg, .1, 1.9, .04, M.blueT, cx - 2.1 + i * .32, y0 + 1.05, sd * 1.11)); box(cg, .04, 1.9, 2.0, M.blueT, cx - 2.36, y0 + 1.05, 0); [.5, -.5].forEach(z => cyl(cg, .03, 1.8, M.steel, cx - 2.39, y0 + 1.05, z, 'y')); [[2.3, 1.05], [2.3, -1.05], [-2.3, 1.05], [-2.3, -1.05]].forEach(q => { box(cg, .16, .16, .16, M.steel, cx + q[0], y0 + .08, q[1]); box(cg, .16, .16, .16, M.steel, cx + q[0], y0 + 2.03, q[1]); }); return; }
  }
  BUILD.rollback = function () { // flatbed tow truck: the whole bed slides back and tilts down to the road so a car can ride up onto it
    const g = new THREE.Group(), C = M.farmG; roadBase(g, { cab: C, axles: [2.35, -2.3], len: 6.8 }); box(g, 5.4, .12, 1.4, M.black, -1.3, 1.14, 0); [1, -1].forEach(sd => { rbox(g, 1.2, .5, .4, M.steel, -.2, .95, sd * 1.0, .04); for (let i = 0; i < 5; i++) box(g, .5, .14, .02, i % 2 ? M.white : M.red, -3.6 + i * .5, .98, sd * .5); });
    box(g, .12, 1.5, .12, M.black, 1.25, 2.1, .9); box(g, .12, 1.5, .12, M.black, 1.25, 2.1, -.9); box(g, .12, .12, 1.9, M.black, 1.25, 2.9, 0); const bcs = [.6, 0, -.6].map(z => box(g, .22, .14, .34, M.amber, 1.25, 3.03, z)); box(g, .1, .9, 1.9, M.black, 1.25, 1.75, 0);
    const tilt = new THREE.Group(); tilt.position.set(-3.3, 1.22, 0); g.add(tilt); const bed = new THREE.Group(); tilt.add(bed); box(bed, 6.0, .14, 2.4, M.steel, 0, .07, 0); [1, -1].forEach(sd => { box(bed, 6.0, .22, .08, C, 0, .2, sd * 1.2); for (let i = 0; i < 5; i++) box(bed, .12, .1, .02, M.black, -2.4 + i * 1.2, .2, sd * 1.25); }); box(bed, .1, .5, 2.4, C, 2.95, .32, 0); cyl(bed, .16, .5, M.black, 2.6, .32, 0); strut(bed, [2.4, .32, 0], [.6, .2, 0], .02, M.black);
    g.userData.tool = box(bed, .5, .1, 2.3, M.black, -3.2, .0, 0); g.userData.tool.rotation.z = .25; for (let i = 0; i < 9; i++) box(bed, .04, .02, 2.2, M.seam, -2.6 + i * .65, .145, 0);
    const tow = car(bed, -.4, .14, 0, M.carA, 0); tow.scale.setScalar(1.3); g.userData.tow = tow;
    const P = [{ label: 'Bed', v: 0, set(v) { bed.position.x = 2.7 - v * 3.3; tilt.rotation.z = v * .24; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.min(1, Math.sin(t * .5) * .8 + .4))), (t, on) => { bcs.forEach((b, i) => b.material = on && Math.sin(t * 9 + i * 2.1) > 0 ? M.lamp : M.amber); });
  };
  BUILD.ambulance = function () {
    const g = new THREE.Group(); roadBase(g, { cab: M.white, axles: [2.35, -2.0], len: 6.2, hood: true });
    rbox(g, 4.3, 2.5, 2.48, M.white, -1.15, 2.45, 0, .1); box(g, 4.32, .3, 2.5, M.red2, -1.15, 1.72, 0); box(g, 4.32, .16, 2.5, M.red2, -1.15, 2.3, 0); box(g, 1.5, .22, 2.27, M.red2, 2.3, 1.72, 0); box(g, 1.72, .12, 1.64, M.red2, 3.95, 1.7, 0); for (let i = -3; i <= 3; i++) box(g, .07, .2, .3, i % 2 ? M.lamp : M.red, 1.03, 3.5, i * .34); [1, -1].forEach(sd => { let q = [-2.7, 2.38]; [[-2.45, 2.38], [-2.3, 2.75], [-2.1, 1.95], [-1.92, 3.25], [-1.72, 2.1], [-1.55, 2.38], [-1.2, 2.38]].forEach(n => { strut(g, [q[0], q[1], sd * 1.26], [n[0], n[1], sd * 1.26], .035, M.red2); q = n; }); box(g, .5, .5, .03, M.chrome, .45, 1.5, sd * 1.25); });
    [1, -1].forEach(s => { [0, 1, 2].forEach(i => { const b = box(g, .62, .17, .02, M.blueC, -.75, 3.1, s * 1.25); b.rotation.z = i * Math.PI / 3; }); box(g, .05, .3, .025, M.white, -.75, 3.1, s * 1.255);
      box(g, .6, .5, .03, M.pane, .35, 3.05, s * 1.245); [-3.0, -1.55, -.7, .75].forEach(x => box(g, .02, .62, .012, M.seam, x, 1.5, s * 1.243)); box(g, 3.8, .02, .012, M.seam, -1.1, 1.8, s * 1.243); [-2.3, -1.1, 0].forEach(x => box(g, .14, .04, .03, M.chrome, x, 1.62, s * 1.25));
      box(g, .34, .16, .04, M.red, .4, 3.52, s * 1.245); box(g, .34, .16, .04, M.red, -2.9, 3.52, s * 1.245); box(g, .34, .16, .04, M.lamp, -1.25, 3.52, s * 1.245);
      box(g, .07, .2, .34, M.red, 1.02, 3.5, s * .95); box(g, .05, .2, .34, M.red, -3.31, 3.5, s * .95); box(g, .05, .26, .3, M.red, -3.31, 1.5, s * .95); box(g, .04, .5, .62, M.pane, -3.31, 3.0, s * .5); box(g, .05, .05, .18, M.chrome, -3.33, 2.3, s * .12); });
    box(g, .07, .2, .6, M.lamp, 1.02, 3.5, 0); box(g, .05, .2, .5, M.amber, -3.31, 3.5, 0); box(g, .03, 2.3, .02, M.seam, -3.31, 2.5, 0); rbox(g, .45, .14, 2.4, M.steel, -3.52, .95, 0, .04);
    for (let i = -3; i <= 3; i++) { if (!i) continue; const b = box(g, .025, .62, .17, i % 2 ? M.red2 : M.busY, -3.315, 1.9, i * .31); b.rotation.x = (i < 0 ? -1 : 1) * .62; }
    rbox(g, 1.0, .22, 1.2, M.white, -1.6, 3.8, 0, .06); cyl(g, .012, .8, M.black, .6, 4.1, .9, 'y');
    box(g, .02, 2.2, 2.3, M.black, -3.36, 2.5, 0);
    const stg = new THREE.Group(); stg.position.set(-2.45, 1.45, 0); g.add(stg); rbox(stg, 1.9, .14, .7, M.steel, 0, 0, 0, .04); rbox(stg, 1.8, .16, .62, M.white, 0, .15, 0, .06); rbox(stg, 1.0, .1, .64, M.red2, -.3, .25, 0, .04); rbox(stg, .4, .14, .44, M.white, .62, .28, 0, .06); [1, -1].forEach(sd => box(stg, 1.5, .04, .04, M.chrome, 0, .3, sd * .36));
    const legs = [-.7, .7].map(x => { const l = new THREE.Group(); l.position.set(x, -.05, 0); stg.add(l); [1, -1].forEach(sd => { box(l, .05, .9, .05, M.steel, 0, -.45, sd * .28); cyl(l, .1, .06, M.black, 0, -.95, sd * .28); }); return l; });
    const drs = [1, -1].map(sd => { const d = new THREE.Group(); d.position.set(-3.4, 0, sd * 1.2); g.add(d); box(d, .06, 2.2, 1.18, M.white, 0, 2.5, -sd * .59); box(d, .02, .5, .62, M.pane, -.035, 3.0, -sd * .62); box(d, .03, .26, .3, M.red, -.035, 1.55, -sd * .25); box(d, .04, .05, .18, M.chrome, -.04, 2.3, -sd * 1.06); for (let i = 1; i <= 3; i++) { const c = box(d, .02, .62, .17, i % 2 ? M.red2 : M.busY, -.035, 1.95, -sd * (i * .31)); c.rotation.x = sd * .62; } return d; }); // rear doors on hinges, with the stretcher inside
    const lb = lightbar(g, 2.12, 3.08, 0, 1.7), P = [{ label: 'Lights', v: 1, set() {} }, { label: 'Doors', v: 0, set(v) { const a = Math.min(1, v * 2), b = Math.max(0, v * 2 - 1); drs.forEach((d, i) => d.rotation.y = (i ? -1 : 1) * a * 1.9); stg.position.x = -2.45 - b * 2.3; legs.forEach((l, i) => l.scale.y = Math.max(.02, Math.min(1, (b - (i ? .25 : .7)) * 4))); } }]; // first half: the doors swing open; second half: the stretcher rolls out and its legs drop
    return mk(g, P, null, (t, on) => { lb(t, on && P[0].v > .3); });
  };
  function van(g, body, band) { roadBase(g, { cab: body, axles: [2.35, -2.2] }); rbox(g, 4.6, 2.6, 2.4, body, -1.2, 2.55, 0, .12); box(g, 4.62, .28, 2.42, band, -1.2, 1.75, 0); box(g, 2.4, 1.0, .05, M.black, -1.2, 2.75, 1.21); box(g, 2.6, .08, .5, M.steel, -1.2, 2.2, 1.42);
    const aw = new THREE.Group(); aw.position.set(-1.2, 3.3, 1.23); g.add(aw); for (let i = 0; i < 6; i++) box(aw, .44, .06, 1.1, i % 2 ? M.white : band, -1.1 + i * .44, 0, .55); return { label: 'Window', v: 1, set(v) { aw.rotation.x = (1 - v) * 1.5; } }; }
  BUILD.food = function () {
    const g = new THREE.Group(), p = stepvan(g, M.blueT, M.busY); cyl(g, .25, .5, M.steel, -2.4, 3.95, -.4, 'y'); cyl(g, .32, .06, M.steel, -2.4, 4.22, -.4, 'y'); box(g, .9, .7, .04, M.black, -3.0, 2.8, 1.215); for (let i = 0; i < 4; i++) box(g, .7, .03, .045, M.white, -3.0, 2.58 + i * .15, 1.215); rbox(g, .9, .3, .7, M.steel, 0, 3.86, .3, .05); cyl(g, .2, .7, M.white, -3.75, 1.5, -.5, 'y'); const st = drops(g, 6, M.steamM, .16);
    return mk(g, [p], t => p.set(Math.min(1, Math.max(0, Math.sin(t * .5) * 2 + .5))), (t, on) => st.forEach((m, i) => { const u = (t * .4 + i / 6) % 1; m.visible = on; m.position.set(-2.4 + Math.sin(i + t) * .15, 4.2 + u * 1.6, -.4); m.scale.setScalar(.8 + u * 1.5); }));
  };
  BUILD.icecream = function () {
    const g = new THREE.Group(), p = stepvan(g, M.white, M.blueC, M.pink); for (let i = 0; i < 12; i++) [1, -1].forEach(sd => { const m = mesh(new THREE.SphereGeometry(.2, 10, 8), i % 2 ? M.pink : M.white, -3.3 + i * .465, 3.72, sd * 1.14); m.scale.y = .6; g.add(m); }); [[2.2, .8], [2.2, -.8]].forEach(q => { cyl(g, .12, .1, M.steel, q[0] - 1.2, 3.8, q[1], 'y'); const h = mesh(new THREE.ConeGeometry(.2, .36, 12), M.steel, q[0] - 1.0, 3.9, q[1]); h.rotation.z = Math.PI / 2; g.add(h); }); const c = mesh(new THREE.ConeGeometry(.5, 1.3, 18), M.conew, -1.2, 4.45, 0); c.rotation.z = Math.PI; g.add(c); g.add(mesh(new THREE.SphereGeometry(.56, 18, 14), M.pink, -1.2, 5.3, 0)); g.add(mesh(new THREE.SphereGeometry(.14, 10, 8), M.red2, -1.2, 5.9, 0));
    [1, -1].forEach(s => box(g, .06, .2, .3, M.pink, -3.52, 3.5, s * .8));
    return mk(g, [p], t => p.set(Math.min(1, Math.max(0, Math.sin(t * .5) * 2 + .5))));
  };
  BUILD.pickup = function () { // full-size crew-cab pickup: tall square hood, big grille, four doors, a short bed
    const g = new THREE.Group(), C = M.blueT; if (ANC) ANC.cab = { p: g, x: -.05, y: 2.16, z: 0, w: 1.5, d: 1.7 };
    [[1.75, .88], [1.75, -.88], [-1.65, .88], [-1.65, -.88]].forEach(p => wheel(g, .47, .3, p[0], p[1]));
    rbox(g, 5.5, .62, 1.9, C, 0, .98, 0, .12); rbox(g, 1.6, .42, 1.84, C, 1.92, 1.42, 0, .1); box(g, 1.3, .03, .04, M.seam, 1.9, 1.635, 0);
    prof(g, [[-.9, 1.25], [-.82, 2.12], [.75, 2.12], [1.28, 1.5], [1.28, 1.25]], 1.8, C, 0, 0, 0, .06); prof(g, [[-.72, 1.52], [-.68, 2.02], [.7, 2.02], [1.06, 1.56], [1.06, 1.52]], 1.94, M.pane, 0, 0, 0, 0); box(g, .09, .52, 1.95, C, .0, 1.77, 0); shield(g, .75, 2.12, 1.28, 1.5, 1.6); box(g, .05, .44, 1.5, M.pane, -.94, 1.8, 0);
    box(g, .08, .55, 1.8, C, -.95, 1.55, 0); box(g, .06, .62, 1.5, M.black, 2.76, 1.22, 0); for (let i = 0; i < 4; i++) box(g, .03, .06, 1.44, M.chrome, 2.79, 1.02 + i * .14, 0); box(g, .05, .07, 1.6, M.chrome, 2.78, 1.56, 0);
    rbox(g, .24, .28, 1.96, M.chrome, 2.82, .74, 0, .06); rbox(g, .22, .26, 1.96, M.chrome, -2.82, .74, 0, .06); box(g, .02, .14, .4, M.white, 2.95, .74, 0); box(g, .02, .14, .4, M.white, -2.94, .74, 0); cyl(g, .012, .7, M.black, 1.2, 2.2, -.6, 'y');
    [1, -1].forEach(sd => { box(g, 1.85, .55, .08, C, -1.83, 1.55, sd * .9); box(g, 1.85, .05, .12, M.black, -1.83, 1.84, sd * .9); box(g, .07, .36, .3, M.lamp, 2.76, 1.32, sd * .77); box(g, .06, .1, .3, M.amber, 2.76, 1.08, sd * .77); box(g, .05, .42, .14, M.red, -2.76, 1.42, sd * .87);
      prof(g, [[1.12, .86], [1.28, 1.38], [2.22, 1.38], [2.38, .86], [2.22, 1.27], [1.28, 1.27]], .12, M.black, 0, 0, sd * .93, .01); prof(g, [[-2.28, .86], [-2.12, 1.38], [-1.18, 1.38], [-1.02, .86], [-1.18, 1.27], [-2.12, 1.27]], .12, M.black, 0, 0, sd * .93, .01);
      box(g, 1.95, .06, .22, M.steel, .15, .6, sd * 1.0); box(g, .02, .62, .012, M.seam, 1.05, 1.0, sd * .958); box(g, .02, .9, .012, M.seam, .0, 1.2, sd * .958); box(g, .02, .62, .012, M.seam, -.88, 1.0, sd * .958); [.55, -.42].forEach(x => box(g, .14, .04, .03, M.chrome, x, 1.32, sd * .965));
      strut(g, [1.05, 1.6, sd * .92], [1.12, 1.68, sd * 1.14], .02, M.black); box(g, .06, .24, .18, M.black, 1.14, 1.72, sd * 1.16); });
    const gate = new THREE.Group(); gate.position.set(-2.72, 1.3, 0); g.add(gate); box(gate, .08, .54, 1.72, C, 0, .27, 0); box(gate, .03, .06, .3, M.black, -.05, .42, 0); rbox(g, .6, .34, 1.6, M.steel, -1.25, 1.48, 0, .04); box(g, .02, .04, 1.4, M.chrome, -.94, 1.6, 0); [0, 1, 2].forEach(i => cyl(g, .07, 1.5, M.pipe, -1.9, 1.38 + (i === 2 ? .13 : 0), -.5 + (i % 2) * .16 + (i === 2 ? .08 : 0), 'x'));
    const P = [{ label: 'Gate', v: 0, set(v) { gate.rotation.z = v * 1.5; } }];
    return mk(g, P, t => P[0].set(Math.max(0, Math.sin(t * .7))));
  };
  BUILD.beach = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => { wheel(g, 1.0, .6, -1.0, s * 1.05, M.rimY); wheel(g, .55, .36, 1.7, s * .95, M.rimY); wheel(g, .5, .4, -5.0, s * 1.45); });
    rbox(g, 2.2, .85, .95, M.blueC, 1.2, 1.55, 0, .14); box(g, .06, .6, .7, M.black, 2.32, 1.55, 0); box(g, 3.4, .4, .8, M.black, .5, 1.0, 0); opCab(g, 1.4, 1.6, 1.5, -.7, 1.6, 0, M.blueC); cyl(g, .06, 1.0, M.chrome, 1.5, 2.4, .35, 'y'); box(g, 1.6, .1, .1, M.black, -2.6, .85, 0);
    rbox(g, 2.4, 1.2, 2.7, M.blueC, -4.6, 1.3, 0, .1); prof(g, [[-3.1, .2], [-3.1, .5], [-4.0, 1.7], [-4.2, 1.5]], 2.5, M.steel, 0, 0, 0, .02); const rk = cyl(g, .26, 2.5, M.black, -3.0, .3, 0); for (let i = 0; i < 8; i++) box(rk, .56, .05, .05, M.steel, 0, 0, -1.1 + i * .31).rotation.z = i;
    const hop = new THREE.Group(); hop.position.set(-5.9, 2.0, 0); g.add(hop); rbox(hop, 1.3, 1.0, 2.6, M.blueT, .1, .3, 0, .1); const ps = drops(g, 12, M.brick, .09);
    for (let i = 0; i < 4; i++) box(g, .02, .05, .6, M.blueC, 2.35, 1.35 + i * .13, 0); for (let k = -2; k < 3; k++) box(g, .3, .4, .12, M.black, 2.55, .95, k * .15); box(g, .16, .16, 1.9, M.black, 1.7, .55, 0); beacon(g, -.7, 3.28, 0); cyl(g, .1, .3, M.black, .9, 2.15, -.3, 'y'); cyl(g, .09, .03, M.chrome, 1.5, 2.92, .35, 'y').rotation.z = .5;
    [1, -1].forEach(s => { box(g, .06, .12, .16, M.lamp, 2.32, 1.82, s * .3); box(g, 1.2, .3, .06, M.steel, 1.3, 1.12, s * .43); for (let i = 0; i < 4; i++) box(g, .04, .4, .02, M.black, .6 + i * .14, 1.6, s * .485); box(g, .02, .7, .02, M.seam, 1.5, 1.55, s * .48); box(g, .4, .05, .3, M.steel, .3, .8, s * .64); box(g, .4, .05, .3, M.steel, .3, 1.15, s * .64); strut(g, [.52, .85, s * .78], [.2, 1.7, s * .78], .025, M.black); box(g, .08, .14, .2, M.red, -2.02, 1.75, s * 1.05); box(g, .08, .12, .2, M.amber, -2.02, 1.92, s * 1.05); rbox(g, .6, .36, .26, M.blueC, .7, 1.25, -s * .0 + s * .55, .05); });
    for (let i = 0; i < 6; i++) box(g, 2.2, .03, .03, M.steel, -4.6, 1.92, -1.1 + i * .44); box(g, .3, .1, 2.6, M.steel, -3.5, .12, 0); for (let i = 0; i < 5; i++) { const sl = box(g, .06, .04, 2.4, M.black, -3.25 - i * .19, .52 + i * .25, 0); sl.rotation.z = -.93; }
    box(hop, 1.34, .08, 2.64, M.blueC, .1, .82, 0); box(hop, .02, .16, 2.4, M.yellow, -.56, 0, 0);
    [1, -1].forEach(s => { for (let i = 0; i < 4; i++) box(g, .06, 1.0, .02, M.blueT, -5.5 + i * .6, 1.3, s * 1.36); box(g, 1.2, .06, .5, M.blueC, -5.0, 1.05, s * 1.45); box(g, .06, .14, .2, M.red, -5.82, 1.0, s * 1.0); cyl(hop, .08, .14, M.steel, 0, -.2, s * 1.32); });
    const P = [{ label: 'Hopper', v: 0, set(v) { hop.rotation.z = v * 1.1; } }];
    return mk(g, P, t => P[0].set(0), (t, on) => { rk.rotation.z = on ? t * 7 : 0; ps.forEach((m, i) => { const u = (t * .8 + i / 12) % 1; m.visible = on; m.position.set(-3.1 - u * 1.0, .4 + u * 1.25, -1.1 + (i % 6) * .44); }); });
  };
  BUILD.delimber = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 3.8, .9, .65, 0, s * 1.2)); box(g, 2.2, .4, 2.0, M.black, 0, .66, 0); cyl(g, .78, .3, M.steel, 0, 1.03, 0, 'y');
    const up = new THREE.Group(); up.position.y = 1.18; g.add(up); box(up, 3.2, .18, 2.4, M.black, -.5, .09, 0); rbox(up, 2.2, 1.3, 2.3, M.yellow, -1.0, .85, 0, .16); opCab(up, 1.4, 1.6, 1.0, .5, .18, .7, M.yellow);
    prof(up, [[.6, .5], [.6, 1.0], [1.9, 3.0], [2.3, 2.9], [2.3, 2.5], [1.0, .5]], .45, M.yellow, 0, 0, -.3, .03); const sl = new THREE.Group(); sl.position.set(2.1, 2.75, -.3); up.add(sl); rbox(sl, 7.0, .38, .38, M.yellow, 1.5, 0, 0, .05);
    const hd = new THREE.Group(); hd.position.set(5.0, -.2, 0); sl.add(hd); box(hd, .5, .7, .7, M.black, 0, -.2, 0); [1, -1].forEach(s => { const k = mesh(new THREE.TorusGeometry(.3, .05, 8, 14, Math.PI), M.steel, s * .15, -.65, 0); k.rotation.y = Math.PI / 2; k.rotation.x = Math.PI; hd.add(k); }); box(up, .5, .6, .7, M.black, 2.4, 2.4, -.3);
    const lg = new THREE.Group(); lg.position.set(2.4, 2.02, -.3); up.add(lg); cyl(lg, .22, 8.0, M.bark, 3.0, 0, 0, 'x'); cyl(lg, .18, 8.02, M.wood, 3.0, 0, 0, 'x'); const tw = []; for (let i = 0; i < 7; i++) { const c = mesh(new THREE.ConeGeometry(.45, 1.3, 8), M.pine, 4.6 + i * .42, 0, 0); c.rotation.x = i * 1.3; c.geometry.translate(0, .65, 0); lg.add(c); tw.push(c); }
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { up.rotation.y = (v - .5) * 6.283; } }, { label: 'Slide', v: .5, set(v) { sl.position.x = 1.2 + v * 2.2; } }];
    return mk(g, P, t => { P[0].set(.5); P[1].set(Math.sin(t * .8) * .5 + .5); }, null, { tracked: true, tickLog: lg, twigs: tw, update2: 0 });
  };
  BUILD.duck = function () {
    const g = new THREE.Group(); [2.4, -1.0, -2.3].forEach(x => [1, -1].forEach(s => wheel(g, .5, .36, x, s * 1.08)));
    prof(g, [[-4.0, 1.0], [-4.2, 2.2], [4.4, 2.2], [3.6, 1.0], [2.6, .75], [-3.4, .75]], 2.4, M.busY, 0, 0, 0, .08); box(g, 8.5, .2, 2.44, M.blueC, .1, 1.95, 0); box(g, .06, .9, 2.0, M.glass, 2.7, 2.75, 0);
    [[2.7, 1.1], [2.7, -1.1], [-.3, 1.1], [-.3, -1.1], [-3.5, 1.1], [-3.5, -1.1]].forEach(p => box(g, .08, 1.7, .08, M.white, p[0], 3.05, p[1])); rbox(g, 6.6, .1, 2.5, M.white, -.4, 3.95, 0, .05); for (let i = 0; i < 5; i++) box(g, .5, .5, 2.0, M.blueT, 1.6 - i * 1.1, 2.45, 0);
    [1, -1].forEach(s => { [2.4, -1.65].forEach((x, i) => prof(g, [[x - (i ? 1.45 : .75), .74], [x - (i ? 1.25 : .55), 1.42], [x + (i ? 1.25 : .55), 1.42], [x + (i ? 1.45 : .75), .74], [x + (i ? 1.2 : .5), 1.3], [x - (i ? 1.2 : .5), 1.3]], .1, M.black, 0, 0, s * 1.2, .01)); box(g, 8.3, .1, .08, M.black, .05, 1.55, s * 1.22); box(g, 6.3, .05, .05, M.white, -.4, 2.75, s * 1.1); box(g, .1, .2, .34, M.lamp, 4.02, 1.9, s * .75); box(g, .08, .3, .2, M.red, -4.2, 1.9, s * .9); box(g, .9, .9, .06, M.glass, 3.1, 2.75, s * 1.02);
      [1.0, -1.9].forEach(x => { const r = mesh(new THREE.TorusGeometry(.3, .09, 8, 18), M.orange, x, 1.95, s * 1.27); g.add(r); [0, 1, 2, 3].forEach(k => { const w = box(g, .1, .2, .04, M.white, x + Math.cos(k * 1.571 + .785) * .3, 1.95 + Math.sin(k * 1.571 + .785) * .3, s * 1.3); w.rotation.z = k * 1.571 + .785 + 1.571; }); }); for (let i = 0; i < 6; i++) { const rp = mesh(new THREE.TorusGeometry(.3, .025, 6, 12, Math.PI), M.white, -3.1 + i * 1.15, 1.5, s * 1.23); rp.rotation.z = Math.PI; g.add(rp); }
      strut(g, [2.7, 3.3, s * 1.1], [3.0, 3.1, s * 1.45], .02, M.black); box(g, .05, .3, .2, M.black, 3.02, 3.0, s * 1.47); box(g, 6.6, .12, .03, M.blueC, -.4, 3.9, s * 1.25); for (let i = 0; i < 5; i++) box(g, .1, .5, .9, M.blueT, 1.32 - i * 1.1, 2.9, s * .52); });
    box(g, .08, .08, 2.1, M.white, 2.7, 3.2, 0); box(g, .08, .08, 2.1, M.white, 2.7, 2.3, 0); rbox(g, .5, .5, .6, M.black, 2.15, 2.45, .55, .06); box(g, .1, .6, .6, M.black, 1.92, 2.8, .55); const sw = mesh(new THREE.TorusGeometry(.2, .03, 6, 16), M.black, 2.5, 2.75, .55); sw.rotation.y = Math.PI / 2; sw.rotation.z = .3; g.add(sw); strut(g, [2.5, 2.75, .55], [2.65, 2.3, .55], .025, M.black);
    rbox(g, .9, .08, 1.0, M.blueC, 3.45, 2.24, 0, .03); box(g, .1, .04, .1, M.chrome, 3.45, 2.3, .35); const sp = mesh(new THREE.TorusGeometry(.3, .14, 8, 18), M.black, 3.95, 2.3, 0); sp.rotation.x = Math.PI / 2; g.add(sp); cyl(sp ? g : g, .16, .08, M.rim, 3.95, 2.3, 0, 'y'); cyl(g, .05, .3, M.chrome, 3.3, 2.4, -.8, 'x', .1);
    cyl(g, .015, 1.2, M.chrome, -3.6, 4.55, 0, 'y'); box(g, .5, .3, .02, M.red2, -3.86, 4.95, 0); [-.3, .3].forEach(z => strut(g, [-4.28, 2.2, z], [-4.1, .9, z], .025, M.chrome)); for (let i = 0; i < 4; i++) strut(g, [-4.25 + i * .045, 2.0 - i * .32, -.3], [-4.25 + i * .045, 2.0 - i * .32, .3], .02, M.chrome); box(g, .04, .6, .5, M.blueC, -4.55, .95, 0); box(g, 1.2, .1, 1.2, M.white, -.4, 4.02, 0); [0, 1, 2].forEach(i => rbox(g, .5, .16, .36, M.orange, -3.7, 2.4 + i * .17, -.6, .04));
    const pr = new THREE.Group(); pr.position.set(-4.3, 1.0, 0); g.add(pr); cyl(pr, .06, .4, M.steel, 0, 0, 0, 'x'); [0, 1, 2].forEach(i => { const b = box(pr, .04, .5, .16, M.steel, -.15, .22, 0); b.geometry.translate(0, 0, 0); const h = new THREE.Group(); h.rotation.x = i * 2.094; h.add(b); pr.add(h); });
    return mk(g, [], null, (t, on) => { pr.rotation.x = on ? t * 14 : 0; });
  };
  BUILD.sidewalk = function () {
    const g = new THREE.Group(); [[.9, .6], [.9, -.6], [-.9, .6], [-.9, -.6]].forEach(p => wheel(g, .4, .28, p[0], p[1])); rbox(g, 1.4, .8, 1.1, M.orange, -.8, 1.0, 0, .1); opCab(g, 1.1, 1.5, 1.05, .4, .75, 0, M.orange); beacon(g, .4, 2.35, 0); cyl(g, .12, .8, M.steel, -.15, .8, 0, 'y');
    const bl = new THREE.Group(); bl.position.set(1.15, .6, 0); g.add(bl); box(bl, .5, .8, 1.5, M.orange, .55, 0, 0); box(bl, .1, .8, 1.5, M.black, .82, 0, 0); const au = cyl(bl, .3, 1.4, M.steel, .85, -.05, 0); for (let i = 0; i < 6; i++) box(au, .62, .04, .06, M.red2, 0, 0, -.6 + i * .24).rotation.z = i * .9;
    cyl(bl, .13, .9, M.orange, .5, .8, 0, 'y'); const ch = cyl(bl, .13, .6, M.orange, .5, 1.35, .2, 'z'); const ps = drops(g, 18, M.snow, .08);
    const P = [{ label: 'Blower', v: 0, set(v) { bl.rotation.z = v * .35; } }];
    return mk(g, P, t => P[0].set(0), (t, on) => { au.rotation.z = on ? t * 12 : 0; arc(ps, t, on, [1.65, 2.0, .5], .4, 3.2, 4.2, 1.0); });
  };
  BUILD.bwe = function () {
    const g = new THREE.Group(); [1, -1].forEach(s => track(g, 8, 1.6, 1.7, 0, s * 3.6)); track(g, 6, 1.4, 1.5, -1, 0); box(g, 8, 1.0, 8.6, M.steel, 0, 2.1, 0); cyl(g, 3.0, .6, M.black, 0, 2.9, 0, 'y');
    const up = new THREE.Group(); up.position.y = 3.2; g.add(up); box(up, 5, 1.2, 5, M.yellow, 0, .6, 0); [[1.6, 1.6], [1.6, -1.6], [-1.6, 1.6], [-1.6, -1.6]].forEach(p => box(up, .5, 9, .5, M.yellow, p[0], 5.5, p[1])); for (let i = 0; i < 4; i++) box(up, 3.7, .3, 3.7, M.yellowD, 0, 2.5 + i * 2.2, 0); opCab(up, 2.0, 1.8, 2.0, 2.4, 3.2, 2.6, M.yellow);
    const bm = new THREE.Group(); bm.position.set(1.6, 5.0, 0); up.add(bm); [1, -1].forEach(s => { box(bm, 17, .5, .4, M.yellow, 8.5, 0, s * 1.4); box(bm, 17, .3, .3, M.yellow, 8.5, 1.6, s * 1.4); for (let i = 0; i < 9; i++) strut(bm, [i * 1.9, 0, s * 1.4], [i * 1.9 + 1.9, 1.6, s * 1.4], .08, M.yellowD); }); for (let i = 0; i < 9; i++) box(bm, .25, .25, 2.8, M.yellowD, 1 + i * 1.9, 0, 0); box(bm, 16, .15, 1.8, M.black, 8, .3, 0);
    const wh = new THREE.Group(); wh.position.set(17.5, .4, 0); bm.add(wh); const ring = mesh(new THREE.TorusGeometry(4.2, .35, 8, 36), M.steel); wh.add(ring); cyl(wh, .5, 3.4, M.black, 0, 0, 0); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; strut(wh, [0, 0, 0], [Math.cos(a) * 4.2, Math.sin(a) * 4.2, 0], .1, M.steel); const b = new THREE.Group(); b.position.set(Math.cos(a) * 4.7, Math.sin(a) * 4.7, 0); b.rotation.z = a + 1.9; bucket(b, 1.6, 1.0, M.black, false); wh.add(b); }
    const cb = new THREE.Group(); cb.position.set(-1.6, 6.0, 0); up.add(cb); [1, -1].forEach(s => box(cb, 10, .5, .4, M.yellow, -5, 0, s * 1.2)); rbox(cb, 3, 2.4, 3.4, M.black, -9.5, -.6, 0, .2);
    const m1 = strut(up, [0, 10.2, 0], [16, 6.2, 0], .1, M.black), m2 = strut(up, [0, 10.2, 0], [-10.5, 6.6, 0], .1, M.black); const cv = box(g, 12, .5, 1.6, M.yellowD, -8.5, 3.4, 2.2); cv.rotation.z = -.16; strut(g, [-13.5, 0, 2.2], [-13.5, 4.1, 2.2], .15, M.steel);
    const P = [{ label: 'Spin', v: .5, set(v) { up.rotation.y = (v - .5) * 1.6; } }, { label: 'Boom', v: .4, set(v) { bm.rotation.z = -.3 + v * .5; m1.visible = Math.abs(v - .4) < .06; } }, { label: 'Wheel', v: .6, set() {} }];
    return mk(g, P, t => { P[0].set(.5 + Math.sin(t * .2) * .15); P[1].set(.4); }, (t, on) => { wh.rotation.z = on ? -t * 1.2 * (.3 + P[2].v) : 0; }, { tracked: true });
  };
  BUILD.smasher = function () { // trash smasher: a truck with a boom that pushes a heavy spiked steel roller down into a dumpster to squash what is inside
    const g = new THREE.Group(), C = M.lime; roadBase(g, { cab: C, axles: [2.35, -2.2], len: 6.6 }); box(g, 4.5, .2, 2.3, M.black, -1.2, 1.22, 0);
    [1, -1].forEach(s => { rbox(g, 2.0, .7, .5, C, .0, 1.67, s * .9, .05); box(g, .02, .55, .012, M.seam, 0, 1.67, s * 1.156); box(g, 4.5, .1, .04, M.yellow, -1.2, 1.27, s * 1.16); box(g, .05, .3, .2, M.red, -3.47, 1.1, s * .9); }); rbox(g, .9, .6, 1.1, M.black, .55, 1.62, 0, .06);
    cyl(g, .5, .5, M.black, -1.6, 1.55, 0, 'y'); cyl(g, .34, .6, C, -1.6, 1.95, 0, 'y');
    const b1 = new THREE.Group(); b1.position.set(-1.6, 2.2, 0); g.add(b1); rbox(b1, 3.8, .4, .4, C, -1.8, 0, 0, .05); box(b1, 1.2, .43, .43, M.black, -2.6, 0, 0); ram(b1, [-.1, -.55, 0], [-1.5, -.2, 0], .09);
    const b2 = new THREE.Group(); b2.position.set(-3.6, 0, 0); b1.add(b2); cyl(b2, .24, .6, M.steel, 0, 0, 0); rbox(b2, .32, 1.0, .32, C, 0, -.4, 0, .04); box(b2, .3, .16, 1.9, M.black, 0, -.3, 0); [1, -1].forEach(s => box(b2, .3, .8, .1, M.black, 0, -.7, s * .9));
    const dr = new THREE.Group(); dr.position.set(0, -1.0, 0); b2.add(dr); cyl(dr, .62, 1.6, M.drum, 0, 0, 0); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = box(dr, .16, .2, 1.6, M.steel, Math.cos(a) * .66, Math.sin(a) * .66, 0); r.rotation.z = a + Math.PI / 2; for (let j = 0; j < 3; j++) { const sp = cyl(dr, .07, .22, M.black, Math.cos(a) * .82, Math.sin(a) * .82, -.5 + j * .5 + (i % 2) * .22 - .11, 'y', .01); sp.rotation.z = a - Math.PI / 2; } }
    [1, -1].forEach(s => cyl(dr, .2, .04, M.black, 0, 0, s * .82));
    let on = 0, ang = 0; const pose = v => { const f = -(.05 + v * .6); b1.rotation.z = f; b2.rotation.z = -f; };
    const P = [{ label: 'Boom', v: .7, set(v) { pose(v); } }, { label: 'Roller', v: 0, set(v) { on = v > .5 ? 1 : 0; } }];
    return mk(g, P, t => { pose(.35 + Math.sin(t * .8) * .3); dr.rotation.z = t * 3; }, null, { tick(dt) { if (on) { ang += dt * 4; dr.rotation.z = ang; } } });
  };
  BUILD.rv = function () { // motorhome: a house on a bus frame. Three wall sections slide out when it is parked to make the rooms wider
    const g = new THREE.Group(), C = M.tan; [1, -1].forEach(s => { wheel(g, .52, .34, 3.0, s * 1.08); wheel(g, .52, .5, -2.6, s * 1.02); });
    rbox(g, 9.2, 2.75, 2.55, C, 0, 2.0, 0, .14); box(g, 9.22, .5, 2.57, M.tanD, 0, .92, 0); box(g, .06, 1.35, 2.3, M.pane, 4.6, 2.45, 0); box(g, .07, 1.35, .05, M.black, 4.61, 2.45, 0); box(g, .07, .06, 2.34, M.black, 4.61, 1.76, 0); box(g, .06, .3, 1.3, M.black, 4.6, 1.28, 0); rbox(g, .22, .26, 2.5, M.tanD, 4.6, .76, 0, .06); rbox(g, .2, .26, 2.5, M.tanD, -4.6, .76, 0, .06);
    [1, -1].forEach(s => { box(g, .06, .2, .42, M.lamp, 4.61, 1.28, s * .95); box(g, .06, .1, .2, M.amber, 4.61, 1.08, s * 1.0); box(g, .05, .5, .16, M.red, -4.61, 1.5, s * 1.0); box(g, 1.0, .95, .04, M.pane, 3.75, 2.42, s * 1.28); strut(g, [4.5, 2.2, s * 1.2], [4.75, 2.3, s * 1.5], .03, M.black); rbox(g, .1, .5, .24, M.chrome, 4.78, 2.25, s * 1.52, .04); [0, 1, 2].forEach(i => box(g, .04, .05, .12, M.amber, 4.5, 3.42, s * (.3 + i * .3)));
      const st = box(g, 3.4, .1, .03, M.red2, -.9, 1.34, s * 1.283); st.rotation.z = .04; box(g, 2.2, .07, .03, M.tanD, -2.6, 1.22, s * 1.283); prof(g, [[2.42, .7], [2.48, 1.45], [3.52, 1.45], [3.58, .7], [3.46, 1.36], [2.54, 1.36]], .1, M.black, 0, 0, s * 1.24, .01); prof(g, [[-3.18, .7], [-3.12, 1.45], [-2.08, 1.45], [-2.02, .7], [-2.14, 1.36], [-3.06, 1.36]], .1, M.black, 0, 0, s * 1.24, .01); });
    [1.6, -1.8].forEach(x => rbox(g, 1.1, .26, .8, M.white, x, 3.5, 0, .08)); rbox(g, .5, .12, .5, M.white, -.2, 3.44, 0, .04); cyl(g, .012, .9, M.black, 3.6, 3.8, .7, 'y'); [-.25, .25].forEach(z => strut(g, [-4.64, 1.2, z - .6], [-4.64, 3.3, z - .6], .025, M.chrome)); for (let i = 0; i < 5; i++) strut(g, [-4.64, 1.45 + i * .42, -.85], [-4.64, 1.45 + i * .42, -.35], .02, M.chrome);
    box(g, .9, .75, .04, M.pane, -3.7, 2.55, 1.28); box(g, .7, .6, .04, M.pane, .9, 2.6, -1.28);
    const door = new THREE.Group(); door.position.set(2.75, 0, 1.29); g.add(door); box(g, .9, 2.0, .02, M.black, 2.3, 2.0, 1.272); box(door, .86, 1.96, .05, C, -.45, 2.0, 0); box(door, .5, .6, .06, M.pane, -.45, 2.5, .005); box(door, .06, .14, .04, M.chrome, -.8, 1.9, .03); const step = box(g, .8, .06, .4, M.steel, 2.3, .75, 1.1);
    const slide = (xc, len, sd, wins) => { const q = new THREE.Group(); g.add(q); rbox(q, len, 1.75, .7, C, xc, 2.38, sd * .95, .05); box(q, len + .06, .06, .76, M.tanD, xc, 3.27, sd * .95); wins.forEach(w => { box(q, w[1] + .1, .8, .03, M.black, xc + w[0], 2.6, sd * 1.303); box(q, w[1], .7, .04, M.pane, xc + w[0], 2.6, sd * 1.306); }); box(q, len * .8, .08, .03, M.red2, xc, 1.72, sd * 1.303); q.userData.sd = sd; return q; };
    const sl = [slide(.2, 3.7, -1, [[-1.0, 1.1], [.8, 1.1]]), slide(-3.2, 1.9, -1, [[0, .9]]), slide(-1.0, 3.0, 1, [[-.6, 1.0], [.7, .8]])];
    const P = [{ label: 'Sides', v: 0, set(v) { sl.forEach(q => { q.position.z = q.userData.sd * v * .62; }); } }, { label: 'Door', v: 0, set(v) { door.rotation.y = v * 1.7; step.position.z = 1.1 + v * .4; } }];
    return mk(g, P, t => { P[0].set(Math.max(0, Math.min(1, Math.sin(t * .6) + .5))); P[1].set(Math.max(0, Math.sin(t * .6 - .8))); });
  };
  BUILD.knuckle = function () { // knuckle boom truck: a flatbed with a folding crane behind the cab, so it can load and unload itself
    const g = new THREE.Group(); roadBase(g, { cab: M.red2, len: 7.4, axles: [2.35, -1.8, -3.0] });
    box(g, 4.2, .16, 2.4, M.black, -1.85, 1.2, 0); box(g, 4.1, .03, 2.3, M.wood, -1.85, 1.29, 0); [1, -1].forEach(s => { box(g, 4.2, .1, .05, M.yellow, -1.85, 1.2, s * 1.21); for (let i = 0; i < 5; i++) box(g, .08, .3, .06, M.steel, -3.7 + i * .92, 1.43, s * 1.17); box(g, .05, .3, .2, M.red, -3.97, 1.05, s * .9); });
    [[-.75, 1.42, -.3], [-.75, 1.42, .3], [-.75, 1.66, 0]].forEach(q => rbox(g, 1.5, .22, .56, M.conew, q[0], q[1], q[2], .02)); box(g, .06, .5, 1.3, M.orange, -.4, 1.55, 0); box(g, .06, .5, 1.3, M.orange, -1.1, 1.55, 0);
    box(g, .9, .2, 2.5, M.black, .75, 1.2, 0); const lg = [1, -1].map(s => { const q = new THREE.Group(); q.position.set(.75, 1.15, s * 1.15); g.add(q); cyl(q, .07, .9, M.chrome, 0, -.4, 0, 'y'); cyl(q, .2, .05, M.steel, 0, -.86, 0, 'y'); return q; }); g.userData.legs = k => lg.forEach(q => { q.position.y = 1.15 - k * .26 + (1 - k) * .3; });
    const tt = new THREE.Group(); tt.position.set(.75, 1.3, 0); g.add(tt); cyl(tt, .3, 1.5, M.red2, 0, .75, 0, 'y'); cyl(tt, .4, .2, M.black, 0, .1, 0, 'y'); const b1 = new THREE.Group(); b1.position.y = 1.6; tt.add(b1); rbox(b1, 3.2, .32, .32, M.red2, 1.6, 0, 0, .05); ram(b1, [.15, -1.1, 0], [1.3, -.16, 0], .08);
    const b2 = new THREE.Group(); b2.position.set(3.2, 0, 0); b1.add(b2); cyl(b2, .2, .44, M.steel, 0, 0, 0); rbox(b2, 2.7, .26, .26, M.red2, 1.35, 0, 0, .04); box(b2, 1.0, .2, .2, M.steel, 2.5, 0, 0); ram(b2, [-.5, .3, 0], [.9, .15, 0], .06);
    const hk = new THREE.Group(); hk.position.set(2.9, 0, 0); b2.add(hk); strut(hk, [0, 0, 0], [0, -.7, 0], .03, M.black); cyl(hk, .12, .22, M.yellow, 0, -.8, 0, 'y'); const hook = mesh(new THREE.TorusGeometry(.14, .04, 8, 14, Math.PI * 1.4), M.steel, 0, -1.05, 0); hook.rotation.z = -2.4; hk.add(hook);
    const P = [{ label: 'Spin', v: 0, wrap: true, set(v) { tt.rotation.y = (v - .5) * 6.283; } }, { label: 'Boom', v: .5, set(v) { b1.rotation.z = -.1 + v * 1.2; b2.rotation.z = -2.1 + v * 1.2; hk.rotation.z = -(b1.rotation.z + b2.rotation.z); } }];
    return mk(g, P, t => { P[0].set((1 + Math.sin(t * .4) * .08) % 1); P[1].set(.5 + Math.sin(t * .8) * .25); });
  };
  BUILD.snowblower = function () { // snow blower truck: a wide spinning ribbon in front chews up deep snow and a tall chute throws it far off to the side
    const g = new THREE.Group(), C = M.yellow; roadBase(g, { cab: C, axles: [2.35, -2.2], len: 6.6 });
    rbox(g, 4.2, 1.7, 2.3, C, -1.45, 2.15, 0, .08); [1, -1].forEach(s => { box(g, 4.2, .22, .03, M.white, -1.45, 2.2, s * 1.156); for (let i = 0; i < 6; i++) box(g, .9, .04, .02, M.black, -2.6, 2.55 + i * .07, s * 1.156); cyl(g, .34, 1.1, M.yellowD, .1, .95, s * .95, 'x'); box(g, .05, .3, .2, M.red, -3.56, 1.2, s * .9); }); cyl(g, .08, .8, M.chrome, -.4, 3.3, .8, 'y'); beacon(g, 2.2, 3.1, 0);
    const hd = new THREE.Group(); hd.position.set(3.85, 0, 0); g.add(hd); box(hd, .16, 1.9, 3.3, C, .35, 1.1, 0); box(hd, 1.25, .1, 3.3, C, .95, 2.05, 0); box(hd, .5, .06, 3.3, M.steel, 1.75, 1.98, 0).rotation.z = -.35; [1, -1].forEach(s => { cyl(hd, 1.0, .1, C, 1.3, 1.08, s * 1.65); box(hd, .9, 1.0, .1, C, .75, 1.55, s * 1.65); box(hd, .7, .1, .16, M.black, 1.3, .06, s * 1.65); }); strut(hd, [.3, 1.6, .7], [-.25, 1.2, .7], .08, M.black); strut(hd, [.3, 1.6, -.7], [-.25, 1.2, -.7], .08, M.black);
    const au = new THREE.Group(); au.position.set(1.3, 1.08, 0); hd.add(au); cyl(au, .16, 3.2, M.yellowD, 0, 0, 0); for (let i = 0; i < 13; i++) { const z = -1.5 + i * .25, a = i * .8 * (z < 0 ? 1 : -1); const bl = box(au, .1, 1.8, .14, C, 0, 0, z); bl.rotation.z = a; [1, -1].forEach(e => { const r = box(au, .5, .1, .3, C, Math.cos(a + Math.PI / 2) * .85 * e, Math.sin(a + Math.PI / 2) * .85 * e, z); r.rotation.z = a; }); }
    box(g, .9, .9, 1.0, M.black, 4.25, 2.3, 0); const ch = new THREE.Group(); ch.position.set(4.25, 2.7, 0); g.add(ch); cyl(ch, .42, 1.3, M.black, 0, .65, 0, 'y'); const hood = box(ch, .8, 1.3, .85, M.black, 0, 1.6, .3); hood.rotation.x = .6; const lip = box(ch, .8, .06, .7, M.black, 0, 2.15, .95); lip.rotation.x = -.2;
    const sn = new THREE.Group(); sn.position.set(0, 2.0, .9); ch.add(sn); const fl = []; for (let i = 0; i < 16; i++) fl.push(box(sn, .22, .22, .22, M.snow, 0, 0, 0)); sn.visible = false; let on = 0, tt = 0;
    const P = [{ label: 'Blower', v: 0, set(v) { on = v > .5 ? 1 : 0; sn.visible = !!on; } }, { label: 'Chute', v: .5, set(v) { ch.rotation.y = (v - .5) * 2.6; } }];
    const run = dt => { tt += dt; au.rotation.z -= dt * 9; fl.forEach((c, i) => { const k = (tt * 1.3 + i / 16) % 1; c.position.set(Math.sin(i * 3.1) * .5 * k, k * 3.2 - k * k * 6.5, k * 9); c.scale.setScalar(.6 + k); }); };
    return mk(g, P, t => { on = 1; sn.visible = true; tt = t; run(0); au.rotation.z = -t * 9; }, null, { tick(dt) { if (on) run(dt); } });
  };
  BUILD.megacrane = function () { // mega mobile crane (an all-terrain crane) with a luffing jib: a six-axle carrier, a telescopic boom, a lattice jib on top and a back mast that holds it all up. It folds itself flat to drive
    const g = new THREE.Group(), Y = M.yellow, D = M.yellowD; [4.7, 3.45, 2.2, -2.3, -3.55, -4.8].forEach(x => { [1, -1].forEach(sd => wheel(g, .62, .5, x, sd * 1.02)); cyl(g, .1, 2.0, M.steel, x, .62, 0); });
    rbox(g, 12.6, .62, 2.4, Y, -.3, 1.15, 0, .08); box(g, 12.62, .1, 2.42, M.black, -.3, .86, 0); [1, -1].forEach(sd => { prof(g, [[1.4, .95], [1.6, 1.5], [5.4, 1.5], [5.5, .95]], .2, D, 0, 0, sd * 1.16, .02); prof(g, [[-5.6, .95], [-5.45, 1.5], [-1.5, 1.5], [-1.35, .95]], .2, D, 0, 0, sd * 1.16, .02); box(g, .05, .14, .3, M.lamp, 6.78, 1.55, sd * .95); box(g, .05, .2, .2, M.red, -6.62, 1.2, sd * 1.0); beacon(g, 5.9, 2.5, sd * 1.0); strut(g, [6.4, 1.9, sd * 1.25], [6.6, 2.0, sd * 1.5], .02, M.black); box(g, .06, .3, .2, M.black, 6.62, 2.1, sd * 1.52); for (let i = 0; i < 4; i++) box(g, .3, .3, .02, i % 2 ? M.white : M.red2, -.6 + i * .3, 1.15, sd * 1.21); });
    rbox(g, 1.9, 1.75, 2.5, Y, 5.8, 1.55, 0, .1); box(g, 1.92, .12, 2.52, M.black, 5.8, .78, 0); box(g, .05, .6, 2.2, M.pane, 6.76, 2.05, 0); box(g, .08, .62, .08, Y, 6.77, 2.05, 0); [1, -1].forEach(sd => { box(g, 1.15, .58, .04, M.pane, 6.05, 2.05, sd * 1.255); box(g, .02, 1.2, .03, M.seam, 5.4, 1.75, sd * 1.255); box(g, .5, .08, .3, M.steel, 6.0, .85, sd * 1.3); }); rbox(g, .3, .4, 2.5, M.black, 6.9, .9, 0, .06); if (ANC) ANC.cab = { p: g, x: 5.8, y: 2.46, z: 0, w: 1.6, d: 2.2 };
    beamLegs(g, [.3, -5.95], { y: 1.02, m1: Y, m2: D, r1: 1.45, r2: 1.45, pr: .66 });
    const up = new THREE.Group(); up.position.set(-2.9, 1.46, 0); g.add(up); cyl(up, 1.0, .22, M.steel, 0, .11, 0, 'y'); rbox(up, 4.8, .3, 2.3, Y, -.7, .37, 0, .06); rbox(up, 2.6, 1.0, 1.1, Y, -.9, 1.0, -.6, .1); for (let i = 0; i < 5; i++) box(up, .04, .7, .02, M.black, -1.9 + i * .45, 1.0, -1.16);
    for (let i = 0; i < 4; i++) rbox(up, 1.1, .36, 2.9, M.black, -3.2, .72 + i * .38, 0, .06); box(up, .04, .3, 2.4, M.busY, -3.76, .9, 0); opCab(up, 1.3, 1.4, .95, 1.1, .52, .9, Y);
    const PV = [-1.9, 2.3], boom = new THREE.Group(); boom.position.set(PV[0], PV[1], -.1); up.add(boom); rbox(boom, 7.0, .8, .8, Y, 3.5, 0, 0, .08); for (let i = 0; i < 7; i++) box(boom, .05, .82, .82, D, .6 + i * .95, 0, 0);
    [-.62, .42].forEach(z => prof(up, [[-2.9, .5], [-1.0, .5], [-1.45, 2.7], [-2.35, 2.7]], .12, Y, 0, 0, z, .02)); cyl(up, .14, 1.5, M.steel, PV[0], PV[1], .0); box(up, 1.0, .3, 1.0, D, -.3, .66, -.1);
    const s2 = new THREE.Group(); boom.add(s2); rbox(s2, 6.4, .62, .62, D, 3.2, 0, 0, .06); const s3 = new THREE.Group(); boom.add(s3); rbox(s3, 6.0, .46, .46, Y, 3.0, 0, 0, .05); box(s3, .6, .7, .6, M.black, 6.0, .1, 0);
    const lattice = (q, L, w, mat) => { [1, -1].forEach(a => [1, -1].forEach(b => box(q, L, .07, .07, mat, L / 2, a * w, b * w))); const n = Math.round(L / (w * 2.2)); for (let i = 0; i < n; i++) { const x0 = i * L / n, x1 = (i + 1) * L / n, f = i % 2 ? 1 : -1; [1, -1].forEach(b => strut(q, [x0, -f * w, b * w], [x1, f * w, b * w], .025, mat)); strut(q, [x0, w, -f * w], [x1, w, f * w], .025, mat); strut(q, [x0, -w, f * w], [x1, -w, -f * w], .025, mat); } };
    const jib = new THREE.Group(); jib.position.set(6.1, .62, 0); s3.add(jib); cyl(jib, .16, .7, M.steel, 0, 0, 0); lattice(jib, 7.5, .26, M.steel); box(jib, .4, .5, .5, M.black, 7.6, 0, 0); cyl(jib, .18, .5, M.steel, 7.7, -.2, 0);
    const mast = new THREE.Group(); mast.position.set(PV[0] + .2, PV[1] + .1, .7); cyl(up, .1, .5, M.steel, PV[0] + .2, PV[1] + .1, .62); up.add(mast); lattice(mast, 4.6, .2, M.black); box(mast, .3, .5, .5, M.black, 4.7, 0, 0);
    const un = new THREE.CylinderGeometry(.025, .025, 1, 6); un.translate(0, .5, 0); const L1 = mesh(un, M.black), L2 = mesh(un, M.black); up.add(L1); up.add(L2); const rg = new THREE.CylinderGeometry(1, 1, 1, 12); rg.translate(0, .5, 0); const R1 = mesh(rg, M.black), R2 = mesh(rg, M.chrome); up.add(R1); up.add(R2); R1.scale.set(.19, 1, .19); R2.scale.set(.1, 1, .1);
    const tie = (m, a, b, f) => { const dx = b[0] - a[0], dy = b[1] - a[1]; m.position.set(a[0], a[1], a[2]); m.scale.y = Math.hypot(dx, dy) * (f || 1); m.rotation.z = Math.atan2(dy, dx) - Math.PI / 2; };
    const hk = new THREE.Group(); jib.add(hk); hk.position.set(7.7, -.3, 0); const cg = new THREE.CylinderGeometry(.03, .03, 1, 8); cg.translate(0, -.5, 0); const cable = mesh(cg, M.black); hk.add(cable);
    const blk = new THREE.Group(); hk.add(blk); g.userData.tool = rbox(blk, .5, .6, .3, M.red2, 0, -.28, 0, .08); const hook = mesh(new THREE.TorusGeometry(.2, .055, 8, 18, Math.PI * 1.4), M.steel, 0, -.78, 0); hook.rotation.z = Math.PI * .8; blk.add(hook);
    const lerp = (a, b, k) => a + (b - a) * k, cr = { a: .9, j: .35, l: .3, sp: .5, k: 0, go() { const k = cr.k, e = 1 - Math.min(1, k * 1.6), a = lerp(cr.a, .05, Math.max(0, k * 1.5 - .5)), jr = lerp(cr.j - cr.a, Math.PI, Math.min(1, k * 1.8)), ma = lerp(2.0, .05, Math.max(0, k * 1.4 - .4));
      up.rotation.y = (lerp(cr.sp, .5, Math.min(1, k * 2)) - .5) * Math.PI * 2; boom.rotation.z = a; s2.position.x = .7 + e * 4.4; s3.position.x = 1.3 + e * 8.6; jib.rotation.z = jr; mast.rotation.z = ma; hk.rotation.z = -(a + jr);
      const tip = s3.position.x + 6.1, bx = PV[0] + Math.cos(a) * tip, by = PV[1] + Math.sin(a) * tip, mx = PV[0] + .2 + Math.cos(ma) * 4.7, my = PV[1] + .1 + Math.sin(ma) * 4.7; L1.visible = L2.visible = k < .3; tie(L1, [mx, my, .5], [bx, by + .3, .1]); tie(L2, [mx, my, .7], [-3.2, 2.05, .7]); const rb = [-.3, .8, -.1], ra = [PV[0] + Math.cos(a) * 3.4 + Math.sin(a) * .4, PV[1] + Math.sin(a) * 3.4 - Math.cos(a) * .4, -.1]; tie(R1, rb, ra, .58); tie(R2, rb, ra);
      const top = 1.46 + by + Math.sin(a + jr) * 7.7, L = lerp(.7 + cr.l * Math.max(.4, top - 2.6), .35, Math.min(1, k * 2)); cable.scale.y = L; blk.position.y = -L; } };
    g.userData.stow = k => { cr.k = k; cr.go(); };
    const P = [{ label: 'Spin', v: .5, wrap: true, set(v) { cr.sp = v; cr.go(); } }, { label: 'Boom', v: .65, set(v) { cr.a = .45 + v * .85; cr.go(); } }, { label: 'Jib', v: .3, set(v) { cr.j = -.1 + v * 1.2; cr.go(); } }, { label: 'Hook', v: .3, set(v) { cr.l = v; cr.go(); } }];
    return mk(g, P, t => { cr.k = 0; P[0].set(.5 + Math.sin(t * .25) * .05); P[1].set(.65 + Math.sin(t * .4) * .15); P[2].set(.3 + Math.sin(t * .5) * .2); P[3].set(.35 + Math.sin(t * .8) * .2); });
  };
  BUILD.hirail = function () {
    const t = BUILD.backhoe(), g = t.g; const rw = [2.6, -2.5].map(x => { const d = x > 0 ? 1 : -1, q = new THREE.Group(); q.position.set(x - d * .6, 1.0, 0); g.add(q); [1, -1].forEach(s => { cyl(q, .28, .12, M.steel, d * .6, -.72, s * .72); cyl(q, .34, .03, M.steel, d * .6, -.72, s * .65); }); box(q, .12, .12, 1.5, M.black, d * .6, -.55, 0); strut(q, [d * .6, -.55, 0], [0, 0, 0], .07, M.black); q.userData.d = d; return q; }); g.userData.railw = k => rw.forEach(q => { q.rotation.z = q.userData.d * .62 * (1 - k); }); delete t.phys; return t;
  };

  /* ---------- world ---------- */
  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; }
  function init() {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch (e) { return false; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const cv = renderer.domElement; cv.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;border-radius:inherit';
    M.pane = std(0x8fbfd9, .06, .55); M.gravel = std(0x8d8a84, .95, 0); M.yellow = std(0xF5B301, .36, .25); M.yellowD = std(0xD08C00, .45, .25); M.black = std(0x1d2024, .55, .3); M.rubber = std(0x131416, .92, 0); M.steel = std(0x8d969e, .38, .85);
    M.chrome = std(0xe6ebef, .1, 1); M.glass = std(0x7fb6d1, .04, .7, { transparent: true, opacity: .62 }); M.white = std(0xf1efe9, .42, .15); M.green = std(0x2f9a5c, .42, .25); M.greenD = std(0x237547, .5, .25);
    M.orange = std(0xf26a1b, .5, .1); M.rim = std(0xd9dde1, .35, .7); M.rimY = std(0xF5B301, .4, .25); M.track = std(0x2a2c2f, .6, .6); M.seam = std(0x55595f, .6, .2); M.drum = std(0xa9b1b8, .28, .9);
    M.lamp = std(0xfff6d8, .2, 0, { emissive: 0xfff0b0, emissiveIntensity: .9 }); M.red = std(0xc81e1e, .3, 0, { emissive: 0x8a0f0f, emissiveIntensity: .6 }); M.amber = std(0xffa51e, .25, 0, { emissive: 0xff8a00, emissiveIntensity: .8, transparent: true, opacity: .9 });
    M.water = std(0x2f7fc4, .08, .3); M.wet = std(0x8f928c, .35, .1); M.asphalt = std(0x1f2124, .95, 0); M.mud = std(0x4a3320, .7, 0); M.pipe = std(0x3f7fbf, .45, .3); M.hole = std(0x1a120b, 1, 0); M.brick = std(0xa8452f, .8, 0); M.wood = std(0x8a6238, .85, 0);
    M.jeans = std(0x2c4a7a, .9, 0); M.shirt = std(0xc8302a, .8, 0); M.wall = std(0xe8dcc6, .85, 0); M.wall2 = std(0xb9cfd6, .85, 0); M.roof = std(0x6d3b2e, .8, 0); M.concrete = std(0xbdbdb6, .9, 0); M.leafG = std(0x3d8a3a, .9, 0);
    M.winLit = std(0xfff2b0, .3, 0, { emissive: 0xffd76a, emissiveIntensity: 1.4 }); M.winDark = std(0x4c6a80, .1, .6); M.paint = std(0xf5c400, .7, 0); M.whiteLine = std(0xf2f2ee, .8, 0);
    M.steamM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .4, depthWrite: false }); M.leaves = [0xd9822b, 0xb5541c, 0xe2b93b, 0x8a5a2b].map(c => std(c, .9, 0, { side: THREE.DoubleSide }));
    M.tan = std(0xcdbfa3, .4, .3); M.tanD = std(0x8f8068, .5, .3);
    M.pink = std(0xf48fb1, .5, .1); M.conew = std(0xd9a55b, .8, 0); M.red2 = std(0xc62828, .38, .25); M.lime = std(0xd4e11f, .36, .2); M.limeD = std(0xb9c61a, .42, .2); M.farmG = std(0x2e8b3a, .4, .2); M.busY = std(0xf7b500, .4, .2); M.tankS = std(0xcfd6dc, .2, .9); M.navy = std(0x0b0c0f, .2, .35); M.navy.shadowSide = THREE.DoubleSide; M.tint = std(0x15191f, .08, .5); M.tintF = std(0x54656f, .06, .3, { transparent: true, opacity: .34, side: THREE.DoubleSide, depthWrite: false }); M.blueT = std(0x2f6fb0, .4, .3); M.blueC = std(0x1f5fae, .4, .25);
    M.bark = std(0x5a3d25, .95, 0); M.carA = std(0x2e86c1, .35, .4); M.carB = std(0xd35400, .35, .4); M.carC = std(0x7d8a92, .35, .5); M.snow = std(0xf7fafc, .85, 0); M.foam = std(0xf4f4ee, .9, 0); M.glycol = std(0xf08a24, .5, 0, { transparent: true, opacity: .8 }); M.grain = std(0xe2b93b, .8, 0); M.pine = std(0x1f6b35, .9, 0);
    M.redOn = std(0xff3b30, .3, 0, { emissive: 0xff2010, emissiveIntensity: 1.6 }); M.blueL = std(0x1d4ed8, .3, 0); M.blueOn = std(0x3b82f6, .3, 0, { emissive: 0x2060ff, emissiveIntensity: 1.6 }); M.iceWet = std(0x9fd3ee, .03, .4); M.fire = std(0xff7a18, .5, 0, { emissive: 0xff5a00, emissiveIntensity: 1.5 });
    M.vest = std(0xf26a1b, .8, 0); M.skin = std(0xc98f6b, .8, 0); M.bristle = std(0xd9741f, .9, 0, { side: THREE.DoubleSide });
    const dirtTex = canvasTex(512, 512, (c, w, h) => { c.fillStyle = '#7a5636'; c.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = Math.random(); c.fillStyle = v < .5 ? 'rgba(70,45,22,.22)' : v < .85 ? 'rgba(190,150,105,.2)' : 'rgba(120,120,115,.3)'; const s = Math.random() * 3 + .6; c.fillRect(Math.random() * w, Math.random() * h, s, s); } for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(60,38,18,.07)'; c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 50, 0, 7); c.fill(); } });
    dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping; dirtTex.repeat.set(26, 26);
    const lotTex = canvasTex(512, 512, (c, w, h) => { c.fillStyle = '#4a4d52'; c.fillRect(0, 0, w, h); for (let i = 0; i < 12000; i++) { const v = Math.random(); c.fillStyle = v < .55 ? 'rgba(25,27,30,.22)' : v < .9 ? 'rgba(150,153,158,.16)' : 'rgba(205,205,200,.2)'; const s = Math.random() * 2 + .5; c.fillRect(Math.random() * w, Math.random() * h, s, s); } }); lotTex.wrapS = lotTex.wrapT = THREE.RepeatWrapping; lotTex.repeat.set(40, 40);
    M.lot = new THREE.MeshStandardMaterial({ map: lotTex, roughness: 1, metalness: 0, envMapIntensity: .15 });
    M.ground = new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, metalness: 0, envMapIntensity: .25 });
    const grainTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { c.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.09)'; const q = Math.random() * 3 + .5; c.fillRect(Math.random() * w, Math.random() * h, q, q); } }); grainTex.wrapS = grainTex.wrapT = THREE.RepeatWrapping; grainTex.repeat.set(40, 40);
    const gm = (hex, rough, metal) => new THREE.MeshStandardMaterial({ map: grainTex, color: lin(hex), roughness: rough == null ? 1 : rough, metalness: metal || 0, envMapIntensity: .3 });
    GROUND = { dirt: M.ground, grass: gm(0x6aa84f), forest: gm(0x55703f), snow: gm(0xf4f8fb, .85), ice: gm(0xcfe8f5, .08, .25), concrete: gm(0xaaaba6), mine: gm(0x7a746c), wheat: gm(0xd9b44a), sand: gm(0xe9d6a4) }; M.dirt = new THREE.MeshStandardMaterial({ color: lin(0x7a5636), roughness: 1, metalness: 0, envMapIntensity: .25 });
    const stripe = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#f1efe9'; c.fillRect(0, 0, w, h); c.strokeStyle = '#f26a1b'; c.lineWidth = 34; for (let i = -2; i < 4; i++) { c.beginPath(); c.moveTo(i * 128, 0); c.lineTo(i * 128 + 256, 256); c.stroke(); } });
    stripe.wrapS = stripe.wrapT = THREE.RepeatWrapping; stripe.repeat.set(2, 1); M.drumPaint = new THREE.MeshStandardMaterial({ map: stripe, roughness: .4, metalness: .2 });

    scene = new THREE.Scene();
    sky = canvasTex(8, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#4f9fde'); g.addColorStop(.55, '#a9d4ee'); g.addColorStop(1, '#e6f1f4'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
    scene.background = sky; scene.fog = new THREE.Fog(0xdcebf0, 70, 260);
    { const gg = new THREE.CircleGeometry(200, 64), uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, .5 + (uv.getX(i) - .5) * 200 / 130, .5 + (uv.getY(i) - .5) * 200 / 130); /* the same size of grain as before, over more ground */ ground = mesh(gg, M.ground); } ground.rotation.x = -Math.PI / 2; ground.castShadow = false; scene.add(ground);
    props = new THREE.Group(); scene.add(props);
    const cone = (x, z) => { const c = new THREE.Group(); c.position.set(x, 0, z); box(c, .42, .04, .42, M.orange, 0, .02, 0); c.add(mesh(new THREE.CylinderGeometry(.03, .17, .6, 16), M.orange, 0, .33, 0)); c.add(mesh(new THREE.CylinderGeometry(.085, .115, .12, 16), M.white, 0, .36, 0)); props.add(c); };
    cone(5.2, 4.2); cone(6.3, 2.6); cone(-5.6, 4.6); cone(4.2, -5.5);
    for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, r = 5.5 + Math.random() * 9, m = mesh(new THREE.DodecahedronGeometry(.1 + Math.random() * .22), M.steel, Math.cos(a) * r, .08, Math.sin(a) * r); m.material = M.seam; props.add(m); }
    hemi = new THREE.HemisphereLight(0xd4ebff, 0x6b4f33, .5); scene.add(hemi); stage = new THREE.Group(); scene.add(stage);
    sun = new THREE.DirectionalLight(0xfff0d2, 2.1); sun.position.set(-5, 13, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 12, bottom: -8, near: 1, far: 45 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = .03; scene.add(sun); scene.add(sun.target);
    try { // soft reflections for paint, chrome and glass
      const es = new THREE.Scene(), sg = new THREE.SphereGeometry(50, 32, 16), col = [], p = sg.attributes.position, c1 = new THREE.Color(0x6fb3ea), c2 = new THREE.Color(0xf4f6f2), c3 = new THREE.Color(0x7a5a3a), c = new THREE.Color();
      for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; if (y > 0) c.copy(c2).lerp(c1, Math.min(1, y * 1.6)); else c.copy(c2).lerp(c3, Math.min(1, -y * 4)); col.push(c.r, c.g, c.b); }
      sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); es.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      const sb = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); sb.position.set(22, 32, 18); es.add(sb);
      const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, .03).texture; pm.dispose();
    } catch (e) {}
    camera = new THREE.PerspectiveCamera(30, 1.6, .5, 420);
    cv.addEventListener('pointerdown', e => { if (!opts.drag) return; dragging = true; cv._x = e.clientX; try { cv.setPointerCapture(e.pointerId); } catch (x) {} });
    cv.addEventListener('pointermove', e => { if (!dragging) return; base -= (e.clientX - cv._x) * .01; cv._x = e.clientX; });
    ['pointerup', 'pointercancel'].forEach(n => cv.addEventListener(n, () => dragging = false));
    return true;
  }
  const recent = [];
  /* ---------- the workshop: paint, extras, tools and other models are put on when a machine is built ---------- */
  let FIT = {}, ANC = null;
  const PAINTS = ['navy', 'yellow', 'yellowD', 'white', 'green', 'greenD', 'orange', 'red2', 'lime', 'farmG', 'busY', 'blueT', 'blueC', 'pink'];
  function paintModel(t, hex) { // recolour the machine's main paint (the painted material that covers the most of it) and its darker shade
    const set = new Set(PAINTS.map(k => M[k])), vol = new Map(), v3 = new THREE.Vector3();
    t.g.traverse(m => { if (!m.isMesh || !set.has(m.material)) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); m.geometry.boundingBox.getSize(v3); vol.set(m.material, (vol.get(m.material) || 0) + Math.max(.02, v3.x) * Math.max(.02, v3.y) * Math.max(.02, v3.z)); });
    let main = null, bv = 0; vol.forEach((v, k) => { if (v > bv) { bv = v; main = k; } }); if (!main) return false;
    const name = PAINTS.find(k => M[k] === main), dark = M[name + 'D'], a = main.clone(), b = dark && dark.clone(); a.color.copy(lin(hex)); if (b) b.color.copy(lin(hex)).multiplyScalar(.72);
    t.g.traverse(m => { if (!m.isMesh) return; if (m.material === main) m.material = a; else if (b && m.material === dark) m.material = b; }); return true;
  }
  const ACC = { // a: the cab roof (centre x, top y, centre z, length w, width d); r: set for road trucks
    beacon(p, a) { cyl(p, .17, .06, M.black, a.x, a.y + .03, a.z, 'y'); cyl(p, .13, .24, M.amber, a.x, a.y + .18, a.z, 'y'); cyl(p, .15, .03, M.black, a.x, a.y + .31, a.z, 'y'); },
    lightbar(p, a) { const w = Math.max(.7, Math.min(1.7, a.d - .15)), x = a.x + a.w / 2 - .2; box(p, .1, .06, w, M.black, x, a.y + .17, a.z); [-1, 1].forEach(s => strut(p, [x, a.y, a.z + s * w * .42], [x, a.y + .17, a.z + s * w * .42], .025, M.black)); for (let i = 0; i < 4; i++) { const z = a.z + (i - 1.5) * w / 4; cyl(p, .1, .1, M.black, x, a.y + .29, z, 'x'); cyl(p, .085, .02, M.lamp, x + .06, a.y + .29, z, 'x'); } },
    flag(p, a) { const x = a.x - a.w / 2 + .1, z = a.z + a.d / 2 - .1; strut(p, [x, a.y, z], [x - .12, a.y + 1.9, z], .02, M.white); box(p, .52, .32, .02, M.orange, x - .38, a.y + 1.72, z); box(p, .18, .32, .025, M.white, x - .38, a.y + 1.72, z); },
    worklights(p, a) { const x = a.x - a.w / 2 + .12; [-1, 1].forEach(s => { const z = a.z + s * Math.max(.2, a.d / 2 - .25); strut(p, [x, a.y, z], [x, a.y + .22, z], .022, M.black); box(p, .12, .17, .24, M.black, x, a.y + .31, z); box(p, .02, .13, .2, M.lamp, x - .07, a.y + .31, z); }); },
    stacks(p, a, r) { if (!r) return; [-1, 1].forEach(s => { cyl(r.p, .085, 2.4, M.chrome, 1.36, 2.4, s * 1.04, 'y'); cyl(r.p, .11, .55, M.steel, 1.36, 1.75, s * 1.04, 'y'); }); },
    bullbar(p, a, r) { if (!r) return; const x = r.front || 3.8; [-1, 1].forEach(s => { strut(r.p, [x, .62, s * .72], [x, 1.8, s * .72], .05, M.chrome); strut(r.p, [x - .22, .9, s * .72], [x, .9, s * .72], .04, M.chrome); }); [.82, 1.3, 1.8].forEach(y => strut(r.p, [x, y, -.98], [x, y, .98], .045, M.chrome)); }
  };
  function scissor(g, x, y0, len, zw, n) { // n crossed pairs stacked on each side; the returned function sets the total height
    const bars = []; for (let i = 0; i < n; i++) [1, -1].forEach(sd => [1, -1].forEach(dir => bars.push({ b: box(g, len, .1, .07, M.steel, x, y0, sd * zw), i, dir }))); const pins = []; for (let i = 0; i <= n; i++) pins.push(cyl(g, .05, zw * 2 + .1, M.black, x, y0, 0));
    return h => { const hs = Math.max(.1, h / n), a = Math.asin(Math.min(.97, hs / len)), dx = Math.cos(a) * len / 2; bars.forEach(q => { q.b.rotation.z = q.dir * a; q.b.position.y = y0 + hs * (q.i + .5); }); pins.forEach((m, i) => { m.position.y = y0 + hs * i; m.position.x = x + (i % 2 ? dx : -dx); }); };
  }
  function arrowBoard(g, x, y, z) { // a black board with lamps that light as an arrow; returns the lamps, in order from tail to tip
    box(g, .1, 1.3, 2.3, M.black, x, y, z); const L = [], pts = [[.9, 0], [.5, 0], [.1, 0], [-.3, 0], [-.7, 0], [-.3, .35], [-.3, -.35], [-.05, .2], [-.05, -.2]]; pts.forEach(q => L.push(cyl(g, .1, .04, M.amber, x - .06, y + q[1], z + q[0], 'x'))); return L;
  }
  function stepvan(g, body, band, stripe) { // a boxy walk-in van: flat sides, a short sloped nose, tall upright windshield, round headlights; with a serving window and awning on the right
    if (ANC) ANC.cab = { p: g, x: 1.2, y: 3.74, z: 0, w: 1.2, d: 2.2 };
    [1, -1].forEach(sd => { wheel(g, .5, .34, 2.25, sd * 1.02); wheel(g, .5, .3, -2.1, sd * .9); wheel(g, .5, .3, -2.1, sd * 1.18); }); box(g, 6.0, .24, 1.4, M.black, -.3, .9, 0);
    rbox(g, 5.6, 2.6, 2.4, body, -.75, 2.4, 0, .14); prof(g, [[2.0, 1.1], [2.0, 2.25], [2.5, 2.1], [2.92, 1.8], [2.92, 1.1]], 2.3, body, 0, 0, 0, .06); box(g, 5.62, .3, 2.43, band, -.75, 1.72, 0); box(g, .9, .3, 2.33, band, 2.46, 1.5, 0);
    [1, -1].forEach(sd => { box(g, .05, 1.2, 1.04, M.pane, 2.075, 2.9, sd * .56); const w = box(g, .012, .5, .02, M.black, 2.11, 2.7, sd * .5); w.rotation.x = sd * .35; cyl(g, .17, .06, M.chrome, 2.95, 1.5, sd * .85, 'x'); cyl(g, .13, .07, M.lamp, 2.96, 1.5, sd * .85, 'x'); box(g, .05, .1, .16, M.amber, 2.94, 1.82, sd * .9);
      strut(g, [2.05, 3.0, sd * 1.2], [2.3, 3.0, sd * 1.52], .025, M.black); box(g, .06, .5, .24, M.black, 2.32, 2.9, sd * 1.54); box(g, .04, .1, .1, M.amber, 2.05, 3.74, sd * .9); box(g, .05, .3, .2, M.red, -3.57, 1.5, sd * 1.0); box(g, .05, .14, .2, M.amber, -3.57, 3.5, sd * 1.0);
      prof(g, [[1.6, 1.05], [1.75, 1.6], [2.75, 1.6], [2.9, 1.05], [2.75, 1.5], [1.75, 1.5]], .1, M.black, 0, 0, sd * 1.16, .01); });
    box(g, .06, 1.24, .06, M.black, 2.08, 2.9, 0); box(g, .06, .06, 2.2, M.black, 2.08, 3.52, 0); box(g, .05, .5, 1.2, M.steel, 2.94, 1.42, 0); for (let i = 0; i < 4; i++) box(g, .02, .04, 1.14, M.black, 2.97, 1.25 + i * .12, 0);
    rbox(g, .24, .26, 2.42, M.black, 3.05, .93, 0, .05); rbox(g, .3, .2, 2.4, M.black, -3.65, .93, 0, .05); box(g, .02, .14, .4, M.white, 3.18, .93, 0); box(g, .02, 2.2, .02, M.seam, -3.56, 2.4, 0); box(g, .9, 2.1, .02, M.seam, 1.35, 2.3, -1.205); box(g, .86, .6, .03, M.pane, 1.35, 3.0, -1.21); box(g, .8, 1.9, .03, M.pane, 1.35, 2.4, 1.21);
    box(g, 2.4, 1.0, .05, M.black, -1.2, 2.75, 1.21); box(g, 2.6, .08, .5, M.steel, -1.2, 2.2, 1.42); [-2.3, -.1].forEach(x => strut(g, [x, 2.2, 1.6], [x, 1.9, 1.22], .02, M.steel));
    if (stripe) [1, -1].forEach(sd => { for (let i = 0; i < 10; i++) if (i % 2) box(g, .56, .5, .02, stripe, -3.27 + i * .56, 3.44, sd * 1.21); for (let i = 0; i < 6; i++) if (i % 2 === 0) box(g, .56, .42, .02, stripe, -3.27 + i * .56, 1.34, sd * 1.21); });
    const aw = new THREE.Group(); aw.position.set(-1.2, 3.3, 1.23); g.add(aw); for (let i = 0; i < 6; i++) box(aw, .44, .06, 1.1, i % 2 ? M.white : (stripe || band), -1.1 + i * .44, 0, .55); box(aw, 2.66, .16, .04, stripe || band, 0, -.06, 1.1); return { label: 'Window', v: 1, set(v) { aw.rotation.x = (1 - v) * 1.5; } };
  }
  function scaled(t, k) { const G = new THREE.Group(), g = t.g; g.scale.setScalar(k); if (k < 1) t.small = k; G.add(g); G.userData = g.userData; t.g = G; if (t.phys && t.phys.body) t.phys = Object.assign({}, t.phys, { body: t.phys.body.map(v => v * k) }); }
  function noScoop(t) { if (t.phys) t.phys = { body: t.phys.body }; }
  function plowOn(t, k) { // a snow blade on the front bumper, like the plow truck's
    const front = new THREE.Box3().setFromObject(t.g).max.x, pl = new THREE.Group(), bl = new THREE.Group(); pl.position.set(front + .12 * k, .95 * k, 0); pl.scale.setScalar(k); t.g.add(pl); bl.rotation.y = -.42; pl.add(bl);
    prof(bl, [[.5, -.75], [.82, -.78], [.68, -.2], [.68, .25], [.86, .7], [.72, .72], [.56, .25], [.56, -.2]], 3.9, M.yellow, 0, 0, 0, .02); box(bl, .16, .1, 3.92, M.black, .74, -.8, 0); [1, -1].forEach(s => strut(pl, [0, 0, s * .5], [.5, -.2, s * .8], .06, M.black));
    const b = (t.phys && t.phys.body) || [t.g.position.x - 3, front, 1.1]; t.phys = Object.assign({}, t.phys, { body: [b[0], b[1], b[2]], push: ((t.phys && t.phys.push) || []).concat([{ obj: bl, min: [.5, -.85, -1.95], max: [.9, .8, 1.95] }]) });
    t.parts = (t.parts || []).concat([{ label: 'Plow', v: 0, set(v) { pl.rotation.z = v * .3; } }]);
  }
  const MODS = {
    'excavator@hammer': { make(t) { t.scG.visible = false; const h = new THREE.Group(); t.bkG.add(h); rbox(h, .5, 1.3, .5, M.black, 0, -.6, 0, .08); const tip = cyl(h, .09, 1.0, M.chrome, 0, -1.6, 0, 'y'); noScoop(t); t.parts[3].label = 'Hammer'; const up0 = t.update; t.update = (time, act) => { up0(time, act); tip.position.y = -1.6 - (act !== 'idle' ? Math.abs(Math.sin(time * 28)) * .12 : 0); }; t.tick = dt => { t.tt = (t.tt || 0) + dt; tip.position.y = -1.6 - Math.abs(Math.sin(t.tt * 28)) * .12; }; }, set: { TASK: { k: 'slab', on: P => P.Boom < .35, r: 9, s: 3 } } },
    'excavator@grapple': { make(t) { t.scG.visible = false; const h = new THREE.Group(); t.bkG.add(h); cyl(h, .2, .3, M.black, 0, -.2, 0, 'y'); box(h, .5, .16, .9, M.steel, 0, -.4, 0); [1, -1].forEach(s => [-.3, .3].forEach(z => { const c = mesh(new THREE.TorusGeometry(.5, .06, 8, 14, Math.PI * .8), M.black, s * .12, -.5, z); c.rotation.z = s > 0 ? -Math.PI * .5 - .5 : Math.PI * .7 + .5; h.add(c); })); noScoop(t); t.parts[3].label = 'Claw'; }, set: { GRAB: { p: 'Claw', k: ['log', 'pipe', 'wreck'], hang: 1 } } },
    'skid@forks': { make(t) { const bk = t.bkG; bk.children.forEach(c => c.visible = false); box(bk, .08, .7, 1.3, M.black, .05, .22, 0); [1, -1].forEach(s => box(bk, 1.15, .06, .15, M.steel, .62, -.1, s * .36)); noScoop(t); t.parts[1].label = 'Forks'; }, set: { GRAB: { p: 'Forks', k: ['crate'] } } },
    'skid@broom': { make(t) { const bk = t.bkG; bk.children.forEach(c => c.visible = false); box(bk, .95, .12, 1.95, M.yellow, .45, .5, 0); [1, -1].forEach(s => box(bk, .9, .5, .06, M.yellow, .45, .22, s * .95)); const br = cyl(bk, .36, 1.8, M.red2, .45, .05, 0, 'z'); noScoop(t); t.parts[1].label = 'Broom'; const tk0 = t.tick; t.tick = dt => { if (tk0) tk0(dt); br.rotation.z -= dt * 9; }; }, set: { COLLECT: { on: P => P.Arm < .3, x: 1.9, r: 1.8, k: 'litter' } } },
    'loader@forks': { make(t) { const bk = t.bkG; bk.children.forEach(c => c.visible = false); box(bk, .1, 1.0, 2.1, M.black, .1, .3, 0); [1, -1].forEach(s => box(bk, 1.6, .08, .2, M.steel, .9, -.12, s * .55)); noScoop(t); t.parts[1].label = 'Forks'; }, set: { GRAB: { p: 'Forks', k: ['crate', 'pipe'] } } },
    'bucket@chipper': { make(t) { const g = t.g, C = M.orange; box(g, 1.75, .1, .12, M.black, -4.5, .75, 0); cyl(g, .06, .5, M.steel, -4.3, .5, 0, 'y'); box(g, 2.5, .14, 1.3, M.black, -6.4, .8, 0); [1, -1].forEach(s => { wheel(g, .4, .26, -6.6, s * .85); rbox(g, 1.15, .1, .36, M.black, -6.6, 1.27, s * .85, .04); box(g, .04, .1, .12, M.red, -7.63, .95, s * .5); });
      rbox(g, 1.3, 1.0, 1.2, C, -5.75, 1.45, 0, .08); for (let i = 0; i < 5; i++) box(g, .9, .03, .02, M.black, -5.75, 1.15 + i * .14, .61); cyl(g, .05, .5, M.chrome, -5.4, 2.15, .35, 'y'); cyl(g, .62, 1.0, C, -6.75, 1.5, 0); cyl(g, .2, .06, M.black, -6.75, 1.5, .52);
      prof(g, [[-7.2, 1.0], [-7.2, 2.0], [-8.3, 2.35], [-8.3, .9]], 1.3, C, 0, 0, 0, .03); box(g, .04, 1.2, 1.1, M.black, -8.32, 1.62, 0); box(g, .7, .06, 1.3, C, -8.6, .92, 0); box(g, .04, .2, 1.3, M.yellow, -8.94, 1.0, 0);
      cyl(g, .2, 1.3, C, -6.75, 2.6, 0, 'y'); strut(g, [-6.75, 3.2, 0], [-5.5, 3.65, 0], .2, C); box(g, .5, .06, .5, M.black, -5.25, 3.72, 0).rotation.z = -.5;
      const chips = new THREE.Group(); chips.position.set(-5.3, 3.6, 0); g.add(chips); const cs = []; for (let i = 0; i < 10; i++) cs.push(box(chips, .09, .05, .07, i % 3 ? M.conew : M.bark, 0, 0, 0)); chips.visible = false; let on = 0, tt = 0;
      t.parts.push({ label: 'Chipper', v: 0, set(v) { on = v > .5 ? 1 : 0; chips.visible = !!on; } }); const tk0 = t.tick; t.tick = dt => { if (tk0) tk0(dt); if (!on) return; tt += dt; cs.forEach((c, i) => { const k = (tt * 1.6 + i / 10) % 1; c.position.set(k * 2.4, k * .5 - k * k * 2.6, Math.sin(i * 2.4) * .25 * k); c.rotation.set(tt * 9 + i, tt * 7, i); }); }; },
      set: { TRAILER: { px: -3.65, cut: -3.9, len: 2.95 }, COLLECT: { on: P => P.Chipper > .5, x: -8.8, r: 2.2, k: 'branch' } } },
    'pickup@mowers': { make(t) { const g = t.g; box(g, 1.55, .08, .1, M.black, -3.78, .62, 0); box(g, 4.4, .1, 1.9, M.black, -6.7, .7, 0); box(g, 4.3, .02, 1.8, M.wood, -6.7, .76, 0); [1, -1].forEach(s => { [-6.4, -7.2].forEach(x => wheel(g, .34, .22, x, s * 1.08)); rbox(g, 1.8, .08, .3, M.black, -6.8, 1.1, s * 1.08, .03); box(g, 4.4, .05, .05, M.black, -6.7, 1.4, s * .93); box(g, 4.4, .04, .04, M.black, -6.7, 1.08, s * .93); for (let i = 0; i < 5; i++) box(g, .05, .66, .05, M.black, -4.52 - i * 1.09, 1.08, s * .93); box(g, .04, .1, .1, M.red, -8.9, .7, s * .8); });
      box(g, .05, .05, 1.9, M.black, -4.52, 1.4, 0); box(g, .04, .04, 1.9, M.black, -4.52, 1.08, 0); [-.5, .5].forEach(z => { box(g, .06, 1.3, .06, M.black, -4.6, 1.4, z); strut(g, [-4.66, 2.0, z], [-4.66, .9, z + .12], .025, M.orange); cyl(g, .09, .14, M.black, -4.66, 1.95, z, 'y'); cyl(g, .16, .03, M.steel, -4.66, .86, z + .12, 'y'); }); rbox(g, .3, .36, .2, M.red2, -4.8, .96, 0, .04);
      const zt = new THREE.Group(); zt.position.set(-5.9, .77, 0); g.add(zt); rbox(zt, 1.3, .14, 1.5, M.red2, .25, .2, 0, .05); rbox(zt, 1.0, .3, .8, M.black, -.45, .42, 0, .06); rbox(zt, .5, .12, .5, M.black, -.2, .68, 0, .04); rbox(zt, .12, .5, .5, M.black, -.48, .9, 0, .04); rbox(zt, .5, .4, .6, M.red2, -.85, .6, 0, .06); [1, -1].forEach(s => { cyl(zt, .3, .22, M.rubber || M.black, -.55, .3, s * .6); cyl(zt, .12, .05, M.rimY, -.55, .3, s * .72); cyl(zt, .12, .1, M.black, .75, .12, s * .55); strut(zt, [-.1, .6, s * .32], [.1, 1.05, s * .32], .025, M.chrome); strut(zt, [.1, 1.05, s * .32], [.1, 1.05, s * .08], .025, M.black); });
      const pm = new THREE.Group(); pm.position.set(-7.8, .77, .35); g.add(pm); rbox(pm, .7, .14, .56, M.green, 0, .2, 0, .04); cyl(pm, .16, .2, M.black, 0, .36, 0, 'y'); [[.25, .3], [.25, -.3], [-.25, .3], [-.25, -.3]].forEach(q => cyl(pm, .1, .05, M.black, q[0], .1, q[1])); [1, -1].forEach(s => strut(pm, [-.3, .25, s * .22], [-.8, .95, s * .22], .02, M.chrome)); strut(pm, [-.8, .95, .22], [-.8, .95, -.22], .025, M.black); rbox(pm, .3, .3, .5, M.black, -.5, .3, 0, .08);
      const gate = new THREE.Group(); gate.position.set(-8.9, .75, 0); g.add(gate); [1, -1].forEach(s => box(gate, .06, 1.6, .06, M.black, 0, .8, s * .9)); box(gate, .06, .06, 1.86, M.black, 0, 1.58, 0); box(gate, .06, .06, 1.86, M.black, 0, .03, 0); for (let i = 1; i < 8; i++) box(gate, .03, .03, 1.8, M.steel, 0, i * .2, 0); for (let i = -3; i < 4; i++) box(gate, .03, 1.56, .03, M.steel, 0, .8, i * .25);
      t.parts.push({ label: 'Ramp', v: 0, set(v) { gate.rotation.z = v * 2.06; } }); }, set: { TRAILER: { px: -3.0, cut: -3.15, len: 3.8 } } },
    'pickup@boat': { make(t) { const g = t.g; box(g, 1.9, .08, .1, M.black, -3.95, .62, 0); cyl(g, .05, .5, M.steel, -3.6, .4, 0, 'y'); [1, -1].forEach(s => { box(g, 4.2, .1, .1, M.steel, -6.8, .62, s * .75); wheel(g, .34, .22, -7.0, s * 1.05); rbox(g, 1.0, .08, .3, M.steel, -7.0, 1.07, s * 1.05, .03); box(g, 3.2, .12, .2, M.black, -6.9, .82, s * .5); box(g, .04, .1, .1, M.red, -8.92, .62, s * .75); }); [-5.0, -7.0, -8.8].forEach(x => box(g, .1, .1, 2.0, M.steel, x, .62, 0)); strut(g, [-4.6, .62, 0], [-4.45, 1.5, 0], .04, M.steel); cyl(g, .1, .16, M.black, -4.45, 1.5, 0);
      prof(g, [[-8.7, .9], [-8.75, 1.85], [-5.2, 1.85], [-4.3, 2.0], [-4.9, 1.25], [-5.6, .9]], 1.9, M.white, 0, 0, 0, .1); box(g, 3.6, .14, 1.94, M.carA, -6.95, 1.62, 0); box(g, 3.0, .06, 1.5, M.wood, -7.0, 1.9, 0); const ws = box(g, .06, .5, 1.5, M.pane, -5.75, 2.15, 0); ws.rotation.z = -.5; rbox(g, .5, .4, 1.5, M.white, -6.0, 1.95, 0, .06); [.4, -.4].forEach(z => { rbox(g, .4, .14, .5, M.carA, -6.6, 2.0, z, .04); rbox(g, .12, .5, .5, M.carA, -6.84, 2.2, z, .04); }); rbox(g, .4, .14, 1.4, M.carA, -8.2, 2.0, 0, .04);
      rbox(g, .4, .6, .44, M.black, -8.95, 2.05, 0, .1); box(g, .16, .9, .14, M.black, -8.98, 1.35, 0); cyl(g, .16, .05, M.steel, -9.08, .98, 0, 'x'); [1, -1].forEach(s => strut(g, [-5.0, 2.0, s * .8], [-5.4, 2.25, s * .8], .02, M.chrome)); }, set: { TRAILER: { px: -3.0, cut: -3.15, len: 4.0 } } },
    'pickup@plow': { make(t) { plowOn(t, .72); } }, 'dump@plow': { make(t) { plowOn(t, 1); } },
    'forklift@clamp': { make(t) { const n = toolNode(t, 'Forks'); if (!n) return; n.children.forEach((c, i) => { if (i > 2) c.visible = false; }); [1, -1].forEach(s => { rbox(n, 1.05, .75, .08, M.black, 1.75, .48, s * .52, .03); box(n, .1, .12, .3, M.steel, 1.25, .48, s * .4); }); }, set: { GRAB: { p: 'Forks', k: ['pipe', 'log', 'crate'] } } },
    'crane@grapple': { make(t) { const n0 = toolNode(t, 'Hook'), n = n0 && n0.isMesh ? n0.parent : n0; if (!n) return; const h = new THREE.Group(); h.position.y = -.55; n.add(h); cyl(h, .16, .3, M.black, 0, .1, 0, 'y'); box(h, .9, .14, .4, M.steel, 0, -.1, 0); [1, -1].forEach(sd => [-.14, .14].forEach(z => { const c = mesh(new THREE.TorusGeometry(.55, .06, 8, 14, Math.PI * .8), M.black, sd * .3, -.2, z); c.rotation.z = sd > 0 ? -Math.PI * .5 - .5 : Math.PI * .7 + .5; h.add(c); })); }, set: { GRAB: { p: 'Hook', k: ['log', 'pipe', 'wreck', 'crate'], hang: 1 } } },
    'crane@ball': { make(t) { const n0 = toolNode(t, 'Hook'), n = n0 && n0.isMesh ? n0.parent : n0; if (!n) return; strut(n, [0, -.3, 0], [0, -1.0, 0], .03, M.black); n.add(mesh(new THREE.SphereGeometry(.62, 20, 14), M.steel, 0, -1.55, 0)); cyl(n, .12, .16, M.black, 0, -.95, 0, 'y'); }, set: { GRAB: null, TASK: { k: 'slab', on: P => P.Hook > .55, r: 13, s: 3 } } },
    'semi@hood': { opt: { hood: true }, make(t) { if (t.phys && t.phys.body) t.phys = Object.assign({}, t.phys, { body: [t.phys.body[0], t.phys.body[1] + 1.15, t.phys.body[2]] }); } },
    'skid@track': { make(t) { const g = t.g; (g.userData.wheels || []).forEach(w => { w.visible = false; }); [1, -1].forEach(sd => track(g, 2.3, .8, .36, -.02, sd * .75)); } },
    'tractor@mower': { make(t) { const hi = t.hiG; hi.children.forEach((c, i) => { if (i > 1) c.visible = false; }); rbox(hi, 1.1, .22, 3.4, M.red2, -1.7, -.3, 0, .06); box(hi, 1.0, .5, .08, M.black, -1.7, -.55, 1.7); box(hi, 1.0, .5, .08, M.black, -1.7, -.55, -1.7); [-1.1, 0, 1.1].forEach(z => cyl(hi, .5, .04, M.steel, -1.7, -.5, z, 'y')); box(hi, .5, .14, .14, M.black, -1.0, -.1, 0); t.parts[0].label = 'Mower'; }, set: { TRAIL: null, COLLECT: { on: P => P.Mower > .5, x: -3.4, r: 2.4, k: 'wheat' } } },
    'tractor@seeder': { make(t) { const hi = t.hiG; hi.children.forEach((c, i) => { if (i > 1) c.visible = false; }); rbox(hi, .9, .7, 3.4, M.blueT, -1.75, .25, 0, .08); box(hi, .95, .06, 3.44, M.yellow, -1.75, .62, 0); for (let i = 0; i < 9; i++) { strut(hi, [-1.75, -.1, -1.5 + i * .375], [-2.0, -.75, -1.5 + i * .375], .03, M.black); cyl(hi, .16, .03, M.steel, -2.0, -.72, -1.5 + i * .375); } [1, -1].forEach(sd => wheel(hi, .3, .16, -1.4, sd * 1.85)); t.parts[0].label = 'Seeder'; }, set: { TRAIL: { on: P => P.Seeder > .5, x: -3.6, w: 3.4, c: 0x5c3d22 } } },
    'lowboy@excavator': { make(t) { lowLoad(t.g.userData.load, 'excavator'); } }, 'lowboy@roller': { make(t) { lowLoad(t.g.userData.load, 'roller'); } }, 'lowboy@boat': { make(t) { lowLoad(t.g.userData.load, 'boat'); } }, 'lowboy@pipes': { make(t) { lowLoad(t.g.userData.load, 'pipes'); } },
    'flatbed@lumber': { make(t) { flatLoad(t.g.userData.cargo, 'lumber'); }, set: { DECK: null } }, 'flatbed@pipes': { make(t) { flatLoad(t.g.userData.cargo, 'pipes'); }, set: { DECK: null } }, 'flatbed@crates': { make(t) { flatLoad(t.g.userData.cargo, 'crates'); }, set: { DECK: null } }, 'flatbed@container': { make(t) { flatLoad(t.g.userData.cargo, 'container'); }, set: { DECK: null } },
    'megahauler@blade': { make(t) { megaLoad(t.g.userData.load, 'blade'); } }, 'megahauler@tank': { make(t) { megaLoad(t.g.userData.load, 'tank'); } }, 'megahauler@house': { make(t) { megaLoad(t.g.userData.load, 'house'); } },
    'tractor@sprayer': { make(t) { const hi = t.hiG; hi.children.forEach((c, i) => { if (i > 1) c.visible = false; }); rbox(hi, 1.2, 1.1, 1.5, M.white, -1.5, .7, 0, .2); cyl(hi, .2, .1, M.black, -1.5, 1.3, 0, 'y'); box(hi, .1, .1, 9.0, M.black, -2.2, .1, 0); box(hi, .06, .06, 9.0, M.steel, -2.2, .4, 0); for (let i = 0; i < 13; i++) { strut(hi, [-2.2, .4, -4.4 + i * .73], [-2.2, .1, -4.4 + i * .73 + (i % 2 ? .3 : -.3)], .02, M.black); cyl(hi, .04, .12, M.yellow, -2.2, 0, -4.4 + i * .73, 'y'); } t.parts[0].label = 'Sprayer'; }, set: { TRAIL: { on: P => P.Sprayer > .5, x: -4.0, w: 9, c: 0x4f6b35 } } },
    'excavator@mini': { make(t) { scaled(t, .6); } }, 'excavator@long': { make(t) { const bk = t.bkG, stick = bk.parent, boom = stick.parent, up = boom.parent; boom.children.forEach(c => { if (c !== stick) c.visible = false; }); stick.children.forEach(c => { if (c !== bk) c.visible = false; });
      prof(boom, [[0, -.2], [0, .25], [4.3, 4.75], [9.0, 4.0], [9.02, 3.72], [4.35, 4.3], [.35, -.25]], .4, M.yellow, 0, 0, 0, .03); [1, -1].forEach(sd => ram(boom, [.55, -.45, sd * .3], [2.6, 2.5, sd * .3], .09)); ram(boom, [4.6, 4.72, 0], [8.7, 4.2, 0], .07); stick.position.set(8.98, 3.86, 0);
      prof(stick, [[-.2, .22], [.18, .26], [.13, -5.0], [-.07, -5.05], [-.28, -.3]], .3, M.yellow, 0, 0, 0, .03); ram(stick, [.3, -.3, 0], [.28, -4.3, 0], .055); bk.position.set(.03, -5.02, 0); bk.scale.setScalar(.72);
      rbox(up, .9, 1.25, 2.6, M.yellowD, -3.1, .8, 0, .22); const P = t.parts; P[1].set = v => { boom.rotation.z = -.42 + v * .6; }; P[2].set = v => { stick.rotation.z = -.5 + v * 1.1; }; } },
    'loader@mini': { make(t) { scaled(t, .64); } }, 'dump@mini': { make(t) { scaled(t, .62); } }, 'hauler@giant': { make(t) { scaled(t, 1.3); } }, 'bulldozer@mini': { make(t) { scaled(t, .64); } }
  };
  T3.mods = Object.keys(MODS); T3.accs = Object.keys(ACC);
  T3.fit = function (map) { // the page says what each truck is wearing; anything that changed is rebuilt the next time it is shown
    const old = FIT; FIT = JSON.parse(JSON.stringify(map || {})); new Set(Object.keys(old).concat(Object.keys(FIT))).forEach(id => { if (JSON.stringify(old[id] || {}) === JSON.stringify(FIT[id] || {})) return;
      Object.keys(storyPics).forEach(k => { delete storyPics[k]; }); Object.keys(thumbs).forEach(k => { if (k === id || k.indexOf(id + ':') === 0) delete thumbs[k]; }); const o = cache[id]; if (!o) return; if (o === cur) setTruck(null); if (o.g.parent) o.g.parent.remove(o.g); delete cache[id]; const k = recent.indexOf(id); if (k >= 0) recent.splice(k, 1); });
  };
  T3.road = function (id) { try { return !!get(id).road; } catch (e) { return false; } };
  function get(id) { // build on first use; with 50 machines, only the last few stay in memory
    if (!cache[id]) { ANC = {}; const f = FIT[id] || {}, mod = f.mod && MODS[id + '@' + f.mod]; let t; ROADOPT = mod && mod.opt || null; try { t = BUILD[id](); } finally { var anc = ANC; ANC = null; ROADOPT = null; } t.bid = id; t.road = !!anc.road;
      if (f.acc && f.acc.length) { let a = anc.cab; if (!a) { const bb0 = new THREE.Box3().setFromObject(t.g), c0 = bb0.getCenter(new THREE.Vector3()); a = { p: t.g, x: c0.x, y: bb0.max.y, z: 0, w: 1.2, d: 1.6 }; } f.acc.forEach(k => { try { if (ACC[k]) ACC[k](a.p, a, anc.road); } catch (e) {} }); }
      if (mod) { try { if (mod.make) mod.make(t); t.bid = id + '@' + f.mod; } catch (e) { t.bid = id; } } if (f.paint != null) paintModel(t, f.paint);
      t.g.updateMatrixWorld(true); t.update(0); t.update(0, 'idle'); t.g.updateMatrixWorld(true); const bb = visBox(t.g); t.center = bb.getCenter(new THREE.Vector3()); t.size = bb.getSize(new THREE.Vector3()); if (t.small) { t.fsize = t.size.clone().multiplyScalar(1 / t.small); t.fcenter = t.center.clone().multiplyScalar(1 / t.small); } t.id = id; t.g.userData.truck = true; cache[id] = t; }
    const k = recent.indexOf(id); if (k >= 0) recent.splice(k, 1); recent.push(id);
    for (let n = 0; recent.length > 9 && n < recent.length;) { const old = recent[n], o = cache[old]; if (o === cur || o.g.parent) { n++; continue; } o.g.traverse(m => { if (m.geometry) m.geometry.dispose(); }); delete cache[old]; recent.splice(n, 1); }
    return cache[id];
  }
  function frame(t, theta, phi, aspect, zoom) { // put the camera so the whole truck fits
    const s = t.fsize || t.size, c = t.fcenter || t.center, rad = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z) / 2;
    const vf = camera.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect), R = rad / Math.sin(Math.min(vf, hf) / 2) * (zoom || .82);
    camera.aspect = aspect; camera.updateProjectionMatrix();
    camera.position.set(c.x + R * Math.cos(phi) * Math.cos(theta), Math.max(.6, c.y + R * Math.sin(phi)), c.z + R * Math.cos(phi) * Math.sin(theta)); camera.lookAt(c.x, c.y * .95, c.z);
  }
  function setTruck(t) { if (cur && cur !== t && cur.g.parent === scene) scene.remove(cur.g); if (t && t.g.parent !== scene) scene.add(t.g); cur = t; }
  function allWheels(g) { // every rolling wheel on the machine, including the ones on its trailers; cargo it carries is left out
    if (!g.userData.allw) { const a = []; const walk = n => { if (n.userData.still) return; if (n.userData.wheels) a.push(...n.userData.wheels); n.children.forEach(walk); }; walk(g); g.userData.allw = a.filter((w, i) => a.indexOf(w) === i); } return g.userData.allw; }
  function spin(t, time) { allWheels(t.g).forEach(w => w.rotation.z = -time * 1.2); }
  let lotG = null;
  function parkLot(t) { // the garage's parking lot: white bay lines sized to the vehicle, with empty bays on both sides and another row behind
    const g = new THREE.Group(), s = t.size, c = t.center, w = Math.max(3.2, s.z + 1.5), L = s.x + 1.6, x0 = c.x - L / 2, line = (lx, lz, x, z) => { const m = flat(new THREE.PlaneGeometry(lx, lz), M.whiteLine, x, .012, z); m.receiveShadow = true; g.add(m); }, n = Math.max(4, Math.ceil(26 / w));
    for (let i = -n; i < n; i++) { const z = c.z + (i + .5) * w; line(L, .13, c.x, z); line(L, .13, x0 - L / 2, z); } line(.13, (n * 2 - 1) * w, x0, c.z); return g;
  }
  let room = null; const RM = {};
  function shopRoom(t) { // the Workshop's room, built to fit the machine: walls stand clear of it on every side, and the wall fittings repeat along a long wall
    const c = (hex, r) => RM[hex] || (RM[hex] = std(hex, r == null ? .9 : r, 0)), g = new THREE.Group(), s = t.size, ce = t.center, hx = Math.max(5.2, s.x / 2 + 2.4), hz = Math.max(3.6, s.z / 2 + 2.0, (t.g.userData.reach || 0) + 1.2), H = Math.max(7, s.y + 3);
    const fl = flat(new THREE.PlaneGeometry(hx * 2, hz * 2), c(0x8d9299), ce.x, .01, ce.z); fl.receiveShadow = true; g.add(fl); [-1, 1].forEach(k => g.add(flat(new THREE.PlaneGeometry(hx * 2 - 1.6, .18), M.paint, ce.x, .02, ce.z + k * (hz - 1.1))));
    const wall = (L, x, z, rot, col, kind) => { const w = new THREE.Group(); w.position.set(x, 0, z); w.rotation.y = rot; w.userData.n = [Math.sin(rot), Math.cos(rot)]; g.add(w);
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(L, H), c(col)); pm.position.y = H / 2; w.add(pm); const st = new THREE.Mesh(new THREE.PlaneGeometry(L, 1.1), c(0x2f6fb3)); st.position.set(0, .55, .02); w.add(st);
      const nb = Math.max(1, Math.round(L / 9)); for (let i = 0; i < nb; i++) { const x0 = (i - (nb - 1) / 2) * (L / nb);
        if (kind === 'tools') { box(w, 3.4, 2.0, .12, c(0xb98654), x0 + .2, 3.3, .1); [[-1.0, 3.7, .9, .12], [-.2, 3.5, .14, .9], [.5, 3.6, .7, .14], [1.2, 3.4, .16, 1.0], [-.9, 2.8, .6, .2], [.3, 2.75, .9, .14]].forEach(q => box(w, q[2], q[3], .08, c(0x3a3d44, .5), x0 + q[0] + .2, q[1], .2));
          box(w, 1.7, 1.5, .9, c(0xd62828, .5), x0 + 3.5, .85, .6); [1.25, .85, .45].forEach(y => box(w, 1.5, .06, .04, c(0xe8e8e8, .3), x0 + 3.5, y, 1.07)); box(w, 1.9, .1, 1.0, c(0x2a2d33), x0 + 3.5, 1.65, .6);
          [.25, .75, 1.25].forEach(y => cyl(w, .62, .46, M.rubber, x0 - 3.8, y, .85, 'y')); box(w, 2.6, .12, .7, c(0x6b4a2e), x0 - 2.5, 2.9, .4); [[-3.3, 0xf26a1b], [-2.8, 0x1d6fd1], [-2.3, 0x1f9d55], [-1.8, 0xf5c400]].forEach(q => cyl(w, .2, .46, c(q[1], .4), x0 + q[0], 3.2, .4, 'y')); }
        if (kind === 'win') { box(w, 3.2, 1.8, .1, c(0x3a3d44), x0, 4.2, .05); box(w, 3.0, 1.6, .1, c(0xbfe3f5, .2), x0, 4.2, .08); box(w, .1, 1.6, .12, c(0x3a3d44), x0, 4.2, .1); }
        if (kind === 'door') { box(w, 4.2, 4.6, .1, c(0x9aa0a8), x0, 2.3, .05); for (let y = .5; y < 4.5; y += .5) box(w, 4.2, .06, .12, c(0x6f757d), x0, y, .07); } } };
    wall(hx * 2, ce.x, ce.z - hz, 0, 0xd9dde2, 'tools'); wall(hz * 2, ce.x - hx, ce.z, Math.PI / 2, 0xc3c8ce, 'win'); wall(hx * 2, ce.x, ce.z + hz, Math.PI, 0xd9dde2, 'win'); wall(hz * 2, ce.x + hx, ce.z, -Math.PI / 2, 0xc3c8ce, 'door');
    g.traverse(m => { if (m.isMesh && m !== fl) { m.castShadow = false; m.receiveShadow = false; } }); return g;
  }
  function roomCull() { room.children.forEach(w => { const n = w.userData.n; if (n) w.visible = (camera.position.x - w.position.x) * n[0] + (camera.position.z - w.position.z) * n[1] > 0; }); } // the walls on the camera's side step out of the way
  const ROOMBG = new THREE.Color(0x2a2d33);
  function loop() {
    raf = requestAnimationFrame(loop); if (!host || !(cur || sc || pl)) return;
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    const time = performance.now() / 1000, k = Math.max(0, 1 - (time - kickAt) / 1.2);
    if (pl) return drawPlay(time, w / h);
    if (sc) return drawScene(time, k, w / h);
    cur.update(time); if (opts.roll) spin(cur, time); if (cur.g.userData.legs) cur.g.userData.legs(opts.roll ? 0 : 1);
    cur.g.position.y += Math.sin(k * Math.PI * 3) * .12 * k; // a little hop when a word is spelled
    const theta = base + (opts.turn ? time * opts.turn : 0) + (dragging ? 0 : Math.sin(time * .22) * (opts.swing == null ? .55 : opts.swing)); // turn: keeps going all the way round, for showing a truck off
    frame(cur, theta, opts.phi || .26, w / h, opts.zoom);
    if (opts.lot) { if (!lotG || lotG.parent !== stage || lotG.userData.t !== cur) { if (lotG && lotG.parent) lotG.parent.remove(lotG); lotG = parkLot(cur); lotG.userData.t = cur; stage.add(lotG); } ground.material = M.lot; props.visible = false; }
    if (opts.shop) { if (!room || room.parent !== stage || room.userData.t !== cur) { if (room && room.parent) room.parent.remove(room); room = shopRoom(cur); room.userData.t = cur; stage.add(room); } scene.background = ROOMBG; ground.visible = props.visible = false; roomCull(); }
    renderer.render(scene, camera); cur.g.position.y = 0;
  }
  T3.show = function (el, id, o) {
    if (!T3.ok) return false; opts = o || {}; base = opts.theta == null ? .8 : opts.theta; host = el; el.textContent = ''; el.appendChild(renderer.domElement);
    clearStage(); setSky('day'); ground.visible = props.visible = true; const tk = get(id); tk.g.position.set(0, 0, 0); tk.g.rotation.y = 0; setTruck(tk);
    const fit = () => { if (host === el && el.clientWidth) renderer.setSize(el.clientWidth, el.clientHeight, false); }; fit();
    if (ro) ro.disconnect(); if (window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(el); }
    if (!raf) loop(); return true;
  };
  T3.hide = function () { if (pl) clearStage(); /* a yard left open (the Workshop's look at a place) must end here, or no truck pictures can be made afterwards */ host = null; if (raf) { cancelAnimationFrame(raf); raf = 0; } if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); };
  T3.kick = function () { kickAt = performance.now() / 1000; };
  // Still picture of a truck. bare: side view, no ground or sky (see-through background).
  // Lowercase letter outlines from Andika (SIL Open Font License), the app's reading font, so the 3D letters have the same shapes he reads everywhere else.
  const LFONT = {"glyphs":{"a":{"ha":1256,"o":"m 1171 0 l 905 0 q 878 80 891 24 q 858 196 865 135 q 850 293 850 256 l 850 350 q 747 178 813 264 q 593 33 681 91 q 400 -25 505 -25 q 187 86 274 -25 q 100 410 100 198 q 135 642 100 529 q 243 844 170 754 q 429 987 316 934 q 697 1040 542 1040 q 914 1028 806 1040 q 1106 995 1021 1015 l 1106 530 q 1124 212 1106 341 q 1171 0 1142 84 m 820 730 l 820 796 q 759 808 799 801 q 655 816 719 816 q 490 758 550 816 q 405 607 430 700 q 380 410 380 514 q 412 268 380 322 q 490 213 445 213 q 578 255 532 213 q 666 362 623 297 q 744 499 709 427 q 800 634 779 571 q 820 730 820 696"},"b":{"ha":1215,"o":"m 120 1600 l 415 1600 q 415 1372 415 1493 q 415 1140 415 1251 q 415 949 415 1029 q 415 845 415 869 q 575 984 483 928 q 789 1040 667 1040 q 964 976 888 1040 q 1082 799 1039 912 q 1125 540 1125 686 q 1066 242 1125 369 q 902 45 1008 115 q 650 -25 795 -25 q 376 6 505 -25 q 135 65 248 36 q 135 598 135 331 q 135 1130 135 864 q 134 1290 135 1202 q 131 1461 134 1378 q 120 1600 128 1544 m 415 585 l 415 240 q 514 202 473 213 q 605 190 555 190 q 784 277 714 190 q 855 505 855 364 q 810 717 855 639 q 683 795 766 795 q 532 736 606 795 q 415 585 457 678"},"c":{"ha":1022,"o":"m 922 969 l 878 727 q 764 797 826 774 q 617 820 702 820 q 438 733 505 820 q 370 500 370 646 q 434 284 370 368 q 617 200 497 200 q 772 229 707 200 q 902 310 837 258 l 932 70 q 777 0 864 24 q 578 -25 690 -25 q 333 35 444 -25 q 156 210 222 95 q 90 490 90 326 q 154 770 90 646 q 336 968 219 895 q 612 1040 454 1040 q 789 1019 711 1040 q 922 969 867 998"},"d":{"ha":1265,"o":"m 1115 1600 l 1115 530 q 1136 212 1115 341 q 1190 0 1158 84 l 915 0 q 888 74 904 24 q 860 175 873 123 q 706 27 793 79 q 515 -25 619 -25 q 298 35 392 -25 q 152 204 205 95 q 100 460 100 314 q 166 767 100 637 q 344 968 232 897 q 590 1040 455 1040 q 715 1014 649 1040 q 835 955 781 988 l 835 1235 q 830 1446 835 1355 q 810 1600 824 1537 m 835 400 l 835 738 q 713 786 766 772 q 590 800 660 800 q 490 763 538 800 q 410 657 441 726 q 380 490 380 588 q 570 200 380 200 q 675 229 623 200 q 769 304 727 258 q 835 400 811 350"},"e":{"ha":1110,"o":"m 1010 450 l 242 450 l 242 630 l 755 630 q 710 782 755 735 q 575 830 664 830 q 414 756 467 830 q 362 505 362 681 q 426 273 362 346 q 614 200 490 200 q 806 223 712 200 q 994 301 901 246 l 1015 75 q 806 -2 907 20 q 589 -25 706 -25 q 343 34 457 -25 q 160 209 229 93 q 90 495 90 325 q 150 783 90 661 q 323 972 211 905 q 589 1040 435 1040 q 796 996 715 1040 q 924 880 878 953 q 990 716 971 807 q 1009 532 1009 626 q 1010 491 1009 518 q 1010 450 1010 464"},"f":{"ha":800,"o":"m 230 1170 q 335 1506 230 1391 q 625 1620 440 1620 q 751 1600 681 1620 q 865 1550 821 1579 l 808 1322 q 730 1370 776 1352 q 648 1387 685 1387 q 543 1334 576 1387 q 510 1159 510 1281 q 510 827 510 993 q 510 494 510 661 q 517 214 510 349 q 540 0 524 79 l 230 0 q 230 586 230 293 q 230 1170 230 878 m 30 805 l 30 1005 l 765 1005 l 765 805"},"g":{"ha":1185,"o":"m 1060 965 l 1060 25 q 1018 -201 1060 -107 q 906 -354 976 -295 q 748 -442 835 -414 q 570 -470 660 -470 q 332 -434 437 -470 q 155 -340 226 -398 l 240 -131 q 376 -214 303 -182 q 530 -246 448 -246 q 650 -223 593 -246 q 744 -148 708 -200 q 780 -10 780 -96 l 780 175 q 614 38 704 82 q 445 -5 525 -5 q 277 39 356 -5 q 149 180 198 83 q 100 435 100 276 q 132 658 100 550 q 233 852 165 766 q 407 990 301 939 q 661 1040 513 1040 q 866 1016 759 1040 q 1060 965 972 992 m 780 416 l 780 762 q 625 802 702 802 q 483 755 537 802 q 404 636 429 708 q 380 485 380 563 q 427 286 380 339 q 545 233 474 233 q 666 280 600 233 q 780 416 733 328"},"h":{"ha":1235,"o":"m 415 580 l 415 0 l 135 0 q 135 258 135 121 q 135 530 135 394 q 135 787 135 666 q 135 998 135 908 q 135 1130 135 1087 q 133 1414 135 1291 q 120 1600 131 1536 l 415 1600 q 415 1360 415 1486 q 415 1123 415 1235 q 415 936 415 1011 q 415 850 415 862 q 594 992 489 945 q 805 1040 698 1040 q 1110 625 1110 1040 q 1110 505 1110 580 q 1110 341 1110 430 q 1110 163 1110 252 q 1110 0 1110 74 l 830 0 q 830 146 830 67 q 830 304 830 226 q 830 448 830 383 q 830 550 830 513 q 792 746 830 696 q 675 795 755 795 q 565 762 618 795 q 472 681 512 730 q 415 580 433 632"},"i":{"ha":640,"o":"m 165 1020 l 460 1020 q 460 860 460 945 q 460 696 460 775 q 460 557 460 616 q 460 475 460 498 q 462 320 460 411 q 470 141 465 228 q 480 0 474 54 l 180 0 q 180 169 180 72 q 180 362 180 266 q 180 530 180 459 q 178 808 180 676 q 165 1020 175 941 m 145 1385 q 194 1511 145 1462 q 320 1560 244 1560 q 446 1511 397 1560 q 495 1385 495 1462 q 446 1258 495 1307 q 320 1210 397 1210 q 194 1258 244 1210 q 145 1385 145 1307"},"j":{"ha":670,"o":"m 500 1020 l 500 25 q 441 -270 500 -161 q 282 -424 382 -378 q 56 -470 181 -470 q -86 -442 -14 -470 q -190 -389 -158 -413 l -145 -152 q -58 -208 -112 -184 q 48 -232 -3 -232 q 220 20 220 -232 l 220 530 q 218 808 220 676 q 205 1020 215 941 m 185 1385 q 234 1511 185 1462 q 360 1560 284 1560 q 486 1511 437 1560 q 535 1385 535 1462 q 486 1258 535 1307 q 360 1210 437 1210 q 234 1258 284 1210 q 185 1385 185 1307"},"k":{"ha":1138,"o":"m 415 0 l 135 0 q 135 258 135 121 q 135 530 135 394 q 135 786 135 666 q 135 997 135 907 q 135 1130 135 1087 q 133 1414 135 1291 q 120 1600 131 1536 l 415 1600 m 723 1020 l 1098 1020 l 572 528 l 353 570 m 350 570 l 540 664 l 1128 0 l 761 0"},"l":{"ha":640,"o":"m 460 1600 l 460 475 q 462 320 460 411 q 470 142 465 229 q 480 0 474 55 l 180 0 l 180 1130 q 160 1600 180 1423"},"m":{"ha":1760,"o":"m 1030 660 l 1030 0 l 750 0 l 750 570 q 740 713 750 665 q 704 778 729 761 q 635 795 679 795 q 526 752 579 795 q 445 640 474 708 l 445 0 l 165 0 l 165 615 q 148 865 165 762 q 115 1020 131 968 l 375 1020 q 404 950 392 991 q 422 875 415 909 q 594 1008 514 975 q 760 1040 673 1040 q 920 989 858 1040 q 1006 872 981 938 q 1183 1006 1100 973 q 1345 1040 1266 1040 q 1556 942 1497 1040 q 1615 660 1615 845 l 1615 0 l 1335 0 l 1335 550 q 1325 704 1335 651 q 1290 776 1315 756 q 1220 795 1265 795 q 1114 758 1165 795 q 1030 660 1062 722"},"n":{"ha":1245,"o":"m 1120 0 l 840 0 q 840 43 840 0 q 840 154 840 86 q 840 298 840 222 q 840 442 840 374 q 840 550 840 509 q 802 742 840 688 q 685 795 765 795 q 575 762 628 795 q 482 681 522 730 q 425 580 443 632 l 425 0 l 145 0 q 145 44 145 0 q 145 160 145 89 q 145 314 145 231 q 145 478 145 398 q 145 615 145 557 q 128 865 145 762 q 95 1020 112 968 l 370 1020 q 386 965 378 1000 q 400 894 393 930 q 410 835 407 858 q 597 992 505 944 q 795 1040 689 1040 q 1034 936 947 1040 q 1120 625 1120 831 q 1120 498 1120 575 q 1120 334 1120 420 q 1120 172 1120 248 q 1120 48 1120 96 q 1120 0 1120 0"},"o":{"ha":1160,"o":"m 90 507 q 158 798 90 679 q 341 978 227 917 q 590 1040 455 1040 q 840 978 732 1040 q 1009 798 948 917 q 1070 507 1070 679 q 1002 216 1070 335 q 819 36 933 98 q 570 -25 705 -25 q 321 36 429 -25 q 152 216 213 98 q 90 507 90 335 m 370 507 q 424 282 370 364 q 580 200 477 200 q 734 282 677 200 q 790 507 790 364 q 736 733 790 651 q 580 815 683 815 q 426 733 483 815 q 370 507 370 651"},"p":{"ha":1235,"o":"m 95 1020 l 370 1020 q 392 955 381 998 q 410 850 403 912 q 572 987 479 934 q 773 1040 664 1040 q 968 975 885 1040 q 1098 796 1052 910 q 1145 535 1145 682 q 1085 238 1145 364 q 924 44 1025 113 q 699 -25 822 -25 q 558 0 620 -25 q 425 65 495 24 l 425 -150 q 431 -348 425 -270 q 450 -490 437 -426 l 145 -490 q 145 -2 145 -246 q 145 485 145 241 q 137 804 145 672 q 95 1020 129 935 m 425 585 l 425 300 q 542 225 502 244 q 633 206 581 206 q 795 286 725 206 q 865 505 865 366 q 814 722 865 641 q 672 802 763 802 q 536 746 605 802 q 425 585 468 691"},"q":{"ha":1210,"o":"m 790 -490 l 790 120 q 641 8 712 41 q 500 -25 570 -25 q 316 24 408 -25 q 162 174 223 73 q 100 435 100 276 q 130 658 100 550 q 223 852 160 766 q 384 990 286 939 q 620 1040 483 1040 q 852 1016 735 1040 q 1070 965 968 992 q 1070 911 1070 965 q 1070 766 1070 857 q 1070 566 1070 676 q 1070 340 1070 455 q 1070 124 1070 226 q 1070 -50 1070 23 q 1070 -150 1070 -123 q 1076 -348 1070 -270 q 1095 -490 1082 -426 m 790 368 l 790 770 q 655 802 721 802 q 496 755 556 802 q 408 636 435 708 q 380 485 380 563 q 440 270 380 337 q 580 203 501 203 q 688 244 633 203 q 790 368 743 286"},"r":{"ha":995,"o":"m 425 0 l 145 0 l 145 615 q 128 865 145 762 q 95 1020 112 968 l 370 1020 q 386 962 378 999 q 400 887 393 925 q 410 825 407 849 q 570 984 483 929 q 725 1040 657 1040 q 876 988 819 1040 q 959 852 933 937 q 985 665 985 767 l 762 630 q 729 740 757 698 q 637 781 701 781 q 561 744 604 781 q 480 650 518 707 q 425 530 443 592"},"s":{"ha":1035,"o":"m 905 960 l 866 725 q 724 787 810 754 q 535 820 639 820 q 414 790 447 820 q 380 730 380 760 q 394 689 380 706 q 450 658 407 672 q 580 625 492 643 q 770 568 684 605 q 908 471 857 532 q 960 315 960 410 q 902 142 960 219 q 746 20 844 65 q 525 -25 647 -25 q 278 10 391 -25 q 100 90 165 44 l 155 335 q 336 237 229 274 q 530 200 442 200 q 646 228 601 200 q 690 290 690 255 q 644 368 690 334 q 455 432 598 401 q 238 506 313 463 q 137 603 164 549 q 110 720 110 657 q 130 810 110 757 q 198 916 150 864 q 332 1004 247 969 q 545 1040 416 1040 q 757 1014 667 1040 q 905 960 847 989"},"t":{"ha":885,"o":"m 820 281 l 820 57 q 683 -6 749 12 q 563 -25 617 -25 q 391 0 469 -25 q 266 90 313 26 q 220 270 220 155 q 220 796 220 533 q 220 1320 220 1058 l 500 1320 q 500 892 500 1106 q 500 462 500 677 q 513 294 500 349 q 554 222 526 239 q 627 206 582 206 q 820 281 699 206 m 805 805 l 30 805 l 30 1005 l 805 1005"},"u":{"ha":1245,"o":"m 1160 0 l 895 0 q 864 82 881 32 q 840 185 848 133 q 656 28 752 82 q 458 -25 561 -25 q 145 405 145 -25 q 145 455 145 412 q 145 552 145 498 q 145 650 145 607 q 145 700 145 693 q 142 862 145 795 q 125 1020 139 930 l 425 1020 l 425 465 q 454 268 425 329 q 560 206 484 206 q 657 240 606 206 q 752 323 708 274 q 815 418 795 372 l 815 700 q 814 815 815 766 q 808 912 813 864 q 795 1020 804 959 l 1095 1020 l 1095 450 q 1112 194 1095 305 q 1160 0 1129 84"},"v":{"ha":1104,"o":"m 786 1020 l 1094 1020 q 1036 896 1066 963 q 980 766 1006 828 q 939 665 955 705 q 888 539 920 617 q 820 368 857 461 q 746 178 783 274 q 675 0 708 83 l 430 0 q 336 236 386 111 q 242 474 287 360 q 165 665 196 588 q 123 767 149 706 q 68 896 97 828 q 10 1020 38 963 l 322 1020 l 556 290"},"w":{"ha":1570,"o":"m 665 1020 l 905 1020 l 1090 285 l 1247 1020 l 1535 1020 q 1494 886 1512 944 q 1462 777 1477 829 q 1430 665 1447 725 l 1245 0 l 955 0 l 785 695 l 615 0 l 325 0 l 140 665 q 94 825 118 745 q 35 1020 70 905 l 323 1020 l 480 285"},"x":{"ha":1185,"o":"m 815 0 l 260 750 q 199 832 226 796 q 138 911 172 868 q 50 1020 104 954 l 380 1020 l 930 270 q 988 192 960 230 q 1054 110 1017 155 q 1145 0 1091 65 m 499 616 l 584 359 l 345 0 l 40 0 q 132 119 95 72 q 194 201 168 166 q 245 270 220 236 m 675 405 l 595 668 l 825 1020 l 1130 1020 q 1010 864 1053 920 q 925 750 966 807"},"y":{"ha":1100,"o":"m 601 210 l 469 -82 l 180 665 q 116 818 153 734 q 20 1020 78 903 l 333 1020 m 945 665 l 705 0 q 564 -294 635 -193 q 414 -433 492 -396 q 245 -470 336 -470 q -10 -385 105 -470 l 60 -167 q 144 -218 92 -193 q 245 -242 196 -242 q 308 -225 276 -242 q 373 -160 339 -208 q 445 -17 407 -111 q 484 74 460 19 q 532 185 507 128 q 571 287 556 242 q 652 571 613 432 q 724 826 691 710 q 777 1020 756 943 l 1090 1020 q 1004 820 1038 904 q 945 665 970 735"},"z":{"ha":1060,"o":"m 125 1020 l 960 1020 l 960 876 l 430 215 l 755 215 q 864 217 808 215 q 975 230 920 219 l 975 0 l 95 0 l 95 159 l 615 805 l 280 805 q 194 803 236 805 q 125 790 153 801"}},"familyName":"Andika","resolution":2048,"boundingBox":{"yMin":-1148,"yMax":2630,"xMin":-1397,"xMax":4805},"underlineThickness":50,"ascender":2500,"descender":-800,"xh":1040};
  let LF = null; const cargoPics = {}, cargoKeys = [], LCOL = [[0xe53935, 0x8e1c1a], [0x1e88e5, 0x0f4f8f], [0x43a047, 0x215a25], [0xfb8c00, 0xa85600], [0x8e24aa, 0x561368], [0xec407a, 0x9c1f4b]], LMAT = {};
  T3.cargo = function (text, ci) { // a picture of the flatbed carrying big 3D letters: bevelled, coloured, standing on a rail that marks the line letters sit on (tails hang below it)
    if (!T3.ok || pl || !THREE.TextGeometry || !THREE.Font) return null; ci = (ci | 0) % LCOL.length; const key = text + ':' + ci; if (cargoPics[key]) return cargoPics[key];
    let out = null; const t = get('flatbed'), cg = t.g.userData.cargo, lg = new THREE.Group(), prev = cur, W = 520, H = 400, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), keep = sc;
    try {
      LF = LF || new THREE.Font(LFONT); const m = LMAT[ci] || (LMAT[ci] = [std(LCOL[ci][0], .3, .12), std(LCOL[ci][1], .45, .1)]);
      const ge = new THREE.TextGeometry(text, { font: LF, size: 1, height: .2, curveSegments: 8, bevelEnabled: true, bevelThickness: .04, bevelSize: .03, bevelSegments: 3 }); ge.computeBoundingBox(); const bb = ge.boundingBox, w = bb.max.x - bb.min.x, k = Math.min(3.0, 4.4 / w), base = 1.3 + .31 * k;
      const me = new THREE.Mesh(ge, m); me.castShadow = true; me.scale.setScalar(k); me.position.set(-1.25 - (bb.min.x + w / 2) * k, base, -.14 * k); lg.add(me);
      const rw = Math.min(4.9, w * k + .7); box(lg, rw, .12, .34, M.steel, -1.25, base - .06, -.42); [1, -1].forEach(sd => box(lg, .12, base - 1.28, .34, M.steel, -1.25 + sd * (rw / 2 - .06), (base + 1.28) / 2 - .06, -.42)); box(lg, rw, .05, .36, M.busY, -1.25, base + .005, -.42);
      cg.visible = false; t.g.add(lg); clearStage(); setSky('day'); setTruck(t); t.g.position.set(0, 0, 0); t.g.rotation.y = 0; t.update(0); renderer.setPixelRatio(1); renderer.setSize(W, H, false); scene.background = null; ground.visible = props.visible = false; renderer.setClearColor(0x000000, 0);
      me.visible = false; const vb = new THREE.Box3().setFromObject(t.g); vb.max.y = 4.75; t.fsize = vb.getSize(new THREE.Vector3()); t.fcenter = vb.getCenter(new THREE.Vector3()); frame(t, Math.PI / 2 - .26, .1, W / H, .66); /* the same frame for every word, so all the trucks match in size */
      renderer.render(scene, camera); out = { url: renderer.domElement.toDataURL('image/png') }; // the truck and its rail, then the letters alone on a clear picture, so the page can make them hop
      me.visible = true; const hid = []; t.g.traverse(o => { if (o.isMesh && o !== me && o.visible) { o.visible = false; hid.push(o); } }); renderer.render(scene, camera); hid.forEach(o => { o.visible = true; }); out.word = renderer.domElement.toDataURL('image/png'); const fp = new THREE.Vector3(-1.25, base, 0).project(camera); out.fx = (fp.x + 1) * 50; out.fy = (1 - fp.y) * 50;
    } catch (e) { out = null; }
    delete t.fsize; delete t.fcenter; if (lg.parent) lg.parent.remove(lg); lg.traverse(o => { if (o.geometry && o.geometry.type === 'TextGeometry') o.geometry.dispose(); }); cg.visible = true;
    scene.background = sky; ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    if (out) { cargoPics[key] = out; cargoKeys.push(key); if (cargoKeys.length > 18) delete cargoPics[cargoKeys.shift()]; } return out;
  };
  let cabPic = null;
  T3.cab = function () { // a side picture of the semi's tractor on its own, carrying a ballast box like a heavy hauler, for pulling word trailers; also cuts out one of its wheels so the trailers can use the same wheel
    if (!T3.ok || pl) return null; if (cabPic) return cabPic; let out = null; const t = get('semi'), hid = [], bal = new THREE.Group(), prev = cur, W = 420, H = 300, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), keep = sc;
    try {
      clearStage(); setSky('day'); setTruck(t); t.g.position.set(0, 0, 0); t.g.rotation.y = 0; t.update(0); t.update(0, 'idle'); t.g.updateMatrixWorld(true);
      const bx = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3(); let wh = null;
      t.g.children.forEach(ch => { bx.setFromObject(ch); if (bx.isEmpty() || !ch.visible) return; bx.getCenter(c); bx.getSize(sz); if (c.x < -2.3 || (c.x < .1 && sz.y > 2 && sz.x < .1)) { ch.visible = false; hid.push(ch); return; } // the trailer, and the trailer's wall seams
        if (ch.children.some(k => k.geometry && k.geometry.type === 'LatheGeometry') && c.z > 0 && (!wh || c.x < wh.x - .2 || (Math.abs(c.x - wh.x) < .2 && c.z > wh.z))) wh = { x: c.x, y: c.y, z: bx.max.z, r: sz.y / 2 }; });
      rbox(bal, 2.0, 1.2, 2.25, M.busY, -1.15, 1.86, 0, .08); box(bal, 2.06, .14, 2.3, M.black, -1.15, 1.3, 0); box(bal, 2.06, .1, 2.3, M.black, -1.15, 2.42, 0); [1, -1].forEach(sd => { for (let k = 0; k < 5; k++) { const st = box(bal, .16, 1.0, .02, M.black, -1.95 + k * .4, 1.86, sd * 1.135); st.rotation.z = -.5; } }); [-1.9, -.4].forEach(x => box(bal, .08, 1.3, 2.32, M.steel, x, 1.88, 0)); t.g.add(bal);
      if (t.g.userData.legs) t.g.userData.legs(0); renderer.setPixelRatio(1); renderer.setSize(W, H, false); scene.background = null; ground.visible = props.visible = false; renderer.setClearColor(0x000000, 0);
      const vb = visBox(t.g); t.fsize = vb.getSize(new THREE.Vector3()); t.fcenter = vb.getCenter(new THREE.Vector3()); frame(t, Math.PI / 2, .05, W / H, .62); renderer.render(scene, camera); out = { url: renderer.domElement.toDataURL('image/png') };
      if (wh) { const a = new THREE.Vector3(wh.x, wh.y, wh.z).project(camera), b = new THREE.Vector3(wh.x, wh.y + wh.r, wh.z).project(camera), cx = (a.x + 1) / 2 * W, cy = (1 - a.y) / 2 * H, r = Math.abs(b.y - a.y) / 2 * H * 1.03, cv = document.createElement('canvas'); cv.width = cv.height = 96; const x2 = cv.getContext('2d'); x2.beginPath(); x2.arc(48, 48, 47.5, 0, 7); x2.clip(); x2.drawImage(renderer.domElement, cx - r, cy - r, r * 2, r * 2, 0, 0, 96, 96);
        out.wheel = cv.toDataURL('image/png'); out.wf = r * 2 / W; out.bf = Math.max(0, H - (cy + r)) / W; } // the wheel picture, its size and its height off the bottom edge, both as a share of the picture's width
    } catch (e) { out = null; }
    delete t.fsize; delete t.fcenter; if (bal.parent) bal.parent.remove(bal); hid.forEach(ch => ch.visible = true); scene.background = sky; ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    return (cabPic = out);
  };
  T3.letters = function (n) { // flip-book for the Sorting yard tile: big solid b, d and p hopping beside a road. b and d stand on blocks so all three share one writing line and the tail of p hangs below it
    if (!T3.ok || pl) return null; const prev = cur, W = 400, H = 250, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), keep = sc, g = new THREE.Group(), cv = document.createElement('canvas'); cv.width = W * n; cv.height = H; const cx = cv.getContext('2d');
    clearStage(); setSky('day'); setTruck(null); renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0x000000, 0); scene.background = sky; ground.visible = true; ground.material = GROUND.grass; props.visible = false; scene.add(g);
    PROP.road(g, { w: 6.4 }); hills(g, 0x5f9a48); for (let i = 0; i < 9; i++) PROP.tree(g, { x: (i - 4) * 5.4 + Math.sin(i * 4) * 1.6, z: -13 - (i % 3) * 3 }); [-7.4, 7.6].forEach(x => PROP.cone(g, { x: x, z: 1.6 }));
    const B = 1.6, ex = { depth: .95, bevelEnabled: true, bevelThickness: .13, bevelSize: .11, bevelSegments: 4, curveSegments: 30 }, solid = (sh, m, to) => { const q = new THREE.ExtrudeGeometry(sh, ex); q.translate(0, 0, -.47); const k = mesh(q, m); k.castShadow = k.receiveShadow = true; to.add(k); };
    const L = [['b', 0xd8380a, -4.1], ['d', 0x0f56b8, 0], ['p', 0x6a22a8, 4.1]].map((q, i) => { const o = new THREE.Group(), m = std(q[1], .32, 0), left = q[0] !== 'd', x0 = left ? -1.4 : .55, y0 = q[0] === 'p' ? -B + .11 : .11, y1 = q[0] === 'p' ? 2.75 : 4.35; o.position.set(q[2], B, 0); g.add(o);
      const st = new THREE.Shape(); st.moveTo(x0, y0); st.lineTo(x0 + .85, y0); st.lineTo(x0 + .85, y1); st.lineTo(x0, y1); st.lineTo(x0, y0); solid(st, m, o);
      const bw = new THREE.Shape(); bw.absarc(0, 1.43, 1.36, 0, Math.PI * 2, false); const ho = new THREE.Path(); ho.absarc(0, 1.43, .66, 0, Math.PI * 2, true); bw.holes.push(ho); solid(bw, m, o);
      if (q[0] !== 'p') { rbox(g, 3.3, B, 2.0, M.busY, q[2], B / 2, 0, .1); for (let k = -1; k <= 1; k++) { const z = prof(g, [[-.5, -.62], [0, -.62], [.5, .62], [0, .62]], .03, M.black, q[2] + k * 1.05, B / 2, 1.0, .005); z.castShadow = false; } } return { o, i }; });
    camera.aspect = W / H; camera.updateProjectionMatrix(); const D = 5.35 / Math.tan(camera.fov * Math.PI / 360); camera.position.set(0, 5.4, D); camera.lookAt(0, 3.45, 0);
    for (let f = 0; f < n; f++) { L.forEach(q => { const u = (f / n - q.i * .2 + 1) % 1, a = Math.min(1, u / .42), up = u < .42 ? Math.sin(a * Math.PI) : 0, sq = u < .42 ? 1 + up * .05 : 1 - .13 * Math.max(0, Math.sin(Math.min(1, (u - .42) / .16) * Math.PI)); q.o.position.y = (q.i === 2 ? B * sq : B) + up * .8; q.o.scale.set(2 - sq, sq, 1); q.o.rotation.z = u < .42 ? Math.sin(a * Math.PI * 2) * .07 : 0; q.o.rotation.y = -.16 + Math.sin((f / n) * Math.PI * 2 + q.i) * .14; });
      renderer.render(scene, camera); cx.drawImage(renderer.domElement, f * W, 0); }
    scene.remove(g); g.traverse(m => { if (m.geometry) m.geometry.dispose(); }); ground.material = GROUND.dirt; props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    return cv.toDataURL('image/jpeg', .88);
  };
  T3.strip = function (id, n, mode, looks) { // a short flip-book for a home tile: 'drive' = seen from the chase camera on a road, 'shop' = parked in a workshop wearing each of looks in turn
    if (!T3.ok || pl) return null; let t = get(id); const prev = cur, shop = mode === 'shop', real = cache[id], fit0 = FIT[id], W = 320, H = 200, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), keep = sc, drive = mode === 'drive';
    const cv = document.createElement('canvas'); cv.width = W * n; cv.height = H; const cx = cv.getContext('2d'), rd = new THREE.Group();
    clearStage(); setSky('day'); setTruck(t); t.g.position.set(0, 0, 0); t.g.rotation.y = 0; t.update(0); t.update(0, 'idle'); if (t.g.userData.legs) t.g.userData.legs(0); renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0x000000, 0);
    scene.background = drive ? sky : shop ? new THREE.Color(0x2a2d33) : null; ground.visible = drive; props.visible = false; const dash = [];
    if (shop) { rd.add(shopRoom(t)); scene.add(rd); }
    if (drive) { const rm = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 1, metalness: 0, envMapIntensity: 0 }), road = flat(new THREE.PlaneGeometry(260, 7.2), rm, 0, .02, 0); road.receiveShadow = true; rd.add(road); [1, -1].forEach(k => rd.add(flat(new THREE.PlaneGeometry(260, .16), M.whiteLine, 0, .03, k * 3.3))); for (let i = -20; i < 20; i++) { const d = flat(new THREE.PlaneGeometry(2.2, .18), M.paint, i * 5, .03, 0); d.userData.x = i * 5; dash.push(d); rd.add(d); } scene.add(rd); }
    for (let i = 0; i < n; i++) { const f = i / n; if (shop) { delete cache[id]; FIT[id] = looks[i] || {}; t = get(id); setTruck(t); t.g.position.set(0, 0, 0); t.g.rotation.y = 0; frame(t, .9, .26, W / H, .86); renderer.render(scene, camera); cx.drawImage(renderer.domElement, i * W, 0); scene.remove(t.g); t.g.traverse(m => { if (m.geometry) m.geometry.dispose(); }); continue; }
      if (drive) { dash.forEach(d => d.position.x = d.userData.x - f * 10); M.ground.map.offset.x = f; /* one loop is 10 m: exactly one repeat of the dirt picture and two road dashes, so it joins up */ allWheels(t.g).forEach(w => w.rotation.z = -f * Math.PI * 6); frame(t, Math.PI, .3, W / H, .95); camera.position.set(t.center.x - t.size.x / 2 - 9.5, 5.6, t.center.z + 2.2); camera.lookAt(t.center.x + 5, 1.5, t.center.z - .3); } else frame(t, f * Math.PI * 2, .26, W / H, .66);
      renderer.render(scene, camera); cx.drawImage(renderer.domElement, i * W, 0); }
    if (shop) { cur = null; delete cache[id]; if (fit0) FIT[id] = fit0; else delete FIT[id]; if (real) cache[id] = real; else { const k = recent.indexOf(id); if (k >= 0) recent.splice(k, 1); } } else allWheels(t.g).forEach(w => w.rotation.z = 0); if (rd.parent) scene.remove(rd); M.ground.map.offset.x = 0;
    scene.background = sky; ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    return cv.toDataURL(drive || shop ? 'image/jpeg' : 'image/png', .86);
  };
  // Backdrops for the home tiles. w lies along the vehicle; b is turned so its -z points straight away from the camera; r is the vehicle's radius.
  const VIEWS = {
    quarry(w, b, r) { const cs = [0x8b8379, 0x746c62, 0x9a9186].map(c => std(c, 1, 0)), rock = (x, y, z, sx, sy, sz, i) => { const m = mesh(new THREE.DodecahedronGeometry(1), cs[i % 3], x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = i * 1.3; b.add(m); };
      for (let i = 0; i < 15; i++) { rock((i - 7) * 4.2, .6, -r - 9, 3.0, 2.6 + (i % 3) * .5, 2.4, i); rock((i - 7) * 4.6 + 1.5, 3.4, -r - 14, 3.4, 3.2 + (i % 4) * .7, 3, i + 1); rock((i - 7) * 5, 6, -r - 19, 3.8, 3.4 + (i % 3) * 1.4, 3, i + 2); }
      [[-1.5, 3.5], [1.15, 4.6]].forEach((q, i) => { for (let k = 0; k < 7; k++) rock(q[0] * r + Math.sin(k * 2.4) * 1.2, .3 + (k === 6 ? .8 : 0), -q[1] - Math.cos(k * 2.4) * 1.0, .8, .7, .75, k + i); }); return { g: 'mine' }; },
    road(w, b, r) { PROP.road(w, { w: r * 2.1 }); for (let i = -3; i <= 3; i++) PROP.cone(w, { x: i * 2.6, z: r * 1.05 + .5 }); for (let i = 0; i < 9; i++) PROP.tree(b, { x: (i - 4) * 5 + Math.sin(i * 4) * 1.5, z: -r - 11 - (i % 3) * 3 }); PROP.house(b, { x: -7, z: -r - 15, ry: -.3 }); PROP.house(b, { x: 9, z: -r - 16, ry: .3, alt: 1 }); hills(b, 0x5f9a48); return { g: 'grass' }; },
    port(w, b, r) { PROP.crates(b, { at: [-3, -2, -1, 0, 1, 2, 3].map((i, k) => [i * 6.6, -r - 7, [2, 3, 1, 2, 3, 2, 1][k]]) }); PROP.crates(b, { at: [-2, -1, 0, 1, 2].map((i, k) => [i * 8 + 3, -r - 12, 3]) }); [1, -1].forEach(k => w.add(flat(new THREE.PlaneGeometry(160, .18), M.paint, 0, .02, k * 2.6))); return { g: 'concrete' }; },
    highway(w, b, r) { PROP.road(w, { w: 9 }); hills(b, 0x3f5f35); for (let i = 0; i < 17; i++) PROP.pine(b, { x: (i - 8) * 3.6 + Math.sin(i * 5), z: -r - 9 - (i % 3) * 3.4, s: 1 + (i % 4) * .18 }); return { g: 'forest', sky: 'dusk' }; },
    school(w, b, r, t) { w.add(parkLot(t)); [[-13, 0], [0, 1], [13, 0]].forEach(q => { const h = new THREE.Group(); h.position.set(q[0], 0, -r - 13); b.add(h); box(h, 13.1, q[1] ? 6.2 : 4.6, 5, M.brick, 0, q[1] ? 3.1 : 2.3, 0); box(h, 13.3, .35, 5.3, M.white, 0, q[1] ? 6.3 : 4.7, 0); for (let i = -2; i <= 2; i++) if (!(q[1] && i === 0)) { box(h, 1.6, 1.7, .1, M.white, i * 2.5, 2.4, 2.5); box(h, 1.35, 1.45, .14, M.glass, i * 2.5, 2.4, 2.5); } if (q[1]) { box(h, 2.4, 3.2, .16, M.blueC, 0, 1.6, 2.5); box(h, 3.4, .3, 1.4, M.white, 0, 3.4, 3.1); } }); b.add(flat(new THREE.PlaneGeometry(120, 5), GROUND.grass, 0, .015, -r - 8)); [-10, -5.5, 5.5, 10].forEach(x => PROP.tree(b, { x: x, z: -r - 7.5 })); return { m: M.lot, own: 1 }; },
    store(w, b, r) { const c = (h, q) => std(h, q || .85, 0), H = 9, zz = -r - 3.4; const wl = new THREE.Mesh(new THREE.PlaneGeometry(60, 20), c(0xc9d3dc)); wl.position.set(0, 10, zz - 1.4); b.add(wl); const up = c(0x2459a6), bar = c(0xf26a1b), bx = [0xc99b64, 0xb98654, 0xd8ae7a, 0x5b8fd1, 0xd9534a].map(h => c(h));
      for (let i = -6; i <= 6; i++) { box(b, .16, H, .16, up, i * 3, H / 2, zz + .9); box(b, .16, H, .16, up, i * 3, H / 2, zz - .7); if (i < 6) for (let l = 0; l < 4; l++) { const y = .3 + l * 2.1; box(b, 3, .2, .12, bar, i * 3 + 1.5, y, zz + .95); box(b, 3, .08, 1.7, c(0x8d9299), i * 3 + 1.5, y + .1, zz + .1); const n = (i * 7 + l * 3 + 60) % 5; [-.72, .72].forEach((x, k) => { if ((n + k) % 5 === 4) return; const h = .9 + ((n + k) % 3) * .28; box(b, 1.15, h, 1.1, bx[(n + k * 2) % 5], i * 3 + 1.5 + x, y + .15 + h / 2, zz + .2); box(b, .14, h + .01, 1.12, bx[2], i * 3 + 1.5 + x, y + .15 + h / 2, zz + .2); }); } }
      [1, -1].forEach(k => w.add(flat(new THREE.PlaneGeometry(60, .16), M.paint, 0, .02, k * (r * .75)))); return { g: 'concrete' }; },
    beach(w, b, r) { b.add(flat(new THREE.PlaneGeometry(240, 120), std(0x2f8fc4, .9, 0), 0, .05, -r - 62.5)); b.add(flat(new THREE.PlaneGeometry(240, .7), M.white, 0, .06, -r - 2.4)); const lf = std(0x4f9a3f, .9, 0); [[-8, 1.2, 1.1], [8.5, 1.6, 1.25], [-11.5, 3, .9]].forEach((q, n) => { const p = new THREE.Group(); p.position.set(q[0], 0, -r - q[1] + 1.6); p.scale.setScalar(q[2]); b.add(p); for (let i = 0; i < 6; i++) { const k = cyl(p, .2 - i * .015, 1.06, M.wood, i * i * .035, .45 + i * .88, 0, 'y'); k.rotation.z = -i * .075; } for (let i = 0; i < 8; i++) { const a = new THREE.Group(); a.position.set(.95, 5.3, 0); a.rotation.y = i * .785; p.add(a); const m = mesh(new THREE.ConeGeometry(.42, 2.6, 5), lf, 1.15, -.1, 0); m.rotation.z = -1.85; m.scale.z = .35; a.add(m); } });
      const sb = new THREE.Group(); sb.position.set(-4, 0, -r - 17); b.add(sb); box(sb, 3, .7, 1, M.red2, 0, .4, 0); prof(sb, [[-.1, 1], [-.1, 5.4], [-2.2, 1]], .06, M.white, 0, 0, 0, .01); prof(sb, [[.15, 1], [.15, 4.8], [1.6, 1]], .06, M.busY, 0, 0, 0, .01); return { g: 'sand' }; }
  };
  function hills(b, col) { const m = std(col, 1, 0); for (let i = -3; i <= 3; i++) { const h = mesh(new THREE.SphereGeometry(1, 18, 10), m, i * 22, -2, -62 - Math.abs(i) * 3); h.scale.set(18, 8 + ((i + 5) % 3) * 3, 12); h.castShadow = false; b.add(h); } }
  T3.thumb = function (id, bare, lot) { // lot: true = parked in the garage's parking lot instead of on the building site, or the name of a backdrop above
    if (!T3.ok) return null; const key = id + (bare ? ':b' : lot ? ':l' + (lot === true ? '' : lot) : ''); if (thumbs[key]) return thumbs[key]; if (pl) return null; // never disturb the sandbox
    const t = get(id), prev = cur, W = bare ? 480 : 560, H = bare ? 300 : 360, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio();
    const keep = sc; clearStage(); setSky('day'); setTruck(t); t.g.position.set(0, 0, 0); t.g.rotation.y = 0; t.update(0); t.update(0, 'idle'); if (t.g.userData.legs) t.g.userData.legs(1); renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    scene.background = bare ? null : sky; ground.visible = !bare; props.visible = !bare && !lot; renderer.setClearColor(0x000000, 0); let pk = null; const vw = !bare && VIEWS[lot]; if (vw) { const r = Math.hypot(t.size.x, t.size.y, t.size.z) / 2, b = new THREE.Group(); pk = new THREE.Group(); b.position.set(t.center.x, 0, t.center.z); b.rotation.y = Math.PI / 2 - .82; pk.add(b); const o = vw(pk, b, r, t); setSky(o.sky || 'day'); scene.background = sky; scene.add(pk); ground.material = o.m || GROUND[o.g]; } else if (lot && !bare) { pk = parkLot(t); scene.add(pk); ground.material = M.lot; }
    frame(t, bare ? Math.PI / 2 : .82, bare ? .05 : vw ? .15 : .24, W / H, bare ? .7 : .8); renderer.render(scene, camera);
    const out = { url: renderer.domElement.toDataURL('image/png') };
    if (bare && t.g.userData.label) { const L = t.g.userData.label, pa = new THREE.Vector3(L.a[0], L.a[1], L.a[2]).project(camera), pb = new THREE.Vector3(L.b[0], L.b[1], L.b[2]).project(camera); out.label = { left: (pa.x + 1) * 50, right: (pb.x + 1) * 50, top: (1 - pb.y) * 50, bottom: (1 - pa.y) * 50 }; }
    if (pk) { scene.remove(pk); pk.traverse(m => { if (m.geometry) m.geometry.dispose(); }); ground.material = GROUND.dirt; if (vw) setSky('day'); }
    scene.background = sky; ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    thumbs[key] = out; return out;
  };
  /* ---------- Bolt, the helper robot, as a 3D model. He is drawn once into strips of pictures that the page plays like a flip book. ---------- */
  let botM = null; const bots = {};
  function makeBolt() {
    const g = new THREE.Group(), all = new THREE.Group(); g.add(all);
    const blue = std(0x6f8aa6, .38, .6), blueD = std(0x4d667f, .45, .6), dark = std(0x23272d, .35, .45), eyeM = std(0xbff3ff, .2, 0, { emissive: 0x7fe6ff, emissiveIntensity: 1.2 }), bulb = std(0xf26a1b, .3, 0, { emissive: 0xff5a10, emissiveIntensity: 1.1 });
    const hexG = (r, d) => { const q = new THREE.CylinderGeometry(r, r, d, 6); q.rotateY(Math.PI / 6); q.rotateX(Math.PI / 2); return q; }, ball = (r, m, x, y, z, to) => { const b = mesh(new THREE.SphereGeometry(r, 18, 14), m, x, y, z); to.add(b); return b; };
    [-1, 1].forEach(sd => { const w = new THREE.Group(); w.position.set(sd * .4, .32, 0); all.add(w); const pts = [[.19, -.13], [.29, -.13], [.32, -.08], [.32, .08], [.29, .13], [.19, .13]].map(q => new THREE.Vector2(q[0], q[1])), tire = mesh(new THREE.LatheGeometry(pts, 26), M.rubber); tire.rotation.z = Math.PI / 2; w.add(tire); cyl(w, .2, .22, M.yellow, 0, 0, 0, 'x'); cyl(w, .07, .3, dark, 0, 0, 0, 'x'); });
    box(all, .56, .16, .34, dark, 0, .4, 0); cyl(all, .2, .16, blueD, 0, .56, 0, 'y');
    rbox(all, 1.3, 1.04, .82, blue, 0, 1.16, 0, .22); rbox(all, 1.34, .22, .86, M.yellow, 0, .92, 0, .08);
    for (let i = -3; i <= 3; i++) [1, -1].forEach(f => { const st = box(all, .075, .25, .02, M.black, i * .19, .92, f * .435); st.rotation.z = -.6 * f; });
    all.add(mesh(hexG(.21, .1), M.yellow, 0, 1.36, .42)); cyl(all, .08, .13, dark, 0, 1.36, .42); [-1, 1].forEach(sd => cyl(all, .035, .05, M.chrome, sd * .46, 1.52, .41));
    cyl(all, .17, .22, blueD, 0, 1.76, 0, 'y'); cyl(all, .21, .05, dark, 0, 1.7, 0, 'y');
    const head = new THREE.Group(); head.position.set(0, 1.84, 0); all.add(head);
    head.add(mesh(hexG(.76, .5), M.yellowD, 0, .66, -.04)); head.add(mesh(hexG(.7, .64), M.yellow, 0, .66, 0)); rbox(head, .98, .5, .12, dark, 0, .7, .3, .2);
    const eyes = new THREE.Group(); eyes.position.set(0, .7, .36); head.add(eyes); [-1, 1].forEach(sd => { cyl(eyes, .145, .05, eyeM, sd * .23, 0, 0); cyl(eyes, .062, .06, dark, sd * .23 + .025, .012, .012); ball(.022, M.white, sd * .23 + .06, .05, .04, eyes); });
    const mouth = rbox(head, .36, .1, .08, dark, 0, .27, .31, .05); [-1, 1].forEach(sd => { cyl(head, .13, .12, blueD, sd * .7, .66, 0, 'x'); cyl(head, .07, .16, dark, sd * .7, .66, 0, 'x'); });
    cyl(head, .035, .32, dark, 0, 1.44, 0, 'y'); const beacon = ball(.12, bulb, 0, 1.66, 0, head);
    const arm = sd => { const a = new THREE.Group(); a.position.set(sd * .74, 1.48, 0); all.add(a); ball(.16, dark, 0, 0, 0, a); strut(a, [0, 0, 0], [sd * .1, -.44, 0], .095, blueD);
      const f = new THREE.Group(); f.position.set(sd * .1, -.44, 0); a.add(f); ball(.11, dark, 0, 0, 0, f); strut(f, [0, 0, 0], [sd * .04, -.38, 0], .08, blue);
      const h = mesh(new THREE.TorusGeometry(.14, .05, 10, 18, Math.PI * 1.35), dark, sd * .04, -.52, 0); h.rotation.z = Math.PI * .83; h.rotation.y = .5 * sd; f.add(h); return { a, f }; };
    const L = arm(-1), R = arm(1);
    return { g, pose(m, t) { // t runs 0..1 round one loop of the movement
      const w = Math.sin(t * Math.PI * 2); all.position.y = 0; all.scale.set(1, 1, 1); all.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0); mouth.scale.y = 1; eyes.scale.y = 1; eyes.position.y = .7; beacon.scale.setScalar(1 + .12 * w);
      L.a.rotation.set(0, 0, -.1); R.a.rotation.set(0, 0, .1); L.f.rotation.set(0, 0, 0); R.f.rotation.set(0, 0, 0);
      if (m === 'wave') { R.a.rotation.z = 2.62 + w * .2; R.f.rotation.z = .1 + w * .42; head.rotation.z = w * .07; all.rotation.z = w * .015; L.a.rotation.z = -.14 - w * .05; }
      else if (m === 'talk') { mouth.scale.y = 1 + (1 - Math.cos(t * Math.PI * 4)) * 1.1; R.a.rotation.set(-1.15, 0, .45 + w * .14); R.f.rotation.x = -.5 - w * .2; head.rotation.x = w * .05; head.rotation.y = .06 * w; }
      else if (m === 'look') { head.rotation.y = w * .45; eyes.scale.y = t > .44 && t < .56 ? .12 : 1; L.a.rotation.z = -.12 - w * .04; R.a.rotation.z = .12 - w * .04; }
      else if (m === 'nod') { head.rotation.x = Math.max(0, Math.sin(t * Math.PI * 4)) * .32; R.a.rotation.z = .3; L.a.rotation.z = -.3; }
      else if (m === 'spin') { all.rotation.y = t * Math.PI * 2; R.a.rotation.z = .55; L.a.rotation.z = -.55; all.position.y = Math.sin(t * Math.PI) * .12; }
      else if (m === 'dance') { all.rotation.z = w * .12; all.position.y = Math.abs(w) * .12; R.a.rotation.z = 2.1 + w * .5; L.a.rotation.z = -2.1 + w * .5; R.f.rotation.z = .4; L.f.rotation.z = -.4; head.rotation.z = -w * .14; }
      else if (m === 'think') { R.a.rotation.set(-1.45, 0, .1); R.f.rotation.x = -1.55; head.rotation.z = .13 + w * .03; head.rotation.y = -.18; eyes.position.y = .74 + w * .02; L.a.rotation.z = -.2; }
      else if (m === 'point') { R.a.rotation.z = 1.8 + w * .08; R.f.rotation.z = .1; head.rotation.y = .38; head.rotation.z = -.05; all.rotation.z = -.03; }
      else if (m === 'stretch') { R.a.rotation.z = 2.95; L.a.rotation.z = -2.95; all.rotation.z = w * .16; all.scale.y = 1 + Math.abs(w) * .04; head.rotation.z = w * .08; }
      else if (m === 'sleep') { head.rotation.x = .3 + w * .04; eyes.scale.y = .1; beacon.scale.setScalar(.7); all.scale.y = 1 + w * .012; L.a.rotation.z = -.05; R.a.rotation.z = .05; }
      else if (m === 'wheelie') { const b = Math.pow(Math.sin(t * Math.PI), 2); all.rotation.x = -b * .42; all.position.y = b * .22; R.a.rotation.set(-b * 1.2, 0, .5); L.a.rotation.set(-b * 1.2, 0, -.5); head.rotation.x = b * .2; }
      else if (m === 'clap') { const c = (1 + Math.cos(t * Math.PI * 4)) / 2; R.a.rotation.set(-1.25, 0, -.6 * c + .25); L.a.rotation.set(-1.25, 0, .6 * c - .25); R.f.rotation.x = L.f.rotation.x = -.5; all.position.y = (1 - c) * .05; head.rotation.x = -.05; }
      else if (m === 'cheer') { const hop = Math.abs(Math.sin(t * Math.PI)); all.position.y = hop * .26; all.scale.set(1 + (1 - hop) * .05, 1 - (1 - hop) * .06, 1); R.a.rotation.z = 2.7 + w * .12; L.a.rotation.z = -2.7 + w * .12; R.f.rotation.z = .25; L.f.rotation.z = -.25; head.rotation.x = -.08; }
    } };
  }
  // A strip of 8 pictures of Bolt in one mood. face: just his head, for the round buttons.
  T3.bot = function (mood, face) {
    if (!T3.ok) return null; const key = mood + (face ? ':f' : ''); if (bots[key]) return bots[key]; if (pl) return null; // never disturb the sandbox
    if (!botM) botM = makeBolt(); const N = /^(spin|dance|stretch|wheelie|look)$/.test(mood) ? 12 : 8, W = face ? 200 : 264, H = face ? 200 : 330, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), prev = cur, keep = sc;
    const strip = document.createElement('canvas'); strip.width = W * N; strip.height = H; const cx = strip.getContext('2d');
    clearStage(); setSky('day'); setTruck(null); scene.add(botM.g); scene.background = null; ground.visible = props.visible = false; renderer.setClearColor(0x000000, 0); renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    const cy = face ? 2.56 : 1.98, view = face ? 2.15 : 4.85, d = view / 2 / Math.tan(camera.fov * Math.PI / 360), th = Math.PI / 2 - .32, ph = .1;
    camera.aspect = W / H; camera.updateProjectionMatrix(); camera.position.set(d * Math.cos(ph) * Math.cos(th), cy + d * Math.sin(ph), d * Math.cos(ph) * Math.sin(th)); camera.lookAt(0, cy, 0);
    for (let i = 0; i < N; i++) { botM.pose(mood, i / N); renderer.render(scene, camera); cx.drawImage(renderer.domElement, i * W, 0); }
    scene.remove(botM.g); scene.background = sky; ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); setTruck(prev); if (keep && host) showSpec(host, keep.spec, keep.sid, keep.li, keep.meta);
    return bots[key] = { url: strip.toDataURL('image/png'), n: N };
  };
  /* ---------- story scenes: each sentence of a story gets its own little set ---------- */
  const SKY = {
    day: { g: ['#4f9fde', '#a9d4ee', '#e6f1f4'], fog: 0xdcebf0, sun: 0xfff0d2, si: 2.1, hi: .5, pos: [-5, 13, 8], ex: 1 },
    dawn: { g: ['#5577c0', '#f2b07c', '#ffdca6'], fog: 0xf0c8a2, sun: 0xffd2a0, si: 1.9, hi: .55, pos: [-12, 4.5, 7], ex: 1 },
    dusk: { g: ['#3a4a92', '#e58d68', '#ffc58c'], fog: 0xdfa588, sun: 0xffc090, si: 1.8, hi: .52, pos: [11, 4, 8], ex: .98 },
    night: { g: ['#070c22', '#17244c', '#2b3860'], fog: 0x18213f, sun: 0x8fa8ff, si: .55, hi: .3, pos: [-4, 12, 6], ex: .95 },
    grey: { g: ['#84919d', '#b4bec6', '#d6dce0'], fog: 0xc6ced4, sun: 0xe8eef2, si: 1.3, hi: .65, pos: [-5, 13, 8], ex: .98 }
  };
  const skyTex = {};
  function setSky(m) {
    const k = SKY[m] || SKY.day; if (!skyTex[m]) skyTex[m] = canvasTex(8, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, k.g[0]); g.addColorStop(.55, k.g[1]); g.addColorStop(1, k.g[2]); c.fillStyle = g; c.fillRect(0, 0, w, h); });
    sky = skyTex[m]; scene.background = sky; scene.fog.color.copy(lin(k.fog)); sun.color.copy(lin(k.sun)); sun.intensity = k.si; hemi.intensity = k.hi; sun.position.set(k.pos[0], k.pos[1], k.pos[2]); renderer.toneMappingExposure = k.ex;
  }
  function clearStage() {
    if (!stage) return; sc = null; ground.material = GROUND.dirt; if (PH.owners) PH.owners.forEach(t => t.physLoad && t.physLoad(false)); physReset(); if (pl) { scene.fog.near = 70; scene.fog.far = 260; pl.us.forEach(u => { const g = u.t.g; (u.sw || []).forEach(w => { w.rotation.y = 0; }); if (u.fr) u.fr.rotation.y = 0; if (u.tl) u.tl.rotation.y = 0; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); ['cargo', 'demo', 'pics'].forEach(k => { if (g.userData[k]) g.userData[k].visible = true; }); if (u.t.id) u.t.update(0); }); pl.extras.forEach(m => { if (m.parent) m.parent.remove(m); m.traverse(n => { if (n.geometry) n.geometry.dispose(); }); }); pl = null; camera.fov = 30; sun.target.position.set(0, 0, 0); }
    stage.children.slice().forEach(o => { stage.remove(o); if (!o.userData.truck) o.traverse(n => { if (n.geometry) n.geometry.dispose(); }); });
  }
  const flat = (geo, mat, x, y, z) => { const m = mesh(geo, mat, x, y, z); m.rotation.x = -Math.PI / 2; m.castShadow = false; return m; };
  const PROP = { // each adds things to group g and may return an update(time, scene) function
    person(g, o) { const p = person(o.who, o); p.position.set(o.x, 0, o.z); p.rotation.y = o.ry || 0; p.scale.setScalar(o.big || 1); g.add(p); const A = p.userData.arms; return (t, S) => { if (o.fore) S.fore = p; A[0].rotation.x = o.wave ? -(2.55 + Math.sin(t * 7) * .32) : -.08; A[1].rotation.x = .08; p.position.y = o.bob ? Math.abs(Math.sin(t * 4.5)) * .06 : 0; p.userData.head.rotation.y = Math.sin(t * .9 + o.x) * .16; }; },
    worker(g, o) {
      o = Object.assign({ x: 0, z: 0, ry: 0 }, o); const w = new THREE.Group(); w.position.set(o.x, 0, o.z); w.rotation.y = o.ry; w.scale.setScalar(o.kid ? .7 : 1); g.add(w);
      [1, -1].forEach(s => box(w, .17, .8, .2, M.jeans, 0, .4, s * .11)); box(w, .3, .6, .44, o.kid ? M.shirt : M.vest, 0, 1.1, 0); w.add(mesh(new THREE.SphereGeometry(.16, 16, 12), M.skin, 0, 1.58, 0));
      w.add(mesh(new THREE.SphereGeometry(.18, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.yellow, 0, 1.62, 0)); cyl(w, .21, .02, M.yellow, .04, 1.63, 0, 'y'); box(w, .12, .55, .12, o.kid ? M.shirt : M.vest, 0, 1.1, -.29);
      const arm = new THREE.Group(); arm.position.set(0, 1.36, .29); w.add(arm); box(arm, .12, .55, .12, o.kid ? M.shirt : M.vest, 0, -.27, 0);
      if (o.rake) { strut(w, [.75, .04, .3], [.05, 1.25, .3], .025, M.wood); box(w, .05, .05, .5, M.black, .77, .04, .3); arm.rotation.z = .7; }
      return t => { if (o.wave) arm.rotation.x = -(2.5 + Math.sin(t * 7) * .45); if (o.bob) w.position.y = Math.abs(Math.sin(t * 5 + o.x)) * .07; if (o.rake) w.position.x = o.x + Math.sin(t * 2.2 + o.z) * .16; };
    },
    pit(g, o) { g.add(flat(new THREE.CircleGeometry(o.r, 36), M.hole, o.x, .03, o.z)); const rim = mesh(new THREE.TorusGeometry(o.r + .12, .22, 8, 30), M.dirt, o.x, .02, o.z); rim.rotation.x = Math.PI / 2; rim.scale.z = .6; g.add(rim); },
    pile(g, o) { const m = mesh(new THREE.SphereGeometry(1, 18, 12), o.dark ? M.asphalt : M.dirt, o.x || 0, 0, o.z || 0); const s = o.s || 1; m.scale.set(s * 1.3, s * (o.flat ? .12 : .7), s * 1.1); g.add(m); if (o.follow != null) return (t, S) => { if (S.main) m.position.x = S.main.g.position.x + o.follow; }; },
    pipe(g, o) { const p = new THREE.Group(); p.position.set(o.x, .37, o.z); p.rotation.y = o.ry || 0; g.add(p); cyl(p, .36, 4.2, M.pipe, 0, 0, 0, 'z'); [1, -1].forEach(s => cyl(p, .3, .02, M.hole, 0, 0, s * 2.11, 'z')); },
    trench(g, o) { g.add(flat(new THREE.PlaneGeometry(o.w, o.len), M.hole, o.x, .03, o.z)); [1, -1].forEach(s => { const m = mesh(new THREE.SphereGeometry(1, 14, 10), M.dirt, o.x + s * (o.w / 2 + .7), 0, o.z); m.scale.set(.7, .4, o.len / 2); g.add(m); }); },
    road(g, o) { o = o || {}; const z = o.z || 0, w = o.w || 7.5, LL = o.len || 160; g.add(flat(new THREE.PlaneGeometry(LL, w), M.asphalt, 0, .02, z)); [1, -1].forEach(s => g.add(flat(new THREE.PlaneGeometry(LL, .14), M.whiteLine, 0, .03, z + s * (w / 2 - .3))));
      if (!o.bare) for (let i = -Math.floor(LL / 10); i < LL / 10; i++) g.add(flat(new THREE.PlaneGeometry(2.2, .16), M.paint, i * 4.4, .03, z)); },
    pothole(g, o) { g.add(flat(new THREE.CircleGeometry(o.r || 1, 9), M.hole, o.x, .035, o.z)); g.add(flat(new THREE.RingGeometry((o.r || 1), (o.r || 1) + .18, 9), M.seam, o.x, .034, o.z)); },
    steam(g, o) { const ps = []; for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.3 + (i % 3) * .12, 10, 8), M.steamM.clone()); g.add(m); ps.push(m); }
      return t => ps.forEach((m, i) => { const u = (t * .35 + i / 7) % 1; m.position.set(o.x + Math.sin(i * 2.4 + t) * .5, .5 + u * 3.6, o.z + Math.cos(i * 1.7) * .5); m.scale.setScalar(.6 + u * 1.4); m.material.opacity = .45 * (1 - u); }); },
    paint(g, o) { const m = flat(new THREE.PlaneGeometry(1, .22), M.paint, 0, .034, o.z || 0); g.add(m); const car = new THREE.Group(); g.add(car); rbox(car, .7, .45, .5, M.yellow, 0, .5, o.z || 0, .08); [1, -1].forEach(s => cyl(car, .16, .08, M.rubber, 0, .16, (o.z || 0) + s * .28)); strut(car, [-.3, .7, o.z || 0], [-.8, 1.15, o.z || 0], .025, M.black);
      return (t, S) => { const u = (t * .16) % 1, x1 = -7 + u * 14; m.scale.x = Math.max(.01, x1 + 7); m.position.x = (x1 - 7) / 2; car.position.x = x1; if (S.walker) S.walker.position.x = x1 - 1.1; }; },
    house(g, o) { const h = new THREE.Group(); h.position.set(o.x, 0, o.z); h.rotation.y = o.ry || 0; g.add(h); box(h, 5, 2.8, 4, o.alt ? M.wall2 : M.wall, 0, 1.4, 0); prof(h, [[-2.8, 2.8], [0, 4.6], [2.8, 2.8]], 4.4, M.roof, 0, 0, 0, .02);
      box(h, .9, 1.8, .08, M.roof, -.9, .9, 2.02); [[1.1, 1.6], [-2.0, 1.6]].forEach(p => box(h, .9, .9, .08, o.lit ? M.winLit : M.winDark, p[0] + (p[0] < 0 ? .0 : 0), p[1], 2.02)); box(h, .9, .9, .08, o.lit ? M.winLit : M.winDark, 1.1, 1.6, 2.02); },
    can(g, o) { const c = new THREE.Group(); c.position.set(o.x, 0, o.z); g.add(c); cyl(c, .26, .85, M.greenD, 0, .45, 0, 'y', .32); cyl(c, .35, .08, M.black, 0, .9, 0, 'y'); return c; },
    canlift(g, o) { const c = new THREE.Group(); g.add(c); cyl(c, .26, .85, M.greenD, 0, 0, 0, 'y', .32); const arm = box(g, .14, .14, 1, M.black, o.x, 1.2, o.z - .5); const bits = []; for (let i = 0; i < 6; i++) { const b = box(g, .14, .14, .14, i % 2 ? M.white : M.brick, 0, -5, 0); bits.push(b); }
      return t => { const u = o.hold ? 1 : Math.min(1, (Math.sin(t * 1.1) * .5 + .5) * 1.25); c.position.set(o.x, .45 + u * 3.15, o.z); c.rotation.x = u > .8 ? -(u - .8) * 9 : 0; arm.position.y = .6 + u * 3.1;
        bits.forEach((b, i) => { const f = (t * 1.3 + i / 6) % 1; b.visible = u > .95; b.position.set(o.x + (i - 3) * .09, 4.0 - f * .9, o.z - .45 - f * .5); }); }; },
    sidewalk(g, o) { for (let i = -6; i <= 6; i++) { if (i === 1) { g.add(flat(new THREE.PlaneGeometry(1.5, 1.5), M.mud, i * 1.6, .03, o.z)); continue; } const b = box(g, 1.5, .12, 1.5, M.concrete, i * 1.6, .06, o.z); if (i === 2) { b.rotation.z = .12; b.position.y = .14; } } },
    pole(g, o) { const p = new THREE.Group(); p.position.set(o.x, 0, o.z); g.add(p); cyl(p, .13, o.h || 8.2, M.wood, 0, (o.h || 8.2) / 2, 0, 'y'); box(p, .14, .14, 2.2, M.wood, 0, (o.h || 8.2) - .5, 0); if (o.lamp) { strut(p, [0, 6, 0], [0, 6.4, -1.3], .04, M.steel); box(p, .3, .12, .5, o.lit ? M.winLit : M.seam, 0, 6.38, -1.45); } },
    wire(g, o) { const n = 10; for (let i = 0; i < n; i++) { const f = u => [o.x1 + (o.x2 - o.x1) * u, o.y - o.sag * 4 * u * (1 - u), o.z]; strut(g, f(i / n), f((i + 1) / n), .025, M.black); } },
    tree(g, o) { const t = new THREE.Group(); t.position.set(o.x, 0, o.z); g.add(t); cyl(t, .26, 4.4, M.wood, 0, 2.2, 0, 'y', .16); [[0, 4.6, 0, 1.5], [.7, 4.0, .3, 1.1], [-.6, 4.1, -.4, 1.15], [0, 5.6, .1, 1.0]].forEach(p => { const m = mesh(new THREE.SphereGeometry(p[3], 14, 10), M.leafG, p[0], p[1], p[2]); t.add(m); });
      if (o.fallen) { t.rotation.x = 1.12; t.position.y = .15; } return o.sway ? tm => { t.rotation.z = Math.sin(tm * 3.2) * .13 + .08; } : null; },
    rain(g) { const n = 420, pos = new Float32Array(n * 6), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const seed = []; for (let i = 0; i < n; i++) seed.push([Math.random() * 34 - 17, Math.random() * 14, Math.random() * 30 - 15, 12 + Math.random() * 6]);
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xbcd0ff, transparent: true, opacity: .55 })); l.frustumCulled = false; g.add(l);
      return t => { for (let i = 0; i < n; i++) { const s = seed[i], y = 14 - ((t * s[3] + s[1]) % 14); pos.set([s[0], y, s[2], s[0] - .25, y + .7, s[2]], i * 6); } geo.attributes.position.needsUpdate = true; }; },
    leaves(g, o) { const ls = []; for (let i = 0; i < (o.n || 40); i++) { const m = flat(new THREE.CircleGeometry(.12 + Math.random() * .08, 5), M.leaves[i % 4], Math.random() * 16 - 3, .045, Math.random() * 6 - 3); m.rotation.z = Math.random() * 6; g.add(m); ls.push(m); }
      return (t, S) => { if (S.main) ls.forEach(m => { m.visible = m.position.x > S.main.g.position.x + 2.3 || Math.abs(m.position.z - S.main.g.position.z) > 1.5; }); }; },
    rail(g, o) { // a railway line along x: gravel bed, sleepers, two rails and a buffer at each end
      const z = o.z, L = o.len || 150; g.add(flat(new THREE.PlaneGeometry(L + 2, 3.8), M.gravel, 0, .025, z)); [1, -1].forEach(sd => { box(g, L, .16, .1, M.steel, 0, .2, z + sd * .72); box(g, .3, 1.0, 2.6, M.red2, sd * (L / 2 + .2), .5, z); box(g, .1, .3, 2.8, M.white, sd * (L / 2 + .02), 1.05, z); });
      const n = Math.floor(L / 1.1), im = new THREE.InstancedMesh(new THREE.BoxGeometry(.3, .12, 2.4), M.bark, n), d = new THREE.Object3D(); for (let i = 0; i < n; i++) { d.position.set(-L / 2 + (i + .5) * 1.1, .07, z); d.updateMatrix(); im.setMatrixAt(i, d.matrix); } im.receiveShadow = true; g.add(im);
      [-30, 30].forEach(x => { cyl(g, .06, 3.2, M.steel, x, 1.6, z - 2.6, 'y'); [.6, -.6].forEach(r => { const b = box(g, .08, 1.5, .22, M.white, x, 2.9, z - 2.6); b.rotation.x = r; }); }); },
    cone(g, o) { const c = new THREE.Group(); c.position.set(o.x, 0, o.z); box(c, .42, .04, .42, M.orange, 0, .02, 0); c.add(mesh(new THREE.CylinderGeometry(.03, .17, .6, 16), M.orange, 0, .33, 0)); c.add(mesh(new THREE.CylinderGeometry(.085, .115, .12, 16), M.white, 0, .36, 0)); g.add(c); return c; },
    creek(g, o) { g.add(flat(new THREE.PlaneGeometry(o.w || 5, 160), M.water, o.x, .045, 0)); [1, -1].forEach(s => { for (let i = -5; i <= 5; i++) { const m = mesh(new THREE.DodecahedronGeometry(.35), M.seam, o.x + s * ((o.w || 5) / 2 + .2), .1, i * 3.1 + s); g.add(m); } }); },
    deck(g, o) { box(g, (o.w || 5) + 2, .3, 7.5, M.concrete, o.x, .2, 0); [1, -1].forEach(s => { box(g, (o.w || 5) + 2, .5, .15, M.steel, o.x, .9, s * 3.6); for (let i = -3; i <= 3; i++) box(g, .1, .6, .1, M.steel, o.x + i, .6, s * 3.6); }); },
    girders(g, o) { for (let i = 0; i < (o.n || 4); i++) { const z = -2.7 + i * 1.8; box(g, 7, .06, .4, M.steel, o.x, .5, z); box(g, 7, .4, .08, M.steel, o.x, .3, z); box(g, 7, .06, .4, M.steel, o.x, .1, z); } },
    frame(g, o) { const w = o.w || 5, d = o.d || 4; [1, -1].forEach(s => { box(g, w, .3, .1, M.wood, o.x, .15, o.z + s * d / 2); box(g, .1, .3, d, M.wood, o.x + s * w / 2, .15, o.z); }); if (o.fill) { const m = box(g, w - .1, .22, (d - .1) * o.fill, o.dry ? M.concrete : M.wet, o.x, .11, o.z - (d - .1) * (1 - o.fill) / 2); m.castShadow = false; } },
    pour(g, o) { const ps = []; for (let i = 0; i < 8; i++) { const m = mesh(new THREE.SphereGeometry(.16, 8, 6), M.wet); g.add(m); ps.push(m); } return t => ps.forEach((m, i) => { const u = (t * .9 + i / 8) % 1; m.position.set(o.x - u * 1.3, o.y - u * u * (o.y - .2), o.z); }); },
    water(g, o) { g.add(flat(new THREE.CircleGeometry(o.r, 40), M.hole, o.x, .03, o.z)); const rim = mesh(new THREE.TorusGeometry(o.r + .1, .2, 8, 36), M.dirt, o.x, .02, o.z); rim.rotation.x = Math.PI / 2; rim.scale.z = .6; g.add(rim); if (o.dry) return;
      const w = flat(new THREE.CircleGeometry(o.r - .08, 40), M.water, o.x, .06, o.z); g.add(w); const ds = []; for (let i = 0; i < (o.ducks || 0); i++) { const d = new THREE.Group(); d.add(mesh(new THREE.SphereGeometry(.2, 12, 8), M.yellow, 0, .12, 0)); d.add(mesh(new THREE.SphereGeometry(.12, 10, 8), M.yellow, .16, .32, 0)); d.add(mesh(new THREE.ConeGeometry(.05, .12, 8), M.orange, .3, .31, 0)); d.children[2].rotation.z = -Math.PI / 2; g.add(d); ds.push(d); }
      if (o.hose) strut(g, [o.x + o.r + 3, .08, o.z + 2], [o.x + o.r - .4, .12, o.z + .3], .06, M.greenD);
      return t => { if (o.grow) { const u = .25 + ((t * .12) % 1) * .75; w.scale.set(u, u, 1); } ds.forEach((d, i) => { const a = t * .3 + i * 2.1; d.position.set(o.x + Math.cos(a) * o.r * .5, .06 + Math.sin(t * 3 + i) * .02, o.z + Math.sin(a) * o.r * .5); d.rotation.y = -a - Math.PI / 2; }); }; },
    toolbox(g, o) { rbox(g, .9, .4, .45, M.shirt, o.x, .22, o.z, .06); rbox(g, .92, .1, .47, M.black, o.x, .45, o.z, .03); strut(g, [o.x - .25, .5, o.z], [o.x - .25, .62, o.z], .02, M.steel); strut(g, [o.x + .25, .5, o.z], [o.x + .25, .62, o.z], .02, M.steel); strut(g, [o.x - .25, .62, o.z], [o.x + .25, .62, o.z], .025, M.steel);
      box(g, .5, .04, .08, M.steel, o.x + .9, .03, o.z + .3); box(g, .12, .05, .2, M.steel, o.x + 1.15, .03, o.z + .3); strut(g, [o.x - .9, .04, o.z + .4], [o.x - .5, .04, o.z + .7], .03, M.wood); },
    bricks(g, o) { box(g, 1.0, .1, 1.0, M.wood, o.x, .05, o.z); for (let l = 0; l < 4; l++) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) rbox(g, .3, .16, .46, M.brick, o.x - .32 + i * .32, .19 + l * .17, o.z - .24 + j * .48, .02); }
  };
  const H3 = [['house', { x: -7, z: -9 }], ['house', { x: 2.5, z: -9, alt: 1 }], ['house', { x: 12, z: -9 }]], RD = ['road', {}];
  const POLES = [['pole', { x: -8, z: 1.2 }], ['pole', { x: 8, z: 1.2 }]];
  const SCENES = {
    vanny: [
      { main: 'vanny', act: 'out', place: 'city', props: [['person', { who: 'angie', x: 1.15, z: 3.5, ry: -1.0, wave: 1 }], ['person', { who: 'eli', x: .35, z: 3.75, ry: -1.0, bob: 1 }]], cam: { th: .95, ph: .14 }, fit: [.35, .92, 2.5, 2.3] },
      { main: 'vanny', act: 'slide noeli', place: 'city', props: [['person', { who: 'eli', x: .35, z: 3.35, ry: -2.6, look: 1 }]], cam: { th: 1.2, ph: .13 }, fit: [-.2, 1.0, 2.2, 1.8] },
      { main: 'vanny', act: 'open', place: 'city', props: [], cam: { th: 1.28, ph: .1 }, fit: [-.35, 1.2, 1.9, .95] },
      { main: 'vanny', act: 'closed', place: 'city', move: 'pace', props: [], cam: { th: .28, ph: .16 }, fit: [.4, 1.15, 1.4, 1.75] },
      { main: 'vanny', act: 'open out', place: 'city', props: [['house', { x: -5.5, z: -5.5, ry: .2 }], ['person', { who: 'angie', x: 1.5, z: 3.5, ry: -1.1, wave: 1 }], ['person', { who: 'eli', x: .6, z: 3.7, ry: -1.1, wave: 1, bob: 1 }]], cam: { th: .95, ph: .14 }, fit: [.35, .92, 2.5, 2.3] }
    ],
    dig: [
      { main: 'excavator', act: 'idle', props: [['worker', { x: 3.4, z: 2.8, ry: .6, kid: 1, wave: 1 }]], cam: { th: .9, zoom: .85 } },
      { main: 'excavator', act: 'idle', props: [['worker', { x: 2.0, z: 1.9, ry: 3.9, kid: 1, bob: 1 }]], cam: { th: 1.15, ph: .2 }, fit: [1.2, 1.8, .6, 3.6] },
      { main: 'excavator', act: 'dig', props: [['pit', { x: 5.4, z: -.25, r: 1.25 }]], cam: { th: 1.0 }, fit: [2.2, 1.9, 0, 5] },
      { main: 'excavator', act: 'hold', props: [['pit', { x: 5.4, z: -.25, r: 1.25 }]], cam: { th: .75 }, fit: [2.4, 2.2, 0, 4.4] },
      { main: 'excavator', act: 'dumpside', also: [{ id: 'dump', at: [1, 5.6, 0], act: 'idle' }], props: [['pit', { x: 5.4, z: -.25, r: 1.25 }]], cam: { th: .5, ph: .32 }, fit: [.6, 2, 2.8, 6.4] },
      { main: 'excavator', act: 'idle', props: [['pit', { x: 5.4, z: -.25, r: 1.9 }], ['worker', { x: 3.6, z: 3.0, ry: .6, kid: 1, wave: 1 }]], cam: { th: .95 }, fit: [2.4, 1.7, .4, 5.2] }
    ],
    pipe: [
      { main: 'crane', act: 'idle', props: [['pipe', { x: 4.73, z: -.1 }]], fit: [1.4, 3.2, 0, 6.8] },
      { main: 'crane', act: 'boom', props: [['pipe', { x: 4.73, z: -.1 }]], cam: { th: 1.2 }, fit: [1.4, 3.8, 0, 7.4] },
      { main: 'crane', act: 'lower', props: [['pipe', { x: 4.73, z: -.1 }], ['worker', { x: 4.7, z: 2.7, ry: 1.57, kid: 1, bob: 1 }]], fit: [1.8, 3.2, .5, 6.8] },
      { main: 'crane', act: 'lift', fit: [1.4, 3.6, 0, 7] },
      { main: 'crane', act: 'hang', props: [['worker', { x: 6.4, z: 5.2, ry: 2.4 }], ['worker', { x: 7.4, z: 4.2, ry: 2.5, kid: 1 }], ['worker', { x: 5.2, z: 5.9, ry: 2.2 }]], fit: [2.2, 3.2, 1.6, 7.4] },
      { main: 'crane', act: 'place', props: [['trench', { x: 4.73, z: -.1, len: 5.4, w: 1.3 }], ['worker', { x: 6.6, z: 3.8, ry: 2.4, kid: 1, wave: 1 }]], fit: [2, 3.2, .6, 7] }
    ],
    road: [
      { main: 'roller', act: 'still', at: [-4, -1.4, 0], props: [RD, ['pothole', { x: 3, z: 1.1, r: 1.1 }]], cam: { th: .95, ph: .34 }, fit: [0, 1.2, 0, 6] },
      { main: 'dump', act: 'asphalt', move: 'arrive', at: [0, 1.1, 0], props: [RD, ['pothole', { x: 6.4, z: 1.1, r: 1.1 }]], fit: [1, 1.8, .5, 7] },
      { main: 'dump', act: 'tip', at: [0, 1.1, 0], phys: { bed: 90, dark: 1, refill: 1 }, props: [RD, ['steam', { x: -5.2, z: 1.1 }]], cam: { th: 2.25, ph: .28 }, fit: [-2, 2.2, .8, 6.6] },
      { main: 'roller', act: 'still', at: [-7, -1.6, 0], props: [RD, ['pile', { x: 0, z: 1.1, s: 1.5, dark: 1, flat: 1 }], ['steam', { x: 0, z: 1.1 }], ['worker', { x: -1.9, z: 1.3, ry: 0, rake: 1 }], ['worker', { x: 1.6, z: 2.3, ry: 3.4, rake: 1 }], ['worker', { x: .6, z: -.5, ry: 2, rake: 1 }]], cam: { th: 1.0, ph: .32 }, fit: [0, 1, 1, 4.4] },
      { main: 'roller', act: 'roll', move: 'pace', at: [0, 1.1, 0], props: [RD, ['pile', { x: 0, z: 1.1, s: 1.7, dark: 1, flat: 1 }]], fit: [0, 1.7, 1, 5.2] },
      { main: 'roller', act: 'still', at: [-8, -1.6, 0], props: [['road', { bare: 1 }], ['paint', {}], ['worker', { x: 0, z: 0, ry: 0, bob: 1, walker: 1 }]], cam: { th: 1.1, ph: .34 }, fit: [0, 1, 0, 6] },
      { main: 'roller', act: 'roll', move: 'pace', at: [0, 1.8, 0], props: [RD], fit: [0, 1.7, .8, 6] }
    ],
    trash: [
      { main: 'garbage', act: 'idle', move: 'arrive', at: [0, 1.5, 0], props: [RD].concat(H3), fit: [0, 2.2, 0, 7.4] },
      { main: 'garbage', act: 'idle', at: [0, 1.5, 0], props: [RD, ['can', { x: -.6, z: 4.3 }]].concat(H3), fit: [0, 2.2, .5, 7.2] },
      { main: 'garbage', act: 'idle', at: [0, 1.5, 0], props: [RD, ['canlift', { x: -.8, z: 3.05 }]].concat(H3), cam: { th: 1.1 }, fit: [-.4, 2.3, 1.6, 5.6] },
      { main: 'garbage', act: 'idle', at: [0, 1.5, 0], props: [RD, ['canlift', { x: -.8, z: 3.05, hold: 1 }]].concat(H3), cam: { th: 1.1, ph: .34 }, fit: [-.6, 2.8, 1.8, 4.4] },
      { main: 'garbage', act: 'pack', at: [0, 1.5, 0], props: [RD].concat(H3), cam: { th: 2.4 }, fit: [-1.6, 2.1, 1.5, 6] },
      { main: 'garbage', act: 'idle', at: [-1, 1.5, 0], props: [RD, ['can', { x: -1.6, z: 4.3 }], ['can', { x: 6, z: 4.3 }], ['can', { x: 7, z: 4.5 }]].concat(H3), fit: [1.6, 2.1, 1.8, 7.6] },
      { main: 'garbage', act: 'idle', move: 'leave', at: [0, 1.5, 0], props: [RD, ['worker', { x: -2.6, z: 4.6, ry: .3, kid: 1, wave: 1 }]].concat(H3), fit: [1.2, 2.1, 1.6, 7.6] }
    ],
    site: [
      { main: 'bulldozer', act: 'idle', sky: 'dawn', cam: { th: .5 } },
      { main: 'bulldozer', act: 'idle', at: [-5.5, -5, .4], sky: 'dawn', props: [['house', { x: 4.5, z: -5.5 }], ['worker', { x: 3.6, z: -.6, ry: 1.2, kid: 1, bob: 1 }]], fit: [.8, 1.8, -2.6, 7.2] },
      { main: 'bulldozer', act: 'push', move: 'pace', phys: { pile: [4.6, 0, 120], every: 10.4 }, fit: [1.6, 1.6, 0, 5.8] },
      { main: 'forklift', props: [['bricks', { x: 4.2, z: -2 }], ['bricks', { x: 4.4, z: 1.9 }], ['bricks', { x: 5.5, z: 0 }]], fit: [1.4, 1.5, 0, 3.9] },
      { main: 'flatbed', move: 'arrive', props: [RD], fit: [0, 1.9, 0, 6.6] },
      { main: 'mixer', at: [-1, -2.2, 0], props: [['road', { z: -2.2 }], ['sidewalk', { z: 2.9 }], ['worker', { x: 1.2, z: 4.2, ry: 4.4, rake: 1 }], ['worker', { x: 2.6, z: 2.2, ry: 2.6, kid: 1, bob: 1 }]], cam: { th: 1.0, ph: .34 }, fit: [0, 1.8, .4, 6.6] },
      { main: 'dump', act: 'idle', move: 'leave', sky: 'dusk', props: [RD], fit: [1, 1.9, 0, 7] }
    ],
    storm: [
      { sky: 'night', props: [['house', { x: 0, z: -4, lit: 1 }], ['tree', { x: -6, z: -1, sway: 1 }], ['tree', { x: 6.5, z: -3, sway: 1 }], ['rain', {}]], fit: [0, 2.8, -1.5, 8.4] },
      { sky: 'grey', props: POLES.concat([['wire', { x1: -8, x2: 8, z: 1.2, y: 7.6, sag: 2.6 }], ['tree', { x: 1, z: -4.2, fallen: 1 }], ['house', { x: -7, z: -8 }]]), cam: { th: 1.1 }, fit: [0, 3.4, -.5, 9.4] },
      { main: 'bucket', act: 'rise', sky: 'grey', props: POLES.concat([['wire', { x1: -8, x2: 8, z: 1.2, y: 7.6, sag: .5 }]]), cam: { th: 1.0 }, fit: [0, 3.9, .4, 9.2] },
      { main: 'bucket', act: 'up', sky: 'dusk', props: [['pole', { x: -8, z: 1.2 }], ['pole', { x: 8, z: 1.2, lamp: 1, lit: 1 }], ['wire', { x1: -8, x2: 8, z: 1.2, y: 7.6, sag: .5 }], ['house', { x: 3, z: -7, lit: 1 }]], cam: { th: 1.0 }, fit: [.5, 3.9, -.6, 9.6] },
      { main: 'sweeper', move: 'pace', props: [RD, ['leaves', { n: 46 }]], fit: [.6, 1.5, 0, 5.6] },
      { main: 'sweeper', move: 'pace', props: [RD, ['leaves', { n: 46 }]], cam: { th: .4, ph: .2 }, fit: [1.6, 1, .2, 3.8] },
      { main: 'sweeper', at: [-3, 1.5, 0], sky: 'dusk', props: [RD, ['house', { x: 4, z: -8.5, lit: 1 }], ['pole', { x: 8, z: 4.4, lamp: 1, lit: 1 }]], fit: [0, 2.6, -1, 8] }
    ]
  };
  const ROCKS = ['pile', { x: 5.8, z: 0, s: 1.7 }], CRK = ['creek', { x: 8 }], PND = { x: 1.5, z: 1.5, r: 3.2 };
  const TREES = [['tree', { x: -7, z: -6 }], ['tree', { x: 7.5, z: -5 }], ['tree', { x: -3, z: -8 }]];
  Object.assign(SCENES, {
    scoop: [
      { main: 'loader', act: 'low', move: 'arrive', props: [ROCKS], fit: [2, 1.8, 0, 5.6] },
      { main: 'loader', act: 'low', at: [1.2, 0, 0], props: [ROCKS], cam: { th: 1.0 }, fit: [3, 1.5, 0, 4.4] },
      { main: 'loader', act: 'low', move: 'pace', at: [.6, 0, 0], phys: { pile: [6.4, 0, 130], every: 10.4 }, fit: [2.8, 1.6, 0, 5.2] },
      { main: 'loader', act: 'high', props: [ROCKS], cam: { th: .7 }, fit: [1.6, 2.2, 0, 4.6] },
      { main: 'loader', act: 'high', also: [{ id: 'dump', at: [6.3, -1, 1.57], act: 'idle' }], cam: { th: .95, ph: .32 }, fit: [3, 2.1, 0, 6.6] },
      { main: 'loader', act: 'low', move: 'pace', at: [-1, 0, 0], props: [ROCKS], fit: [2, 1.7, 0, 5.6] }
    ],
    slab: [
      { main: 'mixer', cam: { th: 1.0 } },
      { main: 'mixer', props: [['pile', { x: 5.4, z: 2.4, s: .9 }], ['pile', { x: 6, z: -1.6, s: .8, dark: 1 }], ['pile', { x: 7.2, z: .8, s: .6 }]], fit: [1.4, 1.8, .2, 6] },
      { main: 'mixer', at: [3, -4, 0], props: [['frame', { x: -3.5, z: 1.5 }], ['worker', { x: -1, z: 2.6, ry: 3.3, rake: 1 }], ['worker', { x: -5.4, z: 4.3, ry: 4.9 }]], cam: { th: 1.2, ph: .34 }, fit: [-1.5, 1.4, .4, 6.6] },
      { main: 'mixer', props: [['frame', { x: -6.6, z: 0, fill: .45 }], ['pour', { x: -3.9, y: 1.25, z: 0 }]], cam: { th: 2.25, ph: .3 }, fit: [-3.4, 1.8, 0, 5.8] },
      { main: 'mixer', props: [['frame', { x: -6.6, z: 0, fill: 1 }], ['worker', { x: -6.4, z: 3.0, ry: 4.7, kid: 1, rake: 1 }], ['worker', { x: -8.6, z: -2.9, ry: 1.2, rake: 1 }]], cam: { th: 2.2, ph: .34 }, fit: [-4.4, 1.6, .4, 5.8] },
      { main: 'mixer', move: 'leave', sky: 'dusk', props: [['frame', { x: -6.6, z: 0, fill: 1, dry: 1 }]], cam: { th: 2.0 }, fit: [-2.5, 1.8, 0, 7] }
    ],
    bridge: [
      { props: [RD, CRK, ['cone', { x: 4.4, z: -1.5 }], ['cone', { x: 4.4, z: 1.5 }], ['worker', { x: 3.4, z: 2.6, ry: 0, kid: 1 }]], cam: { th: 1.15, ph: .34 }, fit: [6, 1.2, 0, 6.5] },
      { main: 'flatbed', move: 'arrive', at: [-1, 0, 0], props: [RD, CRK], fit: [1.5, 1.9, 0, 7.6] },
      { main: 'crane', act: 'liftB', props: [CRK], fit: [2.4, 3.6, 0, 7.6] },
      { main: 'crane', act: 'placeB', props: [CRK, ['girders', { x: 8, n: 3 }], ['worker', { x: 3.6, z: 3.6, ry: .2 }], ['worker', { x: 3.2, z: -3.4, ry: -.2 }]], fit: [3, 3.4, 0, 8] },
      { main: 'mixer', at: [1.4, 0, 0], props: [RD, CRK, ['deck', { x: 8 }]], cam: { th: 1.0 }, fit: [3.6, 1.9, 0, 7.6] },
      { sky: 'dusk', props: [RD, CRK, ['deck', { x: 8 }], ['cone', { x: 3.6, z: -1.6 }], ['cone', { x: 3.6, z: 0 }], ['cone', { x: 3.6, z: 1.6 }]], cam: { th: 1.1, ph: .32 }, fit: [6.4, 1.2, 0, 6.6] },
      { main: 'dump', act: 'idle', move: 'leave', at: [-3, -1.4, 0], props: [RD, CRK, ['deck', { x: 8 }]], cam: { th: 1.05 }, fit: [4, 1.9, 0, 8.6] }
    ],
    yard: [
      { main: 'dump', act: 'empty', props: [['bricks', { x: 5, z: -3 }], ['pile', { x: -1, z: -6, s: 1.6 }], ['cone', { x: 4.6, z: 2.4 }]], cam: { th: .9 } },
      { main: 'dump', act: 'idle', also: [{ id: 'loader', at: [-1, 5.6, 1.57], act: 'high' }], cam: { th: .55, ph: .32 }, fit: [0, 2, 2.6, 6.6] },
      { main: 'dump', act: 'idle', move: 'pace', props: [RD], fit: [0, 1.9, 0, 6.4] },
      { main: 'dump', act: 'idle', move: 'leave', props: [RD].concat(TREES), fit: [1.5, 1.9, 0, 7.6] },
      { main: 'dump', act: 'idle', move: 'arrive', props: [['cone', { x: 5.5, z: 2.6 }], ['cone', { x: 5.5, z: -2.6 }], ['worker', { x: 6.2, z: 3.6, ry: 2.8, wave: 1 }]], fit: [1.5, 1.9, .5, 7] },
      { main: 'dump', act: 'tip', phys: { bed: 95, refill: 1 }, cam: { th: 2.25, ph: .28 }, fit: [-2, 2.3, 0, 6.6] }
    ],
    pond: [
      { main: 'excavator', act: 'idle', at: [-6, -3, .3], props: TREES.concat([['worker', { x: 1, z: 2, ry: .8, kid: 1 }], ['worker', { x: 2.2, z: 2.6, ry: 2.4 }]]), fit: [-1, 2, -1, 8] },
      { main: 'excavator', act: 'dig', props: [['pit', { x: 5.6, z: -.25, r: 2.3 }]].concat(TREES), cam: { th: 1.0 }, fit: [2.6, 1.9, 0, 5.6] },
      { main: 'dump', act: 'idle', move: 'leave', props: [['pit', { x: -1, z: -6.5, r: 2.6 }]].concat(TREES), fit: [1.5, 1.9, -1.5, 7.6] },
      { main: 'excavator', act: 'idle', at: [-7, -3, .3], props: TREES.concat([['water', Object.assign({ dry: 1 }, PND)], ['worker', { x: 5.6, z: 3.4, ry: 3.6, rake: 1 }], ['worker', { x: -1.6, z: 4.6, ry: 5.2, rake: 1 }]]), cam: { th: 1.1, ph: .36 }, fit: [0, 1.2, .5, 7] },
      { main: 'excavator', act: 'idle', at: [-7, -3, .3], props: TREES.concat([['water', Object.assign({ grow: 1, hose: 1 }, PND)]]), cam: { th: 1.1, ph: .36 }, fit: [1, 1.2, 1, 6.4] },
      { main: 'excavator', act: 'idle', at: [-8, -4, .3], props: TREES.concat([['water', Object.assign({ ducks: 4 }, PND)], ['worker', { x: 5.8, z: 3.6, ry: 3.6, kid: 1, wave: 1 }]]), cam: { th: 1.15, ph: .34 }, fit: [1.5, 1.2, 1.5, 5.4] }
    ],
    highway: [
      { main: 'roller', act: 'still', at: [-5, -1.6, 0], props: [RD, ['cone', { x: 2, z: 2.2 }], ['cone', { x: 4, z: 2.2 }], ['cone', { x: 6, z: 2.2 }], ['worker', { x: 3, z: .6, ry: 2.6, rake: 1 }], ['worker', { x: 5.4, z: -.4, ry: 3.3 }]], cam: { th: 1.0, ph: .32 }, fit: [0, 1.4, 0, 7] },
      { props: [['toolbox', { x: 0, z: 0 }], ['worker', { x: -1.5, z: -.6, ry: .4, kid: 1 }]], cam: { th: 1.1, ph: .3 }, fit: [-.2, .7, 0, 2.3] },
      { main: 'roller', act: 'roll', move: 'pace', at: [0, 1.1, 0], props: [RD, ['pile', { x: 0, z: 1.1, s: 2, dark: 1, flat: 1 }], ['steam', { x: 2.6, z: 1.1 }]], fit: [0, 1.7, 1, 5.4] },
      { main: 'dump', act: 'idle', at: [1, 6, 0], also: [{ id: 'flatbed', at: [-8.5, 6, 0] }], props: [RD], cam: { th: 1.15, ph: .32 }, fit: [-3.5, 1.9, 3.4, 9] },
      { main: 'roller', act: 'roll', move: 'pace', at: [0, -1.4, 0], props: [RD, ['worker', { x: 4.6, z: 2.2, ry: 3.3, rake: 1 }], ['cone', { x: -5, z: 2.4 }], ['cone', { x: 7, z: 2.4 }]], fit: [0, 1.7, 0, 6.4] },
      { main: 'dump', act: 'idle', move: 'leave', at: [-2, -1.4, 0], sky: 'dusk', props: [RD, ['worker', { x: 0, z: 4.4, ry: 4.7, wave: 1 }], ['worker', { x: 1.6, z: 4.6, ry: 4.7, kid: 1, wave: 1 }], ['worker', { x: 3.2, z: 4.4, ry: 4.7, wave: 1 }]], fit: [1.5, 1.9, 1.5, 7.6] }
    ]
  });

  /* ---------- loose rocks: a small, cheap granular simulation ---------- */
  // Each rock is a ball. Rocks fall, rest on the ground and on each other, get shoved by blades and truck bodies,
  // and ride inside "containers" (a dump bed, a bucket) until the container tips far enough for them to slide out.
  const PH = { max: 1000, n: 0, p: null, v: null, r: null, home: null, mesh: null, cont: [], push: [], on: false };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _o = new THREE.Object3D();
  function physReset() {
    if (!PH.p) { PH.p = new Float32Array(PH.max * 3); PH.v = new Float32Array(PH.max * 3); PH.r = new Float32Array(PH.max); PH.home = new Int16Array(PH.max); PH.rot = new Float32Array(PH.max * 3);
      PH.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true, envMapIntensity: .2 }), PH.max); PH.mesh.instanceColor = new THREE.BufferAttribute(new Float32Array(PH.max * 3), 3); PH.mesh.castShadow = true; PH.mesh.receiveShadow = true; PH.mesh.frustumCulled = false; scene.add(PH.mesh); }
    PH.n = 0; PH.cont = []; PH.push = []; PH.on = false; PH.mesh.count = 0; PH.mesh.visible = false; PH.owners = [];
  }
  function physTruck(t) { // register a truck's bed, buckets, blade and body
    const ph = t.phys || {}, b = ph.body || [t.center.x - t.size.x / 2, t.center.x + t.size.x / 2, t.size.z / 2];
    PH.push.push({ obj: t.g, min: [b[0], -1, -b[2]], max: [b[1], 1.15, b[2]], flat: true }); (ph.push || []).forEach(q => PH.push.push(q));
    (ph.cont || []).forEach(c => { c.prev = new THREE.Matrix4(); c.inv = new THREE.Matrix4(); c.g = new THREE.Vector3(); c.owner = t; PH.cont.push(c); }); PH.owners.push(t); PH.on = true; PH.mesh.visible = true;
  }
  const ROCK = [0x7a5636, 0x6a4a2e, 0x8a6a48, 0x8d8a84, 0x5e4026], DARK = [0x24262a, 0x2e3034, 0x1c1d20, 0x34363a], PALS = [ROCK, DARK, [0xffffff, 0xeef3f8, 0xe1e9f1, 0xf7fafc], [0xe9d6a4, 0xd9c48e, 0xc9b27a, 0xb8b2a4]];
  function physAdd(x, y, z, home, dark) {
    if (PH.n >= PH.max) return; const i = PH.n++; PH.p[i * 3] = x; PH.p[i * 3 + 1] = y; PH.p[i * 3 + 2] = z; PH.v[i * 3] = PH.v[i * 3 + 1] = PH.v[i * 3 + 2] = 0; PH.r[i] = .15 + Math.random() * .09; PH.home[i] = home;
    PH.rot[i * 3] = Math.random() * 6; PH.rot[i * 3 + 1] = Math.random() * 6; PH.rot[i * 3 + 2] = Math.random() * 6; const pal = PALS[dark | 0] || ROCK; PH.mesh.setColorAt(i, lin(pal[i % pal.length])); PH.mesh.count = PH.n; if (PH.mesh.instanceColor) PH.mesh.instanceColor.needsUpdate = true; PH.on = true; PH.mesh.visible = true;
  }
  function physPile(x, z, n, dark, R) { R = R || 1.5; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * R; physAdd(x + Math.cos(a) * d, .2 + Math.random() * 1.6 * (1 + (R - 1.5) * (1 - d / R)), z + Math.sin(a) * d, -1, dark); } }
  function physFill(ci, n, dark) { const c = PH.cont[ci]; if (!c) return; if (c.owner.physLoad) c.owner.physLoad(true); for (let i = 0; i < n; i++) physAdd(c.min[0] + .2 + Math.random() * (c.max[0] - c.min[0] - .4), c.min[1] + .2 + Math.random() * .9, c.min[2] + .2 + Math.random() * (c.max[2] - c.min[2] - .4), ci, dark); }
  function physInside(ci) { let k = 0; for (let i = 0; i < PH.n; i++) if (PH.home[i] === ci) k++; return k; }
  const cell = new Map();
  function physPairs(h) { // push overlapping rocks apart (only rocks that share the same space: the world, or one container)
    cell.clear(); const P = PH.p, R = PH.r, H = PH.home, S = .5;
    for (let i = 0; i < PH.n; i++) { if (H[i] !== h) continue; const k = (Math.floor(P[i * 3] / S) * 73856093) ^ (Math.floor(P[i * 3 + 2] / S) * 19349663); let l = cell.get(k); if (!l) cell.set(k, l = []); l.push(i); }
    for (let i = 0; i < PH.n; i++) { if (H[i] !== h) continue; const cx = Math.floor(P[i * 3] / S), cz = Math.floor(P[i * 3 + 2] / S);
      for (let ax = -1; ax <= 1; ax++) for (let az = -1; az <= 1; az++) { const l = cell.get(((cx + ax) * 73856093) ^ ((cz + az) * 19349663)); if (!l) continue;
        for (let q = 0; q < l.length; q++) { const j = l[q]; if (j <= i) continue; const dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2], rr = R[i] + R[j], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr * rr || d2 < 1e-8) continue; const d = Math.sqrt(d2), f = (rr - d) / d * .5; P[i * 3] -= dx * f; P[i * 3 + 1] -= dy * f; P[i * 3 + 2] -= dz * f; P[j * 3] += dx * f; P[j * 3 + 1] += dy * f; P[j * 3 + 2] += dz * f;
          const vx = (PH.v[i * 3] + PH.v[j * 3]) / 2, vz = (PH.v[i * 3 + 2] + PH.v[j * 3 + 2]) / 2; PH.v[i * 3] += (vx - PH.v[i * 3]) * .2; PH.v[j * 3] += (vx - PH.v[j * 3]) * .2; PH.v[i * 3 + 2] += (vz - PH.v[i * 3 + 2]) * .2; PH.v[j * 3 + 2] += (vz - PH.v[j * 3 + 2]) * .2; } } }
  }
  function physStep(dt) {
    if (!PH.on || !PH.n) return; dt = Math.min(dt, .033); const P = PH.p, V = PH.v, R = PH.r, H = PH.home;
    PH.owners.forEach(t => t.g.updateMatrixWorld(true));
    PH.cont.forEach(c => { c.inv.copy(c.obj.matrixWorld).invert(); c.obj.getWorldQuaternion(_q); c.q = _q.clone(); c.g.set(0, -9.8, 0).applyQuaternion(_q.clone().invert()); c.face = c.open(); c.count = 0; if (!c.cap) c.cap = Math.max(14, Math.round((c.max[0] - c.min[0]) * (c.max[1] - c.min[1]) * (c.max[2] - c.min[2]) * 13)); });
    for (let i = 0; i < PH.n; i++) if (H[i] >= 0) PH.cont[H[i]].count++;
    PH.push.forEach(u => { if (!u.inv) u.inv = new THREE.Matrix4(); u.inv.copy(u.obj.matrixWorld).invert(); });
    for (let i = 0; i < PH.n; i++) {
      const x = i * 3, r = R[i], h = H[i];
      if (h < 0) { // out in the world
        V[x + 1] -= 9.8 * dt; P[x] += V[x] * dt; P[x + 1] += V[x + 1] * dt; P[x + 2] += V[x + 2] * dt;
        if (P[x + 1] < r) { P[x + 1] = r; V[x + 1] = 0; V[x] *= .78; V[x + 2] *= .78; }
        for (let k = 0; k < PH.cont.length; k++) { const c = PH.cont[k]; _a.set(P[x], P[x + 1], P[x + 2]).applyMatrix4(c.inv); // scooped up?
          if (_a.x > c.min[0] && _a.x < c.max[0] && _a.y > c.min[1] && _a.y < c.max[1] && _a.z > c.min[2] && _a.z < c.max[2] && c.count < c.cap) { c.count++; H[i] = k; P[x] = _a.x; P[x + 1] = _a.y; P[x + 2] = _a.z; V[x] = V[x + 1] = V[x + 2] = 0; break; } }
        if (H[i] >= 0) continue;
        for (let k = 0; k < PH.push.length; k++) { const u = PH.push[k]; _a.set(P[x], P[x + 1], P[x + 2]).applyMatrix4(u.inv); // shoved by a blade or a truck body?
          const ex = [_a.x - u.min[0] + r, u.max[0] + r - _a.x, _a.z - u.min[2] + r, u.max[2] + r - _a.z]; if (ex[0] <= 0 || ex[1] <= 0 || ex[2] <= 0 || ex[3] <= 0 || _a.y < u.min[1] - r || _a.y > u.max[1] + r) continue;
          let m = 0; for (let e = 1; e < 4; e++) if (ex[e] < ex[m]) m = e; _b.copy(_a); if (m === 0) _b.x = u.min[0] - r; if (m === 1) _b.x = u.max[0] + r; if (m === 2) _b.z = u.min[2] - r; if (m === 3) _b.z = u.max[2] + r;
          _b.applyMatrix4(u.obj.matrixWorld); const kx = (_b.x - P[x]) / dt, kz = (_b.z - P[x + 2]) / dt; P[x] = _b.x; P[x + 2] = _b.z; if (!u.flat) P[x + 1] = Math.max(r, _b.y); V[x] = Math.max(-6, Math.min(6, kx * .35)); V[x + 2] = Math.max(-6, Math.min(6, kz * .35)); }
      } else { // riding in a bed or bucket: simulated in that part's own frame, with gravity turned to match its tilt
        const c = PH.cont[h], g = c.g; V[x] += g.x * dt; V[x + 1] += g.y * dt; V[x + 2] += g.z * dt;
        P[x] += V[x] * dt; P[x + 1] += V[x + 1] * dt; P[x + 2] += V[x + 2] * dt;
        if (P[x + 1] < c.min[1] + r) { P[x + 1] = c.min[1] + r; V[x + 1] = 0; const slide = Math.hypot(g.x, g.z), grip = .55 * Math.abs(g.y); if (slide < grip) { V[x] *= .5; V[x + 2] *= .5; } else { V[x] *= .985; V[x + 2] *= .985; } }
        if (P[x + 2] < c.min[2] + r) { P[x + 2] = c.min[2] + r; V[x + 2] = 0; } if (P[x + 2] > c.max[2] - r) { P[x + 2] = c.max[2] - r; V[x + 2] = 0; }
        if (c.face !== 'x-' && P[x] < c.min[0] + r) { P[x] = c.min[0] + r; V[x] = 0; } if (c.face !== 'x+' && P[x] > c.max[0] - r) { P[x] = c.max[0] - r; V[x] = 0; }
        if (P[x] < c.min[0] - .05 || P[x] > c.max[0] + .05 || P[x + 1] > c.max[1] + .6) { // slid out: back to the world, keeping its motion
          _a.set(P[x], P[x + 1], P[x + 2]); _b.copy(_a).applyMatrix4(c.prev); _a.applyMatrix4(c.obj.matrixWorld); const lv = new THREE.Vector3(V[x], V[x + 1], V[x + 2]).applyQuaternion(c.q);
          P[x] = _a.x; P[x + 1] = _a.y; P[x + 2] = _a.z; V[x] = lv.x + (_a.x - _b.x) / dt * .6; V[x + 1] = lv.y; V[x + 2] = lv.z + (_a.z - _b.z) / dt * .6; H[i] = -1; }
      }
    }
    physPairs(-1); physPairs(-1); for (let k = 0; k < PH.cont.length; k++) physPairs(k);
    for (let i = 0; i < PH.n; i++) { const x = i * 3, h = H[i]; if (h < 0 && P[x + 1] < R[i]) P[x + 1] = R[i]; if (h >= 0) { const c = PH.cont[h]; if (P[x + 1] < c.min[1] + R[i]) P[x + 1] = c.min[1] + R[i]; _a.set(P[x], P[x + 1], P[x + 2]).applyMatrix4(c.obj.matrixWorld); } else _a.set(P[x], P[x + 1], P[x + 2]);
      _o.position.copy(_a); _o.rotation.set(PH.rot[x], PH.rot[x + 1], PH.rot[x + 2]); _o.scale.setScalar(R[i] * 1.15); _o.updateMatrix(); PH.mesh.setMatrixAt(i, _o.matrix); }
    PH.mesh.instanceMatrix.needsUpdate = true; PH.cont.forEach(c => c.prev.copy(c.obj.matrixWorld));
  }

  /* ---------- sandbox: drive an unlocked truck and work its parts ---------- */
  let pl = null;
  // Decks a small vehicle can drive up onto (truck's own frame: x0 rear edge, x1 front stop, y height, hw half width).
  const DECK = { carrier: { x0: -13.4, x1: -4.25, y: .72, hw: 1.1, ramp: 2.6, clear: 1.75, pr: CARDECK, tl: 1 }, flatbed: { x0: -3.75, x1: 1.2, y: 1.3, hw: 1.15, ramp: 3.8, clear: 9 } };
  const loc = (o, x, z) => { const dx = x - o.x, dz = z - o.z, c = Math.cos(o.h), s = Math.sin(o.h); return [dx * c - dz * s, dx * s + dz * c]; };
  const dkH = o => o.h + (o.tl && o.deck && o.deck.tl ? o.phi : 0); // which way a deck points: a deck on a trailer turns with the trailer
  const dkLoc = (o, x, z) => { if (!(o.tl && o.deck.tl)) return loc(o, x, z); const px = o.tl.position.x, l = loc({ x: o.x + px * Math.cos(o.h), z: o.z - px * Math.sin(o.h), h: dkH(o) }, x, z); l[0] += px; return l; };
  const dkPos = (o, lx, lz) => { let x = o.x, z = o.z, h = o.h; if (o.tl && o.deck && o.deck.tl) { const px = o.tl.position.x; x += px * Math.cos(h); z -= px * Math.sin(h); h = dkH(o); lx -= px; } const c = Math.cos(h), s = Math.sin(h); return [x + lx * c + lz * s, z - lx * s + lz * c]; };
  const fpPts = (f, o) => { const c = Math.cos(o.h), s = Math.sin(o.h), m = (f[0] + f[1]) / 2; return [[f[0], -f[2]], [f[0], f[2]], [f[1], -f[2]], [f[1], f[2]], [f[0], 0], [f[1], 0], [m, -f[2]], [m, f[2]]].map(q => [o.x + q[0] * c + q[1] * s, o.z - q[0] * s + q[1] * c]); };
  const inFp = (o, p) => { const l = loc(o, p[0], p[1]); return l[0] > o.fp[0] && l[0] < o.fp[1] && Math.abs(l[1]) < o.fp[2]; };
  const overlap = (a, b) => fpPts(a.fp, a).some(p => inFp(b, p)) || fpPts(b.fp, b).some(p => inFp(a, p));
  const fits = (u, o) => o.deck && !u.deck && u.fp[1] - u.fp[0] <= o.deck.x1 - o.deck.x0 + .3 && u.fp[2] <= o.deck.hw && u.t.size.y <= o.deck.clear;
  function deckY(d, lx) { return lx >= d.x0 ? (d.pr ? along(d.pr, lx) : d.y) : lx > d.x0 - d.ramp ? d.y * (lx - (d.x0 - d.ramp)) / d.ramp : 0; }
  function canMove(u, c) { // c: where the truck wants to be next. Other trucks are solid; a deck lets small vehicles climb on from the back.
    for (const o of pl.us) {
      if (o === u || o.on === u) continue;
      if (fits(u, o)) { const d = o.deck, l = dkLoc(o, c.x, c.z), half = (u.fp[1] - u.fp[0]) / 2, inLane = Math.abs(l[1]) < d.hw + .25 && l[0] > d.x0 - d.ramp - half - 1 && l[0] < d.x1;
        if (u.on === o) { if (Math.abs(l[1]) > d.hw - u.fp[2] + .12 || l[0] > d.x1 - half || l[0] < d.x0 - d.ramp - half - 1) return false; continue; }
        if (inLane) { if (l[0] > d.x0 - d.ramp * .75 && Math.abs(l[1]) > d.hw - u.fp[2] + .12) return false; if (l[0] > d.x1 - half) return false; continue; } }
      if (overlap(c, o) && !overlap(u, o)) return false;
    }
    return true;
  }
  function ride(u) { // height and tilt of the driven vehicle when it is on a ramp or deck
    u.y = u.floatY || 0; u.pitch = u.floatP || 0; u.on = null;
    for (const o of pl.us) { if (o === u || !fits(u, o)) continue; const d = o.deck, l = dkLoc(o, u.x, u.z); if (Math.abs(l[1]) > d.hw + .25 || l[0] > d.x1 + .2) continue;
      const y = deckY(d, l[0]); if (y > .02) { u.y = y; if (d.pr) u.pitch = Math.atan((deckY(d, l[0] + .9) - deckY(d, l[0] - .9)) / 1.8) * Math.cos(u.h - dkH(o)); else if (l[0] < d.x0) u.pitch = Math.atan(d.y / d.ramp) * Math.cos(u.h - o.h); if (y > .3) { u.on = o; u.lx = l[0]; u.lz = l[1]; u.lh = u.h - dkH(o); } } }
  }
  function drawPlay(time, aspect) {
    const dt = Math.min(.05, Math.max(0, time - pl.last)); pl.last = time; const u = pl.us[pl.cur], t = u.t;
    const top = t.tracked ? 4.4 : 9, grip = u.wb && !u.fr ? Math.sqrt(6 * Math.abs(u.wb) / Math.max(.05, Math.abs(Math.tan(u.steer)))) : 99, cap = Math.min(top, Math.max(2.4, grip)), want = pl.jy * (pl.jy < 0 ? top * .5 : cap); /* it eases off in a tight turn */ u.v += (want - u.v) * Math.min(1, dt * 2.6);
    u.steer += (-pl.jx * (u.lock || 0) - u.steer) * Math.min(1, dt * 6);
    const c = { fp: u.fp, h: u.h, x: 0, z: 0 }, mv = rollTires(u, c, dt); let dx = Math.cos(c.h), dz = -Math.sin(c.h);
    const far = Math.hypot(c.x, c.z); if (far > YR) { c.x *= YR / far; c.z *= YR / far; u.v *= .5; }
    if (canMove(u, c)) { if (u.tl) { const hy = mv.w * (u.tl.position.x - u.xfix), sn = Math.sin(u.phi), cs = Math.cos(u.phi); mv.vt = mv.v * cs + hy * sn; mv.wt = (hy * cs - mv.v * sn) / u.tlen; u.phi = Math.max(-1.05, Math.min(1.05, u.phi + (mv.wt - mv.w) * dt)); u.tl.rotation.y = u.phi; } /* the trailer's own wheels roll too: it is pulled by the hitch and cuts the corner */ u.gam = mv.gam; turnTires(u, mv, dt); u.dist += u.v * dt; u.x = c.x; u.z = c.z; u.h = c.h; } else { if (Math.abs(u.v) > 1.5) pl.hits++; u.v *= -.3; dx = Math.cos(u.h); dz = -Math.sin(u.h); }
    ride(u);
    if (u.t.id === 'conetruck' && PGRP && u.t.parts[0].v > .5) { u.cd = (u.cd || 0) + Math.abs(u.v) * dt; if (u.cd > 4.5 && (u.cn || 0) < 70) { u.cd = 0; u.cn = (u.cn || 0) + 1; const sn = Math.sin(u.h), cs = Math.cos(u.h); PROP.cone(PGRP, { x: u.x - cs * 2.4 + sn * 2.5, z: u.z + sn * 2.4 + cs * 2.5 }); pl.dings++; } } // the cone truck sets a cone down every few metres while its arm is out
    if (RAIL && u.t.id === 'hirail') { const on = Math.abs(u.z - RAIL.z) < 1.9 && Math.abs(Math.sin(u.h)) < .5 && Math.abs(u.x) < RAIL.len / 2 && Math.abs(pl.jx) < .85; u.rail = on; if (on) { const k = Math.min(1, dt * 4); let d = (Math.cos(u.h) > 0 ? 0 : Math.PI) - u.h; d = Math.atan2(Math.sin(d), Math.cos(d)); u.z += (RAIL.z - u.z) * k; u.h += d * k; } } // rail wheels hold it on the track until he steers hard away
    pl.us.forEach(o => { const g = o.t.g; if (o.fr) o.fr.rotation.y = o.gam; if (o !== u) { o.v = 0; if (o.on === u) { const q = dkPos(u, o.lx, o.lz); o.x = q[0]; o.z = q[1]; o.h = dkH(u) + o.lh; } }
      g.position.set(o.x, o.y, o.z); g.rotation.set(0, o.h, o.pitch); });
    const inv = INV[(t.bid || t.id || '').split('@')[0]]; t.parts.forEach((p, i) => { const d = (pl.held[i] || 0) * (inv && inv.includes(p.label) ? -1 : 1); if (d && SNAP.includes(p.label)) p.v = d > 0 ? 1 : 0; else if (d) { p.v += d * dt * (p.wrap ? .22 : .5); p.v = p.wrap ? (p.v + 1) % 1 : Math.min(1, Math.max(0, p.v)); } p.set(p.v); }); if (t.tick) t.tick(dt, u.dist); pl.ups.forEach(f => f(time, pl)); worldStep(dt, time, u); physStep(dt);
    pl.cones.forEach(k => { if (k.down > 0) { k.down -= dt; if (k.down <= 0) k.rotation.set(0, 0, 0); } else if (Math.hypot(k.position.x - u.x - dx * 1.5, k.position.z - u.z - dz * 1.5) < 2.3 && Math.abs(u.v) > .5) { k.rotation.z = 1.45; k.rotation.y = Math.random() * 6; k.down = 7; pl.hits++; pl.cn++; } });
    const rad = Math.max(3, Math.sqrt(t.size.x * t.size.x + t.size.y * t.size.y + t.size.z * t.size.z) / 2), back = rad * 3.1 / Math.min(1, Math.max(.55, aspect / 1.3)), up = rad * 1.3 + 1.6;
    if (!pl.drag && Math.abs(u.v) > 1) { const k = Math.exp(-dt * 1.6); pl.cy *= k; pl.cp *= k; } // driving off: the view swings back behind the truck
    const el = Math.min(1.4, Math.max(.07, Math.atan2(up, back) + pl.cp)), D = Math.hypot(back, up) * pl.cz, ca = u.h + pl.cy, cx = u.x - Math.cos(ca) * Math.cos(el) * D, cz = u.z + Math.sin(ca) * Math.cos(el) * D, cy = Math.sin(el) * D + u.y, e = 1 - Math.exp(-dt * (pl.drag ? 14 : 2.4));
    camera.aspect = aspect; camera.fov = 42; camera.updateProjectionMatrix(); camera.position.x += (cx - camera.position.x) * e; camera.position.y += (cy - camera.position.y) * e; camera.position.z += (cz - camera.position.z) * e;
    const ahead = 1.5 * Math.max(0, 1 - Math.abs(pl.cy)); pl.look.x += (u.x + dx * ahead - pl.look.x) * Math.min(1, e * 2); pl.look.y += (Math.min(t.center.y, 2.6) + u.y - pl.look.y) * Math.min(1, e * 2); pl.look.z += (u.z + dz * ahead - pl.look.z) * Math.min(1, e * 2); camera.lookAt(pl.look);
    sun.position.set(u.x - 5, 13, u.z + 8); sun.target.position.set(u.x, 0, u.z); if (!pl.quiet) renderer.render(scene, camera);
  }
  T3._step = function (n) { if (!pl) return; pl.quiet = true; for (let i = 0; i < n; i++) drawPlay(pl.last + 1 / 30, 1.33); pl.quiet = false; pl.last = performance.now() / 1000; }; // for tests: run the sandbox ahead without drawing
  /* ---------- sandbox world: steering, places, weather, and a real job for every truck ---------- */
  const SNAP = ['Lights', 'Water', 'Foam', 'Spray', 'Paint', 'Chipper', 'Roller', 'Blower']; // on-off controls: up switches on at once, down switches off
  const INV = { sweeper: ['Brush'], crane: ['Hook'], mobilecrane: ['Hook'], megacrane: ['Hook'], pump: ['Arm 2', 'Arm 3'], carrier: ['Ramp'], trencher: ['Boom'], driller: ['Drill'], pipelayer: ['Boom', 'Hook'], pickup: ['Gate', 'Ramp'], tug: ['Bar'], lowboy: ['Ramps'], rollback: ['Bed'], feller: ['Tilt'], hammer: ['Hammer'], excavator: ['Bucket', 'Hammer', 'Claw'] }; // on these parts a bigger value means lower, so the buttons are swapped: the up arrow always lifts, the down arrow always lowers
  const TRAILER = { carrier: { px: -3.65, cut: -99, len: 7 }, semi: { px: -.95, cut: -2.3, len: 7.4 }, baggage: { px: -1.35, cut: -1.6, len: 3.3 }, megahauler: { px: -3.35, cut: -4.2, len: 7.2 }, bendybus: { px: -2.75, cut: -4.2, len: 3.85 }, towtruck: { px: -4.15, cut: -4.4, len: 1.7 }, wrecker: { px: -7.05, cut: -7.6, len: 4.7 }, lowboy: { px: -.95, cut: -2.3, len: 10.9 }, beach: { px: -1.9, cut: -2.3, len: 3.1 } }; // hitch point, where the trailer starts, hitch-to-axle length
  const ARTIC = { loader: 0, artic: .85, skidder: 0, forwarder: .8, compactor: 0, scraper: 1.7, roller: 0 }, REARSTEER = { forklift: 1, combine: 1 };
  function rigTires(u) { // the contact point of every tire, measured on the model: which part of the machine it is on, how far along and across, and its radius
    const t = u.t, g = t.g, under = (o, a) => { for (let n = o; n; n = n.parent) if (n === a) return true; return false; }, mean = a => a.reduce((q, w) => q + w.x, 0) / a.length;
    g.updateMatrixWorld(true); u.tires = allWheels(g).map(n => { n.getWorldPosition(_a); return { n, x: _a.x - g.position.x, z: _a.z - g.position.z, r: Math.max(.12, _a.y - g.position.y), d: 0, part: u.tl && under(n, u.tl) ? 'tl' : u.fr && under(n, u.fr) ? 'fr' : 'g', st: u.sw.includes(n) }; });
    const own = u.tires.filter(w => w.part !== 'tl' && w.r > .24), tw = u.tires.filter(w => w.part === 'tl' && w.r > .2); if (u.sw.length && u.sdir > 0) { const mx = Math.max(...own.map(w => w.x)), mn = Math.min(...own.map(w => w.x)); own.forEach(w => { if (!w.st && w.x > (mx + mn) / 2 + .3) { w.st = true; u.sw.push(w.n); } }); } /* a long crane steers with every axle in its front half */
    if (tw.length && u.t.bid !== 'baggage') u.tlen = Math.max(1.2, u.tl.position.x - mean(tw)); // the trailer turns about the middle of its own axles
    const fix = own.filter(w => !w.st && w.part === 'g'), st = own.filter(w => w.st); u.kap = 0; u.gam = 0;
    if (u.fr) { const px = u.fr.position.x, f = own.filter(w => w.part === 'fr'), b = fix; u.lf = Math.max(.8, f.length ? mean(f) - px : 1.6); u.lr = Math.max(.8, b.length ? px - mean(b) : 1.6); u.xfix = px - u.lr; u.wb = u.lf + u.lr; return; }
    if (t.tracked) { const k = u.trk.filter(q => q.n.parent); u.xfix = k.length ? k.reduce((q, w) => q + w.x, 0) / k.length : own.length ? mean(own) : 0; u.wb = 0; return; }
    u.xfix = fix.length ? mean(fix) : st.length ? Math.min(...own.map(w => w.x)) : 0; const xs = st.length ? mean(st) : u.xfix + 3; u.wb = xs - u.xfix; if (Math.abs(u.wb) < 1.2) u.wb = 1.2 * (Math.sign(u.wb) || 1); // signed: a forklift steers with its back wheels
    u.lock = Math.atan(Math.abs(u.wb) / Math.max(4.2, Math.abs(u.wb) * 1.12, u.tl ? u.tlen * .85 : 0)); // full lock: a tight but believable circle for its wheelbase
  }
  function rollTires(u, c, dt) { // move the machine so its tires roll and never slide sideways. Fills in c (the next place) and returns how far each part went
    const v = u.v, f = h => [Math.cos(h), -Math.sin(h)], out = { v, w: 0, vf: v, wf: 0, gam: u.gam }; let w = 0, vb = v;
    if (u.fr) { // bends in the middle: both axles roll along their own half
      const want = -pl.jx * .62, g1 = u.gam + Math.max(-1.1 * dt, Math.min(1.1 * dt, want - u.gam)), gd = dt > 0 ? (g1 - u.gam) / dt : 0, g = (u.gam + g1) / 2, wf = (v * Math.sin(g) + u.lr * gd) / (u.lf * Math.cos(g) + u.lr); w = wf - gd; vb = v * Math.cos(g) + u.lf * wf * Math.sin(g); out.gam = g1; out.vf = v; out.wf = wf; }
    else if (u.t.tracked) w = -pl.jx * 1.1 * (v < -.3 ? -1 : 1); // one track runs faster than the other
    else { u.kap = Math.tan(u.steer) / Math.abs(u.wb); w = v * u.kap; }
    const m = f(u.h + w * dt / 2), a = f(u.h); c.h = u.h + w * dt; const b = f(c.h); c.x = u.x + a[0] * u.xfix + m[0] * vb * dt - b[0] * u.xfix; c.z = u.z + a[1] * u.xfix + m[1] * vb * dt - b[1] * u.xfix; out.v = vb; out.w = w; return out; // the fixed axle's middle rolls straight ahead; everything else follows from that
  }
  function turnTires(u, m, dt) { // roll every tire by the ground that passes under it, and point the steered ones along their own circle (the inside wheel turns more)
    u.tires.forEach(q => { let vx, vz; if (q.part === 'tl') { vx = (m.vt || 0) + (m.wt || 0) * q.z; vz = 0; } else if (q.part === 'fr') { vx = m.vf + m.wf * (q.z); vz = 0; } else { vx = m.v + m.w * q.z; vz = m.w * (q.x - u.xfix); }
      const sp = q.st ? Math.hypot(vx, vz) * (m.v < 0 ? -1 : 1) : vx; q.d += sp * dt / q.r; q.n.rotation.z = -q.d; if (q.st) q.n.rotation.y = Math.atan(u.kap * (q.x - u.xfix) / Math.max(.25, 1 + u.kap * q.z)); });
    u.trk.forEach(k => { k.d -= (m.v + m.w * k.z) * dt; k.n.userData.roll(k.d); });
  }
  function rigSteer(u) { // find the wheels that turn, or split a bending machine into a front and a back half
    const t = u.t, g = t.g, ws = g.userData.wheels || []; u.sw = []; u.fr = null; u.sdir = 1; u.steer = 0; u.trk = []; g.updateMatrixWorld(true); g.traverse(n => { if (n.userData.roll) { n.getWorldPosition(_a); u.trk.push({ n, x: _a.x - g.position.x, z: _a.z - g.position.z, d: 0 }); } });
    u.tl = null; u.phi = 0; const T = t.id && TRAILER[t.bid]; if (T) { if (!g.userData.tl) { const tl = new THREE.Group(); tl.position.set(T.px, 0, 0); g.add(tl); g.updateMatrixWorld(true); const bb = new THREE.Box3(); g.children.slice().forEach(c => { if (c === tl) return; bb.setFromObject(c); if (!bb.isEmpty() && (bb.min.x + bb.max.x) / 2 - g.position.x < T.cut) tl.attach(c); }); g.userData.tl = tl; } u.tl = g.userData.tl; u.tlen = T.len; }
    if (!t.id || (t.tracked && !(t.id in ARTIC))) return;
    g.updateMatrixWorld(true); const lx = o => o.getWorldPosition(_a).x - g.position.x;
    if (t.id in ARTIC) {
      if (!g.userData.fr) { const px = ARTIC[t.bid], fr = new THREE.Group(); fr.position.set(px, 0, 0); g.add(fr); g.updateMatrixWorld(true); const bb = new THREE.Box3();
        g.children.slice().forEach(c => { if (c === fr) return; bb.setFromObject(c); if (bb.isEmpty()) return; if ((bb.min.x + bb.max.x) / 2 - g.position.x > px) fr.attach(c); }); g.userData.fr = fr; }
      u.fr = g.userData.fr; return;
    }
    if (!ws.length) return; const xs = ws.map(lx), mx = Math.max(...xs), mn = Math.min(...xs), rear = REARSTEER[t.bid];
    u.sw = ws.filter((w, i) => rear ? xs[i] < mn + .4 : (xs[i] > mx - 1.5 && xs[i] > .5)); u.sdir = rear ? -1 : 1;
  }
  const partMap = u => { const o = {}; u.t.parts.forEach(p => { o[p.label] = p.v; }); return o; };
  const ahead = (u, x) => [u.x + Math.cos(u.h) * x, u.z - Math.sin(u.h) * x];
  // What each machine does. on(P): the part positions that mean "working"; x: where its tool is, along the truck.
  const TRAIL = { snowblower: { on: P => P.Blower > .5 && pl && pl.snowy, x: 5.2, w: 3.2, c: 0x4a4d52 }, linepainter: { on: P => P.Paint > .5, x: -1.0, w: .3, c: 0xf6c400 }, miller: { on: P => P.Drum < .5, x: -.4, w: 2.2, c: 0x4a4d52 }, roller: { x: 1.6, w: 2.3, c: 0x4a3a2a }, water: { on: P => P.Spray > .5, x: -5.2, w: 3, c: 0x35281e }, grader: { on: P => P.Blade < .4, x: 1.3, w: 3.4, c: 0x9a7a52 }, scraper: { on: P => P.Bowl < .35, x: 0, w: 3, c: 0x5e4026 },
    paver: { x: -6.6, w: P => 3 + 2 * P.Screed, c: 0x232427, fwd: 1 }, trencher: { on: P => P.Boom < .4, x: -3.9, w: .8, c: 0x24170e }, compactor: { x: 0, w: 3, c: 0x51463a }, tractor: { on: P => P.Plow > .5, x: -3, w: 2.6, c: 0x4a2f1a },
    snowcat: { on: P => P.Tiller > .5, x: -2.6, w: 3.6, c: 0xe6eefc }, zamboni: { x: -3, w: 2.1, c: 0xbfe2ff }, beach: { on: P => P.Hopper < .5, x: -5, w: 2.6, c: 0xf3e2b0 }, sidewalk: { on: P => P.Blower < .5, x: 2.1, w: 1.7, c: 0x5a5d61 },
    bwe: { on: P => P.Wheel > .3, x: 20, w: 5, c: 0x35261a }, combine: { on: P => P.Header < .4, x: 4, w: 6, c: 0xb9a25e }, driller: { on: P => P.Drill > .8, x: 3.2, w: 1.4, c: 0x140d08, stamp: 1 } };
  const COLLECT = { sweeper: { on: P => P.Brush > .5, x: 1.6, r: 1.8, k: 'litter' }, beach: { on: P => P.Hopper < .5, x: -4.6, r: 1.9, k: 'litter' }, vacuum: { on: P => P.Boom < .45, x: -4.2, r: 2.8, k: 'leaves' }, combine: { on: P => P.Header < .4, x: 4.2, r: 3.3, k: 'wheat' } };
  function jetT(g, slide) { // a parked plane waiting for ground crew; a lamp on a stand turns green when it has been served, and a pushed plane rolls back
    PROP.plane(g, { x: 0, z: 0, ry: 0 }); const pl = g.children[g.children.length - 1]; cyl(g, .06, 2.2, M.steel, 12, 1.1, 5, 'y'); box(g, .6, .1, .6, M.steel, 12, .05, 5); const lamp = mesh(new THREE.SphereGeometry(.4, 12, 10), M.red2, 12, 2.5, 5); g.add(lamp);
    return { rad: 9, h: 11, set(p) { lamp.material = p >= 1 ? M.green : p > 0 ? M.amber : M.red2; if (slide) pl.position.x = -p * 6; } };
  }
  const TASK = { fire: { k: 'fire', on: P => P.Water > .5, r: 17, s: 4 }, arff: { k: 'fire', on: P => P.Foam > .5, r: 22, s: 3 }, deicer: { k: 'plane', on: P => P.Spray > .5, r: 14, s: 4 }, pump: { k: 'form', on: P => P['Arm 1'] > .3, r: 15, s: 4 }, mixer: { k: 'form', on: P => P.Drum > .6, r: 9, s: 4 },
    garbage: { k: 'cans', on: P => P.Arm > .6, r: 8, s: 1.5 }, bus: { k: 'busstop', on: P => P.Door > .5, r: 9, s: 1.5 }, food: { k: 'customers', on: P => P.Window > .5, r: 9, s: 2 }, icecream: { k: 'customers', on: P => P.Window > .5, r: 9, s: 2 },
    ambulance: { k: 'patient', on: P => P.Lights > .5, r: 8, s: 1.5 }, police: { k: 'speeder', on: P => P.Lights > .5, r: 8, s: 1.5 }, box: { k: 'house', on: P => P.Gate < .5, r: 10, s: 1.5 }, pickup: { k: 'house', on: P => P.Gate > .5, r: 9, s: 1.5 },
    tanker: { k: 'fueltank', r: 9, s: 3 }, semi: { k: 'dock', r: 15, s: 2 }, rolloff: { k: 'dropsite', on: P => P.Tilt > .7, r: 9, s: 1.5 }, bucket: { k: 'lamp', on: P => P['Arm 1'] > .6, r: 8, s: 2 }, ladder: { k: 'window', on: P => P.Raise > .45 && P.Extend > .4, r: 13, s: 2 },
    vanny: { k: 'riders', on: P => P.Doors > .5, r: 7.5, s: 2 }, shuttle: { k: 'riders', on: P => P.Door > .5, r: 9, s: 2 }, citybus: { k: 'riders', on: P => P.Doors > .5, r: 9, s: 2 }, bendybus: { k: 'riders', on: P => P.Doors > .5, r: 9, s: 2 }, doubledecker: { k: 'riders', on: P => P.Doors > .5, r: 9, s: 2 }, coach: { k: 'riders', on: P => P.Door > .5, r: 9, s: 2 }, armored: { k: 'bank', on: P => P.Door > .5, r: 9, s: 3 }, rv: { k: 'camp', on: P => P.Sides > .5, r: 9, s: 3 }, smasher: { k: 'dumpster', on: P => P.Boom < .35 && P.Roller > .5, r: 8.5, s: 4 }, mail: { k: 'mailbox', on: P => P.Door > .5, r: 7, s: 3 }, catering: { k: 'meal', on: P => P.Lift > .6, r: 15, s: 4 }, tug: { k: 'push', on: P => P.Bar > .5, r: 15, s: 4 }, baggage: { k: 'carts', on: P => P.Covers > .5, r: 15, s: 3 }, belt: { k: 'bags', on: P => P.Belt > .5, r: 15, s: 4 }, stairs: { k: 'board', on: P => P.Stairs > .5, r: 15, s: 3 }, scissor: { k: 'lamp', on: P => P.Lift > .6, r: 7, s: 2 }, attenuator: { k: 'crew', on: P => P.Cushion < .5, r: 10, s: 2 },
    hammer: { k: 'ruin', on: P => P.Boom > .25, r: 13, s: 4 }, feller: { k: 'tree', on: P => P.Tilt > .5, r: 10, s: 2 }, duck: { k: 'pond', r: -3, s: 1.5 }, hirail: { k: 'track', r: 7, s: 3 } };
  const GRAB = { crane: { p: 'Hook', k: ['beam', 'crate'], hang: 1 }, mobilecrane: { p: 'Hook', k: ['beam', 'crate'], hang: 1 }, megacrane: { p: 'Hook', k: ['beam', 'crate'], hang: 1 }, forklift: { p: 'Forks', k: ['crate'] }, telehandler: { p: 'Extend', k: ['crate'] }, stacker: { p: 'Extend', k: ['box40'], hang: 1, ry: Math.PI / 2 }, straddle: { p: 'Hoist', k: ['box40'], hang: 1 },
    grapple: { p: 'Claw', k: ['log', 'crate'], hang: 1 }, forwarder: { p: 'Boom', k: ['log'], hang: 1 }, pipelayer: { p: 'Hook', k: ['pipe'], hang: 1 }, skidder: { p: 'Arch', k: ['log'], hang: 1 }, delimber: { p: 'Slide', k: ['log'], hang: 1 }, wrecker: { p: 'Boom', k: ['bigwreck', 'crate', 'beam'], hang: 1 }, towtruck: { p: 'Boom', k: ['wreck'], hang: 1 }, rollback: { p: 'Bed', k: ['wreck'], hang: 1 }, knuckle: { p: 'Boom', k: ['crate', 'beam'], hang: 1 } };
  const CARRY = { flatbed: { x0: -3.7, x1: 1.1, hw: 1.15, y: 1.3 }, pickup: { x0: -2.6, x1: -1.05, hw: .8, y: 1.3 }, logging: { x0: -3.8, x1: 1.1, hw: 1.1, y: 1.3 }, knuckle: { x0: -3.8, x1: -1.7, hw: 1.1, y: 1.3 }, forwarder: { x0: -3.7, x1: -.4, hw: 1.1, y: 1.5 } };
  Object.keys(MODS).forEach(d => { const b = d.split('@')[0], S = MODS[d].set || {}, N = { TRAIL, COLLECT, TASK, GRAB, DECK, TRAILER }; [ARTIC, REARSTEER, TRAILER, DECK, CARRY, TRAIL, COLLECT, TASK, GRAB].forEach(T => { if (T[b] !== undefined) T[d] = T[b]; }); Object.keys(S).forEach(k => { if (S[k]) N[k][d] = S[k]; else delete N[k][d]; }); }); // a fitted machine keeps its base machine's handling and gets its tool's job
  function toolNode(t, label) { // the piece that this control moves: the lowest, most deeply nested one
    const p = t.parts.find(q => q.label === label); if (!p) return null; const nodes = []; t.g.traverse(n => nodes.push(n));
    const snap = () => nodes.map(n => { n.updateMatrix(); return n.matrix.elements.slice(); }), v0 = p.v; p.set(.15); const a = snap(); p.set(.85); const b = snap(); t.g.updateMatrixWorld(true);
    let best = null, bd = -1, by = 1e9; nodes.forEach((n, i) => { if (n === t.g || !a[i].some((v, k) => Math.abs(v - b[i][k]) > 1e-5)) return; let d = 0; for (let q = n; q && q !== t.g; q = q.parent) d++; const y = n.getWorldPosition(_a).y; if (d > bd || (d === bd && y < by)) { bd = d; by = y; best = n; } });
    p.set(v0); return best;
  }
  const _bx = new THREE.Box3();
  function toolPt(u) { if (u.hold && u.hold.k === 'bigwreck' && u.t.g.userData.tow) { u.t.g.updateMatrixWorld(true); const v = u.t.g.userData.tow.getWorldPosition(new THREE.Vector3()); return [v.x, 0, v.z]; } /* a truck on the under-lift rides behind, wherever the boom points */ if (u.tool) { u.t.g.updateMatrixWorld(true); _bx.setFromObject(u.tool); if (!_bx.isEmpty()) return [(_bx.min.x + _bx.max.x) / 2, _bx.min.y, (_bx.min.z + _bx.max.z) / 2]; } const q = ahead(u, u.fp[0] - 1.2); return [q[0], 1, q[1]]; }
  const LOADS = {
    crate(g) { box(g, 1.3, .14, 1.3, M.bark, 0, .07, 0); rbox(g, 1.15, 1.0, 1.15, M.wood, 0, .64, 0, .04); return { h: 1.15, len: 1.3 }; },
    beam(g) { box(g, 5, .08, .4, M.red2, 0, .04, 0); box(g, 5, .34, .08, M.red2, 0, .25, 0); box(g, 5, .08, .4, M.red2, 0, .46, 0); return { h: .5, len: 5 }; },
    log(g) { cyl(g, .32, 5, M.bark, 0, .32, 0, 'x'); cyl(g, .27, 5.02, M.wood, 0, .32, 0, 'x'); return { h: .64, len: 5 }; },
    pipe(g) { cyl(g, .5, 4.4, M.concrete, 0, .5, 0, 'x'); cyl(g, .4, 4.42, M.black, 0, .5, 0, 'x'); return { h: 1, len: 4.4 }; },
    box40(g, i) { crate(g, 0, 0, 0, [M.blueC, M.red2, M.green, M.carB][i % 4], 6); return { h: 2.56, len: 6 }; },
    bigwreck(g, i) { brokenTruck(g, [M.carC, M.orange][i % 2]); return { h: 2.7, len: 5.6 }; },
    wreck(g, i) { const c = car(g, 0, 0, 0, [M.carC, M.white][i % 2]); c.scale.setScalar(1.5); return { h: 1.3, len: 2.9 }; }
  };
  const fig = (g, ups, o) => { const up = PROP.worker(g, o); if (typeof up === 'function') ups.push(up); return g.children[g.children.length - 1]; };
  const TG = { // things to work on. set(p): 0 = waiting, 1 = done
    fire(g, ups) { box(g, 3.2, 2.4, 3, M.wood, 0, 1.2, 0); prof(g, [[-1.9, 2.4], [0, 3.5], [1.9, 2.4]], 3.3, M.roof, 0, 0, 0, .02); const f = new THREE.Group(); g.add(f); ups.push(PROP.flames(f, { x: 0, y: 3.2, z: 0 })); return { rad: 2, h: 6, set(p) { f.visible = p < 1; f.scale.setScalar(1.25 - p * .8); } }; },
    plane(g) { PROP.plane(g, { x: 0, z: 0, ry: 0 }); const ice = [[-4, 3.8, 6], [-4, 3.8, -6], [-2, 3.8, 9], [-2, 3.8, -9], [3, 6.1, 0], [-6, 6.1, 0], [8, 6, 0]].map(q => { const m = mesh(new THREE.SphereGeometry(1, 12, 8), M.snow, q[0], q[1], q[2]); m.scale.set(1.6, .35, 1.3); g.add(m); return m; }); return { rad: 9, h: 11, set(p) { ice.forEach(m => { m.visible = p < 1; m.scale.set(1.6 * (1 - p * .7), .35, 1.3 * (1 - p * .7)); }); } }; },
    form(g) { [[0, 2.6, 5.4, .2], [0, -2.6, 5.4, .2], [2.6, 0, .2, 5.4], [-2.6, 0, .2, 5.4]].forEach(q => box(g, q[2], .5, q[3], M.wood, q[0], .25, q[1])); const s = box(g, 5, .44, 5, M.concrete, 0, .22, 0); return { rad: 3, h: 3.5, set(p) { s.visible = p > .02; s.scale.y = Math.max(.02, p); s.position.y = .22 * p; } }; },
    cans(g) { [-1, 0, 1].forEach(x => PROP.can(g, { x, z: 0 })); const bags = [[-.6, .9], [.5, 1], [0, 1.5], [1.3, .9], [-1.4, 1.1]].map(q => { const m = mesh(new THREE.SphereGeometry(.34, 10, 8), M.black, q[0], .28, q[1]); g.add(m); return m; }); return { rad: 2, h: 3.5, set(p) { bags.forEach(m => m.visible = p < 1); } }; },
    busstop(g, ups) { cyl(g, .06, 2.8, M.steel, 1.8, 1.4, 0, 'y'); box(g, .08, .7, .7, M.blueC, 1.8, 2.5, 0); box(g, 2.2, .1, .5, M.wood, -.4, .5, -.6); const k = [-1, 0, 1].map(i => fig(g, ups, { x: i * .8 - .3, z: .2, ry: 4.7, kid: 1, wave: i === 0, bob: i !== 0 })); return { rad: 2, h: 4, set(p) { k.forEach(m => m.visible = p < 1); } }; },
    customers(g, ups) { const k = [fig(g, ups, { x: -.9, z: 0, ry: 4.7, wave: 1 }), fig(g, ups, { x: 0, z: .3, ry: 4.7, kid: 1, bob: 1 }), fig(g, ups, { x: .9, z: 0, ry: 4.7, kid: 1, bob: 1 })]; return { rad: 2, h: 3.5, set(p) { k.forEach(m => m.visible = p < 1); } }; },
    patient(g, ups) { const k = fig(g, ups, { x: 0, z: 0, ry: 4.7, wave: 1 }); PROP.cone(g, { x: 1, z: .4 }); return { rad: 1.5, h: 3.5, set(p) { k.visible = p < 1; } }; },
    speeder(g) { const c = car(g, 0, 0, 0, M.red2); c.scale.setScalar(1.6); return { rad: 2, h: 3.5, set(p) { c.visible = p < 1; } }; },
    house(g) { PROP.house(g, { x: 0, z: 0 }); const b = rbox(g, .9, .7, .9, M.wood, 0, .35, 2.8, .04); return { rad: 4, h: 6.5, set(p) { b.visible = p >= 1; } }; },
    fueltank(g) { cyl(g, 1.6, 3.2, M.tankS, 0, 1.9, 0, 'y'); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(q => box(g, .16, .5, .16, M.steel, q[0], .25, q[1])); box(g, .3, 2.6, .5, M.black, 1.75, 1.9, 0); const lv = box(g, .34, 2.4, .36, M.green, 1.76, 1.9, 0); return { rad: 2.5, h: 5.5, set(p) { lv.scale.y = Math.max(.04, p); lv.position.y = .7 + 1.2 * Math.max(.04, p); } }; },
    dock(g) { box(g, 11, 5, 7, M.wall2, 0, 2.5, -1); box(g, 11.4, .3, 7.4, M.roof, 0, 5.1, -1); box(g, 3.4, 3.4, .1, M.steel, 0, 1.7, 2.55); const cs = [[-4, 3.6], [-2.8, 3.6], [-3.4, 3.6]].map((q, i) => { const m = rbox(g, 1.1, 1.1, 1.1, M.wood, q[0], i === 2 ? 1.65 : .55, q[1], .04); return m; }); return { rad: 6, h: 7.5, set(p) { cs.forEach(m => m.visible = p >= 1); } }; },
    dropsite(g) { [[2.8, 2], [2.8, -2], [-2.8, 2], [-2.8, -2]].forEach(q => PROP.cone(g, { x: q[0], z: q[1] })); g.add(flat(new THREE.PlaneGeometry(5.2, 3.6), M.seam, 0, .03, 0)); return { rad: 3, h: 3.5, set() {} }; },
    lamp(g) { PROP.pole(g, { x: 0, z: 0, lamp: 1 }); const b = mesh(new THREE.SphereGeometry(.3, 12, 8), M.seam, 0, 6.2, -1.45); g.add(b); return { rad: 1.5, h: 9.5, set(p) { b.material = p >= 1 ? M.winLit : M.seam; b.scale.setScalar(p >= 1 ? 1.5 : 1); } }; },
    window(g) { PROP.house(g, { x: 0, z: 0 }); const c = new THREE.Group(); c.position.set(0, 4.6, 0); g.add(c); rbox(c, .6, .34, .3, M.orange, 0, .2, 0, .08); rbox(c, .26, .26, .26, M.orange, .34, .42, 0, .06); box(c, .4, .06, .06, M.orange, -.45, .34, 0); return { rad: 4, h: 7.5, set(p) { c.visible = p < 1; } }; },
    meal(g) { return jetT(g); }, carts(g) { return jetT(g); }, bags(g) { return jetT(g); }, board(g) { return jetT(g); }, push(g) { return jetT(g, 1); },
    riders(g, ups) { cyl(g, .06, 2.8, M.steel, 2.2, 1.4, 0, 'y'); box(g, .08, .7, .7, M.blueC, 2.2, 2.5, 0); [-1.5, 1.2].forEach(x => box(g, .1, 2.4, .1, M.steel, x, 1.2, -1.0)); box(g, 3.0, .08, 1.3, M.pane, -.15, 2.44, -.5); box(g, 2.8, 1.6, .04, M.pane, -.15, 1.5, -1.02); box(g, 2.2, .1, .5, M.wood, -.2, .5, -.7); const k = [-1, 0, 1].map(i => fig(g, ups, { x: i * .8 - .3, z: .2, ry: 4.7, wave: i === 0, bob: i !== 0 })); return { rad: 2.2, h: 4, set(p) { k.forEach(m => m.visible = p < 1); } }; },
    dumpster(g) { // a big open bin heaped with trash: the roller squashes the heap down
      const D = M.farmG; box(g, 4.6, .12, 2.3, M.black, 0, .16, 0); [1, -1].forEach(s => { box(g, 4.6, 1.4, .1, D, 0, .9, s * 1.15); for (let i = 0; i < 6; i++) box(g, .1, 1.4, .06, M.greenD, -2.1 + i * .84, .9, s * 1.22); box(g, 4.7, .1, .16, M.greenD, 0, 1.62, s * 1.15); box(g, .1, 1.4, 2.3, D, s * 2.3, .9, 0); cyl(g, .12, .2, M.black, s * 1.6, .1, 1.0); cyl(g, .12, .2, M.black, s * 1.6, .1, -1.0); });
      const tr = new THREE.Group(); tr.position.y = .22; g.add(tr); const mats = [M.black, M.conew, M.white, M.carA, M.red2, M.yellow, M.black, M.conew]; for (let i = 0; i < 34; i++) { const x = -1.9 + (i * 37 % 100) / 100 * 3.8, z = -.85 + (i * 53 % 100) / 100 * 1.7, y = .25 + (i * 29 % 100) / 100 * 1.75 * (1 - Math.abs(x) / 3.4); if (i % 3 === 0) { const b = mesh(new THREE.SphereGeometry(.34, 10, 8), M.black, x, y, z); b.scale.y = .8; tr.add(b); } else box(tr, .5, .4, .45, mats[i % 8], x, y, z).rotation.set(i * .7, i * 1.3, i * .4); }
      return { rad: 2.9, h: 3.2, set(p) { tr.scale.y = 1 - p * .68; } }; },
    camp(g) { // a campsite: a picnic table, a pine tree and a ring of stones. The camp fire lights when the camper is set up
      box(g, 1.8, .08, .8, M.wood, -1.2, .75, 0); [1, -1].forEach(s => { box(g, 1.8, .06, .3, M.wood, -1.2, .45, s * .7); box(g, .08, .75, 1.6, M.wood, -1.2 + s * .7, .38, 0); }); cyl(g, .16, 1.2, M.bark, 1.6, .6, -1.4, 'y'); [0, 1, 2].forEach(i => g.add(mesh(new THREE.ConeGeometry(1.2 - i * .3, 1.5, 10), M.farmG, 1.6, 1.8 + i * .9, -1.4)));
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, st = mesh(new THREE.SphereGeometry(.17, 8, 6), M.gravel, 1.1 + Math.cos(a) * .55, .1, .9 + Math.sin(a) * .55); g.add(st); } [0, 1, 2].forEach(i => { const l = cyl(g, .07, .8, M.bark, 1.1, .14, .9, 'x'); l.rotation.y = i * 1.05; });
      const fl = new THREE.Group(); fl.position.set(1.1, .15, .9); g.add(fl); fl.add(mesh(new THREE.ConeGeometry(.3, .9, 8), M.amber, 0, .45, 0)); fl.add(mesh(new THREE.ConeGeometry(.16, .5, 8), M.lamp, 0, .3, 0)); fl.visible = false;
      return { rad: 2.8, h: 3.4, set(p) { fl.visible = p > .05; fl.scale.setScalar(.3 + p * .7); } }; },
    bank(g) { rbox(g, 5, 3.4, 3.6, M.concrete, 0, 1.7, -2.6, .05); [-1.8, -.6, .6, 1.8].forEach(x => cyl(g, .22, 3.0, M.white, x, 1.5, -.6, 'y')); prof(g, [[-2.9, 3.4], [0, 4.6], [2.9, 3.4]], 4.0, M.white, 0, 0, -2.6, .04).rotation.y = 0; box(g, 1.1, 2.0, .06, M.wood, 0, 1.0, -.78); box(g, 5.4, .3, 1.4, M.concrete, 0, .15, -.3); const bags = [[-.8, .5], [0, .7], [.8, .5], [-.4, 1.1], [.4, 1.1]].map(q => { const b = mesh(new THREE.SphereGeometry(.3, 10, 8), M.conew, q[0], .32, q[1]); b.scale.y = .85; g.add(b); box(g, .1, .12, .1, M.wood, q[0], .6, q[1]).userData.b = b; return b; }); const ties = g.children.filter(c => c.userData.b);
      return { rad: 3.4, h: 6, set(p) { bags.forEach((b, i) => b.visible = p < (i + 1) / 5); ties.forEach(t => t.visible = t.userData.b.visible); } }; },
    mailbox(g) { const fl = [-2.4, -1.2, 0, 1.2, 2.4].map(x => { box(g, .1, 1.1, .1, M.wood, x, .55, 0); rbox(g, .3, .28, .5, [M.blueT, M.black, M.red2, M.farmG, M.tankS][(x * 5 + 12 | 0) % 5], x, 1.2, 0, .1); const f = new THREE.Group(); f.position.set(x + .17, 1.15, .1); g.add(f); box(f, .03, .3, .05, M.red2, 0, .15, 0); box(f, .03, .12, .16, M.red2, 0, .26, .06); f.rotation.x = 1.5; return f; }); return { rad: 3, h: 3.6, set(p) { fl.forEach((f, i) => f.rotation.x = p > (i + .5) / 5 ? 0 : 1.5); } }; },
    crew(g) { // a road crew's work zone: barriers, a hole, cones and a sign that turns from red to green once they are guarded
      box(g, 2.2, .04, 2.2, M.asphalt, 0, .03, 0); cyl(g, .6, .06, M.black, 0, .05, 0, 'y'); [[-1.6, 1.3], [-1.6, -1.3], [1.6, 1.3], [1.6, -1.3], [0, 1.6], [0, -1.6]].forEach(q => PROP.cone(g, { x: q[0], z: q[1] }));
      [1, -1].forEach(sd => { box(g, 2.0, .2, .06, M.orange, 0, .9, sd * 1.9); box(g, 2.0, .2, .06, M.white, 0, .6, sd * 1.9); [-.9, .9].forEach(x => box(g, .08, 1.0, .3, M.steel, x, .5, sd * 1.9)); }); rbox(g, .5, .5, .5, M.busY, .9, .3, .5, .04); cyl(g, .05, 1.1, M.steel, -.8, .55, .4, 'y'); box(g, .5, .08, .14, M.steel, -.8, 1.1, .4);
      cyl(g, .05, 2.4, M.steel, 2.2, 1.2, 0, 'y'); const sg = box(g, .06, .8, .8, M.red2, 2.2, 2.5, 0); sg.rotation.x = Math.PI / 4; return { rad: 3.2, h: 4, set(p) { sg.material = p >= 1 ? M.green : M.red2; } }; },
    ruin(g) { // an old brick wall to knock down: it comes apart from the top, a few panels at a time
      const ps = [], post = [-3.35, 3.35].map(x => box(g, .34, 5.0, .7, M.concrete, x, 2.5, 0)); box(g, 7.0, .3, .9, M.concrete, 0, .15, 0);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const q = new THREE.Group(); q.position.set(-2.4 + c * 1.6, 1.1 + r * 1.6, 0); g.add(q); box(q, 1.57, 1.57, .5, M.brick, 0, 0, 0); box(q, 1.6, .05, .52, M.seam, 0, .78, 0); if ((r + c) % 2) box(q, .62, .74, .54, M.winDark, 0, .08, 0); ps.push([q, (2 - r) * 4 + (r % 2 ? 3 - c : c)]); }
      return { rad: 4.4, h: 6.4, set(p) { ps.forEach(q => { q[0].visible = p < (q[1] + 1) / 12; }); post.forEach(m => { m.scale.y = Math.max(.2, 1 - p * .8); m.position.y = 2.5 * m.scale.y; }); g.visible = p < 1; }, fin(T) { for (let i = 0; i < 30 && PH.n < PH.max; i++) physAdd(T.x + Math.random() * 6 - 3, .3 + Math.random() * 1.5, T.z + Math.random() * 2.4 - 1.2, -1, 1); } }; },
    slab(g) { const s = box(g, 4.4, .5, 4.4, M.concrete, 0, .25, 0); [[-1, .2], [.8, -.6]].forEach(q => { box(g, 2.2, .02, .06, M.black, q[0], .51, q[1]).rotation.y = q[1]; }); return { rad: 2.6, h: 3.5, set(p) { g.visible = p < 1; g.position.y = -p * .1; }, fin(T) { for (let i = 0; i < 26 && PH.n < PH.max; i++) physAdd(T.x + Math.random() * 3.6 - 1.8, .3 + Math.random(), T.z + Math.random() * 3.6 - 1.8, -1, 1); } }; },
    tree(g) { const s = new THREE.Group(); g.add(s); PROP.tree(s, { x: 0, z: 0 }); return { rad: 1, h: 7.5, set(p) { s.visible = p < 1; s.rotation.z = -p * 1.4; }, fin(T) { addLoad('log', T.x + 3, T.z, 0); } }; },
    track(g) { [1, -1].forEach(s => box(g, 12, .16, .1, M.steel, 0, .2, s * .72)); for (let i = -7; i <= 7; i++) box(g, .3, .12, 2.4, M.bark, i * .8, .06, 0); const r = [[-.6, 0], [.5, .3], [0, -.4], [.9, -.2], [-1, .4]].map(q => { const m = mesh(new THREE.IcosahedronGeometry(.5, 0), M.asphalt, q[0], .5, q[1]); g.add(m); return m; }); return { rad: 3, h: 3.5, set(p) { r.forEach((m, i) => m.visible = p < (i + 1) / 5); } }; },
    pond(g, ups) { const up = PROP.water(g, { x: 0, z: 0, r: 12, ducks: 3 }); if (typeof up === 'function') ups.push(up); return { rad: 12, h: 4, set() {} }; }
  };
  const LANDS = {
    site: { ground: 'dirt', pal: 0, hill: 0x8a6a48 }, quarry: { ground: 'mine', pal: 1, hill: 0x6c665e }, farm: { ground: 'grass', pal: 0, hill: 0x5f9a48 }, forest: { ground: 'forest', pal: 0, hill: 0x3f5f35 },
    snow: { ground: 'snow', pal: 2, hill: 0xf2f6fa }, beach: { ground: 'sand', pal: 3, hill: 0xdcc890 }, city: { ground: 'concrete', pal: 0, hill: 0x8f9a8a }
  };
  const WX = { sun: { sky: 'day' }, rain: { sky: 'grey', fog: [35, 150], fall: 'rain' }, snow: { sky: 'grey', fog: [30, 140], fall: 'snow' }, fog: { sky: 'grey', fog: [8, 62] }, sunset: { sky: 'dusk' }, night: { sky: 'night' } };
  function landDecor(pg, land) {
    const R = (a, b) => a + Math.random() * (b - a), ring = (n, r0, r1, f) => { for (let i = 0; i < n; i++) { const a = (i + Math.random() * .7) / n * 6.283, r = R(r0, r1), x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(z + 16) < 5 || (r1 < YR && slots.some(q => Math.hypot(q[0] - x, q[1] - z) < 11))) continue; f(x, z, i); } };
    const hm = new THREE.MeshStandardMaterial({ color: lin(LANDS[land].hill), roughness: 1, metalness: 0, envMapIntensity: .2 });
    ring(17, 108 + YE, 122 + YE, (x, z, i) => { const m = mesh(new THREE.SphereGeometry(1, 20, 12), hm, x, -2, z); m.scale.set(R(30, 46), R(12, land === 'quarry' || land === 'snow' ? 38 : 23), R(24, 36)); m.castShadow = false; pg.add(m); });
    if (land === 'site') { [[26, -11], [-20, 3], [34, 24]].forEach(q => PROP.bricks(pg, { x: q[0], z: q[1] })); PROP.pipe(pg, { x: -24, z: -4, ry: .5 }); PROP.house(pg, { x: -6, z: -26 }); PROP.house(pg, { x: 8, z: -26, alt: 1 }); PROP.tree(pg, { x: 22, z: -24 }); PROP.tree(pg, { x: -24, z: -26 }); [[-78, -34], [70, 32], [-14, 78]].forEach(q => PROP.bricks(pg, { x: q[0], z: q[1] })); PROP.pipe(pg, { x: 82, z: -30, ry: -.6 }); PROP.pipe(pg, { x: -80, z: 8, ry: 1.2 }); PROP.tower(pg, { x: -40, z: -108 }); PROP.house(pg, { x: 30, z: -109 }); PROP.house(pg, { x: 46, z: -103, alt: 1 }); ring(12, 76, 95, (x, z) => { if (Math.abs(z - 56) > 6) PROP.tree(pg, { x, z }); }); }
    if (land === 'quarry') { const bm = [0x7b766e, 0x6c665e, 0x8d8a84].map(c => new THREE.MeshStandardMaterial({ color: lin(c), roughness: 1, metalness: 0, flatShading: true, envMapIntensity: .25 })); ring(26, 97, 103, (x, z, i) => { if (Math.abs(z - 56) < 7) return; const m = mesh(new THREE.IcosahedronGeometry(1, 0), bm[i % 3], x, .5, z); m.scale.set(R(1.6, 3.4), R(1.2, 2.8), R(1.6, 3)); m.rotation.y = R(0, 6); pg.add(m); }); }
    if (land === 'farm') { PROP.barn(pg, { x: -12, z: -30, ry: .3 }); PROP.fence(pg, { z: -22 }); ring(9, 42, 60, (x, z) => PROP.tree(pg, { x, z })); ring(16, 70, 96, (x, z) => PROP.tree(pg, { x, z })); PROP.barn(pg, { x: 84, z: -34, ry: -.5 }); PROP.fence(pg, { z: 58 }); PROP.house(pg, { x: 12, z: -28 }); }
    if (land === 'forest') { ring(18, 36, 46, (x, z) => PROP.pine(pg, { x, z, s: R(1.1, 1.7) })); ring(20, 58, 74, (x, z) => PROP.pine(pg, { x, z, s: R(1.3, 2) })); ring(26, 82, 97, (x, z) => PROP.pine(pg, { x, z, s: R(1.3, 2.1) })); PROP.logpile(pg, { x: -22, z: -6, ry: .3 }); PROP.logpile(pg, { x: 74, z: -30, ry: -.5 }); PROP.logpile(pg, { x: -56, z: 50, ry: 1 }); }
    if (land === 'snow') { ring(16, 38, 50, (x, z) => PROP.pine(pg, { x, z, s: R(1.1, 1.7), snow: 1 })); ring(16, 58, 74, (x, z) => PROP.pine(pg, { x, z, s: R(1.3, 2), snow: 1 })); ring(20, 82, 97, (x, z) => PROP.pine(pg, { x, z, s: R(1.3, 2.1), snow: 1 })); PROP.house(pg, { x: 24, z: -27 }); PROP.house(pg, { x: -6, z: -26 }); PROP.house(pg, { x: 8, z: -26, alt: 1 }); }
    if (land === 'beach') { PROP.sea(pg, { z: -44 - YE, noship: 1, w: 320, d: 120 }); ring(7, 42, 56, (x, z) => { if (z > -36) PROP.tree(pg, { x, z }); }); ring(16, 68, 95, (x, z) => { if (z > -70) PROP.tree(pg, { x, z }); }); PROP.house(pg, { x: 30, z: -26, alt: 1 }); }
    if (land === 'city') { for (let i = -3; i <= 3; i++) { PROP.house(pg, { x: i * 11, z: -26, alt: i & 1 }); if (i % 2 === 0) PROP.tower(pg, { x: i * 13, z: -42 }); PROP.pole(pg, { x: i * 14 + 5, z: -20.5, lamp: 1, lit: 1 }); } ring(6, 44, 54, (x, z) => { if (z > -16) PROP.tree(pg, { x, z }); }); [-70, -58, 58, 70].forEach((x, i) => { PROP.house(pg, { x, z: -26, alt: i & 1 }); PROP.pole(pg, { x: x + 5, z: -20.5, lamp: 1, lit: 1 }); }); [[-54, 101], [-18, 113], [18, 114], [54, 101]].forEach(q => PROP.tower(pg, { x: q[0], z: q[1] })); }
  }
  const slots = [[36, 18], [-36, 22], [2, 40], [52, -44], [-50, -46], [62, 6], [-62, 26], [30, 72]]; // where the jobs are put out
  const YR = 100, YE = YR - 60; // how far out from the middle he can drive, and how much farther that is than the first yards
  function edgeWall(pg, land) { // the yard ends at a circle YR metres out. Something that belongs to the place stands just past it, so the edge can be seen: trees, rocks, a fence, a wall
    const RW = 66 + YE, C = 2 * Math.PI * RW, rnd = (a, b) => a + Math.random() * (b - a), open = (x, z) => Math.abs(z + 16) < 5.5 || (RAIL && Math.abs(z - RAIL.z) < 3.5) || (land === 'beach' && z < -40 - YE);
    const spots = (step, r, jit) => { const out = [], n = Math.round(C / step); for (let i = 0; i < n; i++) { const a = (i + (jit ? rnd(-.3, .3) : 0)) / n * 6.2832, rr = r + YE + (jit ? rnd(-jit, jit) : 0), x = Math.cos(a) * rr, z = Math.sin(a) * rr; if (!open(x, z)) out.push({ x, z, a, ry: -(a + Math.PI / 2) }); } return out; };
    const inst = (geo, mat, list, f) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D(), col = new THREE.Color(); list.forEach((q, i) => { d.position.set(q.x, 0, q.z); d.rotation.set(0, q.ry, 0); d.scale.set(1, 1, 1); const c = f(d, q, i); d.updateMatrix(); im.setMatrixAt(i, d.matrix); if (c != null) im.setColorAt(i, col.set(lin(c))); }); im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; pg.add(im); };
    const flat = c => new THREE.MeshStandardMaterial({ color: c == null ? 0xffffff : lin(c), roughness: 1, metalness: 0, flatShading: true, envMapIntensity: .25 });
    const pines = (rows, snowy) => rows.forEach(r => { const L = spots(3.3, r, 1.2); L.forEach(q => { q.k = rnd(1.2, 1.9); }); inst(new THREE.CylinderGeometry(.2, .26, 1.6, 8), M.bark, L, (d, q) => { d.position.y = .8 * q.k; d.scale.setScalar(q.k); });
      [[2.2, 1.5, 2.6], [3.6, 1.15, 2.3], [4.8, .8, 1.9]].forEach((p, j) => { inst(new THREE.ConeGeometry(p[1], p[2], 9), flat(), L, (d, q, i) => { d.position.y = p[0] * q.k; d.scale.setScalar(q.k); return [0x1f6b35, 0x25753c, 0x1a5c2e][i % 3]; }); if (snowy) inst(new THREE.ConeGeometry(p[1] * .72, p[2] * .5, 9), M.snow, L, (d, q) => { d.position.y = (p[0] + p[2] * .27) * q.k; d.scale.setScalar(q.k); }); }); });
    const lumps = (step, r, jit, size, cols, geo) => inst(geo || new THREE.IcosahedronGeometry(1, 0), flat(), spots(step, r, jit), (d, q, i) => { const k = rnd(.8, 1.25); d.scale.set(size[0] * k, size[1] * rnd(.75, 1.3), size[2] * k); d.position.y = size[1] * .3; d.rotation.set(rnd(-.3, .3), rnd(0, 6.28), rnd(-.3, .3)); return cols[i % cols.length]; });
    const own = m => { const c = m.clone(); c.color.set(0xffffff); return c; }; // a tinted row needs its own material: this three.js cannot share one between tinted and plain rows
    const rail = (step, r, y, h, t, mat, f) => inst(new THREE.BoxGeometry(step * 1.02, h, t), f ? own(mat) : mat, spots(step, r), (d, q, i) => { d.position.y = y; return f ? f(i) : null; });
    const posts = (step, r, h, w, mat) => inst(new THREE.BoxGeometry(w, h, w), mat, spots(step, r), d => { d.position.y = h / 2; });
    if (land === 'forest') pines([65, 68.2, 71.5]);
    else if (land === 'snow') { lumps(2.6, 65.5, .6, [2.6, 1.7, 2.0], [0xf7fafc, 0xeaf1f7, 0xffffff], new THREE.IcosahedronGeometry(1, 1)); pines([69, 72.5], true); }
    else if (land === 'quarry') { lumps(2.3, 67, 1.0, [2.3, 2.9, 2.1], [0x7b766e, 0x6c665e, 0x8d8a84, 0x5f5a54]); lumps(2.9, 64.6, .5, [1.2, 1.0, 1.1], [0x8d8a84, 0x77726b]); lumps(3.4, 69.5, .8, [3.0, 4.2, 2.6], [0x6c665e, 0x5f5a54, 0x7b766e]); }
    else if (land === 'farm') { lumps(2.0, 66.6, .3, [1.5, 1.5, 1.2], [0x3f8a3a, 0x4b9a44, 0x357a33], new THREE.IcosahedronGeometry(1, 1)); posts(2.6, 64.8, 1.3, .16, M.wood); rail(2.6, 64.8, 1.05, .12, .06, M.wood); rail(2.6, 64.8, .6, .12, .06, M.wood); }
    else if (land === 'beach') { lumps(3.2, 67, .8, [3.2, 1.3, 2.4], [0xe3cf96, 0xdcc890, 0xead9a6], new THREE.IcosahedronGeometry(1, 1)); posts(3.0, 64.6, 1.2, .16, M.wood); rail(3.0, 64.6, .95, .06, .06, M.conew); inst(new THREE.ConeGeometry(.5, 1.3, 5), flat(), spots(1.9, 66.6, 1.0), (d, q, i) => { d.position.y = 1.1 + rnd(0, .4); d.scale.set(1, rnd(.8, 1.3), .5); return [0x8aa35a, 0x9bb268, 0x7a9450][i % 3]; }); }
    else if (land === 'city') { rail(3.0, 65, 1.1, 2.2, .4, M.brick, i => [0xa8452f, 0x9c3f2b, 0xb04b34][i % 3]); rail(3.0, 65, 2.27, .14, .56, M.concrete); inst(new THREE.BoxGeometry(.6, 2.6, .6), M.brick, spots(12, 65), d => { d.position.y = 1.3; }); inst(new THREE.BoxGeometry(.74, .16, .74), M.concrete, spots(12, 65), d => { d.position.y = 2.68; }); }
    else { rail(2.6, 65, .45, .9, .5, M.concrete); const net = new THREE.MeshStandardMaterial({ color: lin(0xf26a1b), roughness: .8, metalness: 0, transparent: true, opacity: .62, side: THREE.DoubleSide }); rail(2.6, 65, 1.5, 1.1, .03, net); posts(2.6, 65, 2.1, .08, M.steel); rail(2.6, 65, 2.08, .08, .08, M.steel); rail(5.2, 64.72, .62, .22, .03, M.white, i => i % 2 ? 0xf26a1b : 0xf1efe9); }
  }
  function fallInit(kind) { // rain or snow that stays around the truck wherever it drives
    const rain = kind === 'rain', n = rain ? 900 : 650, B = 64, Hh = 26, pos = new Float32Array(n * (rain ? 6 : 3)), seed = new Float32Array(n * 4); for (let i = 0; i < n; i++) { seed[i * 4] = Math.random() * B; seed[i * 4 + 1] = Math.random() * Hh; seed[i * 4 + 2] = Math.random() * B; seed[i * 4 + 3] = rain ? 20 + Math.random() * 8 : 2.2 + Math.random() * 1.6; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const o = rain ? new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xcfe2f0, transparent: true, opacity: .5 })) : new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: .3, transparent: true, opacity: .95 })); o.frustumCulled = false; stage.add(o);
    const md = (v, m) => ((v % m) + m) % m;
    return (time, cx, cz) => { for (let i = 0; i < n; i++) { const s = i * 4, x = cx + md(seed[s] - cx, B) - B / 2 + (rain ? 0 : Math.sin(time * .8 + i) * .5), z = cz + md(seed[s + 2] - cz, B) - B / 2, y = Hh - md(seed[s + 1] + time * seed[s + 3], Hh);
        if (rain) { pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z; pos[i * 6 + 3] = x + .12; pos[i * 6 + 4] = y + .8; pos[i * 6 + 5] = z; } else { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; } } geo.attributes.position.needsUpdate = true; };
  }
  function addLoad(k, x, z, i) { const g = new THREE.Group(); stage.add(g); const d = LOADS[k](g, i || 0), L = { g, k, h: d.h, len: d.len, x, z, y: 0, hd: 0, held: null, on: null }; g.position.set(x, 0, z); pl.loads.push(L); return L; }
  function addField(k, cx, cz) { // loose things to sweep, vacuum or harvest
    const n = k === 'wheat' ? 330 : k === 'leaves' ? 130 : k === 'branch' ? 70 : 90, geo = k === 'wheat' ? new THREE.BoxGeometry(.16, 1.1, .16) : k === 'branch' ? new THREE.BoxGeometry(1.3, .12, .12) : k === 'leaves' ? new THREE.BoxGeometry(.3, .04, .22) : new THREE.BoxGeometry(.3, .2, .24);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: .2 }), n); m.instanceColor = new THREE.BufferAttribute(new Float32Array(n * 3), 3); m.castShadow = true; m.frustumCulled = false; stage.add(m);
    const cols = k === 'wheat' ? [0xd9b44a, 0xc9a43c, 0xe3c35c] : k === 'leaves' ? [0xc8622a, 0xd9982e, 0x8a4a22] : k === 'branch' ? [0x5a3d25, 0x6b4a2c, 0x3f7a35, 0x4a3320] : [0xffffff, 0x2e86c1, 0xd23b2e, 0xf6b416, 0x6c6c6c], it = [];
    for (let i = 0; i < n; i++) { const x = k === 'wheat' ? cx - 12 + (i % 30) * .8 + Math.random() * .3 : cx + Math.random() * 26 - 13, z = k === 'wheat' ? cz - 4.4 + Math.floor(i / 30) * .8 + Math.random() * .3 : cz + Math.random() * 18 - 9; it.push([x, z, 1]);
      _o.position.set(x, k === 'wheat' ? .55 : .1, z); _o.rotation.set(0, Math.random() * 3, 0); _o.scale.setScalar(1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); m.setColorAt(i, lin(cols[i % cols.length])); }
    m.instanceColor.needsUpdate = true; pl.fields.push({ k, m, it });
  }
  function worldStep(dt, time, u) {
    const W = pl, id = u.t.bid, P = partMap(u), sp = Math.abs(u.v);
    // paths, furrows, fresh road
    const tr = TRAIL[id]; if (tr && (!tr.on || tr.on(P)) && (!tr.fwd || u.v > 0)) { const q = ahead(u, tr.x), far = u.ls ? Math.hypot(q[0] - u.ls[0], q[1] - u.ls[1]) : 99, w = typeof tr.w === 'function' ? tr.w(P) : tr.w;
      if (tr.stamp ? (sp < .4 && far > 2.6) : (sp > .2 && far > .5)) { const T = W.trail, i = T.n % 1500; _o.position.set(q[0], .035 + i * 2e-5, q[1]); _o.rotation.set(0, u.h, 0); _o.scale.set(tr.stamp ? w : .85, 1, w); _o.updateMatrix(); T.m.setMatrixAt(i, _o.matrix); T.m.setColorAt(i, lin(tr.c)); T.n++; T.m.count = Math.min(T.n, 1500); T.m.instanceMatrix.needsUpdate = true; T.m.instanceColor.needsUpdate = true; u.ls = q; W.stat.trail++;
        if (tr.stamp) { for (let k = 0; k < 7 && PH.n < PH.max; k++) physAdd(q[0] + Math.random() * 1.6 - .8, .3, q[1] + Math.random() * 1.6 - .8, -1, W.pal); W.dings++; } } }
    // sweeping, vacuuming, harvesting
    const co = COLLECT[id]; if (co && co.on(P)) { const q = ahead(u, co.x); W.fields.forEach(F => { if (F.k !== co.k) return; let ch = 0; F.it.forEach((it, i) => { if (it[2] && Math.hypot(it[0] - q[0], it[1] - q[1]) < co.r) { it[2] = 0; _o.position.set(0, -5, 0); _o.scale.setScalar(.001); _o.updateMatrix(); F.m.setMatrixAt(i, _o.matrix); ch++; } }); if (ch) { F.m.instanceMatrix.needsUpdate = true; W.stat.collect += ch; if (Math.floor(W.stat.collect / 12) > Math.floor((W.stat.collect - ch) / 12)) W.dings++; } }); }
    // jobs at a place: fires, bus stops, the fuel tank and so on
    const tk = TASK[id]; u.t.g.userData.at = !!(tk && W.tg.some(T => T.k === tk.k && Math.hypot(u.x - T.x, u.z - T.z) - T.rad < tk.r)); W.tg.forEach(T => {
      if (T.cool > 0) { T.cool -= dt; if (T.cool <= 0) { T.p = 0; T.set(0); } }
      else if (tk && tk.k === T.k && Math.hypot(u.x - T.x, u.z - T.z) - T.rad < tk.r && sp < .8 && (!tk.on || tk.on(P))) { T.p = Math.min(1, T.p + dt / tk.s); T.set(T.p); if (T.p >= 1) { T.cool = 16; W.stat.done[T.k] = (W.stat.done[T.k] || 0) + 1; W.dings++; if (T.fin) T.fin(T); } }
      T.mark.visible = T.cool <= 0 && !!tk && tk.k === T.k; T.mark.position.y = T.h + Math.sin(time * 3 + T.x) * .35; T.mark.rotation.y = time * 2;
    });
    u.floatY = 0; u.floatP = 0; if (tk && tk.k === 'pond') { const T = W.tg.find(q => q.k === 'pond'); if (T && Math.hypot(u.x - T.x, u.z - T.z) < T.rad - 1.5) { u.floatY = -.8 + Math.sin(time * 1.6) * .06; u.floatP = Math.sin(time * 1.1) * .02; } }
    // loads that are being carried, or riding on a truck
    W.us.forEach(o => { if (o.hold) { const L = o.hold, q = (o === u || !L.tp) ? (L.tp = toolPt(o)) : L.tp, c = GRAB[o.t.bid]; L.x = q[0]; L.z = q[2]; L.y = Math.max(0, c.hang ? q[1] - L.h : q[1]); L.hd = o.h + (c.ry || 0);
      if (L.sn > 0) { L.sn = Math.max(0, L.sn - dt * 1.5); const e = 1 - L.sn * L.sn; L.x = L.fx + (L.x - L.fx) * e; L.y = L.fy + (L.y - L.fy) * e + Math.sin(e * Math.PI) * .6; L.z = L.fz + (L.z - L.fz) * e; } } }); // a fresh pick-up swings over to the hook
    W.us.forEach(o => { const tw = o.t.g.userData.tow; if (!tw) return; const on = !!(o.hold && (o.hold.k === 'wreck' || o.hold.k === 'bigwreck')); tw.visible = on; if (o.hold) o.hold.g.visible = !on; }); W.loads.forEach(L => { if (!L.held && !L.g.visible) L.g.visible = true; });
    if (W.gring) { const c = GRAB[u.t.bid], f = c && !u.hold ? grabFind(u, c) : null; W.gring.visible = !!(f && f.L && f.d < 40); if (W.gring.visible) { W.gring.position.set(f.L.x, f.L.y + .2, f.L.z); W.gring.scale.setScalar(Math.max(1.5, f.L.len * .42) * (1 + Math.sin(time * 4) * .06)); W.gring.material.color.setHex(f.ok ? 0x2ecc71 : 0xffd21f); } }
    W.loads.forEach(L => { if (L.on) { const o = L.on, cs = Math.cos(o.h), sn = Math.sin(o.h); L.x = o.x + L.lx * cs + L.lz * sn; L.z = o.z - L.lx * sn + L.lz * cs; L.hd = o.h + L.lh; L.y = L.ly + o.y; } L.g.position.set(L.x, L.y, L.z); L.g.rotation.y = L.hd; });
    W.us.forEach(o => { const rw = o.t.g.userData.railw; if (!rw) return; const want = o.rail ? 1 : 0; o.rwk = o.rwk == null ? want : o.rwk + Math.max(-dt * 2, Math.min(dt * 2, want - o.rwk)); rw(o.rwk); });
    W.us.forEach(o => { const sf = o.t.g.userData.stow; if (!sf) return; const mv = o === u && !u.hold && (Math.abs(u.v) > .2 || Math.abs(pl.jy) > .05); o.st = mv ? 0 : (o.st || 0) + dt; o.stw = mv ? 1 : o.st > .7 ? 0 : o.stw || 0; const k0 = o.sk || 0; o.sk = k0 + Math.max(-dt * .45, Math.min(dt * .45, o.stw - k0)); if (o.sk !== k0 || o.sk > 0) sf(o.sk); });
    W.us.forEach(o => { if (!o.ramps) return; const mv = o === u && (Math.abs(u.v) > .2 || Math.abs(pl.jy) > .05); o.rt = mv ? 0 : (o.rt || 0) + dt; const want = mv ? 0 : o.rt > .7 ? 1 : o.rk; o.rk += Math.max(-dt * 1.6, Math.min(dt * 1.6, want - o.rk)); o.ramps.forEach(r => r.rotation.z = r.userData.a * o.rk - 1.75 * (1 - o.rk)); });
    W.us.forEach(o => { const lg = o.t.g.userData.legs; if (!lg) return; const mv = o === u && (Math.abs(u.v) > .2 || Math.abs(pl.jy) > .05); o.lt = mv ? 0 : (o.lt || 0) + dt; const want = mv ? 0 : o.lt > .7 ? 1 : (o.lk == null ? 1 : o.lk); if (o.lk == null) o.lk = 1; o.lk += Math.sign(want - o.lk) * Math.min(Math.abs(want - o.lk), dt * (mv ? 2.6 : 1.1)); lg(o.lk); });
    if (W.build) buildStep(dt, time, u);
    if (W.spot) { const L = u.hold; W.spot.visible = !!L; if (L) { W.spot.position.set(L.x, .17, L.z); W.spot.scale.setScalar(Math.max(1, L.len * .3)); } }
    if (W.fall) W.fall(time, u.x, u.z);
  }
  function grabFind(u, c) { // the nearest thing this machine can pick up, and whether it is close enough (to the tool or to the machine itself)
    const q = toolPt(u), reach = c.hang ? 8.5 : 5, need = pl.build && pl.build.st < pl.build.B.steps.length ? pl.build.B.steps[pl.build.st].k : null; let best = null, bd = 1e9;
    pl.loads.forEach(L => { if (L.held || !c.k.includes(L.k)) return; let d = Math.min(Math.hypot(L.x - q[0], L.z - q[2]), Math.hypot(L.x - u.x, L.z - u.z)) - L.len / 2; if (d < 0) d = 0; const sc = d - (need && L.k === need && d < reach ? 50 : 0); if (sc < bd) { bd = sc; best = L; best._d = d; } });
    return { L: best, d: best ? best._d : 1e9, ok: !!best && best._d < reach };
  }
  function grabToggle() { // pick up the nearest load under the tool, or put the load down (onto a truck bed if one is underneath)
    const u = pl.us[pl.cur], c = GRAB[u.t.bid]; if (!c) return 0;
    if (u.hold) { const L = u.hold; u.hold = null; L.held = null; L.tp = null; L.y = 0; L.on = null; if (buildDrop(L)) { pl.stat.drop++; return 1; } pl.us.forEach(o => { const a = CARRY[o.t.bid]; if (!a || (o === u && u.t.id !== 'knuckle')) return; const l = loc(o, L.x, L.z); if (l[0] > a.x0 - .8 && l[0] < a.x1 + .8 && Math.abs(l[1]) < a.hw + 1.3) { L.on = o; L.lx = Math.min(a.x1 - .3, Math.max(a.x0 + .3, l[0])); L.lz = 0; L.ly = a.y; L.lh = 0; } }); pl.stat.drop++; return 1; }
    const f = grabFind(u, c), best = f.ok ? f.L : null;
    if (!best) return 0; best.fx = best.x; best.fy = best.y; best.fz = best.z; best.sn = 1; best.held = u; best.on = null; u.hold = best; pl.stat.grab++; return 2;
  }
  function worldInit(pg, land, wx, bid) { // put out what this crew needs so every truck has its own work to do
    const W = pl; W.tg = []; W.loads = []; W.fields = []; W.stat = { trail: 0, collect: 0, grab: 0, drop: 0, done: {} }; W.dings = 0; W.pal = LANDS[land].pal; W.snowy = land === 'snow';
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, envMapIntensity: .2 }), 1500); m.instanceColor = new THREE.BufferAttribute(new Float32Array(4500), 3); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; stage.add(m); W.trail = { m, n: 0 };
    let si = 0; const slot = () => slots[si++ % slots.length], seen = {};
    const mk = new THREE.MeshStandardMaterial({ color: lin(0xffd21f), emissive: lin(0xffb000), emissiveIntensity: .7, roughness: .5, metalness: 0 });
    const target = (k, x, z) => { const g = new THREE.Group(); g.position.set(x, 0, z); pg.add(g); const d = TG[k](g, W.ups), mark = mesh(new THREE.ConeGeometry(.6, 1.2, 4), mk, x, d.h, z); mark.rotation.x = Math.PI; mark.castShadow = false; pg.add(mark); const T = Object.assign({ k, x, z, p: 0, cool: 0, mark }, d); T.set(0); W.tg.push(T); };
    W.build = null; W.us.forEach(u => { const id = u.t.bid; if (!id) return; u.hold = null; u.ls = null; if (bid) { if (GRAB[id]) u.tool = u.t.g.userData.tool || toolNode(u.t, GRAB[id].p); return; } // on a building job only the plan's own pieces are put out
      const tk = TASK[id]; if (tk && !seen[tk.k]) { seen[tk.k] = 1; const s = slot(); if (tk.k === 'tree') [[0, 0], [5, 3], [-4, 5]].forEach(q => target('tree', s[0] + q[0], s[1] + q[1])); else target(tk.k, s[0], s[1]); }
      const gb = GRAB[id]; if (gb) { u.tool = u.t.g.userData.tool || toolNode(u.t, gb.p); const k = gb.k[0]; if (!seen['L' + k]) { seen['L' + k] = 1; const s = slot(); const n = k === 'box40' || k === 'bigwreck' ? 3 : 4, gap = k === 'box40' ? 3.4 : k === 'bigwreck' ? 4.2 : k === 'wreck' || k === 'crate' ? 2.2 : 1.6; for (let i = 0; i < n; i++) { const L = addLoad(k, s[0], s[1] + (i - (n - 1) / 2) * gap, i); } }
        if (k === 'bigwreck' && !seen.Lcrate) { seen.Lcrate = 1; const s = slot(); for (let i = 0; i < 3; i++) addLoad('crate', s[0], s[1] + (i - 1) * 2.2, i); } /* boxes for the rotator's hook */ }
      const co = COLLECT[id]; if (co && !seen['F' + co.k]) { seen['F' + co.k] = 1; const s = slot(); addField(co.k, s[0], s[1]); }
    });
    W.spot = new THREE.Mesh(new THREE.RingGeometry(.7, 1, 36), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthWrite: false, side: THREE.DoubleSide })); W.spot.rotation.x = -Math.PI / 2; W.spot.renderOrder = 4; W.spot.visible = false; pg.add(W.spot);
    W.gring = new THREE.Mesh(new THREE.RingGeometry(.82, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: .9, depthWrite: false, side: THREE.DoubleSide })); W.gring.rotation.x = -Math.PI / 2; W.gring.renderOrder = 4; W.gring.visible = false; pg.add(W.gring);
    const w = WX[wx] || WX.sun; if (w.fog) { scene.fog.near = w.fog[0]; scene.fog.far = w.fog[1]; } W.fall = w.fall ? fallInit(w.fall) : null;
  }


  /* ---------- building projects: follow the plan, one step at a time, each with the right machine ---------- */
  // step kinds: drive = work the ground by driving over the site; work = park close and run a part; place = carry pieces in with the crane
  const BUILDS = {
    house: { land: 'site', crew: ['bulldozer', 'mixer', 'crane'], at: [26, 14], zr: 7, steps: [{ t: 'bulldozer', type: 'drive', len: 14 }, { t: 'mixer', type: 'work', on: P => P.Drum > .6, r: 9, s: 4 }, { t: 'crane', type: 'place', k: 'wall', n: 2 }, { t: 'crane', type: 'place', k: 'roofp', n: 1 }],
      make(g, ups) {
        const pad = flat(new THREE.PlaneGeometry(9, 9), M.ground, 0, .03, 0); g.add(pad); const weeds = [[-2, 1], [1.5, -2], [2.6, 2.2], [-3, -2.6], [0, 3], [3.2, -.4], [-1, -1]].map(q => { const m = mesh(new THREE.ConeGeometry(.35, .9, 6), M.leafG, q[0], .45, q[1]); g.add(m); return m; });
        [[0, 3.1, 6.4, .16], [0, -3.1, 6.4, .16], [3.1, 0, .16, 6.4], [-3.1, 0, .16, 6.4]].forEach(q => box(g, q[2], .34, q[3], M.wood, q[0], .17, q[1])); const slab = box(g, 6, .3, 6, M.concrete, 0, .15, 0);
        const w1 = new THREE.Group(), w2 = new THREE.Group(), rf = new THREE.Group(), fin = new THREE.Group(); [w1, w2, rf, fin].forEach(x => g.add(x));
        box(w1, 5.6, 2.6, .2, M.wall, 0, 1.6, -2.7); box(w1, .2, 2.6, 5.6, M.wall, -2.7, 1.6, 0); box(w2, 5.6, 2.6, .2, M.wall, 0, 1.6, 2.7); box(w2, .2, 2.6, 5.6, M.wall, 2.7, 1.6, 0);
        prof(rf, [[-3.4, 2.9], [0, 4.7], [3.4, 2.9]], 6.4, M.roof, 0, 0, 0, .03);
        box(fin, 1, 1.9, .06, M.bark, -1, 1.25, 2.83); box(fin, 1.2, 1, .06, M.winLit, 1.2, 1.9, 2.83); box(fin, .06, 1, 1.2, M.winLit, 2.83, 1.9, 0); const up = PROP.worker(fin, { x: -1, z: 4.2, ry: 4.7, kid: 1, wave: 1 }); if (typeof up === 'function') ups.push(up);
        return (st, p) => { pad.visible = st > 0 || p > .05; pad.scale.setScalar(st > 0 ? 1 : Math.max(.1, p)); weeds.forEach((m, i) => m.visible = st === 0 && p < (i + 1) / 7); const sp = st > 1 ? 1 : st === 1 ? p : 0; slab.visible = sp > .02; slab.scale.y = Math.max(.02, sp); slab.position.y = .15 * sp;
          w1.visible = st > 2 || (st === 2 && p >= .5); w2.visible = st > 2; rf.visible = st > 3; fin.visible = st > 3; };
      } },
    bridge: { land: 'farm', crew: ['driller', 'mixer', 'crane'], at: [30, 16], zr: 9, steps: [{ t: 'driller', type: 'work', on: P => P.Drill > .8, r: 9, s: 3 }, { t: 'mixer', type: 'work', on: P => P.Drum > .6, r: 10, s: 4 }, { t: 'crane', type: 'place', k: 'beam', n: 3 }, { t: 'crane', type: 'place', k: 'deck', n: 2 }],
      make(g, ups) {
        g.add(flat(new THREE.PlaneGeometry(8, 46), M.water, 0, .04, 0)); const holes = [-5.5, 5.5].map(x => { const m = flat(new THREE.CircleGeometry(.9, 18), M.hole, x, .06, 0); g.add(m); return m; }), piers = [-5.5, 5.5].map(x => box(g, 1.4, 2.3, 3.6, M.concrete, x, 1.15, 0));
        const beams = [-1.1, 0, 1.1].map(z => { const b = new THREE.Group(); g.add(b); box(b, 13, .08, .4, M.red2, 0, 2.34, z); box(b, 13, .34, .08, M.red2, 0, 2.55, z); box(b, 13, .08, .4, M.red2, 0, 2.76, z); return b; }), decks = [-3.3, 3.3].map(x => box(g, 6.6, .22, 3.8, M.asphalt, x, 2.92, 0));
        const fin = new THREE.Group(); g.add(fin); [1.8, -1.8].forEach(z => { box(fin, 13.2, .1, .1, M.steel, 0, 3.75, z); for (let i = -6; i <= 6; i += 2) box(fin, .1, .75, .1, M.steel, i, 3.4, z); });
        [1, -1].forEach(sd => { const r = box(fin, 7.6, .22, 3.8, M.asphalt, sd * 10.2, 1.5, 0); r.rotation.z = -sd * .405; }); const c = car(fin, 0, 0, 0, M.carA); c.scale.setScalar(1.4);
        ups.push(time => { if (!fin.visible) return; const x = Math.sin(time * .45) * 13.4, ax = Math.abs(x); c.position.set(x, ax < 6.6 ? 3.03 : Math.max(0, 3.03 * (1 - (ax - 6.6) / 7)), 0); c.rotation.y = Math.cos(time * .45) > 0 ? 0 : Math.PI; c.rotation.z = ax < 6.6 ? 0 : (x > 0 ? -1 : 1) * .405 * (Math.cos(time * .45) > 0 ? 1 : -1); });
        return (st, p) => { holes.forEach(m => { m.visible = st === 0 && p > .1; m.scale.setScalar(Math.max(.1, p)); }); const pp = st > 1 ? 1 : st === 1 ? p : 0; piers.forEach(m => { m.visible = pp > .02; m.scale.y = Math.max(.02, pp); m.position.y = 1.15 * pp; });
          beams.forEach((b, i) => b.visible = st > 2 || (st === 2 && p >= (i + 1) / 3 - .01)); decks.forEach((d, i) => d.visible = st > 3 || (st === 3 && p >= (i + 1) / 2 - .01)); fin.visible = st > 3; };
      } },
    road: { land: 'city', crew: ['grader', 'paver', 'roller'], at: [24, 16], zr: 0, zx: 15, zz: 4.5, steps: [{ t: 'grader', type: 'drive', on: P => P.Blade < .4, len: 24 }, { t: 'paver', type: 'drive', len: 24 }, { t: 'roller', type: 'drive', len: 24 }],
      make(g, ups) {
        const strip = (mat, y) => { const m = flat(new THREE.PlaneGeometry(28, 6.4).translate(14, 0, 0), mat, -14, y, 0); g.add(m); return m; }, a = strip(M.ground, .05), b = strip(M.asphalt, .07), c = strip(M.wet, .09);
        [[-14, 3.6], [-14, -3.6], [14, 3.6], [14, -3.6]].forEach(q => PROP.cone(g, { x: q[0], z: q[1] })); const fin = new THREE.Group(); g.add(fin); for (let i = -12; i <= 12; i += 4) fin.add(flat(new THREE.PlaneGeometry(2, .22), M.whiteLine, i, .11, 0));
        const c1 = car(fin, 0, 0, 1.5, M.carB), c2 = car(fin, 0, 0, -1.5, M.red2); c1.scale.setScalar(1.4); c2.scale.setScalar(1.4); c2.rotation.y = Math.PI; ups.push(time => { if (fin.visible) { c1.position.x = ((time * 5) % 26) - 13; c2.position.x = 13 - ((time * 4 + 9) % 26); } });
        return (st, p) => { const f = (m, i) => { const v = st > i ? 1 : st === i ? p : 0; m.visible = v > .02; m.scale.x = Math.max(.02, v); }; f(a, 0); f(b, 1); f(c, 2); fin.visible = st > 2; };
      } },
    pool: { land: 'site', crew: ['excavator', 'pump', 'water'], at: [26, 14], zr: 8, steps: [{ t: 'excavator', type: 'work', r: 10, s: 4 }, { t: 'pump', type: 'work', r: 11, s: 4 }, { t: 'water', type: 'work', on: P => P.Spray > .5, r: 10, s: 4 }],
      make(g, ups) {
        g.add(flat(new THREE.PlaneGeometry(12, 9), M.ground, 0, .03, 0)); const hole = flat(new THREE.PlaneGeometry(8, 5), M.hole, 0, .05, 0); g.add(hole); const pile = mesh(new THREE.SphereGeometry(1, 14, 10), M.dirt, -7, 0, 0); g.add(pile);
        const shell = new THREE.Group(); g.add(shell); [[0, 2.65, 8.6, .3], [0, -2.65, 8.6, .3], [4.15, 0, .3, 5], [-4.15, 0, .3, 5]].forEach(q => box(shell, q[2], .5, q[3], M.concrete, q[0], .25, q[1])); shell.add(flat(new THREE.PlaneGeometry(8, 5), M.blueT, 0, .07, 0));
        const water = flat(new THREE.PlaneGeometry(8, 5), M.water, 0, .1, 0); g.add(water); const fin = new THREE.Group(); g.add(fin); box(fin, 2.4, .1, .6, M.white, -4.4, 1.0, 0); box(fin, .2, 1.0, .5, M.steel, -5.2, .5, 0); [.3, -.3].forEach(z => { cyl(fin, .04, 1.3, M.chrome, 4.3, .65, 1.2 + z, 'y'); });
        cyl(fin, .05, 2.4, M.steel, 5.6, 1.2, -3.2, 'y'); fin.add(mesh(new THREE.ConeGeometry(1.5, .7, 10), M.red2, 5.6, 2.6, -3.2)); box(fin, 1.6, .1, .6, M.blueC, 5.6, .3, -2.2); const ball = mesh(new THREE.SphereGeometry(.35, 14, 10), M.yellow, 1, .6, .5); fin.add(ball);
        const up = PROP.worker(fin, { x: 6, z: 2.2, ry: 4.2, kid: 1, wave: 1 }); if (typeof up === 'function') ups.push(up); ups.push(time => { if (fin.visible) { ball.position.set(1 + Math.sin(time * .5) * 2, .58 + Math.sin(time * 2) * .04, Math.cos(time * .4) * 1.2); } });
        return (st, p) => { const d = st > 0 ? 1 : p; hole.visible = d > .03; hole.scale.set(Math.max(.05, d), Math.max(.05, d), 1); pile.visible = d > .05; pile.scale.set(2 * d + .01, 1.3 * d + .01, 2 * d + .01); const s2 = st > 1 ? 1 : st === 1 ? p : 0; shell.visible = s2 > .02; shell.scale.y = Math.max(.02, s2);
          const s3 = st > 2 ? 1 : st === 2 ? p : 0; water.visible = s3 > .02; water.position.y = .1 + .3 * s3; fin.visible = st > 2; };
      } },
    pipe: { land: 'city', crew: ['trencher', 'pipelayer', 'backhoe'], at: [24, 16], zr: 0, zx: 13, zz: 4.5, steps: [{ t: 'trencher', type: 'drive', len: 20 }, { t: 'pipelayer', type: 'place', k: 'pipe', n: 3 }, { t: 'backhoe', type: 'drive', len: 20 }],
      make(g, ups) {
        const strip = (mat, y, w) => { const m = flat(new THREE.PlaneGeometry(24, w).translate(12, 0, 0), mat, -12, y, 0); g.add(m); return m; }, tr = strip(M.hole, .05, 2.4), cover = strip(M.ground, .14, 2.8); const ridge = box(g, 24, .5, .9, M.dirt, 0, .25, 2.2);
        const pipes = [-8, 0, 8].map(x => { const q = new THREE.Group(); g.add(q); cyl(q, .5, 7.8, M.concrete, x, .3, 0, 'x'); cyl(q, .56, .3, M.gravel, x + 3.9, .3, 0, 'x'); return q; });
        const fin = new THREE.Group(); g.add(fin); cyl(fin, .2, .9, M.red2, 10, .45, 2.6, 'y'); cyl(fin, .26, .14, M.red2, 10, .95, 2.6, 'y'); cyl(fin, .1, .5, M.red2, 10, .6, 2.6); const jet = mesh(new THREE.ConeGeometry(.5, 2.2, 10), M.water, 10, 2.0, 2.6); fin.add(jet); const up = PROP.worker(fin, { x: 7.5, z: 3.4, ry: 1.2, wave: 1 }); if (typeof up === 'function') ups.push(up);
        ups.push(time => { if (fin.visible) jet.scale.set(1 + Math.sin(time * 9) * .08, 1 + Math.sin(time * 6) * .1, 1 + Math.cos(time * 8) * .08); });
        return (st, p) => { const a = st > 0 ? 1 : p; tr.visible = a > .02; tr.scale.x = Math.max(.02, a); ridge.visible = a > .05 && st < 3; ridge.scale.x = Math.max(.02, st > 1 ? (st === 2 ? 1 - p : 0) + .001 : a); pipes.forEach((q, i) => q.visible = (st > 1 || (st === 1 && p >= (i + 1) / 3 - .01)) && !(st > 2));
          const c = st > 2 ? 1 : st === 2 ? p : 0; cover.visible = c > .02; cover.scale.x = Math.max(.02, c); fin.visible = st > 2; };
      } },
    turbine: { land: 'farm', crew: ['driller', 'mixer', 'megacrane'], at: [30, 16], zr: 9, steps: [{ t: 'driller', type: 'work', on: P => P.Drill > .8, r: 9, s: 3 }, { t: 'mixer', type: 'work', on: P => P.Drum > .6, r: 10, s: 4 }, { t: 'megacrane', type: 'place', k: 'tower', n: 2 }, { t: 'megacrane', type: 'place', k: 'rotor', n: 1 }],
      make(g, ups) {
        const hole = flat(new THREE.CircleGeometry(1.6, 22), M.hole, 0, .06, 0); g.add(hole); const base = cyl(g, 2.6, .5, M.concrete, 0, .25, 0, 'y'); const t1 = cyl(g, .85, 7, M.white, 0, 4.0, 0, 'y', .78), t2 = cyl(g, .78, 7, M.white, 0, 11.0, 0, 'y', .62);
        const top = new THREE.Group(); top.position.set(0, 14.9, 0); g.add(top); rbox(top, 2.6, 1.0, 1.0, M.white, -.3, 0, 0, .2); const rot = new THREE.Group(); rot.position.set(1.2, 0, 0); top.add(rot); rot.add(mesh(new THREE.SphereGeometry(.55, 14, 10), M.white, 0, 0, 0)); for (let i = 0; i < 3; i++) { const b = new THREE.Group(); b.rotation.x = i * 2.094; rot.add(b); prof(b, [[0, 0], [.5, .5], [.3, 6.4], [0, 6.6], [-.2, .5]], .12, M.white, 0, 0, 0, .02).rotation.y = Math.PI / 2; }
        const fin = new THREE.Group(); g.add(fin); const up = PROP.worker(fin, { x: 3.2, z: 2.6, ry: 4.4, wave: 1 }); if (typeof up === 'function') ups.push(up); box(fin, .9, 1.2, .5, M.steel, -2.2, .6, 1.6);
        ups.push(time => { if (fin.visible) rot.rotation.x = time * 1.1; });
        return (st, p) => { hole.visible = st === 0 && p > .1; hole.scale.set(Math.max(.1, p), Math.max(.1, p), 1); const b = st > 1 ? 1 : st === 1 ? p : 0; base.visible = b > .02; base.scale.y = Math.max(.02, b); base.position.y = .25 * b; t1.visible = st > 2 || (st === 2 && p >= .49); t2.visible = st > 2; top.visible = fin.visible = st > 3; };
      } },
    repave: { land: 'city', crew: ['miller', 'sweeper', 'linepainter'], at: [24, 16], zr: 0, zx: 15, zz: 4.5, steps: [{ t: 'miller', type: 'drive', on: P => P.Drum < .5, len: 24 }, { t: 'sweeper', type: 'drive', on: P => P.Brush > .5, len: 24 }, { t: 'linepainter', type: 'drive', on: P => P.Paint > .5, len: 24 }],
      make(g, ups) {
        const strip = (mat, y) => { const m = flat(new THREE.PlaneGeometry(28, 6.4).translate(14, 0, 0), mat, -14, y, 0); g.add(m); return m; }, old = strip(M.concrete, .04), a = strip(M.gravel, .06), b = strip(M.asphalt, .08); const cracks = new THREE.Group(); g.add(cracks);
        [[-9, 1, .5], [-4, -1.6, -.7], [1, .8, 1.1], [6, -1, .3], [10, 1.8, -.9], [-11, -2, 1.3], [3, 2.2, -.4]].forEach(q => { const c = flat(new THREE.PlaneGeometry(2.6, .12), M.hole, q[0], .05, q[1]); c.rotation.z = q[2]; cracks.add(c); }); [[-6, 0], [8, -1.8]].forEach(q => cracks.add(flat(new THREE.CircleGeometry(.6, 10), M.hole, q[0], .05, q[1])));
        [[-14, 3.6], [-14, -3.6], [14, 3.6], [14, -3.6]].forEach(q => PROP.cone(g, { x: q[0], z: q[1] })); const lines = []; for (let i = -12; i <= 12; i += 4) { const l = flat(new THREE.PlaneGeometry(2, .22), M.yellow, i, .1, 0); g.add(l); lines.push(l); } const edge = [3, -3].map(z => { const e = flat(new THREE.PlaneGeometry(28, .16).translate(14, 0, 0), M.whiteLine, -14, .1, z); g.add(e); return e; });
        const fin = new THREE.Group(); g.add(fin); const c1 = car(fin, 0, 0, 1.5, M.carA), c2 = car(fin, 0, 0, -1.5, M.carC); c1.scale.setScalar(1.4); c2.scale.setScalar(1.4); c2.rotation.y = Math.PI; ups.push(time => { if (fin.visible) { c1.position.x = ((time * 5) % 26) - 13; c2.position.x = 13 - ((time * 4 + 9) % 26); } });
        return (st, p) => { const f = (m, i) => { const v = st > i ? 1 : st === i ? p : 0; m.visible = v > .02; m.scale.x = Math.max(.02, v); return v; }; const v0 = f(a, 0); f(b, 1); cracks.visible = v0 < .98; const v2 = st > 2 ? 1 : st === 2 ? p : 0; lines.forEach((l, i) => l.visible = v2 >= (i + 1) / 7 - .01); edge.forEach(e => { e.visible = v2 > .02; e.scale.x = Math.max(.02, v2); }); fin.visible = st > 2; };
      } },
    cabin: { land: 'forest', crew: ['feller', 'forwarder', 'knuckle'], at: [26, 14], zr: 8, steps: [{ t: 'feller', type: 'work', r: 11, s: 4 }, { t: 'forwarder', type: 'place', k: 'log', n: 3 }, { t: 'knuckle', type: 'place', k: 'roofp', n: 1 }],
      make(g, ups) {
        const pines = [[-5.5, -4], [-6.5, 0], [-5.5, 4]].map(q => { const t = new THREE.Group(); g.add(t); PROP.pine(t, { x: q[0], z: q[1], s: 1.5 }); return t; }), stumps = [[-5.5, -4], [-6.5, 0], [-5.5, 4]].map(q => cyl(g, .34, .5, M.bark, q[0], .25, q[1], 'y'));
        g.add(flat(new THREE.PlaneGeometry(8, 8), M.ground, 0, .03, 0)); const tiers = [0, 1, 2].map(i => { const t = new THREE.Group(); g.add(t); [0, 1].forEach(j => { const y = .36 + (i * 2 + j) * .62; [2.6, -2.6].forEach(z => { cyl(t, .32, 6.2, M.bark, 0, y, z, 'x'); cyl(t, .26, 6.22, M.wood, 0, y, z, 'x'); }); [2.6, -2.6].forEach(x => { cyl(t, .32, 6.2, M.bark, x, y + .3, 0); cyl(t, .26, 6.22, M.wood, x, y + .3, 0); }); }); return t; });
        const rf = new THREE.Group(); rf.position.y = 1.15; g.add(rf); prof(rf, [[-3.6, 2.9], [0, 4.9], [3.6, 2.9]], 6.8, M.roof, 0, 0, 0, .03);
        const fin = new THREE.Group(); g.add(fin); box(fin, 1.1, 2.0, .1, M.bark, -1, 1.2, 2.95); box(fin, 1.2, 1.0, .1, M.winLit, 1.3, 2.2, 2.95); box(fin, .7, 1.8, .7, M.brick, 1.8, 5.6, -1.2); const puffs = [0, 1, 2].map(i => { const m = mesh(new THREE.SphereGeometry(.4, 10, 8), M.foam, 1.8, 6.8, -1.2); fin.add(m); return m; });
        const up = PROP.worker(fin, { x: -1, z: 4.4, ry: 4.7, wave: 1 }); if (typeof up === 'function') ups.push(up); ups.push(time => { if (fin.visible) puffs.forEach((m, i) => { const k = (time * .35 + i / 3) % 1; m.position.set(1.8 + k * .8, 6.7 + k * 2.6, -1.2); m.scale.setScalar(.6 + k); }); });
        return (st, p) => { pines.forEach((t, i) => { const gone = st > 0 || p >= (i + 1) / 3 - .01; t.visible = !gone; stumps[i].visible = gone; }); tiers.forEach((t, i) => t.visible = st > 1 || (st === 1 && p >= (i + 1) / 3 - .01)); rf.visible = fin.visible = st > 2; };
      } },
    runway: { land: 'snow', crew: ['snowblower', 'plow', 'deicer'], at: [22, 18], zr: 0, zx: 15, zz: 5, steps: [{ t: 'snowblower', type: 'drive', on: P => P.Blower > .5, len: 26 }, { t: 'plow', type: 'drive', len: 26 }, { t: 'deicer', type: 'work', on: P => P.Spray > .5, r: 22, s: 4 }],
      make(g, ups) {
        g.add(flat(new THREE.PlaneGeometry(30, 9), M.asphalt, 0, .04, 0)); for (let i = -12; i <= 12; i += 4) g.add(flat(new THREE.PlaneGeometry(2.2, .3), M.whiteLine, i, .06, 0)); const deep = mesh(new THREE.BoxGeometry(30, .55, 9).translate(-15, 0, 0), M.snow, 15, .3, 0); deep.castShadow = false; g.add(deep); const slush = flat(new THREE.PlaneGeometry(30, 9).translate(-15, 0, 0), M.foam, 15, .09, 0); g.add(slush);
        const pw = new THREE.Group(); pw.position.set(0, 0, -15); g.add(pw); PROP.plane(pw, { x: 0, z: 0, ry: 0 }); const ice = [[-4, 3.8, 6], [-4, 3.8, -6], [-2, 3.8, 9], [-2, 3.8, -9], [3, 6.1, 0], [-6, 6.1, 0], [8, 6, 0]].map(q => { const m = mesh(new THREE.SphereGeometry(1, 10, 8), M.snow, q[0], q[1], q[2]); m.scale.set(1.6, .3, 1.4); pw.add(m); return m; });
        const fin = new THREE.Group(); g.add(fin); for (let i = -14; i <= 14; i += 4) [4.7, -4.7].forEach(z => fin.add(mesh(new THREE.SphereGeometry(.16, 8, 6), M.lamp, i, .2, z))); const up = PROP.worker(fin, { x: -12, z: 6.5, ry: 1.6, wave: 1 }); if (typeof up === 'function') ups.push(up);
        ups.push(time => { if (!fin.visible) { pw.position.set(0, 0, -15); return; } const k = (time % 12) / 12; if (k < .25) pw.position.set(0, 0, -15 + k * 4 * 15); else if (k < .8) { const q = (k - .25) / .55; pw.position.set(q * q * 70, Math.max(0, q - .45) * 22, 0); } else pw.position.set(0, 0, -15); });
        return (st, p) => { const a = st > 0 ? 1 : p; deep.visible = a < .98; deep.scale.x = Math.max(.02, 1 - a); const b = st > 1 ? 1 : st === 1 ? p : 0; slush.visible = b < .98; slush.scale.x = Math.max(.02, 1 - b); const c = st > 2 ? 1 : st === 2 ? p : 0; ice.forEach((m, i) => m.visible = c < (i + 1) / 7); fin.visible = st > 2; };
      } }
  };
  LOADS.tower = g => { cyl(g, .8, 7, M.white, 0, .8, 0, 'x', .7); return { h: 1.6, len: 7 }; };
  LOADS.rotor = g => { g.add(mesh(new THREE.SphereGeometry(.55, 12, 8), M.white, 0, .55, 0)); for (let i = 0; i < 3; i++) { const b = new THREE.Group(); b.position.y = .4; b.rotation.y = i * 2.094; g.add(b); box(b, 6.4, .12, .5, M.white, 3.2, 0, 0); } return { h: 1.1, len: 9 }; };
  GRAB.megacrane.k.push('tower', 'rotor'); GRAB.knuckle.k.push('roofp');
  LOADS.wall = g => { box(g, 5, .16, 2.4, M.wall, 0, .08, 0); box(g, 5, .04, .1, M.wood, 0, .18, 1.1); box(g, 5, .04, .1, M.wood, 0, .18, -1.1); return { h: .2, len: 5 }; };
  LOADS.roofp = g => { prof(g, [[-3.4, 0], [0, 1.8], [3.4, 0]], 6.4, M.roof, 0, 0, 0, .03); return { h: 1.8, len: 6.4 }; };
  LOADS.deck = g => { box(g, 6.6, .22, 3.8, M.asphalt, 0, .11, 0); return { h: .22, len: 6.6 }; };
  GRAB.crane.k.push('wall', 'roofp', 'deck');
  function buildInit(pg, id) {
    const B = BUILDS[id], g = new THREE.Group(); g.position.set(B.at[0], 0, B.at[1]); pg.add(g); const show = B.make(g, pl.ups), bs = pl.build = { id, B, st: 0, p: 0, cnt: 0, show, x: B.at[0], z: B.at[1] }; show(0, 0);
    const mk = new THREE.MeshStandardMaterial({ color: lin(0xffd21f), emissive: lin(0xffb000), emissiveIntensity: .7, roughness: .5, metalness: 0 }); bs.mark = mesh(new THREE.ConeGeometry(.7, 1.4, 4), mk, B.at[0], 8, B.at[1]); bs.mark.rotation.x = Math.PI; bs.mark.castShadow = false; pg.add(bs.mark);
    // painted on the ground: the zone to work in and a bullseye at its middle. Yellow = not there yet, green = in position.
    const gm = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .9, depthWrite: false, side: THREE.DoubleSide }), flatM = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.rotation.x = -Math.PI / 2; o.position.set(B.at[0], y, B.at[1]); o.renderOrder = 3; pg.add(o); return o; };
    bs.gy = gm(0xffd21f); bs.gg = gm(0x1fd45a); bs.ring = flatM(new THREE.RingGeometry(.955, 1, 72), bs.gy, .15); bs.eye = [flatM(new THREE.RingGeometry(.9, 1.25, 40), bs.gy, .16), flatM(new THREE.CircleGeometry(.4, 24), bs.gy, .16)];
    bs.rect = new THREE.Group(); bs.rect.position.set(B.at[0], .15, B.at[1]); pg.add(bs.rect); if (!B.zr) [[0, B.zz, B.zx * 2, .3], [0, -B.zz, B.zx * 2, .3], [B.zx, 0, .3, B.zz * 2], [-B.zx, 0, .3, B.zz * 2]].forEach(q => { const o = new THREE.Mesh(new THREE.PlaneGeometry(q[2], q[3]), bs.gy); o.rotation.x = -Math.PI / 2; o.position.set(q[0], 0, q[1]); o.renderOrder = 3; bs.rect.add(o); });
    let row = 0; B.steps.forEach(s => { if (s.type === 'place') { for (let i = 0; i < s.n; i++) addLoad(s.k, B.at[0] - 14 - row * 8, B.at[1] + 10 + i * (s.k === 'beam' ? 1.4 : 4.4), i); row++; } });
  }
  function buildNext(bs) { bs.st++; bs.p = 0; bs.cnt = 0; pl.dings++; bs.show(bs.st, 0); }
  function buildStep(dt, time, u) {
    const bs = pl.build, B = bs.B, live = bs.st < B.steps.length; bs.mark.visible = live; bs.mark.position.y = 8 + Math.sin(time * 3) * .4; bs.mark.rotation.y = time * 2; bs.ring.visible = bs.rect.visible = live; bs.eye.forEach(o => o.visible = live); if (!live) return;
    const s = B.steps[bs.st], dx = u.x - bs.x, dz = u.z - bs.z, isRect = !B.zr && s.type === 'drive', rad = s.type === 'work' ? s.r : s.type === 'place' ? 8.5 : B.zr;
    const here = s.type === 'place' ? !!(u.hold && u.hold.k === s.k && Math.hypot(u.hold.x - bs.x, u.hold.z - bs.z) < 8.5) : (u.t.id === s.t && (isRect ? (Math.abs(dx) < B.zx && Math.abs(dz) < B.zz) : Math.hypot(dx, dz) < rad));
    const m = here ? bs.gg : bs.gy; bs.ring.visible = !isRect; bs.rect.visible = isRect; bs.ring.scale.setScalar(rad || 1); bs.ring.material = m; bs.eye.forEach(o => o.material = m); bs.rect.children.forEach(o => o.material = m);
    if (s.type === 'place' || u.t.id !== s.t || !here) return; const P = partMap(u), sp = Math.abs(u.v); if (s.on && !s.on(P)) return;
    if (s.type === 'work' && sp < .8) bs.p += dt / s.s; if (s.type === 'drive' && sp > .4) bs.p += sp * dt / s.len;
    bs.p = Math.min(1, bs.p); bs.show(bs.st, bs.p); if (bs.p >= 1) buildNext(bs);
  }
  function buildDrop(L) { // a piece set down at the site becomes part of the building
    const bs = pl.build; if (!bs || bs.st >= bs.B.steps.length) return false; const s = bs.B.steps[bs.st]; if (s.type !== 'place' || s.k !== L.k || Math.hypot(L.x - bs.x, L.z - bs.z) > 8.5) return false;
    L.g.visible = false; pl.loads.splice(pl.loads.indexOf(L), 1); bs.cnt++; bs.p = bs.cnt / s.n; bs.show(bs.st, bs.p); if (bs.cnt >= s.n) buildNext(bs); else pl.dings++; return true;
  }
  function toyCar(mat, name) { const g = new THREE.Group(); car(g, 0, 0, 0, mat).scale.setScalar(1.5); return { g, name, parts: [], update() {}, center: new THREE.Vector3(0, .7, 0), size: new THREE.Vector3(2.85, 1.45, 1.55), phys: { body: [-1.45, 1.45, .76] } }; }
  // Start the sandbox with up to three trucks. Returns the controls the page needs, or null without 3D.
  T3.play = function (el, ids, opt) {
    opt = opt || {}; const bid = BUILDS[opt.build] ? opt.build : null; if (bid) { ids = BUILDS[bid].crew; opt.land = BUILDS[bid].land; }
    const land = LANDS[opt.land] ? opt.land : 'site', wx = WX[opt.weather] ? opt.weather : 'sun';
    if (!T3.ok) return null; opts = {}; host = el; el.textContent = ''; el.appendChild(renderer.domElement);
    setTruck(null); clearStage(); setSky(WX[wx].sky); ground.visible = true; props.visible = false; ground.material = GROUND[LANDS[land].ground] || GROUND.dirt;
    ids = (Array.isArray(ids) ? ids : [ids]).filter((id, i, a) => BUILD[id] && a.indexOf(id) === i).slice(0, 3); if (!ids.length) ids = ['dump'];
    const pg = new THREE.Group(); stage.add(pg); PGRP = pg; const us = [], extras = []; let zz = 0;
    ids.forEach((id, i) => { const t = get(id); t.g.userData.truck = true; stage.add(t.g); const b = t.phys && t.phys.body, fp = b ? [b[0], b[1], b[2]] : [t.center.x - t.size.x / 2, t.center.x + t.size.x / 2, t.size.z / 2];
      t.parts.forEach(p => { if (p.label === 'Lights') p.v = 0; }); // in the yard he switches the lights (and siren) on himself
      if (t.g.userData.demo) { t.g.userData.demo.visible = false; } // the container it carries in pictures; in the yard it starts empty and picks up real ones
      if (i) zz += Math.max(fp[2], t.size.z / 2, (t.g.userData.reach || 0) - 1.4) + 2.2; us.push({ t, fp, x: 0, z: zz, h: 0, v: 0, y: 0, pitch: 0, dist: 0, on: null, deck: DECK[t.bid] || null, name: null }); zz += Math.max(fp[2], t.size.z / 2, (t.g.userData.reach || 0) - 1.4); });
    const haul = us.filter(u => u.deck);
    haul.forEach(u => { const d = u.deck, g = u.t.g; if (g.userData.cargo) g.userData.cargo.visible = false; const L = Math.hypot(d.ramp, d.y), a = Math.atan(d.y / d.ramp);
      u.ramps = [1, -1].map(s => { const r = new THREE.Group(); r.position.set(d.x0 - (d.tl ? g.userData.tl.position.x : 0), d.y - .04, s * (d.hw - .32)); (d.tl ? g.userData.tl : g).add(r); box(r, L, .08, .5, M.steel, -L / 2, 0, 0); for (let i = 1; i < 6; i++) box(r, .06, .1, .5, M.black, -i * L / 6, .02, 0); r.rotation.z = a; r.userData.a = a; extras.push(r); return r; }); u.rk = 1; if (g.userData.pics) g.userData.pics.visible = false; if (!u.t.g.userData.cargo) { const fl = box(g, d.x1 - d.x0, .04, d.hw * 2 - .1, M.steel, (d.x0 + d.x1) / 2, d.y - .05, 0); extras.push(fl); } });
    if (haul.length) [[M.red2, 'Red car', Math.min(-11, ...haul.map(u => u.deck.x0 - u.deck.ramp - 5)), -2.8], [M.carA, 'Blue car', Math.min(-11, ...haul.map(u => u.deck.x0 - u.deck.ramp - 5)), -5.8]].forEach(q => { const t = toyCar(q[0], q[1]); stage.add(t.g); us.push({ t, fp: t.phys.body, x: q[2], z: q[3], h: 0, v: 0, y: 0, pitch: 0, dist: 0, on: null, deck: null, name: q[1] }); });
    PROP.road(pg, { z: -16, len: 2 * YR + 60 }); const cones = []; for (let i = 0; i < 9; i++) cones.push(PROP.cone(pg, { x: 12 + i * 5, z: (i % 2 ? -1 : -6) })); for (let i = 0; i < 6; i++) cones.push(PROP.cone(pg, { x: -16 - i * 3, z: -10 + Math.sin(i) * 3 }));
    RAIL = land === 'site' || land === 'quarry' || land === 'city' ? { z: 56, len: 230 } : null; if (RAIL) PROP.rail(pg, RAIL);
    landDecor(pg, land); edgeWall(pg, land); const wu = PROP.water(pg, { x: -34, z: -10, r: 4, ducks: 3 });
    pl = { us, cur: 0, jx: 0, jy: 0, held: {}, cones, hits: 0, last: performance.now() / 1000, ups: [wu], extras, look: new THREE.Vector3(1.5, 1.5, 0), cy: 0, cp: 0, cz: 1, drag: false, cn: 0 }; cones.forEach(c => c.down = 0);
    us.forEach(u => { if (u.t.physLoad) u.t.physLoad(true); u.t.g.position.set(u.x, 0, u.z); u.t.g.rotation.set(0, 0, 0); u.t.parts.forEach(p => p.set(p.v)); rigSteer(u); rigTires(u); });
    worldInit(pg, land, wx, bid); if (bid) buildInit(pg, bid);
    // rocks: beds start empty when another truck here can load them, so there is a job to do
    const beds = [], scoops = us.filter(u => u.t.phys && u.t.phys.cont && !u.t.physLoad).length;
    us.forEach(u => { const k = PH.cont.length; physTruck(u.t); u.bed = -1; if (u.t.phys && u.t.phys.cont && u.t.physLoad) { beds.push(k); u.bed = k; } });
    const rockJob = us.some(u => u.t.phys && (u.t.phys.cont || (u.t.bid || u.t.id || '').split('@')[0] === 'bulldozer')); // a machine here whose job is moving rock: diggers, loaders, dump trucks, the bulldozer
    let left = (rockJob ? PH.max : 380) - 60; if (!(scoops && beds.length) || us.length === 1) beds.forEach(k => { physFill(k, 80, LANDS[land].pal); left -= 80; }); // 60 kept back for rubble and drill spoil
    const piles = [[13, -4, 0], [-9, -9, 1], [18, 5, 0], [-14, 6, 1]]; if (rockJob) { [[14, -5, 0, 380], [-10, -10, 1, 380], [19, 10, 0, 90]].forEach(q => { const n = Math.min(q[3], left - 0); if (n >= 60) { physPile(q[0], q[1], n, LANDS[land].pal || q[2], n > 200 ? 3.4 : 1.5); left -= n; } }); } // two big piles to dig into, and a small one
    else for (let i = 0; i < piles.length && left >= 90; i++) { physPile(piles[i][0], piles[i][1], i < 2 ? 100 : 90, LANDS[land].pal || piles[i][2]); left -= i < 2 ? 100 : 90; }
    camera.position.set(-14, 7, 0);
    const fit = () => { if (host === el && el.clientWidth) renderer.setSize(el.clientWidth, el.clientHeight, false); }; fit();
    if (ro) ro.disconnect(); if (window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(el); }
    if (!raf) loop();
    return { list: us.map(u => ({ id: u.t.id || null, name: u.name })), parts: () => pl ? pl.us[pl.cur].t.parts.map(p => p.label) : [], select(i) { if (pl && pl.us[i]) { pl.us[pl.cur].v = 0; pl.cur = i; pl.held = {}; } }, cur: () => pl ? pl.cur : 0,
      lights: () => !!pl && pl.us.some(u => u.t.parts.some(p => p.label === 'Lights' && p.v > .5)), hits: () => pl ? pl.hits : 0, drive(x, y) { if (pl) { pl.jx = x; pl.jy = y; } }, hold(i, d) { if (pl) pl.held[i] = d; }, speed: () => pl ? pl.us[pl.cur].v : 0,
      orbit(dx, dy) { if (pl) { pl.cy += dx; pl.cp = Math.min(1.2, Math.max(-.5, pl.cp + dy)); } }, zoom(k) { if (pl) pl.cz = Math.min(2.2, Math.max(.55, pl.cz * k)); }, dragging(b) { if (pl) pl.drag = b; },
      pointer() { // where is this truck's work? angle on screen (0 = straight ahead of the camera) and how far
        if (!pl) return null; const u = pl.us[pl.cur], id = u.t.bid, tk = TASK[id], gb = GRAB[id], co = COLLECT[id]; let best = null, bd = 1e9; const see = (x, z) => { const d = Math.hypot(x - u.x, z - u.z); if (d < bd) { bd = d; best = [x, z]; } };
        if (pl.build && pl.build.st < pl.build.B.steps.length) { const bs = pl.build, s = bs.B.steps[bs.st]; if (s.type === 'place' && !u.hold) pl.loads.forEach(L => { if (!L.held && L.k === s.k) see(L.x, L.z); }); else see(bs.x, bs.z); }
        else if (tk) pl.tg.forEach(T => { if (T.k === tk.k && T.cool <= 0) see(T.x, T.z); }); if (!pl.build && gb && !u.hold) pl.loads.forEach(L => { if (!L.held && !L.on && gb.k.includes(L.k)) see(L.x, L.z); });
        if (co) pl.fields.forEach(F => { if (F.k === co.k) { const it = F.it.find(q => q[2]); if (it) see(it[0], it[1]); } });
        if (!best) return null; const ca = u.h + pl.cy, dx = best[0] - u.x, dz = best[1] - u.z; return { ang: Math.atan2(dx * Math.sin(ca) + dz * Math.cos(ca), dx * Math.cos(ca) - dz * Math.sin(ca)), dist: bd };
      },
      reach() { if (!pl) return null; const u = pl.us[pl.cur], c = GRAB[u.t.bid]; if (!c) return null; if (u.hold) return { hold: 1, k: u.hold.k }; const f = grabFind(u, c); return f.L ? { ok: f.ok, d: f.d, k: f.L.k } : { none: 1 }; },
      rail() { if (!pl || !RAIL) return null; const u = pl.us[pl.cur]; return { on: !!u.rail, d: Math.abs(u.z - RAIL.z), side: RAIL.z > u.z ? 1 : -1 }; },
      grab: () => pl ? grabToggle() : 0, canGrab: () => !!(pl && GRAB[pl.us[pl.cur].t.bid]), holding: () => !!(pl && pl.us[pl.cur].hold), dings: () => pl ? pl.dings : 0,
      state: () => pl ? { cur: pl.cur, cones: pl.cn, scoops, build: pl.build ? { id: pl.build.id, st: pl.build.st, n: pl.build.B.steps.length, p: pl.build.p, need: (pl.build.B.steps[pl.build.st] || {}).t || null } : null, stat: JSON.parse(JSON.stringify(pl.stat)), kinds: pl.tg.map(T => T.k), loads: pl.loads.length, fields: pl.fields.map(F => F.k), caps: pl.us.map(u => ({ task: (TASK[u.t.bid] || {}).k || null, grab: !!GRAB[u.t.bid], collect: !!COLLECT[u.t.bid], trail: !!TRAIL[u.t.bid] })), us: pl.us.map(u => ({ x: u.x, z: u.z, y: u.y, h: u.h, on: u.on ? pl.us.indexOf(u.on) : -1, bed: u.bed, labels: u.t.parts.map(p => p.label), parts: u.t.parts.map(p => p.v), wrap: u.t.parts.map(p => !!p.wrap) })), rocks: PH.n, inside: PH.cont.map((c, k) => physInside(k)) } : null, _pl: () => pl };
  };

  PROP.pine = function (g, o) { const t = new THREE.Group(); t.position.set(o.x, 0, o.z); const k = o.s || 1; t.scale.setScalar(k); cyl(t, .2, 1.6, M.bark, 0, .8, 0, 'y'); [[2.2, 1.5, 2.6], [3.6, 1.15, 2.3], [4.8, .8, 1.9]].forEach(p => { t.add(mesh(new THREE.ConeGeometry(p[1], p[2], 10), M.pine, 0, p[0], 0)); if (o.snow) t.add(mesh(new THREE.ConeGeometry(p[1] * .72, p[2] * .5, 10), M.snow, 0, p[0] + p[2] * .27, 0)); }); g.add(t); };
  PROP.logpile = function (g, o) { const l = new THREE.Group(); l.position.set(o.x, 0, o.z); l.rotation.y = o.ry || 0; logs(l, 0, 0, 5, 9, .24); g.add(l); };
  PROP.crates = function (g, o) { const cols = [M.blueC, M.red2, M.carB, M.green, M.carC, M.busY]; (o.at || []).forEach((q, i) => { for (let l = 0; l < q[2]; l++) crate(g, q[0], l * 2.56, q[1], cols[(i + l) % cols.length]).rotation.y = q[3] || 0; }); };
  PROP.sea = function (g, o) { g.add(flat(new THREE.PlaneGeometry(o.w || 200, o.d || 80), M.water, 0, .04, o.z - (o.d || 80) / 2)); if (o.noship) return; box(g, 200, .5, .6, M.concrete, 0, .25, o.z + .3); const sh = new THREE.Group(); sh.position.set(o.x || 4, 0, o.z - 9); box(sh, 40, 4, 9, M.blueT, 0, 1.2, 0); box(sh, 5, 5, 8, M.white, -15, 5.5, 0); [[-6, 0], [1, 0], [8, 0], [-2.5, 2.56], [4.5, 2.56]].forEach((q, i) => crate(sh, q[0], 3.2 + q[1], 0, [M.red2, M.carB, M.green, M.blueC, M.busY][i])); g.add(sh); };
  PROP.plane = function (g, o) { const p = new THREE.Group(); p.position.set(o.x, 0, o.z); p.rotation.y = o.ry || 0; cyl(p, 1.9, 22, M.white, 0, 4.2, 0, 'x'); const nose = (r, t0, t1, p0, p1, mat) => { const ge = new THREE.SphereGeometry(r, 24, 12, p0, p1 - p0, t0, t1 - t0); ge.rotateZ(-Math.PI / 2); const A = ge.attributes.position; for (let i = 0; i < A.count; i++) { const t = A.getX(i) / 1.9; A.setX(i, A.getX(i) * 2.1); A.setY(i, A.getY(i) - t * t * .5); } ge.computeVertexNormals(); const m = mesh(ge, mat, 11, 4.2, 0); p.add(m); return m; }; // a patch of the nose: long, and drooping a little toward the tip
    nose(1.9, 0, Math.PI / 2, 0, Math.PI * 2, M.white); nose(1.906, .4, .425, 0, Math.PI * 2, M.seam); // body, and the thin line where the radar cone joins
    const pane = (c, off, mat) => { // a window that lies on the curve of the nose; c = its four corners as [z, y] seen from the front: bottom-inner, bottom-outer, top-outer, top-inner
      const N = 6, P = [], I = []; for (let a = 0; a <= N; a++) for (let b = 0; b <= N; b++) { const u = a / N, v = b / N, z = (c[0][0] * (1 - u) + c[1][0] * u) * (1 - v) + (c[3][0] * (1 - u) + c[2][0] * u) * v, y = (c[0][1] * (1 - u) + c[1][1] * u) * (1 - v) + (c[3][1] * (1 - u) + c[2][1] * u) * v, t = Math.sqrt(Math.max(0, 1 - (y * y + z * z) / 3.61)); P.push(t * 3.99 * off, y * off - t * t * .5, z * off); }
      const flip = c[1][0] < c[0][0]; for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const k = a * (N + 1) + b, q = [k, k + 1, k + N + 1, k + 1, k + N + 2, k + N + 1]; if (flip) q.reverse(); I.push(...q); }
      const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); ge.setIndex(I); ge.computeVertexNormals(); p.add(mesh(ge, mat, 11, 4.2, 0)); };
    [1, -1].forEach(sd => { const W = [[[.04, .66], [.5, .66], [.5, 1.04], [.04, 1.08]], [[.56, .66], [.96, .64], [.96, .95], [.56, 1.03]], [[1.02, .63], [1.26, .61], [1.26, .78], [1.02, .93]]]; // two front panes and two side windows each side, lower edge level, upper edge sloping down toward the side
      const m = q => q.map(c => [c[0] * sd, c[1]]); pane(m([[0, .61], [1.31, .56], [1.31, .8], [0, 1.13]]), 1.006, M.black); W.forEach(q => pane(m(q), 1.012, M.pane)); cyl(p, .03, .5, M.steel, 13.2, 3.5, sd * 1.3, 'x'); });
    { const ge = new THREE.CylinderGeometry(.4, 1.9, 7.4, 24, 6); ge.rotateZ(Math.PI / 2); const A = ge.attributes.position; for (let i = 0; i < A.count; i++) { const t = (3.7 - A.getX(i)) / 7.4; A.setY(i, A.getY(i) + t * t * 1.25); } ge.computeVertexNormals(); p.add(mesh(ge, M.white, -14.7, 4.2, 0)); } // tail: starts as round as the body, then sweeps up
    [1, -1].forEach(s => { const w = prof(p, [[2.5, 0], [-2.5, 0], [-6, s * 13], [-4, s * 13]].map(q => [q[0], q[1]]), .4, M.tankS, 0, 0, 0, .05); w.rotation.x = Math.PI / 2; w.position.y = 3.4; cyl(p, .95, 3.2, M.tankS, -.5, 2.3, s * 5.2, 'x'); cyl(p, .7, .1, M.black, 1.1, 2.3, s * 5.2, 'x'); const h = prof(p, [[-13, 0], [-16, 0], [-17.5, s * 4.5], [-16.3, s * 4.5]], .25, M.tankS, 0, 0, 0, .04); h.rotation.x = Math.PI / 2; h.position.y = 4.9; });
    prof(p, [[-12.5, 5.6], [-16.2, 5.6], [-17.6, 10.2], [-16.2, 10.2]], .3, M.blueC, 0, 0, 0, .05); for (let i = 0; i < 14; i++)[1, -1].forEach(s => box(p, .5, .4, .03, M.glass, 8.3 - i * 1.25, 4.7, s * 1.88)); [[7, 0], [-1.5, 2.4], [-1.5, -2.4]].forEach(q => { strut(p, [q[0], 2.5, q[1]], [q[0], .6, q[1]], .12, M.steel); cyl(p, .55, .5, M.rubber, q[0], .55, q[1]); });
    const arc = (x, w, r, y0, y1, sd, mat) => { const a0 = Math.asin(y0 / 1.9), a1 = Math.asin(y1 / 1.9), ge = new THREE.CylinderGeometry(r, r, w, 10, 1, true, sd > 0 ? a0 : Math.PI - a1, a1 - a0), m = mesh(ge, mat, x, 4.2, 0); m.rotation.z = Math.PI / 2; p.add(m); return m; }; // a curved panel that hugs the side of the body
    [1, -1].forEach(s => { arc(0, 22, 1.915, -.22, .02, s, M.blueC); arc(0, 22, 1.915, -.42, -.32, s, M.busY); [9.8, -9.7].forEach(x => { arc(x, 1.0, 1.925, -.95, 1.0, s, M.seam); arc(x, .86, 1.935, -.88, .93, s, M.white); arc(x, .3, 1.945, .35, .7, s, M.glass); arc(x + .3, .06, 1.95, -.2, -.05, s, M.steel); });
      cyl(p, 1.02, .3, M.chrome, .95, 2.3, s * 5.2, 'x'); const sp = mesh(new THREE.ConeGeometry(.3, .6, 12), M.white, 1.35, 2.3, s * 5.2); sp.rotation.z = -Math.PI / 2; p.add(sp); const ex = mesh(new THREE.ConeGeometry(.7, 1.6, 14), M.steel, -2.7, 2.3, s * 5.2); ex.rotation.z = Math.PI / 2; p.add(ex); box(p, 2.4, .9, .28, M.tankS, -.9, 3.0, s * 5.2);
      const wl = box(p, 1.5, 1.7, .14, M.blueC, -5.3, 4.2, s * 13); wl.rotation.z = -.35; box(p, .3, .16, .3, s > 0 ? M.red : M.green, -4.3, 3.5, s * 13.05); box(p, 2.6, .05, 5.5, M.steel, -4.9, 3.62, s * 8.6).rotation.y = -s * .26;
      cyl(p, .55, .4, M.rubber, -1.5, .55, s * 2.4 + .6); cyl(p, .55, .4, M.rubber, -1.5, .55, s * 2.4 - .6); cyl(p, .25, 1.75, M.rim, -1.5, .55, s * 2.4); });
    cyl(p, .3, .62, M.rim, 7, .55, 0); [5.5, -6].forEach(x => { arc(x, 1.7, 1.925, -1.45, -.5, -1, M.seam); arc(x, 1.56, 1.935, -1.38, -.57, -1, M.white); }); rbox(p, 8, 1.1, 3.0, M.tankS, -1.5, 2.75, 0, .4);
    box(p, .3, .16, .3, M.red, 0, 6.14, 0); box(p, .3, .16, .3, M.red, -2, 2.2, 0); cyl(p, .3, .4, M.black, -18.45, 5.42, 0, 'x'); prof(p, [[-14.6, 7.2], [-16.5, 7.2], [-16.95, 8.6], [-15.4, 8.6]], .34, M.busY, 0, 0, 0, .02); g.add(p); };
  PROP.barn = function (g, o) { const h = new THREE.Group(); h.position.set(o.x, 0, o.z); h.rotation.y = o.ry || 0; box(h, 8, 4.4, 6, M.red2, 0, 2.2, 0); prof(h, [[-4.4, 4.4], [-2.4, 6.4], [0, 7.2], [2.4, 6.4], [4.4, 4.4]], 6.4, M.roof, 0, 0, 0, .02); box(h, 2.6, 3.2, .1, M.white, 0, 1.6, 3.02); box(h, 2.3, 2.9, .12, M.red2, 0, 1.6, 3.03); cyl(h, 1.4, 7, M.tankS, 6.2, 3.5, -1, 'y'); const d = mesh(new THREE.SphereGeometry(1.4, 16, 10, 0, 6.3, 0, 1.6), M.tankS, 6.2, 7, -1); h.add(d); g.add(h); };
  PROP.rows = function (g, o) { for (let i = -14; i <= 14; i++) { const m = flat(new THREE.PlaneGeometry(160, .5), o.wheat ? M.grain : M.mud, 0, .03, i * 1.5 + .7); g.add(m); } if (o.wheat) for (let i = -12; i <= 12; i++) { if (Math.abs(i) < 3) continue; box(g, 120, .9, .5, M.grain, 0, .45, i * 1.5 + .7).castShadow = false; } };
  PROP.fence = function (g, o) { for (let i = -10; i <= 10; i++) { box(g, .14, 1.1, .14, M.wood, i * 3, .55, o.z); if (i < 10) { box(g, 3, .1, .06, M.wood, i * 3 + 1.5, .9, o.z); box(g, 3, .1, .06, M.wood, i * 3 + 1.5, .5, o.z); } } };
  PROP.rink = function (g) { [[0, 13, 44, .3], [0, -13, 44, .3]].forEach(q => box(g, q[2], 1.1, q[3], M.white, q[0], .55, q[1])); [[22, 0], [-22, 0]].forEach(q => box(g, .3, 1.1, 26, M.white, q[0], .55, q[1])); [0, 9, -9].forEach((x, i) => g.add(flat(new THREE.PlaneGeometry(.35, 26), i ? M.blueL : M.red2, x, .02, 0))); const c = flat(new THREE.RingGeometry(2.8, 3.0, 40), M.blueL, 0, .02, 0); g.add(c); [1, -1].forEach(s => { [1, -1].forEach(k => strut(g, [s * 18, 0, k * .9], [s * 18, 1.2, k * .9], .04, M.red2)); strut(g, [s * 18, 1.2, -.9], [s * 18, 1.2, .9], .04, M.red2); }); };
  PROP.tower = function (g, o) { const h = new THREE.Group(); h.position.set(o.x, 0, o.z); box(h, 7, 13, 7, M.concrete, 0, 6.5, 0); for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { box(h, 1.1, 1.3, .06, M.winDark, -2.5 + i * 1.65, 1.6 + f * 2.05, 3.52); box(h, .06, 1.3, 1.1, M.winDark, 3.52, 1.6 + f * 2.05, -2.5 + i * 1.65); } [[-3.3, 3.3], [3.3, 3.3], [3.3, -3.3]].forEach(q => strut(h, [q[0], 13, q[1]], [q[0], 15, q[1]], .05, M.steel)); g.add(h); };
  PROP.flames = function (g, o) { const fs = []; for (let i = 0; i < 7; i++) { const m = mesh(new THREE.ConeGeometry(.5, 1.6, 8), M.fire, o.x + (i - 3) * .6, o.y, o.z + Math.sin(i) * .6); m.castShadow = false; g.add(m); fs.push(m); } return t => fs.forEach((m, i) => { const k = 1 + Math.sin(t * 9 + i * 1.7) * .3; m.scale.set(k, k * 1.2, k); }); };
  PROP.rails = function (g) { [1, -1].forEach(s => box(g, 160, .16, .1, M.steel, 0, .2, s * .72)); for (let i = -60; i <= 60; i++) box(g, .3, .12, 2.4, M.bark, i * .9, .06, 0).castShadow = false; g.add(flat(new THREE.PlaneGeometry(160, 3.4), M.seam, 0, .02, 0)); };
  PROP.trash = function (g, o) { const cols = [M.white, M.brick, M.blueC, M.wood, M.busY, M.seam]; for (let i = 0; i < 70; i++) { const b = box(g, .3 + (i % 3) * .2, .2 + (i % 2) * .15, .3 + (i % 4) * .12, cols[i % 6], o.x + Math.sin(i * 12.9) * 9, .12, o.z + Math.cos(i * 7.3) * 6); b.rotation.y = i; } };
  // Places. Each returns the ground kind and the props that set the scene.
  const PINES = [[-9, -7, 1.3], [-4, -11, 1.5], [3, -9, 1.2], [9, -6, 1.4], [14, -11, 1.6], [-14, -4, 1.2], [-13, 9, 1.3], [19, -3, 1.3], [-19, -10, 1.5], [6, -15, 1.7], [-7, -16, 1.6]];
  const PLACE = {
    site: () => ({ ground: 'dirt', props: [['cone', { x: 6, z: 4.6 }], ['cone', { x: -6, z: 5 }], ['pile', { x: -11, z: -8, s: 3 }], ['pile', { x: 12, z: -10, s: 3.6 }], ['bricks', { x: -8, z: 6 }]] }),
    road: () => ({ ground: 'grass', at: [0, 1.4, 0], props: [RD].concat(TREES, [['tree', { x: 14, z: -8 }], ['tree', { x: -15, z: -6 }]]) }),
    city: () => ({ ground: 'grass', at: [0, 1.5, 0], props: [RD].concat(H3, [['pole', { x: -11, z: -4.6, lamp: 1 }], ['pole', { x: 11, z: -4.6, lamp: 1 }], ['tree', { x: -2.2, z: -6.4 }]]) }),
    forest: () => ({ ground: 'forest', props: PINES.map(q => ['pine', { x: q[0], z: q[1], s: q[2] }]).concat([['logpile', { x: -7, z: 6, ry: .3 }]]) }),
    port: () => ({ ground: 'concrete', props: [['sea', { z: -13 }], ['crates', { at: [[-11, -6, 3], [-11, -3.4, 2], [-17.5, -6, 2], [13, -7, 3, 0], [-10, 8, 1]] }]] }),
    mine: () => ({ ground: 'mine', props: [['pile', { x: -12, z: -9, s: 5, dark: 1 }], ['pile', { x: 13, z: -11, s: 6 }], ['pile', { x: 16, z: 6, s: 3, dark: 1 }], ['pile', { x: -15, z: 6, s: 3.4 }]] }),
    farm: () => ({ ground: 'grass', props: [['rows', {}], ['barn', { x: -14, z: -15, ry: .3 }], ['fence', { z: -8.6 }]] }),
    wheat: () => ({ ground: 'wheat', props: [['rows', { wheat: 1 }], ['barn', { x: -18, z: -22, ry: .3 }]] }),
    airport: () => ({ ground: 'concrete', props: [['plane', { x: 2, z: -17, ry: .12 }], ['paint', {}]].slice(0, 1).concat([['road', { z: 10, w: 9, bare: 1 }]]) }),
    snow: m => ({ ground: 'snow', at: m.truck === 'snowcat' ? [0, 0, 0] : [0, 1.4, 0], props: (m.truck === 'snowcat' ? [] : [RD]).concat(PINES.map(q => ['pine', { x: q[0], z: q[1] - 2, s: q[2], snow: 1 }])) }),
    rink: () => ({ ground: 'ice', props: [['rink', {}]] }),
    beach: () => ({ ground: 'sand', props: [['sea', { z: -9, noship: 1 }], ['trash', { x: 5, z: 3 }]] }),
    lake: m => ({ ground: 'grass', at: [0, 1.4, 0], props: [RD, ['sea', { z: -9, noship: 1 }]].concat(TREES.slice(0, 1)) }),
    rail: () => ({ ground: 'grass', props: [['rails', {}]].concat(TREES, [['tree', { x: 12, z: -7 }]]) }),
    snowcity: () => ({ ground: 'snow', at: [0, 4.6, 0], props: [RD, ['sidewalk', { z: 4.6 }]].concat(H3, PINES.slice(0, 4).map(q => ['pine', { x: q[0] * 1.6, z: q[1] - 8, s: q[2], snow: 1 }])) })
  };
  function genSpec(m) { // a scene for a story sentence, worked out from its short code (see the stories list in the page)
    const tk = (m.code || '').split(' '), has = k => tk.includes(k), pl = (PLACE[m.env] || PLACE.site)(m), t = get(m.truck), hx = t.size.x / 2, hz = t.size.z / 2;
    const spec = { main: m.truck, act: has('idle') ? 'idle' : null, at: pl.at, ground: pl.ground, props: pl.props.slice(), sky: ['dusk', 'dawn', 'night', 'grey'].find(has) || 'day', cam: {}, also: [], gen: 1 };
    ['arrive', 'leave', 'pace', 'spin'].forEach(k => { if (has(k)) spec.move = k; }); if (has('rear')) spec.cam.th = 2.3;
    const z0 = (pl.at ? pl.at[1] : 0) + hz + 1.6, wv = has('wave') ? 1 : 0;
    if (has('crew')) { spec.props.push(['worker', { x: hx * .4, z: z0 + .4, ry: 4.4, wave: wv }], ['worker', { x: hx * .4 + 1.4, z: z0 + 1, ry: 4.1, wave: wv }]); }
    if (has('kid')) spec.props.push(['worker', { x: -hx * .3, z: z0 + .6, ry: 4.9, kid: 1, wave: wv, bob: !wv }]);
    if (has('house')) spec.props.push([m.truck === 'pump' ? 'tower' : 'house', { x: hx + (m.truck === 'pump' ? 13 : 8), z: -2 }]);
    if (has('tree')) spec.props.push(['tree', { x: hx + 4.5, z: (pl.at ? pl.at[1] : 0) - .5 }]);
    if (has('fire')) spec.props.push(['house', { x: 15, z: (pl.at ? pl.at[1] : 0) }], ['flames', { x: 15, y: 5, z: (pl.at ? pl.at[1] : 0) }]);
    if (has('dozer')) spec.also.push({ id: 'bulldozer', at: [-1, 7, 0], act: 'idle' });
    if (has('float')) { spec.at = [0, -19, 0]; spec.sink = 1.0; pl.at = spec.at; } if (has('rock')) spec.props.push(['pile', { x: hx + 1.2, z: -.3, s: 1.1, dark: 1 }]); if (has('stuck')) spec.also.push({ id: 'dump', at: [9, (pl.at ? pl.at[1] : 0) + 1.2, .25], act: 'idle' });
    if (m.truck === 'compactor') spec.props.push(['trash', { x: 6, z: 2 }]);
    const c = t.center, k = (has('close') ? .7 : has('wide') ? 1.7 : 1.15) * (spec.move && spec.move !== 'spin' ? 1.3 : 1), rad = Math.max(3.2, Math.sqrt(t.size.x * t.size.x + t.size.y * t.size.y + t.size.z * t.size.z) / 2);
    spec.fit = [c.x + (pl.at ? pl.at[0] : 0) + (has('fire') ? 4 : 0), Math.min(c.y, 3.4), c.z + (pl.at ? pl.at[1] : 0) + (has('crew') || has('kid') ? 1 : 0), rad * k + (has('fire') ? 3 : 0)];
    return spec;
  }
  function physSpawn(S) { const ph = S.phys; PH.n = 0; PH.mesh.count = 0; if (ph.bed) physFill(0, ph.bed, ph.dark); if (ph.pile) physPile(ph.pile[0] + (ph.follow ? S.main.g.position.x : 0), ph.pile[1], ph.pile[2], ph.dark); }
  function drawScene(time, k, aspect) {
    sc.actors.forEach(a => {
      const g = a.t.g; let x = a.at[0];
      if (a.move === 'pace') x += Math.sin(time * .6) * 1.7; if (a.move === 'arrive') { const u = Math.min(1, ((time - sc.t0) % 7) / 3.2); x -= 11 * Math.pow(1 - u, 2); } if (a.move === 'leave') { const u = ((time - sc.t0) % 6) / 6; x += 13 * u * u; } if (a.move === 'cross') x += ((time - sc.t0) * 4.2 % 90) - 45;
      g.position.set(x, a === sc.actors[0] && sc.sink ? -sc.sink + Math.sin(time * 1.5) * .05 : 0, a.at[1]); g.rotation.y = (a.at[2] || 0) + (a.move === 'spin' ? time * 1.4 : 0); a.t.update(time, a.act); if (g.userData.legs) g.userData.legs(a.move && a.move !== 'spin' ? 0 : 1); if (a.move) allWheels(g).forEach(w => w.rotation.z = -x / .55);
    });
    sc.ups.forEach(f => f(time, sc));
    if (sc.phys) { const dt = Math.min(.05, Math.max(0, time - (sc.last || time))); sc.last = time; const ph = sc.phys; if (ph.every && time - sc.pt > ph.every) { sc.pt = time; physSpawn(sc); } if (ph.refill && sc.main.phys.cont[0].open() === '' && physInside(0) < 6 && time - sc.pt > 1.5) { sc.pt = time; physSpawn(sc); } physStep(dt); }
    if (sc.main && !sc.sink) sc.main.g.position.y += Math.sin(k * Math.PI * 3) * .12 * k;
    const f = sc.fit, th = (sc.cam.th == null ? .8 : sc.cam.th) + Math.sin(time * .2) * .18, ph = sc.cam.ph || .27;
    const vf = camera.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect), R = f[3] / Math.sin(Math.min(vf, hf) / 2) * (aspect > 2.4 ? .66 : .86);
    if (sc.fore && sc.foreA !== aspect) { // stand Elijah on the ground at the lower left of the picture, big enough to see, whatever the size of the truck
      sc.foreA = aspect; const t0 = sc.cam.th == null ? .8 : sc.cam.th, ty = Math.tan(vf / 2); camera.aspect = aspect; camera.updateProjectionMatrix(); camera.position.set(f[0] + R * Math.cos(ph) * Math.cos(t0), Math.max(.6, f[1] + R * Math.sin(ph)), f[2] + R * Math.cos(ph) * Math.sin(t0)); camera.lookAt(f[0], f[1], f[2]); camera.updateMatrixWorld(true);
      const d = new THREE.Vector3(aspect > 2.4 ? -.62 : -.66, -.84, .5).unproject(camera).sub(camera.position); d.multiplyScalar(-camera.position.y / d.y); const D = d.clone().applyQuaternion(camera.quaternion.clone().invert ? camera.quaternion.clone().invert() : camera.quaternion.clone().inverse()).z, k = Math.max(.9, Math.min(2.6, .8 * -D * ty / 1.27)); sc.fore.position.x = camera.position.x + d.x; sc.fore.position.z = camera.position.z + d.z; sc.fore.scale.setScalar(k); }
    camera.aspect = aspect; camera.updateProjectionMatrix(); camera.position.set(f[0] + R * Math.cos(ph) * Math.cos(th), Math.max(.6, f[1] + R * Math.sin(ph)), f[2] + R * Math.cos(ph) * Math.sin(th)); camera.lookAt(f[0], f[1], f[2]);
    renderer.render(scene, camera);
  }
  // Show the set for one sentence of a story. Returns false if there is no 3D or no set for it.
  T3.story = function (el, sid, li, meta) {
    if (!T3.ok) return false; const list = SCENES[sid]; let spec = list && list[Math.min(li, list.length - 1)]; if (!spec && meta && BUILD[meta.truck]) spec = genSpec(meta); if (!spec) return false;
    return showSpec(el, spec, sid, li, meta);
  };
  // A still of one sentence's own set, for the story list. Only made while nothing else is on show, so a running scene is never restarted.
  const storyPics = {}, picBox = document.createElement('div');
  T3.storyPic = function (sid, li, meta) {
    if (SCENES[sid]) li = Math.max(0, SCENES[sid].findIndex(q => q.main)); meta = Object.assign({}, meta, { code: (meta.code || '').split(' ').filter(k => k !== 'wide').join(' ') }); // a sentence with the truck in it, and close enough to see it in a small picture
    const key = sid + ':' + li; if (storyPics[key]) return storyPics[key]; if (!T3.ok || pl || host) return null;
    const W = 480, H = 300, size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(); let out = null;
    try {
      if (T3.story(picBox, sid, li, meta)) {
        renderer.setPixelRatio(1); renderer.setSize(W, H, false); const mv = sc.spec.move, at = mv === 'leave' ? .4 : 3.3; /* far enough in for a truck that drives into the picture to have stopped */
        if (sc.phys) for (let i = 0; i < 50; i++) physStep(.033); if (sc.cam.zoom == null) sc.fit = [sc.fit[0], sc.fit[1], sc.fit[2], sc.fit[3] * .95]; drawScene(sc.t0 + at - .03, 0, W / H); drawScene(sc.t0 + at, 0, W / H); out = { url: renderer.domElement.toDataURL('image/jpeg', .86) };
      }
    } catch (e) { out = null; }
    T3.hide(); setTruck(null); clearStage(); setSky('day'); ground.visible = props.visible = true; renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false); if (out) storyPics[key] = out; return out;
  };
  // The home screen: his newest trucks at work on the site. One works in front, the others drive by.
  T3.home = function (el, ids) {
    if (!T3.ok) return false; ids = ids.filter(id => BUILD[id]).slice(0, 3); if (!ids.length) ids = ['dump'];
    const m = get(ids[0]), rad = Math.max(3.4, Math.sqrt(m.size.x * m.size.x + m.size.y * m.size.y + m.size.z * m.size.z) / 2), hr = new Date().getHours();
    const spec = { main: ids[0], at: [2.5, 0, 0], also: [], ground: 'dirt', sky: hr < 8 ? 'dawn' : hr >= 18 ? 'dusk' : 'day', cam: { th: 1.05, ph: .2 },
      props: [['road', { z: -11 }], ['cone', { x: -3, z: 5 }], ['cone', { x: 8, z: 5.4 }], ['pile', { x: -15, z: -4, s: 3 }], ['pile', { x: 17, z: -3, s: 3.4 }], ['bricks', { x: -9, z: 4.5 }], ['worker', { x: 8.6, z: 4.4, ry: 4.3, wave: 1 }], ['house', { x: -8, z: -22 }], ['house', { x: 9, z: -22, alt: 1 }], ['tree', { x: 22, z: -19 }], ['tree', { x: -22, z: -18 }]],
      fit: [m.center.x + 1.2, Math.min(m.center.y, 3.2), 0, rad * 1.12] };
    if (ids[1]) spec.also.push({ id: ids[1], at: [0, -11, 0], move: 'cross', act: 'idle' }); if (ids[2]) spec.also.push({ id: ids[2], at: [-rad - 7, -3.5, .5], act: null });
    return showSpec(el, spec, 'home', 0, null);
  };
  function showSpec(el, spec, sid, li, meta) {
    if (spec.place) { const q = PLACE[spec.place](meta || {}); spec = Object.assign({}, spec, { place: null, ground: q.ground, at: q.at, props: q.props.concat(spec.props || []) }); }
    opts = {}; host = el; if (renderer.domElement.parentNode !== el) { el.textContent = ''; el.appendChild(renderer.domElement); }
    { let had = 0; const th = spec.cam && spec.cam.th != null ? spec.cam.th : .8, hat = !spec.ground || spec.ground === 'dirt' || spec.ground === 'mine', L = (spec.props || []).map(q => { if (q[0] === 'person' && q[1].who === 'eli') had = 1; if (q[0] !== 'worker' || !q[1] || !q[1].kid || had) return q; had = 1; return ['person', Object.assign({}, q[1], { who: 'eli', ry: .3 - th, hat })]; }); // the child in a story is Elijah himself, turned so his face shows; a hard hat on work sites
      if (meta && meta.el && !had && !(spec.main === 'vanny') && spec.fit) L.push(['person', { who: 'eli', x: spec.fit[0] + spec.fit[3] * .42 * Math.cos(th + .5), z: spec.fit[2] + spec.fit[3] * .42 * Math.sin(th + .5), ry: .2 - th, hat, wave: 1, fore: 1 }]); if (spec.gen) L.forEach(q => { if (q[0] === 'person') q[1] = Object.assign({}, q[1], { fore: 1 }); }); /* he stands nearer the camera than the truck, so his face can be seen */
      spec = Object.assign({}, spec, { props: L }); }
    setTruck(null); clearStage(); setSky(spec.sky || 'day'); ground.visible = true; props.visible = false; ground.material = GROUND[spec.ground] || GROUND.dirt;
    const S = { sid, li, meta, spec, sink: spec.sink || 0, actors: [], ups: [], cam: spec.cam || {}, t0: performance.now() / 1000, main: null };
    const put = (id, at, act, move) => { const t = get(id); t.g.userData.truck = true; stage.add(t.g); const a = { t, at: at || [0, 0, 0], act: act === undefined ? null : act, move }; S.actors.push(a); return a; };
    if (spec.main) S.main = put(spec.main, spec.at, spec.act, spec.move).t;
    (spec.also || []).forEach(a => put(a.id, a.at, a.act, a.move));
    const pg = new THREE.Group(); stage.add(pg);
    (spec.props || []).forEach(p => { const before = pg.children.length, up = PROP[p[0]](pg, p[1] || {}); if (typeof up === 'function') S.ups.push(up); if (p[1] && p[1].walker) S.walker = pg.children[before]; });
    S.fit = spec.fit || (S.main ? [S.main.center.x + (spec.at ? spec.at[0] : 0), S.main.center.y, S.main.center.z + (spec.at ? spec.at[1] : 0), Math.sqrt(S.main.size.x * S.main.size.x + S.main.size.y * S.main.size.y + S.main.size.z * S.main.size.z) / 2] : [0, 2, 0, 8]);
    if (spec.phys) { S.phys = spec.phys; S.pt = S.t0; S.actors.forEach(a => { a.t.g.position.set(a.at[0], 0, a.at[1]); a.t.g.rotation.y = a.at[2] || 0; a.t.g.updateMatrixWorld(true); physTruck(a.t); }); physSpawn(S); }
    sc = S;
    const fit = () => { if (host === el && el.clientWidth) renderer.setSize(el.clientWidth, el.clientHeight, false); }; fit();
    if (ro) ro.disconnect(); if (window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(el); }
    if (!raf) loop(); return true;
  };

  /* ---------- more detail for the plainer machines (added after each one is built) ---------- */
  const DETAIL = {
    skid(g, t) {
      rbox(g, .55, .62, 1.08, M.yellowD, -.98, 1.62, 0, .06); for (let i = 0; i < 5; i++) box(g, .02, .05, .86, M.black, -1.262, 1.42 + i * .1, 0); rbox(g, .24, .5, 1.2, M.black, -1.08, .98, 0, .06);
      [1, -1].forEach(s => { box(g, .04, .12, .16, M.red, -1.27, 1.2, s * .46); box(g, .1, .08, .16, M.lamp, .56, 2.34, s * .36); box(g, .5, .05, .26, M.steel, 0, .74, s * .72); box(g, 1.2, .1, .1, M.black, -.05, 1.5, s * .58);
        for (let i = 0; i < 5; i++) box(g, .02, .94, .02, M.black, -.55 + i * .22, 1.93, s * .5); [1.66, 1.93, 2.2].forEach(y => box(g, 1.14, .02, .02, M.black, -.1, y, s * .5));
        cyl(g, .02, .26, M.black, .12, 1.56, s * .26, 'y'); g.add(mesh(new THREE.SphereGeometry(.04, 8, 6), M.red2, .12, 1.71, s * .26)); });
      box(g, .1, .08, .16, M.lamp, -.72, 2.34, 0); cyl(g, .045, .5, M.chrome, -1.0, 2.1, .36, 'y'); box(g, .1, .5, .46, M.black, -.5, 1.75, 0); strut(g, [.05, 1.78, -.42], [.05, 1.78, .42], .022, M.chrome); beacon(g, -.1, 2.47, 0);
      box(g, 1.92, .1, 1.17, M.black, -.05, 1.38, 0); box(g, .02, .3, .7, M.black, .905, 1.05, 0);
    },
    sweeper(g) {
      [1, -1].forEach(s => { box(g, .03, 1.5, .014, M.seam, 1.35, 1.6, s * .962); box(g, .14, .04, .03, M.chrome, 1.52, 1.5, s * .97); box(g, .05, .34, .18, M.black, 2.2, 2.0, s * 1.14); strut(g, [2.1, 1.9, s * .95], [2.2, 2.0, s * 1.12], .016, M.black);
        box(g, 1.5, 1.0, .014, M.seam, -1.2, 1.9, s * 1.006); box(g, 1.46, .96, .016, M.white, -1.2, 1.9, s * 1.008); box(g, .1, .04, .03, M.chrome, -1.2, 1.5, s * 1.02); box(g, .05, .14, .2, M.red, -2.52, 1.3, s * .7); box(g, .05, .1, .1, M.amber, -2.52, 1.3, s * .9);
        box(g, .5, .04, .24, M.steel, 1.4, .5, s * 1.0); cyl(g, .05, .9, M.black, .4, .75, s * .85, 'x'); });
      for (let i = 0; i < 4; i++) box(g, .02, .04, 1.5, M.chrome, 2.63, 1.0 + i * .1, 0); box(g, .02, .14, .4, M.white, 2.78, .78, 0); box(g, .02, 1.3, 1.7, M.seam, -2.512, 1.75, 0); box(g, .03, .06, 1.5, M.chrome, -2.53, 2.3, 0);
      cyl(g, .16, .5, M.black, -.2, 2.72, .5, 'y'); cyl(g, .08, 1.2, M.black, -.2, 2.9, .5, 'x'); for (let i = -1; i <= 1; i++) box(g, .06, .05, .1, M.amber, 1.9, 2.58, i * .5);
      const w = box(g, .012, .5, .02, M.black, 2.34, 2.0, .2); w.rotation.z = Math.atan2(-.95, .55);
    },
    _old_police(g) {
      [1, -1].forEach(s => { box(g, .05, .26, .16, M.black, 1.0, 1.55, s * 1.0); box(g, .03, .6, .014, M.seam, .2, 1.0, s * .962); box(g, .03, .6, .014, M.seam, -1.0, 1.0, s * .962); box(g, .12, .035, .03, M.chrome, .0, 1.15, s * .97); box(g, .12, .035, .03, M.chrome, -1.15, 1.15, s * .97);
        const bd = mesh(new THREE.CircleGeometry(.2, 6), M.yellow, -.45, .98, s * .972); bd.rotation.y = s > 0 ? 0 : Math.PI; g.add(bd); cyl(g, .07, .1, M.chrome, 1.25, 1.45, s * .96, 'x'); box(g, .06, .5, .06, M.steel, 2.6, .85, s * .5);
        prof(g, [[1.0, .62], [1.1, 1.0], [2.0, 1.0], [2.1, .62], [2.0, .9], [1.1, .9]], .1, M.black, 0, 0, s * .96, .01); prof(g, [[-2.0, .62], [-1.9, 1.0], [-1.0, 1.0], [-.9, .62], [-1.0, .9], [-1.9, .9]], .1, M.black, 0, 0, s * .96, .01); });
      box(g, .06, .06, 1.3, M.steel, 2.6, 1.05, 0); box(g, .06, .06, 1.3, M.steel, 2.6, .7, 0); for (let i = 0; i < 4; i++) box(g, .02, .04, 1.1, M.chrome, 2.42, .75 + i * .08, 0); box(g, .02, .13, .38, M.white, 2.46, .62, 0); box(g, .02, .13, .38, M.white, -2.46, .62, 0);
      cyl(g, .012, .8, M.black, -1.5, 2.45, .5, 'y'); box(g, .9, .05, 1.3, M.black, -.4, 2.07, 0);
    },
    _old_pickup(g) {
      [1, -1].forEach(s => { box(g, .05, .22, .16, M.black, 1.55, 1.5, s * 1.0); box(g, .03, .56, .014, M.seam, .55, 1.0, s * .937); box(g, .03, .56, .014, M.seam, -.4, 1.0, s * .937); box(g, .12, .035, .03, M.chrome, .3, 1.2, s * .945); box(g, .05, .16, .26, M.red, -2.52, 1.2, s * .78);
        cyl(g, .03, 2.0, M.chrome, -1.5, 1.8, s * .88, 'x'); [-2.4, -.6].forEach(x => cyl(g, .025, .12, M.chrome, x, 1.76, s * .88, 'y')); box(g, .6, .04, .2, M.steel, .7, .5, s * .98);
        prof(g, [[1.05, .62], [1.15, 1.02], [2.05, 1.02], [2.15, .62], [2.05, .92], [1.15, .92]], .1, M.black, 0, 0, s * .94, .01); prof(g, [[-2.05, .62], [-1.95, 1.02], [-1.05, 1.02], [-.95, .62], [-1.05, .92], [-1.95, .92]], .1, M.black, 0, 0, s * .94, .01); });
      for (let i = 0; i < 4; i++) box(g, .02, .04, 1.1, M.chrome, 2.52, .98 + i * .08, 0); box(g, .02, .13, .38, M.white, 2.67, .7, 0); rbox(g, .5, .4, 1.6, M.steel, -.75, 1.48, 0, .04); box(g, .02, .04, 1.4, M.chrome, -.49, 1.6, 0); cyl(g, .012, .7, M.black, 1.2, 2.4, -.6, 'y');
      const w = box(g, .012, .45, .02, M.black, 1.56, 1.72, .15); w.rotation.z = -.72;
    },
    zamboni(g) {
      [1, -1].forEach(s => { box(g, .05, .14, .26, M.lamp, 1.92, 1.25, s * .7); box(g, .05, .14, .2, M.red, -1.92, 1.25, s * .75); box(g, 2.0, .04, .014, M.seam, .2, 1.2, s * 1.004); box(g, .5, .04, .22, M.steel, -1.0, .52, s * 1.02); });
      box(g, .5, .08, .5, M.black, -1.2, 1.52, -.5); cyl(g, .02, .5, M.black, -1.0, 1.8, -.1, 'y'); g.add(mesh(new THREE.SphereGeometry(.045, 8, 6), M.red2, -1.0, 2.07, -.1)); rbox(g, .5, .5, .8, M.steel, -1.3, 1.75, .45, .06); cyl(g, .06, .7, M.black, -1.3, 2.2, .45, 'y');
      strut(g, [-1.75, 1.5, -.95], [-1.75, 2.3, -.95], .02, M.chrome); strut(g, [-1.75, 2.3, -.95], [-.7, 2.3, -.95], .02, M.chrome); strut(g, [-.7, 2.3, -.95], [-.7, 1.5, -.95], .02, M.chrome); beacon(g, -1.5, 2.45, -.5);
      box(g, 1.0, .5, .014, M.white, .8, 1.95, 1.0); box(g, .7, .1, .016, M.blueC, .8, 1.95, 1.004); for (let i = 0; i < 3; i++) box(g, .02, .04, 1.6, M.seam, 1.92, .9 + i * .12, 0);
    },
    trencher(g) {
      rbox(g, .5, .4, .5, M.black, -.4, 1.72, 0, .05); box(g, .1, .55, .46, M.black, -.62, 2.1, 0); [1, -1].forEach(s => { cyl(g, .02, .3, M.black, -.1, 1.9, s * .22, 'y'); g.add(mesh(new THREE.SphereGeometry(.04, 8, 6), M.red2, -.1, 2.07, s * .22)); box(g, .1, .08, .14, M.lamp, .14, 2.74, s * .4); box(g, .05, .14, .2, M.lamp, 1.53, 1.4, s * .42); box(g, .5, .04, .22, M.steel, .3, .78, s * 1.0); strut(g, [.1, 1.7, s * .6], [-.9, 1.7, s * .6], .02, M.chrome); });
      for (let i = 0; i < 4; i++) box(g, .02, .05, .8, M.black, 1.535, .98 + i * .1, 0); cyl(g, .05, .6, M.chrome, 1.0, 1.95, .4, 'y'); cyl(g, .12, .3, M.black, .9, 1.8, -.4, 'y'); box(g, 2.42, .12, 1.32, M.black, .3, .8, 0); beacon(g, -.4, 2.87, 0); box(g, .5, .3, .04, M.black, .3, 1.3, .66);
    },
    paver(g) {
      rbox(g, .5, .45, .5, M.black, -1.3, 2.02, .5, .05); box(g, .1, .6, .46, M.black, -1.55, 2.4, .5); rbox(g, .5, .6, .6, M.steel, -.7, 2.1, .5, .05); const sw = mesh(new THREE.TorusGeometry(.14, .025, 6, 14), M.black, -.85, 2.5, .5); sw.rotation.y = Math.PI / 2; sw.rotation.z = .5; g.add(sw);
      [1, -1].forEach(s => { strut(g, [-.5, 1.8, s * 1.18], [-.5, 2.5, s * 1.18], .02, M.chrome); strut(g, [-1.9, 1.8, s * 1.18], [-1.9, 2.5, s * 1.18], .02, M.chrome); strut(g, [-.5, 2.5, s * 1.18], [-1.9, 2.5, s * 1.18], .02, M.chrome); box(g, .1, .08, .14, M.lamp, -.42, 3.2, s * .9); box(g, .1, .08, .14, M.lamp, -2.0, 3.2, s * .9); box(g, .9, .5, .014, M.black, .2, 1.3, s * 1.204); for (let i = 0; i < 4; i++) box(g, .7, .03, .02, M.yellow, .2, 1.14 + i * .1, s * 1.21); });
      cyl(g, .06, .7, M.chrome, .6, 2.05, -.8, 'y'); box(g, 3.02, .12, 2.42, M.black, -.4, .78, 0); beacon(g, -1.2, 3.34, 0); const au = cyl(g, .14, 2.3, M.steel, -2.05, .3, 0); for (let i = 0; i < 8; i++) box(au, .3, .03, .05, M.black, 0, 0, -1 + i * .28).rotation.z = i * .8;
    },
    sidewalk(g) {
      for (let i = 0; i < 4; i++) box(g, .02, .05, .8, M.black, -1.505, .8 + i * .1, 0); [1, -1].forEach(s => { box(g, .04, .12, .16, M.red, -1.51, 1.25, s * .42); box(g, .3, .04, .2, M.steel, .2, .5, s * .62); }); cyl(g, .04, .5, M.chrome, -1.1, 1.65, .35, 'y'); box(g, 1.42, .1, 1.12, M.black, -.8, .64, 0);
    },
    box(g) { [1, -1].forEach(s => { box(g, .9, 1.7, .014, M.seam, -.2, 2.9, s * 1.204); box(g, .86, 1.66, .016, M.white, -.2, 2.9, s * 1.206); box(g, .05, .14, .03, M.chrome, .1, 2.7, s * 1.22); for (let i = 0; i < 3; i++) box(g, .08, .06, .03, M.amber, -3.2 + i * 2, 3.9, s * 1.21); box(g, .05, .2, .14, M.red, -3.62, 1.55, s * 1.05); }); box(g, .03, .06, 2.2, M.chrome, -3.63, 1.5, 0); },
    forklift(g, t) { if (t.size.y > 0) [1, -1].forEach(s => { box(g, .08, .06, .14, M.lamp, .5, t.size.y - .12, s * .4); }); }
  };
  Object.keys(DETAIL).forEach(id => { const make = BUILD[id]; if (!make) return; BUILD[id] = function () { const t = make.call(BUILD); try { DETAIL[id](t.g, t); } catch (e) {} return t; }; });
  T3.builds = Object.keys(BUILDS).map(k => ({ id: k, crew: BUILDS[k].crew }));
  T3.ids = Object.keys(BUILD);
  try { T3.ok = init(); } catch (e) { T3.ok = false; }
})();
