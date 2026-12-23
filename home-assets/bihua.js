// 首页和赏花页共用彼岸花的花瓣曲线、散落的玫瑰花瓣和粒子运动。
const Bihua = (() => {
    'use strict';

    function drawTepalPath(ctx, len, wid, curl) {
        const w2=wid*0.5, w3=wid*0.25, m1=len*0.38, m2=len*0.70, m3=len*0.92, cx2=curl*len*0.16;
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.bezierCurveTo(m1,-w2, m2,-wid, m3+cx2,-w3);
        ctx.quadraticCurveTo(len*1.02+cx2*0.4,0, m3*0.65+cx2,0);
        ctx.quadraticCurveTo(len*1.02+cx2*0.4,w3, m3+cx2,w3);
        ctx.bezierCurveTo(m2,wid, m1,w2, 0,0);
        ctx.closePath();
    }

    // 参照飘落花瓣的卷边和背光面，简化成小尺寸仍看得清的三种配色。
    // 首次用到时才绘制贴图，散落时只需翻转和旋转，不逐帧重画渐变。
    const colors = [
        ['#ffd1b9', '#f76281', '#9b396d'],
        ['#ffd2d8', '#db79ae', '#8b65b4'],
        ['#ffc4cb', '#ed496a', '#982a62']
    ];
    const textures = [];
    function petalTexture(index) {
        if (textures[index]) return textures[index];
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 54;
        const g = canvas.getContext('2d');
        const [edge, body, shadow] = colors[index];
        const silk = g.createLinearGradient(8, 4, 34, 48);
        silk.addColorStop(0, edge);
        silk.addColorStop(.42, body);
        silk.addColorStop(1, shadow);
        g.fillStyle = silk;
        g.fill(new Path2D('M11 51C13 40 1 32 3 17Q4 5 15 8Q21 10 26 5C37-2 47 9 44 22Q41 39 11 51Z'));
        g.fillStyle = shadow + 'a8';
        g.fill(new Path2D('M11 51Q27 41 31 24L30 34Q40 29 44 16Q46 37 11 51Z'));
        g.fillStyle = edge;
        g.fill(new Path2D('M3 20Q5 4 15 8Q21 10 26 5Q37-2 43 12C30 4 30 20 17 15Q7 12 3 20Z'));
        g.lineWidth = 2;
        g.strokeStyle = '#fff2e3be';
        g.stroke(new Path2D('M12 50Q43 38 44 20Q45 6 34 4'));
        textures[index] = canvas;
        return canvas;
    }

    // 花瓣翻到侧面时，卷边收成一道细光，背面的亮度稍低。
    function drawRosePetal(c, index, roll, width, height) {
        const face = Math.cos(roll);
        c.save();
        c.scale(face, 1);
        c.globalAlpha *= .83 + .17 * face;
        c.imageSmoothingQuality = 'medium';
        c.drawImage(petalTexture(index % colors.length), -width / 2, -height / 2, width, height);
        c.restore();
    }

    function smooth(t) {
        t = Math.max(0, Math.min(1, t));
        return t * t * (3 - 2 * t);
    }

    // 时间单位是秒。每种效果分开控制脱落间隔、总时长与运动幅度。
    const motions = {
        tap:    {spread: .38, duration: 2.24, reach: 28, lift: 20, fall: 88,  width: 8.4, min: 3, max: 5},
        flower: {spread: .86, duration: 3.24, reach: 45, lift: 21, fall: 118, width: 7.1, min: 7, max: 10},
        rose:   {spread: .62, duration: 2.08, reach: 20, lift: 10, fall: 44,  width: 6.6, min: 7, max: 7},
        viewer: {spread: 1.1, duration: 4.15, reach: 80, lift: 39, fall: 220, width: 12, min: 15, max: 15}
    };

    // 每片只在开始时选一次轨迹。接下来按实际经过的时间绘制，掉帧时也不会补发一团。
    function scatter(kind, radius, wind = 0, glint) {
        const {spread, duration, reach, lift, fall, width, min, max} = motions[kind];
        const count = Math.max(min, Math.min(max, Math.round(radius * (kind === 'tap' ? .55 : .68))));
        const firstAngle = Math.random() * Math.PI * 2;
        const petals = Array.from({length: count}, (_, i) => {
            const u = i / (count - 1);
            const jitter = i && i < count - 1 ? (Math.random() - .5) * .38 / (count - 1) : 0;
            const start = spread * (.8 * u + .2 * u * u + jitter);
            // 首尾分开，余下的消散时间稍有交错。最后一片淡尽时恰好回收画布。
            const life = (duration - spread) * (.72 + .28 * u + (1 - u) * Math.random() * .14);
            const angle = firstAngle + i * 2.4 + (Math.random() - .5) * .35;
            const x = Math.cos(angle), y = Math.sin(angle);
            const size = width * (.76 + .38 * Math.random());
            const offset = radius * (.48 + .39 * Math.random());
            return {
                start, life, angle, size, fadeAt: .32 + .18 * Math.random(),
                x: offset * x, y: offset * y,
                dx: reach * x * (.66 + .34 * Math.random()),
                dy: lift * (y * .86 - .76),
                drop: fall * (.78 + .32 * Math.random()),
                curl: (.11 + Math.random() * .14) * reach,
                turn: (i % 2 ? 1 : -1) * (1.2 + Math.random() * 1.9),
                back: i % 4 === 2 ? Math.PI : 0
            };
        });

        function paint(c, age) {
            if (age < 0 || age >= duration) return;
            for (let i = 0; i < petals.length; i++) {
                const p = petals[i];
                const t = (age - p.start) / p.life;
                if (t <= 0 || t >= 1) continue;
                const appear = smooth(t / .12);
                const fade = smooth((t - p.fadeAt) / (1 - p.fadeAt));
                // 离开花心后横向速度渐缓，重力接手，同一股风吹出略有错位的摆幅。
                const drift = 1 - (1 - t) ** 4;
                const swing = Math.sin(t * 7 + p.angle) * Math.sin(Math.PI * t);
                const x = p.x + p.dx * drift + wind * t * t + p.curl * swing;
                const y = p.y + p.dy * drift + p.drop * t * t * (1.5 - .5 * t);
                const size = p.size * (.68 + .32 * appear) * (1 - .21 * fade);
                const roll = p.back + 1.17 * Math.sin(p.angle + t * 5.4);
                const opacity = .92 * appear * (1 - fade);
                c.save();
                c.translate(x, y);
                c.rotate(p.angle + p.turn * t + .42 * swing);
                c.globalAlpha *= opacity;
                drawRosePetal(c, i, roll, size, size * 1.19);
                c.restore();
                if (glint && i % 3 === 1) glint(x - size * .52, y + size * .42, opacity * Math.sin(Math.PI * t));
            }
        }
        return {paint, duration};
    }

    // 花梗只剩几粒细尘，随花淡去，不再在原处悬停数秒。
    function stemDust(length) {
        const count = Math.max(4, Math.min(14, Math.round(length / 8)));
        const dust = Array.from({length: count}, (_, i) => ({
            y: length * (i + .5) / count,
            dx: (i % 2 ? 1 : -1) * (2 + 6 * Math.random()),
            r: (.5 + .6 * Math.random()) * (length > 100 ? 1.6 : 1),
            start: .24 + .4 * Math.random()
        }));
        return (c, age) => {
            if (age < .24 || age >= 1.64) return;
            c.save();
            c.fillStyle = '#a34460';
            for (const p of dust) {
                const t = age - p.start;
                if (t <= 0 || t >= 1) continue;
                c.globalAlpha = .46 * smooth(t / .21) * (1 - smooth(t));
                c.beginPath();
                c.arc(p.dx * t, p.y - t * 7, p.r, 0, Math.PI * 2);
                c.fill();
            }
            c.restore();
        };
    }

    // ---- 一朵花 (同 bihua.html drawFlower) ----
    function drawOneFlower(c, _cx, _cy, sz, rot, bt) {
        c.save();
        c.translate(_cx, _cy);
        c.rotate(rot);
        const pl = sz * (0.25 + bt * 0.75);
        let pw2 = sz * 0.10 * bt; if (pw2 < 0.5) pw2 = 0.5;
        // 6 花瓣
        for (let i = 0; i < 6; i++) {
            const a = (i/6)*Math.PI*2 - Math.PI/2 + (i%2===0?0.08:-0.08);
            c.save(); c.rotate(a);
            const gr = c.createRadialGradient(0,0,0, 0,pl*0.5,pl);
            gr.addColorStop(0,'rgba(195,55,75,0.88)');
            gr.addColorStop(0.25,'rgba(215,65,85,0.9)');
            gr.addColorStop(0.6,'rgba(185,40,55,0.85)');
            gr.addColorStop(0.85,'rgba(155,25,42,0.75)');
            gr.addColorStop(1,'rgba(110,15,28,0.4)');
            c.fillStyle = gr;
            drawTepalPath(c, pl, pw2, 0.5 * bt);
            c.fill();
            if (bt > 0.3) { c.strokeStyle = 'rgba(255,160,180,'+(0.15*bt)+')'; c.lineWidth = 0.6; c.stroke(); }
            c.restore();
        }
        // 雄蕊
        for (let i = 0; i < 6; i++) {
            const a = (i/6)*Math.PI*2 - Math.PI/2 + (i%2===0?0.18:-0.18)+(i-3)*0.06;
            c.save(); c.rotate(a);
            const sl = pl * 1.5 * (0.15 + bt * 0.85) * (0.82 + i * 0.04);
            c.strokeStyle = 'rgba(200,85,105,'+(0.4+bt*0.35)+')';
            c.lineWidth = 0.7;
            c.beginPath(); c.moveTo(0,0); c.lineTo(0,-sl); c.stroke();
            if (bt > 0.2) {
                c.fillStyle = '#b54a4a';
                c.beginPath(); c.arc(0,-sl,1.2,0,Math.PI*2); c.fill();
                c.fillStyle = 'rgba(255,200,110,'+(0.35*bt)+')';
                c.beginPath(); c.arc(0,-sl,0.5,0,Math.PI*2); c.fill();
            }
            c.restore();
        }
        c.fillStyle = 'rgba(150,38,55,'+(0.25+bt*0.25)+')';
        c.beginPath(); c.arc(0,0,2.5*bt,0,Math.PI*2); c.fill();
        c.restore();
    }

    // ---- 花梗 (同 bihua.html drawStem) ----
    function drawStem(c, fx, baseY, bt, stemLen) {
        const topY = baseY - stemLen;
        const topW = (4.0 + bt * 2.5) / 2 * 0.8;
        const botW = 0.12;
        c.save();
        c.beginPath();
        c.moveTo(fx-topW, topY);
        c.quadraticCurveTo(fx-(topW+botW)*0.5, (topY+baseY)*0.5, fx-botW, baseY);
        c.quadraticCurveTo(fx, baseY+1, fx+botW, baseY);
        c.quadraticCurveTo(fx+(topW+botW)*0.5, (topY+baseY)*0.5, fx+topW, topY);
        c.closePath();
        const sg = c.createLinearGradient(fx-topW,topY,fx+topW,topY);
        sg.addColorStop(0,'rgba(130,42,55,'+(0.7*bt)+')');
        sg.addColorStop(0.3,'rgba(185,65,80,'+(0.8*bt)+')');
        sg.addColorStop(0.7,'rgba(165,55,72,'+(0.78*bt)+')');
        sg.addColorStop(1,'rgba(120,35,48,'+(0.7*bt)+')');
        c.fillStyle = sg; c.fill();
        // 高光线
        c.strokeStyle = 'rgba(230,140,160,'+(0.12*bt)+')';
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(fx-topW*0.3, topY+4);
        c.quadraticCurveTo(fx-(topW+botW)*0.25, (topY+baseY)*0.5, fx-botW*0.2, baseY-3);
        c.stroke();
        // 刺 (简化)
        const thorns = [{t:0.2,s:1,sz:3.5},{t:0.4,s:-1,sz:3.0},{t:0.6,s:1,sz:2.5},{t:0.78,s:-1,sz:2.0}];
        for (let i = 0; i < thorns.length; i++) {
            const d = thorns[i];
            const ty = topY + d.t * (baseY - topY);
            const lt = (ty-topY)/(baseY-topY);
            const sx = fx + (topW-botW)*(1-lt)*(-0.15);
            let tsz = d.sz * bt; if (tsz < 0.2) tsz = 0.2;
            c.fillStyle = 'rgba(165,55,72,'+(0.5*bt)+')';
            c.beginPath();
            c.moveTo(sx, ty);
            c.lineTo(sx+d.s*tsz*2, ty-tsz*0.9);
            c.lineTo(sx+d.s*tsz*1.2, ty+tsz*0.3);
            c.closePath(); c.fill();
        }
        c.restore();
    }

    function bloom(size, scale = 1, wind = 0) {
        // 保留 1.8 秒绽放、0.6 秒停留，花粉仍以原来的 60 Hz 步长运动。
        const fx = 0, topY = 0, stemLen = size * 3.5;
        const pollenPs = [];
        const bloomFrames = 108, scatterAt = bloomFrames + 36, fadeTime = 1.08;
        const petals = scatter('flower', size * scale, wind);
        const dust = stemDust(stemLen * scale);
        const duration = scatterAt / 60 + petals.duration;
        let frame = 0, bloomT = 0, sparkle = 0, glowPhase = 0;

        function render(c, sinceRelease) {
            const flowerAlpha = 1 - smooth(sinceRelease / fadeTime);
            if (flowerAlpha > 0) {
                c.save();
                c.scale(scale, scale);
                c.globalAlpha = flowerAlpha;
                if (bloomT > 0.2) {
                    const gi = (0.12 + Math.sin(glowPhase) * 0.05 + Math.sin(glowPhase * 0.7) * 0.03) * bloomT;
                    const gr = c.createRadialGradient(fx, topY, 0, fx, topY, size * 3);
                    gr.addColorStop(0, 'rgba(200,60,80,' + gi + ')');
                    gr.addColorStop(0.5, 'rgba(160,40,60,' + gi * .5 + ')');
                    gr.addColorStop(1, 'rgba(80,10,30,0)');
                    c.fillStyle = gr;
                    c.beginPath();
                    c.arc(fx, topY, size * 3, 0, Math.PI * 2);
                    c.fill();
                }
                drawOneFlower(c, fx, topY, size, 0, bloomT);
                drawOneFlower(c, fx - 14, topY + 4, size * .68, -.25, bloomT);
                drawStem(c, fx, topY + stemLen, bloomT, stemLen);
                drawPollen(c);
                drawSparkle(c);
                c.restore();
            }
            dust(c, sinceRelease);
            petals.paint(c, sinceRelease);
        }

        // ---- 花粉粒子 (向四周飘散) ----
        function maybeSpawnPollen() {
            if (Math.random() > 0.18) return;   // ~每5帧触发一次
            for (let i = 0; i < 2; i++) {
                const a = Math.random() * Math.PI * 2;
                const sp = 0.035 + Math.random() * 0.07;   // 原速30%降低
                pollenPs.push({
                    x: fx + (Math.random() - 0.5) * size * 0.4,
                    y: topY + (Math.random() - 0.5) * size * 0.3,
                    vx: Math.cos(a) * sp,
                    vy: Math.sin(a) * sp,
                    life: 1,
                    de: 0.002 + Math.random() * 0.003,
                    sz: 0.6 + Math.random() * 0.8,
                });
            }
        }
        function updatePollen() {
            for (let i = pollenPs.length - 1; i >= 0; i--) {
                const p = pollenPs[i];
                p.x += p.vx + Math.sin(p.life * 20 + i) * 0.03;
                p.y += p.vy;
                p.life -= p.de;
                if (p.life <= 0) pollenPs.splice(i, 1);
            }
        }
        function drawPollen(c) {
            if (!pollenPs.length) return;
            for (let i = 0; i < pollenPs.length; i++) {
                const p = pollenPs[i];
                c.save();
                c.globalAlpha *= p.life * .7;
                const gr = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.sz * p.life);
                gr.addColorStop(0, '#ffbb44');
                gr.addColorStop(0.5, '#ea9030');
                gr.addColorStop(1, 'rgba(200,100,30,0)');
                c.fillStyle = gr;
                c.beginPath(); c.arc(p.x, p.y, p.sz * p.life, 0, Math.PI*2); c.fill();
                c.restore();
            }
        }

        // ---- 雄蕊闪烁 (效果3: 蕊尖端随机闪白金微光) ----
        function updateSparkle() {
            sparkle = Math.max(0, 0.2 + Math.sin(glowPhase * 1.5) * 0.18);
        }
        function drawSparkle(c) {
            if (sparkle < 0.01 || bloomT < 0.2) return;
            for (let i = 0; i < 6; i++) {
                const a = (i/6)*Math.PI*2 - Math.PI/2 + (i%2===0?0.18:-0.18)+(i-3)*0.06;
                const pl = size * (0.25 + bloomT * 0.75);
                const sl = pl * 1.5 * (0.15 + bloomT * 0.85) * (0.82 + i * 0.04);
                const ex = fx + Math.sin(a) * sl;
                const ey = topY - Math.cos(a) * sl;
                c.save();
                const s = sparkle * 0.7;
                c.globalAlpha *= s;
                const gr = c.createRadialGradient(ex, ey, 0, ex, ey, 3);
                gr.addColorStop(0, '#fffef0');
                gr.addColorStop(0.3, 'rgba(255,220,150,'+s+')');
                gr.addColorStop(1, 'rgba(255,200,100,0)');
                c.fillStyle = gr;
                c.beginPath(); c.arc(ex, ey, 3 + sparkle * 2, 0, Math.PI*2); c.fill();
                c.restore();
            }
        }

        function paint(ctx, age) {
            const sinceRelease = age - scatterAt / 60;
            // 花蕊隐去就停止推进花粉，剩余时间只画仍可见的花瓣。
            const target = Math.min(Math.floor(age * 60), scatterAt + Math.ceil(fadeTime * 60));
            while (frame < target) {
                frame++;
                if (frame <= scatterAt) {
                    bloomT = 1 - (1 - Math.min(1, frame / bloomFrames)) ** 3;
                    maybeSpawnPollen();
                    updateSparkle();
                    glowPhase += .05;
                }
                updatePollen();
            }
            render(ctx, sinceRelease);
        }
        return {paint, duration};
    }

    return {bloom, scatter, stemDust, drawTepalPath};
})();
