// 双鱼小栈首页 · 点花瓣、彼岸花和番茄钟花雨。
(() => {
    'use strict';
    const bloomChance = 0.40;
    const bloomScale = .60;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const active = new Set();
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const tau = 2 * Math.PI;
    function ease(n) {
        const t = clamp(n, 0, 1);
        return t * t * (3 - 2 * t);
    }
    let frame;

    // 每次只重绘触点附近。所有效果都以秒计时，结束后释放画布。
    function animate(now) {
        for (const fx of active) {
            const elapsed = Math.max(0, now - fx.start) / 1000;
            if (elapsed >= fx.duration) {
                fx.ctx.canvas.remove();
                active.delete(fx);
                continue;
            }
            const {ctx, x, y, w, h} = fx;
            ctx.clearRect(x, y, w, h);
            ctx.save();
            fx.paint(ctx, elapsed);
            ctx.restore();
        }
        frame = active.size ? requestAnimationFrame(animate) : null;
    }
    function effect(name, duration, paint, x = 0, y = 0, w = innerWidth, h = innerHeight) {
        if (reduced.matches || document.hidden) return;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.setAttribute('aria-hidden', 'true');
        canvas.className = 'petal-effect';
        canvas.dataset.effect = name;
        const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(3500000 / (w * h)));
        canvas.width = Math.ceil(w * dpr);
        canvas.height = Math.ceil(h * dpr);
        canvas.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
        ctx.setTransform(dpr, 0, 0, dpr, -x * dpr, -y * dpr);
        document.body.append(canvas);
        active.add({ctx, start: performance.now(), duration, paint, x, y, w, h});
        if (frame == null) frame = requestAnimationFrame(animate);
    }
    function clearEffects() {
        cancelAnimationFrame(frame);
        frame = null;
        for (const {ctx} of active) ctx.canvas.remove();
        active.clear();
    }

    const shard = new Path2D('M-1 .36C-.38 .28 -.53 -.66 .96 -.4Q.63 .28 -.12 .29Q-.55 .21 -1 .36Z');
    const crease = new Path2D('M-1 .36Q.2 -.11 .96 -.4Q.51 .1 -.09 .09Q-.54 .1 -1 .36Z');

    function flake(ctx, x, y, angle, size, roll, color, alpha) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(size, size * (.14 + .86 * Math.abs(Math.cos(roll))));
        ctx.globalAlpha = alpha;
        const film = ctx.createLinearGradient(-1, .36, .9, -.4);
        film.addColorStop(0, color + '0b');
        film.addColorStop(.63, color + 'ab');
        film.addColorStop(1, color + '43');
        ctx.fillStyle = film;
        ctx.fill(shard);
        ctx.strokeStyle = color + 'ad';
        ctx.lineWidth = .104;
        ctx.stroke(shard);
        ctx.fillStyle = '#fffaff8a';
        ctx.fill(crease);
        ctx.restore();
    }

    // 只在点出彼岸花时测量一次。先试触点，再试附近的留白，
    // 用实际文字范围避让按钮和标题，卡片的空白部分仍然可以开花。
    function flowerPosition(x, y, size) {
        const busy = [];
        const range = document.createRange();
        for (const el of document.querySelectorAll('#tabs button, main :is(h2,p,.home-icon,.ui-icon), .footer')) {
            if (el.closest('[hidden]')) continue;
            if (el.matches('h2,p,.footer')) {
                range.selectNodeContents(el);
                busy.push(...range.getClientRects());
            } else {
                busy.push(el.getBoundingClientRect());
            }
        }
        // 副花、花蕊与花梗按同一比例避让，屏幕边缘另留几像素。
        const halfWidth = Math.max(14 + size * 1.04, size * 1.53) * bloomScale + 4;
        const above = size * 1.53 * bloomScale + 4, below = size * 3.5 * bloomScale + 3;
        const ox = clamp(x, halfWidth, innerWidth - halfWidth), oy = clamp(y, above, innerHeight - below);
        const positions = [[ox, oy]];
        for (const r of busy) {
            positions.push([r.left - halfWidth, oy], [r.right + halfWidth, oy],
                [ox, r.top - below], [ox, r.bottom + above]);
        }
        let cx = ox, cy = oy, best = Infinity;
        for (const [px, py] of positions) {
            if (px < halfWidth || px > innerWidth - halfWidth || py < above || py > innerHeight - below) continue;
            if (Math.hypot(px - ox, py - oy) > 68) continue;
            let cost = Math.hypot(px - x, py - y);
            for (const r of busy) {
                const overlap = Math.min(px + halfWidth - r.left, r.right - px + halfWidth,
                    py + below - r.top, r.bottom - py + above);
                if (overlap > 0) cost += 4 * overlap;
            }
            if (cost < best) {
                cx = px;
                cy = py;
                best = cost;
                if (!cost) break;
            }
        }
        return {x: cx, y: cy};
    }

    function picked(event) {
        const petal = event.currentTarget;
        if (petal.classList.contains('spent') || reduced.matches) return;
        const box = petal.getBoundingClientRect();
        if (!box.width || !box.height) return;
        const radius = petal.offsetWidth / 2;
        petal.classList.add('spent');
        const bloom = Math.random() < bloomChance;
        const size = clamp(box.width * 1.8, 18, 32) * .75;
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const center = bloom ? flowerPosition(x, y, size) : {x, y};
        // 靠边时让风偏向屏幕内侧，触点与原先的点击范围不变。
        const wind = clamp((innerWidth / 2 - center.x) / 90, -1, 1) * (bloom ? 28 : 18);
        const {paint, duration} = bloom ? Bihua.bloom(size, bloomScale, wind) : Bihua.scatter('tap', radius, wind);
        const side = bloom ? 106 : 72;
        const left = Math.max(0, Math.floor(center.x - side));
        const top = Math.max(0, Math.floor(center.y - 64));
        const right = Math.min(innerWidth, Math.ceil(center.x + side));
        const bottom = Math.min(innerHeight, Math.ceil(center.y + (bloom ? 168 : 124)));
        if (left >= right || top >= bottom) return;
        effect(bloom ? 'bihua' : 'scatter', duration, (ctx, age) => {
            ctx.translate(center.x, center.y);
            paint(ctx, age);
        }, left, top, right - left, bottom - top);
    }
    // 使用浏览器的点击判定，滑动页面和取消触摸不会误触，单次飘落只可触发一次。
    document.querySelectorAll('.petals .p').forEach(petal => {
        petal.addEventListener('click', picked);
        const restore = e => { if (!e.pseudoElement) petal.classList.remove('spent'); };
        petal.addEventListener('animationiteration', restore);
        petal.addEventListener('animationstart', restore);
    });

    // 番茄钟在另一页完成时保留白色花雨，每十次再加入金色花瓣。
    function celebrate(gold) {
        const petals = Array.from({length: gold ? 23 : 9}, (_, i) => ({
            x: Math.random(), delay: Math.random() * 1.28, spin: Math.random() * tau,
            speed: .9 + Math.random() * .22, size: 4.2 + Math.random() * 4.7,
            color: i < 9 ? (i % 2 ? '#fff2fb' : '#ffdfec') : (i % 2 ? '#ffd583' : '#fff0b3')
        }));
        effect('rain', 6.4, (ctx, age) => {
            for (const p of petals) {
                const t = (age - p.delay) * p.speed / 4.55;
                if (t <= 0 || t >= 1) continue;
                const x = innerWidth * p.x + Math.sin(p.spin + t * 6) * 36;
                const y = (innerHeight + 36) * t - 18;
                flake(ctx, x, y, p.spin + t * 5, p.size, t * 8 + p.spin, p.color,
                    .8 * ease(t / .15) * (1 - ease((t - .67) / .33)));
            }
        });
    }
    let pending = null;
    if ('BroadcastChannel' in window) {
        const channel = new BroadcastChannel('petal-channel');
        channel.onmessage = ({data}) => {
            if (data?.type !== 'pomo_complete' || reduced.matches) return;
            const gold = data.count > 0 && data.count % 10 === 0;
            if (document.hidden) pending = gold;
            else celebrate(gold);
        };
    }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) clearEffects();
        else if (pending !== null) {
            celebrate(pending);
            pending = null;
        }
    });
    reduced.addEventListener('change', () => {
        pending = null;
        clearEffects();
    });
    window.addEventListener('resize', clearEffects);
})();
