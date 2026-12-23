// 读出星链的结点，动画、点击区、花朵锚点都跟随同一张 SVG 星图。
(() => {
    const map = document.querySelector('.pisces');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function branch(id, count) {
        const line = map.querySelector(id);
        const nodes = Array.from(line.points, ({x, y}) => ({x, y}));
        const ring = nodes.slice(-count);
        const center = ring.reduce((p, q) => ({x: p.x + q.x / count, y: p.y + q.y / count}), {x: 0, y: 0});
        return {line, nodes, ring, center, entry: nodes.length - count - 1};
    }
    const north = branch('#north-cord', 3);
    const west = branch('#west-cord', 7);
    const knot = north.nodes[0];
    const canvas = document.createElement('canvas');
    canvas.className = 'rose-light';
    canvas.setAttribute('aria-hidden', 'true');
    const pen = canvas.getContext('2d');
    if (!pen) return;

    const clamp = n => Math.max(0, Math.min(n, 1));
    function smooth(n) {
        const t = clamp(n);
        return t * t * (3 - 2 * t);
    }
    const tau = 2 * Math.PI;
    // 只缩小出场时飞行的星点。星图、花冠及散场的星尘都沿用原尺寸。
    const launchScale = .60;
    const star = new Path2D('M0 -1 Q.04 -.05 .78 0 Q.04 .05 0 1 Q-.04 .05 -.78 0 Q-.04 -.05 0 -1');
    // 三个触点各自计时，共用一块透明画布。播放和冷却期间都不接收同类重播。
    const active = new Map();
    const cooldowns = new Map();
    const cooldownMs = 500;
    let frame, last = -Infinity;

    function cancel() {
        cancelAnimationFrame(frame);
        frame = null;
        for (const effect of active.values()) clearTimeout(effect.timer);
        for (const [button, timer] of cooldowns) {
            clearTimeout(timer);
            button.removeAttribute('aria-disabled');
        }
        active.clear();
        cooldowns.clear();
        canvas.remove();
    }

    // 扩大触控范围，留出星链之间的空隙给背景花瓣。
    function target(kind, label, arm) {
        const el = document.createElementNS(map.namespaceURI, arm ? 'path' : 'circle');
        if (arm) {
            el.setAttribute('d', 'M' + arm.line.getAttribute('points'));
        } else {
            el.setAttribute('cx', knot.x);
            el.setAttribute('cy', knot.y);
            el.setAttribute('r', 12);
        }
        el.setAttribute('class', 'star-target');
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', 0);
        el.setAttribute('aria-label', label);
        const anchor = arm ? arm.nodes[arm.entry] : knot;
        const focus = document.createElementNS(map.namespaceURI, 'circle');
        focus.setAttribute('class', 'star-focus');
        focus.setAttribute('aria-hidden', 'true');
        focus.setAttribute('cx', anchor.x);
        focus.setAttribute('cy', anchor.y);
        focus.setAttribute('r', 8);
        el.addEventListener('click', e => play(el, kind, arm, e));
        el.addEventListener('keydown', e => {
            if (e.key === 'Escape') cancel();
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (!e.repeat) play(el, kind, arm);
        });
        map.append(el, focus);
    }

    const halos = new Map();
    function light(x, y, size, tint, alpha) {
        pen.save();
        pen.translate(x, y);
        pen.scale(size, size);
        pen.globalAlpha *= alpha;
        if (!halos.has(tint)) {
            const glow = pen.createRadialGradient(0, 0, 0, 0, 0, 2.4);
            glow.addColorStop(0, tint + 'a8');
            glow.addColorStop(.32, tint + '35');
            glow.addColorStop(1, tint + '00');
            halos.set(tint, glow);
        }
        pen.fillStyle = halos.get(tint);
        pen.fillRect(-2.4, -2.4, 4.8, 4.8);
        pen.fillStyle = '#fff9e3';
        pen.fill(star);
        pen.restore();
    }

    // 先找离落点最近的星，再沿星链走向鱼头。如果已经在环内，只绕环一周。
    function route(arm, e, start = 0) {
        const {nodes, entry} = arm;
        if (e?.detail) {
            const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM().inverse());
            const d = p => Math.hypot(p.x - point.x, p.y - point.y);
            for (let i = 0; i < nodes.length - 1; i++) if (d(nodes[i]) < d(nodes[start])) start = i;
        }
        const path = nodes.slice(start);
        if (start > entry) path.push(...nodes.slice(entry + 1, start + 1));
        const lengths = [0];
        for (let i = 1; i < path.length; i++) {
            lengths.push(lengths[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
        }
        const length = lengths[lengths.length - 1];
        // 从星链进入时在入环星分出星光，直接点星环则从最近的星出发。
        const entryIndex = Math.max(0, entry - start);
        return {path, lengths, length, seconds: .26 + length / 185,
            source: path[entryIndex], approach: lengths[entryIndex]};
    }

    function distanceAt({length, seconds}, elapsed) {
        const t = clamp(elapsed / seconds);
        return length * (.64 * t + .36 * smooth(t));
    }

    // 短光尾按星图坐标定长。长路径只增加行进时间，不会一次照亮更多星点。
    function trace(track, elapsed, tint, strength = 1) {
        const {path, lengths, seconds} = track;
        if (elapsed <= 0 || elapsed >= seconds + .36) return;
        const head = distanceAt(track, elapsed);
        const tail = Math.max(0, head - 18);
        const intensity = strength * smooth(elapsed / .25) * (1 - smooth((elapsed - seconds + .06) / .42));
        function at(d) {
            const i = lengths.findIndex((v, j) => j && v >= d);
            const f = (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
            const a = path[i - 1], b = path[i];
            return {x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f};
        }
        const from = at(tail), to = at(head);
        const ink = pen.createLinearGradient(from.x, from.y, to.x, to.y);
        ink.addColorStop(0, tint + '00');
        ink.addColorStop(1, '#fff2d9');
        pen.save();
        pen.globalAlpha = intensity * .68;
        pen.strokeStyle = ink;
        pen.lineWidth = .8;
        pen.beginPath();
        pen.moveTo(from.x, from.y);
        for (let i = 1; i < path.length; i++) {
            if (lengths[i] > tail && lengths[i] < head) pen.lineTo(path[i].x, path[i].y);
        }
        pen.lineTo(to.x, to.y);
        pen.stroke();
        pen.restore();
        light(to.x, to.y, 3.5 * launchScale, tint, intensity * .9);
    }

    // 中间走直线，两侧走浅弧。只留一小截渐细的光尾，抵达时两粒微光收拢到花心。
    function flyToRose(source, center, phase, bend, radius, tint, alpha) {
        if (phase <= 0 || alpha <= 0) return;
        const dx = center.x - source.x, dy = center.y - source.y;
        const length = Math.hypot(dx, dy);
        function point(t, offset = 0) {
            const f = smooth(t);
            const side = (bend + offset / length) * Math.sin(f * Math.PI);
            return {x: source.x + dx * f + dy * side, y: source.y + dy * f - dx * side};
        }
        const head = point(phase);
        const tail = point(phase - .16);
        const mid = point(phase - .08);
        if (Math.hypot(head.x - tail.x, head.y - tail.y) > .5) {
            const ink = pen.createLinearGradient(tail.x, tail.y, head.x, head.y);
            ink.addColorStop(0, tint + '00');
            ink.addColorStop(.7, tint + '99');
            ink.addColorStop(1, '#fff6dc');
            pen.save();
            pen.globalAlpha = alpha * .83;
            pen.strokeStyle = ink;
            pen.lineWidth = .72;
            pen.beginPath();
            pen.moveTo(tail.x, tail.y);
            pen.quadraticCurveTo(mid.x, mid.y, head.x, head.y);
            pen.stroke();
            pen.restore();
        }
        const shimmer = Math.sin(Math.PI * clamp(phase / 1.1));
        const first = point(phase - .07, 1.85);
        const last = point(phase - .16, -1.42);
        light(first.x, first.y, 1.22, tint, alpha * shimmer * .82);
        light(last.x, last.y, .87, tint, alpha * shimmer * .65);
        light(head.x, head.y, radius * launchScale, tint, alpha);
    }

    // 沿星链走到入口后，主光点才离开星环。
    function sideEntrance(track, elapsed, center, tint) {
        if (elapsed >= track.seconds + .36) return;
        const {source, approach, length} = track;
        const progress = clamp((distanceAt(track, elapsed) - approach) / (length - approach));
        trace(track, elapsed, tint, 1 - .62 * smooth(progress / .25));
        if (progress <= 0 || progress >= 1) return;
        const alpha = smooth(progress / .21) * (1 - smooth((progress - .70) / .30));
        flyToRose(source, center, progress / .84, .13 * Math.sign(center.x - source.x), 4.3, tint, alpha);
    }

    const pink = ['#8b345e', '#d75c98', '#ff8dad', '#ffbfd0', '#ffeecd'];
    const violet = ['#553691', '#675bd4', '#9484ff', '#a7d5fc', '#e4fbff'];
    const pearl = ['#a7a2ce', '#c7bfdf', '#eee3ff', '#fff5db', '#ffffff'];
    const coral = ['#a34065', '#ea6481', '#ff9a92', '#ffd4b4', '#fff0df'];

    function colors(kind, dye) {
        if (kind === 'pink') return pink;
        if (kind === 'violet') return violet;
        if (dye <= 0) return pearl;
        if (dye >= 1) return coral;
        return pearl.map((color, i) => {
            const channels = [1, 3, 5].map(offset => {
                const a = parseInt(color.slice(offset, offset + 2), 16);
                const b = parseInt(coral[i].slice(offset, offset + 2), 16);
                return Math.round(a + dye * (b - a));
            });
            return 'rgb(' + channels.join(',') + ')';
        });
    }

    // 由外层花瓣到花心。花瓣的方位、长度和卷边各异。
    const layers = [
        [0, [1, .88, 1.04, .93, .97]],
        [.71, [.76, .81, .67, .78, .66]],
        [.39, [.61, .52, .58, .56]],
        [1.13, [.45, .39, .42, .38]],
        [.8, [.29, .27, .23]],
        [1.76, [.17, .15, .11]]
    ];
    const petals = layers.flatMap(([angle, sizes], row) => sizes.map((size, j) => ({
        angle: angle + j * tau / sizes.length + .11 * Math.sin(3 * j + row),
        row, size, delay: .044 * row + .079 * Math.sin(j * 5 + row)
    })));
    const petal = new Path2D('M-.36 .17 C-.41 -.16 -.98 -.32 -.74 -.78 C-.66 -.96 -.47 -.89 -.22 -1 C.04 -1.13 .15 -.9 .39 -.97 C.62 -1 .81 -.76 .72 -.53 Q.58 -.08 .22 .25Z');
    const lip = new Path2D('M-.75 -.48 C-.73 -.8 -.32 -.74 -.17 -.88 C.03 -1.03 .21 -.79 .4 -.89 Q.59 -.97 .72 -.7 C.43 -.94 .39 -.5 -.04 -.66 Q-.42 -.8 -.75 -.48Z');
    const edge = new Path2D('M-.75 -.48 C-.73 -.8 -.32 -.74 -.17 -.88 C.03 -1.03 .21 -.79 .4 -.89 Q.59 -.97 .72 -.7');

    function rose(kind, age, release, tint, center, scale) {
        if (age <= 0 || release >= 1) return;
        pen.save();
        pen.translate(center.x, center.y);
        pen.rotate(-.26 + .09 * smooth(age / .94));
        pen.scale(scale, .9 * scale);
        pen.globalAlpha = smooth(age / .28) * (1 - smooth(release));
        const halo = pen.createRadialGradient(0, 0, 0, 0, 0, 78);
        halo.addColorStop(0, tint + '5c');
        halo.addColorStop(.56, tint + '0c');
        halo.addColorStop(1, tint + '00');
        pen.fillStyle = halo;
        pen.fillRect(-78, -78, 156, 156);
        let row = -1, palette;
        for (const p of petals) {
            if (p.row !== row) {
                row = p.row;
                palette = colors(kind, smooth((age - 1.29 + row * .13) / .94));
            }
            const unfold = smooth((age - p.delay) / .72);
            const radius = (8 + 31 * unfold) * p.size;
            pen.save();
            pen.rotate(p.angle + (1 - unfold) * .7);
            pen.translate(0, -release * release * (32 * p.size + 5));
            pen.scale(radius * (.82 + row * .12), radius * (.58 + .42 * unfold));
            const silk = pen.createLinearGradient(-.1, .06, .23, -1.05);
            silk.addColorStop(0, palette[0]);
            silk.addColorStop(.43, palette[1]);
            silk.addColorStop(.84, palette[2]);
            silk.addColorStop(1, palette[3]);
            const alpha = pen.globalAlpha;
            pen.globalAlpha = alpha * .15;
            pen.fillStyle = silk;
            pen.fill(petal);
            const fold = pen.createLinearGradient(-.72, -.48, .42, -.84);
            fold.addColorStop(0, palette[1]);
            fold.addColorStop(.43, palette[2]);
            fold.addColorStop(.8, palette[3]);
            fold.addColorStop(1, palette[2]);
            pen.globalAlpha = alpha * .39;
            pen.fillStyle = fold;
            pen.fill(lip);
            pen.globalAlpha = alpha * .88;
            pen.lineWidth = .012 + .45 / radius;
            pen.strokeStyle = palette[4];
            pen.stroke(edge);
            if (row < 3) {
                pen.fillStyle = palette[4];
                pen.beginPath();
                pen.arc(.4, -.89, .77 / radius, 0, tau);
                pen.fill();
            }
            pen.restore();
        }
        pen.restore();
        // 星尘在花朵完全展开时掠过边缘，始终留在星图内。
        for (let i = 0; i < 19; i++) {
            const a = i * 2.4 + age * .22;
            const t = (age * .74 + i * .381) % 1;
            const r = (33 + 23 * t) * scale * smooth(age / .74);
            const alpha = Math.sin(t * Math.PI) * (1 - release) * smooth(age / .58);
            light(center.x + r * Math.cos(a), center.y + r * .86 * Math.sin(a),
                i % 5 ? .77 : 2.17, '#ffe9b1', alpha);
        }
    }

    // 右侧星光回到七星环，结星的光分向两条星链。
    function returnStars(kind, t, tint, center, scale) {
        const destinations = kind === 'violet' ? west.ring : [knot, ...north.nodes.slice(1, 4), ...west.nodes.slice(1, 5)];
        for (let i = 0; i < destinations.length * 3; i++) {
            const p = clamp((t - (i % 5) * .045) * 1.24);
            if (p <= 0 || p >= 1) continue;
            const angle = i * 2.4;
            const dist = scale * (13 + (i % 4) * 7);
            const dx = dist * Math.cos(angle), dy = dist * Math.sin(angle);
            const alpha = smooth(p * 5) * (1 - smooth((p - .65) / .35));
            const goal = destinations[i % destinations.length];
            const f = smooth(p);
            const curl = Math.sin(p * Math.PI) * 1.38;
            const x = center.x + (goal.x - center.x) * f + dx * (1 - f) - dy * curl;
            const y = center.y + (goal.y - center.y) * f + dy * (1 - f) + dx * curl;
            light(x, y, 1.2 + i % 3, tint, alpha * .9);
        }
    }

    function fitCanvas() {
        const host = map.parentElement;
        const box = host.getBoundingClientRect(), bounds = map.getBoundingClientRect();
        const view = map.viewBox.baseVal;
        const dpr = Math.min(2, devicePixelRatio || 1);
        canvas.width = Math.ceil(box.width * dpr);
        canvas.height = Math.ceil(box.height * dpr);
        pen.scale(dpr, dpr);
        pen.translate(bounds.left - box.left, bounds.top - box.top);
        pen.scale(bounds.width / view.width, bounds.height / view.height);
        pen.translate(-view.x, -view.y);
        if (!canvas.isConnected) host.append(canvas);
    }

    function paint(now) {
        pen.save();
        pen.resetTransform();
        pen.clearRect(0, 0, canvas.width, canvas.height);
        pen.restore();
        for (const effect of active.values()) effect.render(now);
    }

    function tick(now) {
        if (now - last >= 15) {
            last = now;
            paint(now);
        }
        frame = requestAnimationFrame(tick);
    }

    // 只在增加、移除花朵时同步一次。静态模式不启动逐帧动画。
    function sync() {
        canvas.dataset.rose = [...active.keys()].join(' ');
        if (!active.size) {
            cancelAnimationFrame(frame);
            frame = null;
            canvas.remove();
            return;
        }
        if (!canvas.isConnected) fitCanvas();
        if (reduced.matches) paint(performance.now());
        else if (frame == null) frame = requestAnimationFrame(tick);
    }

    function play(button, kind, arm, event) {
        if (cooldowns.has(button)) return;
        const tint = {pink: '#ffaabf', violet: '#aaaaff', pearl: '#ffe5b1'}[kind];
        // 只收小花冠和伴随的星尘，星图、行进路线与触控区保持原尺寸。
        const scale = .9 * {pink: .39, violet: .62, pearl: .68}[kind];
        const center = arm ? arm.center : {x: knot.x + 14, y: knot.y - 42};
        const paths = arm ? [route(arm, event, arm.entry)] : [route(north), route(west)];
        const start = performance.now();
        const still = reduced.matches;
        const bloomAt = arm ? paths[0].seconds - .45 : .8;
        const timeScale = 1.55;
        const duration = {pink: 1.76, violet: 1.88, pearl: 2.68}[kind];
        const release = 1.34;
        const petals = !still && kind === 'pink'
            ? Bihua.scatter('rose', 34 * scale, 55, (x, y, alpha) => light(x, y, 1.45, tint, alpha))
            : null;
        const lifetime = still ? 1400 : 1000 * (bloomAt + (duration + release) * timeScale);

        function render(now) {
            if (still) {
                rose(kind, kind === 'pearl' ? 1.51 : .98, 0, tint, center, scale);
                return;
            }
            const elapsed = Math.max(0, now - start) / 1000;
            const age = (elapsed - bloomAt) / timeScale;
            const drift = (age - duration) / release;
            if (arm) {
                sideEntrance(paths[0], elapsed, center, tint);
            } else {
                paths.forEach((path, i) => trace(path, elapsed - (.12 + i * .22), tint));
                const phase = elapsed / 1.08;
                const alpha = smooth(elapsed / .24) * (1 - smooth((smooth(phase) - .55) / .45));
                flyToRose(knot, center, phase, 0, 4, '#ffe7ad', alpha);
            }
            rose(kind, age, clamp(drift * 2.15), tint, center, scale);
            if (drift <= 0 || drift >= 1) return;
            if (petals) {
                pen.save();
                pen.translate(center.x, center.y);
                petals.paint(pen, drift * petals.duration);
                pen.restore();
            } else {
                returnStars(kind, drift, tint, center, scale);
            }
        }

        const timer = setTimeout(() => {
            active.delete(kind);
            sync();
        }, lifetime);
        active.set(kind, {render, timer});
        button.setAttribute('aria-disabled', 'true');
        cooldowns.set(button, setTimeout(() => {
            cooldowns.delete(button);
            button.removeAttribute('aria-disabled');
        }, lifetime + cooldownMs));
        sync();
    }

    target('pink', '左侧星链，绽放樱粉玫瑰', north);
    target('violet', '右侧星链，绽放蓝紫玫瑰', west);
    // 最后放置结星，在交汇处优先响应它的点击。
    target('pearl', '结星，月白玫瑰渐变为珊瑚粉');
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
    reduced.addEventListener('change', cancel);
    window.addEventListener('resize', () => {
        if (!active.size) return;
        fitCanvas();
        paint(performance.now());
    });
})();
