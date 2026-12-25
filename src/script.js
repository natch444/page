// Décor en pixel art : la scène est peinte pixel par pixel sur un canvas de 480×270,
// puis agrandie par le CSS sans lissage (image-rendering: pixelated).
//
// Les éléments fixes (ciel, nuages, Fuji, berges, torii, jardin) sont peints une seule fois
// dans des calques hors écran. À chaque image, on ne redessine que ce qui bouge :
// le courant du fleuve, le shishi-odoshi, la lanterne et les feuilles d'érable.
(() => {
	const W = 480;
	const H = 270;
	const TAU = Math.PI * 2;

	const sceneCanvas = document.getElementById("scene");
	if (!sceneCanvas) return;
	const frontCanvas = document.getElementById("leaves-front");
	const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

	// ---------- hasard reproductible ----------
	let seed = 1337;
	function rnd() {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}
	const rand = (a, b) => a + rnd() * (b - a);
	const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
	const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
	function hash(x, y) {
		let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
	}
	// Bruit doux (interpolation entre valeurs aléatoires d'une grille).
	function vnoise(x, y) {
		const xi = Math.floor(x);
		const yi = Math.floor(y);
		const fx = x - xi;
		const fy = y - yi;
		const s = (t) => t * t * (3 - 2 * t);
		const a = hash(xi, yi) + (hash(xi + 1, yi) - hash(xi, yi)) * s(fx);
		const b = hash(xi, yi + 1) + (hash(xi + 1, yi + 1) - hash(xi, yi + 1)) * s(fx);
		return a + (b - a) * s(fy);
	}
	// Tramage ordonné (Bayer 4×4) : le dégradé « pixel art » classique.
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
	const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
	// Choisit une teinte dans une rampe à partir d'une valeur continue, avec tramage.
	// « band » règle la largeur de la zone tramée entre deux teintes (1 = dégradé entièrement tramé).
	function ramp(tones, v, x, y, band = 1) {
		const i = Math.floor(v);
		const f = clamp((v - i - (1 - band) / 2) / band, 0, 1);
		return tones[clamp(i + (f > bayer(x, y) ? 1 : 0), 0, tones.length - 1)];
	}

	function rgb(hex) {
		const v = parseInt(hex.slice(1), 16);
		return ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0;
	}
	const pal = (arr) => arr.map(rgb);

	// ---------- tampon de pixels ----------
	class Buf {
		constructor(w = W, h = H) {
			this.w = w;
			this.h = h;
			this.d = new Uint32Array(w * h);
		}
		set(x, y, c) {
			x = Math.floor(x);
			y = Math.floor(y);
			if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
		}
		get(x, y) {
			return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : 0;
		}
		rect(x, y, w, h, c) {
			for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
		}
		blit(o) {
			for (let i = 0; i < o.d.length; i++) if (o.d[i]) this.d[i] = o.d[i];
		}
		toCanvas() {
			const c = document.createElement("canvas");
			c.width = this.w;
			c.height = this.h;
			const ctx = c.getContext("2d");
			const img = ctx.createImageData(this.w, this.h);
			new Uint32Array(img.data.buffer).set(this.d);
			ctx.putImageData(img, 0, 0);
			return c;
		}
	}

	// ---------- géométrie ----------
	function cubicPts(p0, p1, p2, p3, n = 24) {
		const out = [];
		for (let i = 0; i <= n; i++) {
			const t = i / n;
			const u = 1 - t;
			out.push([0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]));
		}
		return out;
	}
	function quadPts(p0, p1, p2, n = 8) {
		const out = [];
		for (let i = 0; i <= n; i++) {
			const t = i / n;
			const u = 1 - t;
			out.push([0, 1].map((k) => u * u * p0[k] + 2 * u * t * p1[k] + t * t * p2[k]));
		}
		return out;
	}
	// Bord de fleuve : cubiques enchaînées [p0, c1, c2, p1, c1, c2, p2].
	function edgePts(e) {
		let out = [];
		for (let k = 0; k + 3 < e.length; k += 3) out = out.concat(cubicPts(e[k], e[k + 1], e[k + 2], e[k + 3]));
		return out;
	}
	function fillPoly(pts, plot) {
		let minY = Infinity;
		let maxY = -Infinity;
		for (const p of pts) {
			minY = Math.min(minY, p[1]);
			maxY = Math.max(maxY, p[1]);
		}
		for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
			const yc = y + 0.5;
			const xs = [];
			for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
				const [x1, y1] = pts[i];
				const [x2, y2] = pts[j];
				if (y1 > yc !== y2 > yc) xs.push(x1 + ((yc - y1) / (y2 - y1)) * (x2 - x1));
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				const a = Math.max(0, Math.ceil(xs[k] - 0.5));
				const b = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
				for (let x = a; x <= b; x++) plot(x, y);
			}
		}
	}
	function polyMask(pts) {
		const m = new Uint8Array(W * H);
		fillPoly(pts, (x, y) => (m[y * W + x] = 1));
		return m;
	}
	// Trait épais le long d'une polyligne.
	function stroke(buf, pts, w, color) {
		for (let i = 0; i + 1 < pts.length; i++) {
			const [x0, y0] = pts[i];
			const [x1, y1] = pts[i + 1];
			const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1;
			for (let s = 0; s <= steps; s++) {
				const x = x0 + ((x1 - x0) * s) / steps;
				const y = y0 + ((y1 - y0) * s) / steps;
				const r = w / 2;
				for (let j = Math.floor(y - r); j <= y + r; j++) {
					for (let k = Math.floor(x - r); k <= x + r; k++) {
						if ((k + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 <= r * r + 0.25) buf.set(k, j, typeof color === "function" ? color(k, j) : color);
					}
				}
			}
		}
	}

	// Boules ombrées (feuillages, nuages, rochers) : éclairage venant du haut à droite,
	// 3 à 6 teintes tramées, bord légèrement irrégulier, contour optionnel.
	function shadeBlobs(target, list, tones, { bias = 0, outline = 0, bottom = Infinity, rough = 0.15, band = 0.45 } = {}) {
		// On travaille dans un tampon limité à la zone de l'objet (+1 px pour le contour).
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		for (const b of list) {
			const sy = b.sy || 1;
			x0 = Math.min(x0, Math.floor(b.x - b.r - 2));
			x1 = Math.max(x1, Math.ceil(b.x + b.r + 2));
			y0 = Math.min(y0, Math.floor(b.y - b.r * sy - 2));
			y1 = Math.max(y1, Math.ceil(b.y + b.r * sy + 2));
		}
		const bw = x1 - x0 + 1;
		const bh = y1 - y0 + 1;
		const tmp = new Uint32Array(bw * bh);
		for (const b of list) {
			const sy = b.sy || 1;
			for (let y = Math.floor(b.y - b.r * sy - 1); y <= b.y + b.r * sy + 1; y++) {
				if (y > bottom) continue;
				for (let x = Math.floor(b.x - b.r - 1); x <= b.x + b.r + 1; x++) {
					const dx = (x + 0.5 - b.x) / b.r;
					const dy = (y + 0.5 - b.y) / (b.r * sy);
					const d2 = dx * dx + dy * dy;
					const edge = 1 + rough * (hash(x * 3 + 1, y * 7 + 2) - 0.5);
					if (d2 > edge * edge) continue;
					const nz = Math.sqrt(Math.max(0, 1 - d2));
					const lum = (dx * 0.45 - dy * 0.75 + nz * 0.5 + bias + 0.85) / 1.9;
					tmp[(y - y0) * bw + (x - x0)] = ramp(tones, lum * tones.length - 0.5, x, y, band);
				}
			}
		}
		const at = (i, j) => (i < 0 || j < 0 || i >= bw || j >= bh ? 0 : tmp[j * bw + i]);
		if (outline) {
			const add = [];
			for (let j = 0; j < bh; j++) {
				for (let i = 0; i < bw; i++) {
					if (!tmp[j * bw + i] && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) add.push(j * bw + i);
				}
			}
			for (const k of add) tmp[k] = outline;
		}
		for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) if (tmp[j * bw + i]) target.set(x0 + i, y0 + j, tmp[j * bw + i]);
	}

	// Découpe chaque lobe en sous-touffes ; celles du bas sont peintes d'abord.
	function foliage(lobes, k = 6) {
		const list = [];
		for (const [x, y, r] of lobes) {
			list.push({ x, y, r: r * 0.75 });
			const m = Math.max(2, Math.round(r / k));
			for (let i = 0; i < m; i++) {
				const a = rand(0, TAU);
				const d = Math.sqrt(rnd()) * r * 0.55;
				list.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, r: r * rand(0.42, 0.62) });
			}
		}
		return list.sort((a, b) => b.y - a.y);
	}

	// Cumulus : bouffées empilées, base plate.
	function cumulus(cx, baseY, w, h) {
		const puffs = [];
		for (let L = 0; L < 4; L++) {
			const t = L / 3;
			const width = w * (1 - t * 0.6);
			const count = Math.max(2, Math.round(5 - L));
			const y = baseY - h * 0.16 - t * h * 0.58;
			for (let j = 0; j < count; j++) {
				const x = cx - width / 2 + ((j + 0.5) / count) * width + rand(-0.05, 0.05) * w + t * w * 0.06;
				puffs.push({ x, y: y + rand(-0.05, 0.05) * h, r: rand(0.13, 0.2) * w * (1 - t * 0.3) });
			}
		}
		return puffs.sort((a, b) => a.y - b.y);
	}

	// ---------- palettes ----------
	const C = {
		sky: pal(["#2f74d0", "#3f86dc", "#5a9be6", "#7db3ee", "#a3cdf4", "#c9e3f7", "#e8f3f6"]),
		cloud: pal(["#8ea6cf", "#b3c6e3", "#dfe9f5", "#ffffff"]),
		fuji: { snow: rgb("#ffffff"), snowSh: rgb("#c4d2ee"), lit: rgb("#86a2dc"), mid: rgb("#6884c6"), sh: rgb("#4d64a8"), rav: rgb("#3f5394"), haze: rgb("#a9c2e6") },
		range: [rgb("#8aa4d6"), rgb("#7591c6"), rgb("#a9c2e6")],
		mist: rgb("#d6e8f2"),
		water: pal(["#e0f2fb", "#b9e2f6", "#8ccbee", "#5aa7dc", "#3f8ccc", "#2f6fb0", "#285f9c"]),
		grass: pal(["#d3dc8e", "#c2d45a", "#a6c44c", "#8cb043", "#729a3a", "#5a8333", "#476b2b"]),
		tuft: pal(["#3f6427", "#4f7a30", "#6f9a38", "#c2d45a"]),
		maple: pal(["#7a2317", "#c8441f", "#ec7a2c", "#ffb347"]),
		mapleVivid: pal(["#6a1018", "#c02a22", "#ea5a2a", "#ff9a3c"]),
		trunk: [rgb("#3a2428"), rgb("#5a3a32"), rgb("#8a5a4a")],
		red: { lit: rgb("#f0603c"), mid: rgb("#d63e2c"), sh: rgb("#9c271f"), ink: rgb("#2a2228"), inkHi: rgb("#5d5566"), gold: rgb("#e0b44e") },
		reed: { stem: rgb("#9c8a52"), plume: pal(["#f6ebcd", "#e3d3a6", "#fffaf0"]) },
		stone: pal(["#4a4c5a", "#6e7080", "#9a9aa2", "#c8c4ba", "#e2ddd0"]),
		bamboo: pal(["#3e6420", "#5f8f2e", "#8fbf45", "#c5e36a"]),
		wall: { plaster: rgb("#f4e6c6"), shade: rgb("#d8c49c"), line: rgb("#ffffff"), base: rgb("#8f8279"), roof: rgb("#33405c"), roofHi: rgb("#5d6f96") },
		gravel: { base: rgb("#f2ead6"), line: rgb("#d8caa8"), shade: rgb("#d4d2da") },
		lantern: { lit: rgb("#d4d0c6"), mid: rgb("#a39f98"), sh: rgb("#6f6f7d"), out: rgb("#4a4a58"), win: rgb("#ffd17b"), win2: rgb("#ffb549") },
		wood: [rgb("#4a3022"), rgb("#6b4a30"), rgb("#9a7452")],
		flower: [rgb("#e8281e"), rgb("#a8121a"), rgb("#ff5a3c")],
		white: rgb("#ffffff"),
	};

	// ---------- géométrie de la scène (en pixels 480×270) ----------
	const RL = [[237.9, 198.6], [225, 201.6], [196.5, 210], [195, 223.5], [193.5, 237], [162, 252], [120, 270]];
	const RR = [[249.3, 198.6], [244.5, 202.8], [240, 210], [249, 219], [261, 231], [312, 246], [369, 270]];
	const leftEdge = edgePts(RL);
	const rightEdge = edgePts(RR);
	const riverPoly = rightEdge.concat(leftEdge.slice().reverse());
	const RIVER = polyMask(riverPoly);
	const inRiver = (x, y) => x >= 0 && y >= 0 && x < W && y < H && RIVER[y * W + x] === 1;
	const HORIZON = 198;

	// Flancs concaves : raides près du sommet, qui s'étalent largement vers la base (moins « pyramide »).
	const fujiPoly = [
		...cubicPts([-70, 206], [30, 198], [112, 142], [141.6, 86.4]),
		...quadPts([141.6, 86.4], [146.4, 82.2], [151.5, 83.4]),
		...quadPts([151.5, 83.4], [156.3, 81.6], [161.1, 83.4]),
		...quadPts([161.1, 83.4], [166.2, 82.2], [171, 86.4]),
		...cubicPts([171, 86.4], [200, 142], [282, 198], [384, 206]),
	];
	const FUJI = polyMask(fujiPoly);
	const PEAK = [156.3, 82.2];

	const PIVOT = [333, 238.5];
	const TUBE = { from: -28.5, to: 23, half: 3 };

	// ---------- ambiance : météo et heure du visiteur ----------
	// mood.kind : null (beau temps), "rain", "snow" ou "storm" ; mood.night : vrai la nuit.
	// Par défaut (et en cas d'échec), c'est le décor de jour ensoleillé, sans aucun changement.
	let mood = { kind: null, night: false };
	const SKIES = {
		rain: pal(["#5d6f86", "#6c7e94", "#7d8ea2", "#909fb0", "#a5b2c0", "#bac4cf", "#cdd4dc"]),
		storm: pal(["#2c3546", "#364152", "#424e60", "#4f5c6e", "#5e6a7c", "#6d798a", "#7e8998"]),
		snow: pal(["#8fa3bd", "#9db0c7", "#acbdd1", "#bccadb", "#cbd6e4", "#dae2ec", "#e8eef4"]),
		night: pal(["#0a0f2c", "#0f163a", "#141e48", "#1b2856", "#243364", "#2f4272", "#3d5180"]),
	};
	// Étalonnage : on désature, puis on multiplie chaque canal (assombrir, bleuir la nuit).
	const GRADES = {
		rain: { desat: 0.35, mul: [0.8, 0.84, 0.92], add: 0 },
		storm: { desat: 0.45, mul: [0.6, 0.64, 0.74], add: 0 },
		snow: { desat: 0.35, mul: [0.95, 0.98, 1.04], add: 10 },
		night: { desat: 0.35, mul: [0.34, 0.4, 0.64], add: 0 },
	};
	// Couleurs qui éclairent : elles ne sont jamais assombries (fenêtre de la lanterne).
	// Elles doivent rester uniques : aucune autre partie du décor ne les utilise.
	const GLOW = new Set([C.lantern.win, C.lantern.win2, rgb("#ff7646"), rgb("#d9502f"), rgb("#ffb26e"), rgb("#ffd79a")]);

	// La nuit, les lanternes éclairent ce qui les entoure : près d'elles, chaque pixel reprend
	// une partie de sa couleur de jour, réchauffée. Niveaux tramés pour garder l'aspect pixel art.
	const LIGHTS = [
		{ x: 116, y: 222, r: 44, k: 1 }, // chōchin à côté du samouraï
		{ x: 459, y: 226, r: 22, k: 0.6 }, // lanterne de pierre du jardin
	];
	const lightLv = new Float32Array(W * H);
	const lightRaw = new Float32Array(W * H); // intensité continue, sans trame
	for (const l of LIGHTS) {
		for (let y = Math.floor(l.y - l.r); y <= l.y + l.r; y++) {
			for (let x = Math.floor(l.x - l.r); x <= l.x + l.r; x++) {
				if (x < 0 || y < 0 || x >= W || y >= H) continue;
				const d = Math.hypot(x - l.x, (y - l.y) * 1.5) / l.r;
				if (d >= 1) continue;
				const v = Math.pow(1 - d, 1.4) * l.k;
				if (v > lightRaw[y * W + x]) lightRaw[y * W + x] = v;
				const lv = Math.floor(v * 3 + bayer(x, y) * 0.999) / 3;
				if (lv > lightLv[y * W + x]) lightLv[y * W + x] = lv;
			}
		}
	}
	function lightUp(orig, dark, a) {
		a *= 0.85;
		const mix = (o, d, m) => clamp(Math.round(d + (o * m - d) * a), 0, 255);
		const r = mix(orig & 255, dark & 255, 1);
		const g = mix((orig >> 8) & 255, (dark >> 8) & 255, 0.84);
		const b = mix((orig >> 16) & 255, (dark >> 16) & 255, 0.6);
		return ((orig & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
	}
	// Pixels du samouraï dessinés à cette image : la lumière les traite à part (voir shade).
	const samMark = new Uint8Array(W * H);
	const samPix = [];
	// Zone éclairée du samouraï : tout son côté tourné vers la lanterne, de la tête aux genoux.
	const samLit = (i) => Math.hypot((i % W) - 116, (Math.floor(i / W) - 222) * 0.7) < 27;

	// Couleur finale d'un pixel du décor : étalonnage de l'ambiance, puis lumière des lanternes.
	function shade(c, i) {
		// Le samouraï n'a pas de trame ni de teinte ajoutée : le côté tourné vers la lanterne
		// reprend exactement ses couleurs de jour, le reste garde les couleurs de nuit.
		if (samMark[i] && mood.night) return samLit(i) ? c : grade(c);
		const out = grade(c);
		return mood.night && lightLv[i] && !GLOW.has(c) ? lightUp(c, out, lightLv[i]) : out;
	}
	function applyGrade(c, g) {
		let r = c & 255;
		let gr = (c >> 8) & 255;
		let b = (c >> 16) & 255;
		const l = 0.3 * r + 0.59 * gr + 0.11 * b;
		r = (r + (l - r) * g.desat) * g.mul[0] + g.add;
		gr = (gr + (l - gr) * g.desat) * g.mul[1] + g.add;
		b = (b + (l - b) * g.desat) * g.mul[2] + g.add;
		return ((c & 0xff000000) | (clamp(Math.round(b), 0, 255) << 16) | (clamp(Math.round(gr), 0, 255) << 8) | clamp(Math.round(r), 0, 255)) >>> 0;
	}
	const gradeCache = new Map();
	function grade(c) {
		if (!c || GLOW.has(c)) return c;
		let out = gradeCache.get(c);
		if (out === undefined) {
			out = c;
			if (mood.kind) out = applyGrade(out, GRADES[mood.kind]);
			if (mood.night) out = applyGrade(out, GRADES.night);
			gradeCache.set(c, out);
		}
		return out;
	}
	const graded = () => mood.kind || mood.night;
	function gradeBuf(src) {
		const b = new Buf(src.w, src.h);
		for (let i = 0; i < src.d.length; i++) b.d[i] = src.d[i] ? shade(src.d[i], i) : 0;
		return b;
	}

	// ---------- calque : ciel ----------
	function paintSky() {
		const b = new Buf();
		let tones = C.sky;
		if (mood.kind) tones = mood.night ? SKIES[mood.kind].map((c) => applyGrade(c, GRADES.night)) : SKIES[mood.kind];
		else if (mood.night) tones = SKIES.night;
		for (let y = 0; y < H; y++) {
			const v = Math.pow(clamp(y / HORIZON, 0, 1), 1.25) * 6.99;
			for (let x = 0; x < W; x++) b.set(x, y, ramp(tones, v - 0.5, x, y, 0.3));
		}
		// Nuit claire : étoiles et croissant de lune.
		if (mood.night && !mood.kind) {
			for (let i = 0; i < 90; i++) {
				const x = Math.floor(hash(i, 21) * W);
				const y = Math.floor(Math.pow(hash(i, 22), 1.4) * 150);
				const bright = hash(i, 23) > 0.85;
				b.set(x, y, bright ? C.white : rgb(hash(i, 24) > 0.5 ? "#c9d4f2" : "#f2e8c9"));
				if (bright) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.set(x + dx, y + dy, rgb("#7f8fc4"));
			}
			const [mx, my, mr] = [96, 34, 8];
			for (let y = my - mr - 4; y <= my + mr + 4; y++) {
				for (let x = mx - mr - 4; x <= mx + mr + 4; x++) {
					const d = Math.hypot(x - mx, y - my);
					const cut = Math.hypot(x - mx - 4, y - my + 2);
					if (d <= mr && cut > mr - 1) b.set(x, y, d > mr - 1.5 || cut < mr + 0.5 ? rgb("#e6dcb8") : rgb("#fbf4dc"));
				}
			}
		}
		return b;
	}

	// ---------- nuages : un petit sprite par nuage ----------
	function cloudSprite(w, h) {
		const cw = Math.ceil(w * 1.2) + 8;
		const ch = Math.ceil(h * 1.25) + 6;
		const b = new Buf(cw, ch);
		const base = ch - 3;
		shadeBlobs(b, cumulus(cw / 2, base, w, h), C.cloud, { bias: 0.3, rough: 0.06, bottom: base, band: 0.25 });
		return b;
	}

	// ---------- calque : lointain (Fuji, collines, eau) ----------
	function paintFar(torii) {
		const b = new Buf();
		const F = C.fuji;
		const [px, py] = PEAK;

		// Fuji : faces à l'ombre / éclairée, ravines, calotte neigeuse en coulées, brume en bas.
		for (let y = 0; y < H; y++) {
			for (let x = 0; x < W; x++) {
				if (!FUJI[y * W + x]) continue;
				const dy = Math.max(1, y - py);
				const side = (x + 0.5 - px) / dy;
				const n = (vnoise(x / 6, y / 6) - 0.5) * 0.1;
				let c = side + n < -0.1 ? F.sh : side + n > 0.38 ? F.lit : F.mid;
				const ray = Math.floor(side * 24);
				if (hash(ray, 7) > 0.8 && Math.abs(side * 24 - ray - 0.5) < 0.22 && y > py + 40) c = c === F.lit ? F.mid : F.rav;
				// Neige : profondeur variable selon le « rayon » (coulées).
								const fine2 = Math.floor(side * 30);
				const depth = 34 + (hash(fine2, 3) < 0.4 ? hash(fine2, 5) * 30 : hash(fine2, 9) * 5);
				if (dy < depth - 1 || (dy < depth + 1 && bayer(x, y) < 0.5)) c = side < -0.06 ? F.snowSh : F.snow;
				const haze = (y - 168) / 42;
				if (haze > 0 && bayer(x, y) < haze) c = F.haze;
				b.set(x, y, c);
			}
		}

		// Chaînes lointaines.
		const yR = (x) => 0.3 * (612 + 14 * Math.sin((x / 0.3) * 0.0045 + 0.8) + 8 * Math.sin((x / 0.3) * 0.013 + 2.1) + 5 * Math.sin((x / 0.3) * 0.031));
		const yR2 = (x) => 0.3 * (630 + 9 * Math.sin((x / 0.3) * 0.006 + 2.4) + 5 * Math.sin((x / 0.3) * 0.017 + 0.3));
		for (let x = 0; x < W; x++) {
			const t1 = Math.round(yR(x));
			const t2 = Math.round(yR2(x));
			for (let y = t1; y < H; y++) b.set(x, y, y === t1 ? C.range[2] : C.range[0]);
			for (let y = t2; y < H; y++) b.set(x, y, y === t2 ? C.range[2] : C.range[1]);
		}
		// Brume : nappes éparses étirées à l'horizontale, plus denses près de l'horizon.
		for (let y = 170; y < HORIZON + 2; y++) {
			const profile = 1 - Math.abs(y - 189) / 19;
			for (let x = 0; x < W; x++) {
				const n = vnoise(x / 34 + y * 0.15, y / 2.2) * 0.75 + vnoise(x / 11, y / 1.6) * 0.25;
				const a = (n - 0.45) * 2.8 * profile;
				if (a > bayer(x, y)) b.set(x, y, a > 0.9 ? C.white : C.mist);
			}
		}
		// Forêt lointaine, voilée.
		const farTones = [pal(["#8e8eaa", "#a9a7bc", "#c6c2cc"]), pal(["#9698aa", "#b3b8c0", "#ced4d2"]), pal(["#9c8ea0", "#bba9b2", "#d6c6c4"])];
		let tones = farTones[0];
		for (let x = -3; x < W + 3; x += rand(2, 4)) {
			if (rnd() < 0.15) tones = pick(farTones);
			shadeBlobs(b, [{ x, y: 195 - rand(0, 2), r: rand(2.2, 3.4) }], tones, { rough: 0.2, bias: 0.1 });
		}

		// Eau : rampe de bleus, berges assombries, reflets du ciel, du Fuji et du torii.
		for (let y = 0; y < H; y++) {
			for (let x = 0; x < W; x++) {
				if (!inRiver(x, y)) continue;
				let v = 0.2 + ((y - HORIZON) / 72) * 5.6;
				const nearBank = !inRiver(x - 3, y) || !inRiver(x + 2, y);
				if (nearBank) v += 1;
				let c = ramp(C.water, v, x, y, 0.5);
				const my = Math.round(2 * HORIZON - y);
				if (my >= 0 && FUJI[my * W + x] && (x + y) % 2 === 0) c = ramp(C.water, v + 0.8, x, y);
				// Reflet du torii : miroir autour de ses pieds, une ligne sur trois effacée.
				const tc = torii.get(x, 480 - y);
				if (y > 240 && tc && y % 3) c = tc === C.red.ink || tc === C.red.inkHi ? rgb("#34466e") : rgb("#b0503f");
				// Bandes claires du ciel.
				if (hash(Math.floor(x / 9), y) > 0.93) c = ramp(C.water, v - 1.6, x, y);
				// Écume au bord.
				if ((!inRiver(x - 1, y) || !inRiver(x + 1, y)) && hash(x, y) > 0.35) c = C.white;
				b.set(x, y, c);
			}
		}
		return b;
	}

	// ---------- torii (peint à part pour servir aussi au reflet) ----------
	function paintTorii() {
		const b = new Buf();
		const R = C.red;
		// Piliers : ombre à gauche, lumière à droite.
		for (const x0 of [165, 204]) {
			for (let y = 183; y < 240; y++) {
				b.rect(x0, y, 6, 1, R.mid);
				b.rect(x0, y, 2, 1, R.sh);
				b.set(x0 + 5, y, R.lit);
			}
			b.rect(x0 - 1, 235, 8, 5, R.ink);
			b.rect(x0 + 5, 235, 2, 5, R.inkHi);
			b.rect(x0, 195, 6, 2, R.sh);
			b.rect(x0, 184, 6, 2, R.sh);
		}
		// Nuki (traverse basse).
		b.rect(159, 191, 58, 4, R.mid);
		b.rect(159, 194, 58, 1, R.sh);
		b.rect(159, 191, 58, 1, R.lit);
		// Gakuzuka + plaque.
		b.rect(185, 183, 6, 8, R.sh);
		b.rect(184, 184, 8, 6, R.ink);
		b.rect(185, 185, 6, 4, R.gold);
		b.rect(186, 186, 4, 2, R.ink);
		// Shimaki + kasagi (linteau noir aux extrémités relevées).
		for (let x = 147; x <= 228; x++) {
			const u = (x - 187.5) / 40.5;
			const top = Math.round(177.5 - 3.5 * u * u * u * u - 0.8 * u * u);
			b.set(x, top, R.inkHi);
			b.rect(x, top + 1, 1, 3, R.ink);
			if (x >= 153 && x <= 222) {
				b.rect(x, top + 4, 1, 3, R.mid);
				b.set(x, top + 6, R.sh);
			}
		}
		return b;
	}

	// ---------- calque : premier plan (berges, érable, torii, jardin) ----------
	function paintFront(torii) {
		const b = new Buf();
		const bankL = [[-1, 196.5], ...leftEdge, [-1, 271]];
		const bankR = [[481, 196.5], ...rightEdge, [481, 271]];

		// Herbe : rampe selon la profondeur + taches de lumière et d'ombre.
		const grass = (x, y) => {
			const t = (y - 196) / 74;
			const patch = (vnoise(x / 22, y / 5) - 0.5) * 2.4;
			b.set(x, y, ramp(C.grass, 0.4 + t * 4.8 + patch, x, y));
		};
		fillPoly(bankL, grass);
		fillPoly(bankR, grass);
		const onBank = (x, y) => y > 197 && y < H && x >= 0 && x < W && !inRiver(x, y);

		// Ombres portées (vers la gauche, soleil en haut à droite).
		const shadow = (cx, cy, rx, ry) => {
			for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
				for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
					const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
					if (d < 1 && onBank(x, y) && (d < 0.7 || bayer(x, y) < 0.5)) b.set(x, y, C.grass[5]);
				}
			}
		};
		shadow(66, 244, 44, 7);
		for (let i = 0; i < 12; i++) b.set(158 - i, 241 + (i >> 2), C.grass[5]);

		// Rangées d'arbres au bord du fleuve, au loin.
		const rowTones = [pal(["#8a6a74", "#b08a8a", "#d3b0a0"]), pal(["#8a7a6e", "#b3a080", "#d8c49e"]), pal(["#6e8478", "#94aa8e", "#bccfa8"]), pal(["#9a6a62", "#c48a72", "#e2b08e"])];
		for (const [x0, x1] of [[-3, 238], [250, 483]]) {
			let tones = pick(rowTones);
			for (let x = x0; x < x1; x += rand(2.5, 4)) {
				if (rnd() < 0.12) tones = pick(rowTones);
				shadeBlobs(b, [{ x, y: 197 - rand(0, 2.5), r: rand(2.6, 4) }], tones, { rough: 0.25, bias: 0.05 });
			}
		}

		// Touffes d'herbe, plus grandes vers le premier plan.
		for (let i = 0; i < 700; i++) {
			const y = Math.floor(199 + Math.pow(rnd(), 0.7) * 72);
			const x = Math.floor(rand(0, W));
			if (!onBank(x, y) || x > 345) continue;
			const h = 1 + Math.floor((y - 197) / 18);
			for (let k = 0; k < h; k++) b.set(x, y - k, k === h - 1 && rnd() < 0.5 ? C.tuft[3] : C.tuft[k === 0 ? 0 : 1]);
			if (h > 2) {
				b.set(x - 1, y - 1, C.tuft[1]);
				b.set(x + 1, y - h + 1, C.tuft[2]);
			}
		}

		// Feuilles tombées sous l'érable.
		for (let i = 0; i < 160; i++) {
			const x = 75 + rand(-1, 1) * rand(0, 56);
			const y = 243 + rand(-1, 1) * rand(0, 9);
			if (onBank(Math.floor(x), Math.floor(y))) b.set(x, y, pick([C.maple[1], C.maple[2], C.maple[3]]));
		}

		// Lycoris rouges (higanbana).
		for (const [cx, cy, n] of [[99, 260, 6], [45, 253, 5], [150, 266, 4], [284, 228, 3], [18, 238, 4]]) {
			for (let i = 0; i < n; i++) {
				const x = Math.floor(cx + rand(-9, 9));
				const y = Math.floor(cy + rand(-3, 3));
				if (!onBank(x, y)) continue;
				b.rect(x, y - 3, 1, 3, C.tuft[1]);
				b.set(x, y - 4, C.flower[1]);
				b.set(x - 1, y - 4, C.flower[0]);
				b.set(x + 1, y - 4, C.flower[0]);
				b.set(x, y - 5, C.flower[2]);
				b.set(x - 1, y - 5, C.flower[0]);
				b.set(x + 1, y - 5, C.flower[0]);
			}
		}

		// Érable de gauche : tronc puis feuillage.
		const trunk = (pts, w) => {
			stroke(b, pts, w, C.trunk[0]);
			stroke(b, pts.map(([x, y]) => [x + w * 0.25, y]), Math.max(1, w - 2), C.trunk[1]);
			stroke(b, pts.map(([x, y]) => [x + w * 0.4, y]), 1, C.trunk[2]);
		};
		// Momiji étalé en largeur (silhouette en parasol), peu de détails.
		trunk([[75, 243], [76, 222], [72, 207], [74, 190]], 5);
		trunk([[74, 200], [62, 190], [46, 184], [28, 181]], 3);
		trunk([[74, 197], [90, 188], [106, 183], [122, 181]], 3);
		trunk([[74, 192], [75, 178], [74, 166]], 2);
		shadeBlobs(
			b,
			foliage([[75, 166, 20], [50, 170, 19], [100, 170, 19], [27, 180, 14], [123, 180, 13], [62, 156, 15], [89, 156, 15], [75, 182, 16], [40, 186, 11], [110, 186, 11]], 11),
			C.maple,
			{ outline: rgb("#3f1410"), rough: 0.18, band: 0.2 },
		);

		b.blit(torii);
		// Remous au pied du pilier dans l'eau.
		for (let x = 201; x <= 213; x++) if (hash(x, 1) > 0.3) b.set(x, 241, C.white);

		// Susuki (roseaux).
		const susuki = (x, y, h, lean, big = false) => {
			const steps = Math.ceil(h);
			for (let i = 0; i <= steps; i++) {
				const t = i / steps;
				const px = x + lean * t * t;
				const py = y - h * t;
				b.set(px, py, C.reed.stem);
				if (big) b.set(px + 1, py, C.reed.stem);
				if (t > 0.62) {
					const side = (i % 2 ? 1 : -1) * (lean >= 0 ? 1 : -1);
					const len = big ? 3 : 2;
					for (let k = 1; k <= len; k++) b.set(px + side * k, py + (k >> 1), C.reed.plume[(i + k) % 3]);
				}
			}
		};
		for (let i = 0; i < 12; i++) susuki(rand(112, 160), rand(250, 271), rand(14, 30), rand(-7, 2));
		for (let i = 0; i < 6; i++) susuki(rand(272, 300), rand(221, 231), rand(7, 13), rand(-3, 3));

		// --- Jardin zen ---
		const W_ = C.wall;
		for (let x = 350; x < W; x++) {
			const top = Math.round(212 - ((x - 350) * 8) / 133);
			const bot = Math.round(224 + ((x - 350) * 2) / 133);
			b.set(x, top, W_.roofHi);
			b.rect(x, top + 1, 1, 3, W_.roof);
			for (let y = top + 4; y < bot; y++) b.set(x, y, y < top + 6 ? W_.shade : W_.plaster);
			for (const k of [8, 11, 14]) if (top + k < bot) b.set(x, top + k, W_.line);
			b.rect(x, bot, 1, 2, W_.base);
		}
		// Haies d'automne.
		shadeBlobs(b, foliage([[277, 215, 6], [285, 212, 7], [294, 216, 6]], 3), pal(["#6b2418", "#a8461e", "#e07a2c", "#ffb14a"]), { outline: rgb("#3f160e"), rough: 0.3 });
		shadeBlobs(b, foliage([[328, 216, 6], [337, 213, 7], [347, 217, 7]], 3), pal(["#5e1a1c", "#9c2820", "#d8402c", "#f87a48"]), { outline: rgb("#3a0e10"), rough: 0.3 });

		// Bambous.
		const B = C.bamboo;
		const stalks = [[379, 172], [384, 162], [389, 177], [395, 167], [401, 181], [406, 170]];
		for (const [x, top] of stalks) {
			for (let y = top; y < 248; y++) {
				b.set(x - 1, y, B[1]);
				b.set(x, y, B[2]);
				b.set(x + 1, y, B[3]);
			}
			for (let y = top + 6; y < 246; y += 11) {
				b.rect(x - 1, y, 3, 1, B[0]);
				b.set(x + 1, y + 1, B[3]);
			}
		}
		for (const [x, top] of stalks) {
			for (let i = 0; i < 16; i++) {
				const lx = x + Math.floor(rand(-9, 9));
				const ly = top + Math.floor(rand(-3, 22));
				const dir = lx < x ? -1 : 1;
				const c = i < 8 ? pick([B[0], B[1]]) : pick([B[2], B[3]]);
				for (let k = 0; k < 4; k++) b.set(lx + dir * k, ly + (k > 1 ? 1 : 0), c);
			}
		}

		// Kakei (tuyau en bambou) et son support.
		stroke(b, [[368, 241], [374, 211]], 1, C.wood[1]);
		stroke(b, [[374, 241], [368, 211]], 1, C.wood[1]);
		for (let x = 306; x <= 381; x++) {
			const yc = Math.round(217 - ((x - 306) * 5) / 75);
			b.set(x, yc - 1, B[3]);
			b.set(x, yc, B[2]);
			b.set(x, yc + 1, B[1]);
			if (x === 345) b.rect(x, yc - 1, 1, 3, B[0]);
		}
		b.rect(306, 216, 1, 3, rgb("#2f4a18"));

		// Lanterne en pierre.
		const L = C.lantern;
		const lrect = (x0, y0, w, h, shadeW = 0) => {
			b.rect(x0, y0, w, h, L.mid);
			if (shadeW) b.rect(x0, y0, shadeW, h, L.sh);
			b.rect(x0, y0, w, 1, L.lit);
		};
		lrect(452, 251, 15, 5, 4);
		lrect(456, 235, 6, 16, 2);
		lrect(451, 232, 17, 3, 4);
		lrect(453, 221, 13, 11, 4);
		b.rect(457, 224, 5, 5, L.win);
		b.rect(457, 224, 5, 1, L.win2);
		for (let r = 0; r < 8; r++) {
			const y = 221 - r;
			const half = Math.round(13 - r * 1.3);
			for (let x = 459 - half; x <= 459 + half; x++) b.set(x, y, x < 459 ? L.sh : L.mid);
			b.set(459 + half, y, L.lit);
		}
		b.rect(446, 221, 27, 1, L.out);
		b.rect(458, 210, 3, 4, L.mid);
		b.set(460, 210, L.lit);

		// Gravier ratissé.
		const gravelPoly = [...cubicPts([345, 254.4], [378, 245.4], [429, 243.6], [483, 244.2]), [483, 273], ...cubicPts([378.6, 273], [364.5, 265.2], [351.6, 259.8], [345, 254.4])];
		const gTop = cubicPts([345, 254.4], [378, 245.4], [429, 243.6], [483, 244.2], 60);
		const topAt = (x) => {
			let best = gTop[0];
			for (const p of gTop) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
			return best[1];
		};
		const G = C.gravel;
		fillPoly(gravelPoly, (x, y) => {
			const d = Math.hypot((x - 426) / 2.6, y - 260);
			let c = G.base;
			if (d < 13) {
				if (Math.floor(d) % 3 === 0) c = G.line;
			} else if (Math.floor(y - topAt(x)) % 3 === 1) c = G.line;
			if (y - topAt(x) < 2 && bayer(x, y) < 0.6) c = G.shade;
			b.set(x, y, c);
		});

		// Rochers.
		const rock = (x, y, r, sy = 0.6) => shadeBlobs(b, [{ x, y, r, sy }], C.stone, { outline: C.stone[0], rough: 0.1, bias: 0.15 });
		rock(426, 259, 7, 0.55);
		b.rect(424, 255, 4, 1, rgb("#8fae3e"));
		b.rect(423, 256, 2, 1, rgb("#8fae3e"));
		for (let t = 0; t <= 1; t += 0.07) {
			const i = Math.floor(rightEdge.length * (0.5 + t * 0.5));
			const p = rightEdge[Math.min(i, rightEdge.length - 1)];
			rock(p[0] + rand(2, 3), p[1] + rand(0, 1), rand(1.6, 2.6) * (0.7 + t * 0.5));
		}
		for (let t = 0; t <= 1; t += 0.12) {
			const i = Math.floor(leftEdge.length * (0.62 + t * 0.38));
			const p = leftEdge[Math.min(i, leftEdge.length - 1)];
			rock(p[0] - rand(1.5, 3), p[1] + rand(0, 1), rand(1.6, 2.4) * (0.7 + t * 0.5));
		}

		// Socle du shishi-odoshi + pierre de frappe.
		b.rect(332, 237, 3, 15, C.wood[1]);
		b.rect(334, 237, 1, 15, C.wood[2]);
		rock(357, 252, 4, 0.5);

		// Branche d'érable au premier plan (haut droite).
		stroke(b, [[484, 8], [462, 13], [444, 21], [426, 33]], 4, rgb("#3b2430"));
		stroke(b, [[426, 33], [411, 42], [399, 48], [384, 59]], 3, rgb("#3b2430"));
		stroke(b, [[450, 19], [456, 33], [462, 42], [468, 54]], 2, rgb("#3b2430"));
		shadeBlobs(
			b,
			foliage([[477, 9, 24], [454, 18, 19], [434, 27, 17], [415, 37, 15], [397, 47, 13], [380, 56, 10], [468, 45, 14], [445, 48, 11], [411, 58, 9], [441, 6, 13]], 11),
			C.mapleVivid,
			{ outline: rgb("#330a10"), rough: 0.18, band: 0.2 },
		);

		// Grands roseaux au tout premier plan (bas gauche).
		for (let i = 0; i < 6; i++) susuki(rand(-3, 45), rand(271, 280), rand(42, 68), rand(-2, 12), true);
		return b;
	}

	// ---------- animations ----------
	// Angle (degrés) du bambou au cours d'un cycle de 8 s.
	const TIP_KEYS = [[0, 18], [0.64, 13], [0.72, -32], [0.81, -29], [0.87, 21], [0.91, 15.5], [0.95, 19], [1, 18]];
	function tubeAngle(p) {
		for (let i = 0; i + 1 < TIP_KEYS.length; i++) {
			const [p0, a0] = TIP_KEYS[i];
			const [p1, a1] = TIP_KEYS[i + 1];
			if (p <= p1) {
				const t = (p - p0) / (p1 - p0);
				const e = i === 1 ? t * t : t * t * (3 - 2 * t); // la bascule accélère
				return a0 + (a1 - a0) * e;
			}
		}
		return 18;
	}

	function drawTube(buf, deg) {
		const a = (deg * Math.PI) / 180;
		const c = Math.cos(a);
		const s = Math.sin(a);
		const B = C.bamboo;
		for (let y = PIVOT[1] - 30; y <= PIVOT[1] + 30; y++) {
			for (let x = PIVOT[0] - 32; x <= PIVOT[0] + 28; x++) {
				const dx = x + 0.5 - PIVOT[0];
				const dy = y + 0.5 - PIVOT[1];
				const u = dx * c + dy * s;
				const v = -dx * s + dy * c;
				if (u < TUBE.from || u > TUBE.to || Math.abs(v) > TUBE.half) continue;
				let col = v < -1.6 ? B[3] : v < 1.2 ? B[2] : B[1];
				if (Math.abs(v) > TUBE.half - 0.8) col = B[0];
				if (Math.abs(u + 17) < 0.7 || Math.abs(u - 9.6) < 0.7) col = B[0];
				if (u < TUBE.from + 1.5) col = rgb("#2f4a18");
				buf.set(x, y, col);
			}
		}
		buf.set(PIVOT[0], PIVOT[1], C.wood[0]);
		return [PIVOT[0] + TUBE.from * c, PIVOT[1] + TUBE.from * s];
	}

	// Courant : petits traits clairs qui descendent le fleuve, plus vite et plus longs au premier plan.
	const streaks = [];
	function randomRiverPoint(yMin) {
		for (let tries = 0; tries < 50; tries++) {
			const y = Math.floor(rand(yMin, H));
			const x = Math.floor(rand(110, 380));
			if (inRiver(x, y) && inRiver(x + 3, y)) return [x, y];
		}
		return [240, 230];
	}
	for (let i = 0; i < 70; i++) {
		const [x, y] = randomRiverPoint(HORIZON + 1);
		streaks.push({ x, y, len: rand(2, 6), c: rnd() < 0.7 ? C.water[0] : C.water[1] });
	}
	const sparkles = Array.from({ length: 26 }, () => {
		const [x, y] = randomRiverPoint(HORIZON + 4);
		return { x, y, phase: rand(0, TAU), speed: rand(1.5, 3) };
	});

	function drawWater(buf, t, dt) {
		for (const s of streaks) {
			const k = 0.25 + (s.y - HORIZON) / 60;
			s.y += 6 * k * dt;
			if (s.y >= H) {
				const [x, y] = randomRiverPoint(HORIZON + 1);
				s.x = x;
				s.y = Math.min(y, HORIZON + 8);
			}
			const len = Math.max(1, Math.round(s.len * k));
			const y = Math.floor(s.y);
			for (let i = 0; i < len; i++) if (inRiver(s.x + i, y)) buf.set(s.x + i, y, s.c);
		}
		for (const s of sparkles) if (Math.sin(t * s.speed + s.phase) > 0.75) buf.set(s.x, s.y, C.white);
	}

	// ---------- samouraï qui médite sous l'érable (même style que le projet focus) ----------
	// Dessiné dans un petit tampon puis entouré d'un contour sombre, comme dans focus.
	const SAM = {
		x: 93, // centre, au pied de l'érable
		y: 249, // sol
		ink: rgb("#1d1626"),
		hair: rgb("#3a2c40"),
		band: rgb("#fff8ea"),
		band2: rgb("#d8cdbd"),
		red: rgb("#d63a2c"),
		skin: rgb("#f2bd8f"),
		skin2: rgb("#cf8f66"),
		blush: rgb("#ec8f7a"),
		robe: rgb("#3f66b0"),
		robe2: rgb("#2f4b88"),
		sleeve: rgb("#527dcb"),
		pants: rgb("#6b6478"),
		pants2: rgb("#4d475c"),
		saya: rgb("#2a1f2e"),
		tsuka: rgb("#a3342b"),
		gold: rgb("#e8b23c"),
	};
	const SAM_HEAD = [
		"...hhhh.........",
		"...hhhhh........",
		"....rr..........",
		"...hhhhhhhhhh...",
		"..hhhhhhhhhhhh..",
		".hhhhhhhhhhhhh..",
		".wwwwwwwwwwwwww.",
		".WWWWWWWWWWWWWW.",
		".hhhsssssssssss.",
		".hhssssssssssss.",
		".hSssssssssssss.",
		".hSssssssssssss.",
		".hSsspsssssssps.",
		"..hsssshhhhhss..",
		"..hhsssssSssss..",
		"....hhhhhhhh....",
	];
	// Corps assis en tailleur, de trois quarts vers la droite (x de -12 à 11, y de -22 à -2).
	const SAM_BODY = [
		"........DRRRwRRR........",
		"......LDDRRRRwRRL.......",
		".....LLDDRRRRRwRLL......",
		".....LLDDRRRRRRRLL......",
		".....LLDDRRRRRRRLLL.....",
		"....LLLDDRRRRRRRLLL.....",
		"....LLLDDRRRRRRRRLLL....",
		"....LLLooooooooooLLL....",
		"....LLLooooooooooLLL....",
		"...LLLLDDRRRRRRRRLLLL...",
		"...LLLLLDRRRRRRRLLLLL...",
		"...LLLLLLLssssLLLLLLL...",
		"..QLLLLLLSssssSLLLLLLP..",
		".QQPLLLLLLLLLLLLLLLLPPP.",
		"QQPPPPPPPPPPPPPPPPPPPPPP",
		"QQPPPPPPPPPPQPPPPPPPPPPP",
		"QQPPPPPPPPPQQPPPPPPPPPPP",
		"QQPPPPPPPPPQQPPPPPPPPPPP",
		"QQQPPPPPPPQQQQPPPPPPPPPP",
		".QQQQQPPPQQ..QQPPPPPPPPP",
		"..QQQQQQQQ....QQQQQQQQQ.",
	];
	const SAM_COL = {
		h: SAM.hair,
		w: SAM.band,
		W: SAM.band2,
		r: SAM.red,
		s: SAM.skin,
		S: SAM.skin2,
		p: SAM.blush,
		R: SAM.robe,
		D: SAM.robe2,
		L: SAM.sleeve,
		o: SAM.red,
		P: SAM.pants,
		Q: SAM.pants2,
	};
	const SBW = 64;
	const SBH = 44;
	const samBuf = new Buf(SBW, SBH);
	function samLine(bf, x0, y0, x1, y1, size, col) {
		const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
		const o = Math.floor(size / 2);
		for (let i = 0; i <= n; i++) bf.rect(Math.round(x0 + ((x1 - x0) * i) / n) - o, Math.round(y0 + ((y1 - y0) * i) / n) - o, size, size, col);
	}
	function drawSamurai(buf, t) {
		const bf = samBuf;
		bf.d.fill(0);
		// Origine : centre du samouraï, au sol (40, 41) dans le petit tampon.
		const ox = 40;
		const oy = 41;
		const R = (x, y, w, h, c) => bf.rect(ox + x, oy + y, w, h, c);
		const L = (x0, y0, x1, y1, sz, c) => samLine(bf, ox + x0, oy + y0, ox + x1, oy + y1, sz, c);

		// Respiration lente : le buste monte d'un pixel à l'inspiration.
		const b = Math.sin((t * TAU) / 6) > 0.25 ? -1 : 0;
		// Bandeau qui flotte, plus fort pendant les rafales qui poussent les feuilles.
		const gust = clamp(windAt(t) / 20, 0, 1);
		const flap = Math.round(Math.sin(t * 4.2) * (1 + gust) + Math.sin(t * 7.3) * 0.6);
		const reach = Math.round(gust * 3);

		// Katana posé au sol, derrière lui.
		L(-34, -1, -19, -1, 2, SAM.saya);
		L(-18, -1, -14, -1, 2, SAM.tsuka);
		R(-19, -3, 1, 4, SAM.gold);

		// Bandeau (derrière la tête).
		L(-8, -30 + b, -13 - reach, -27 + b + flap, 2, SAM.band);
		L(-8, -29 + b, -11 - reach, -25 + b + flap, 1, SAM.band2);

		// Corps assis en tailleur : le buste (13 premières lignes) suit la respiration.
		SAM_BODY.forEach((row, j) => {
			const torso = j < 13;
			for (let i = 0; i < row.length; i++) {
				const c = SAM_COL[row[i]];
				if (!c) continue;
				R(-12 + i, -21 + j, 1, 1, c);
				if (torso && b) R(-12 + i, -21 + j + b, 1, 1, c);
			}
		});

		// Tête, yeux fermés.
		const hy = -37 + b;
		SAM_HEAD.forEach((row, j) => {
			for (let i = 0; i < row.length; i++) {
				const c = SAM_COL[row[i]];
				if (c) R(-8 + i, hy + j, 1, 1, c);
			}
		});
		R(-2, hy + 11, 3, 1, SAM.ink);
		R(3, hy + 11, 3, 1, SAM.ink);
		R(-2, hy + 8, 3, 1, SAM.hair);
		R(3, hy + 8, 3, 1, SAM.hair);

		// Contour sombre automatique, puis collage dans la scène.
		const px = SAM.x - ox;
		const py = SAM.y - oy;
		for (let y = -1; y <= SBH; y++) {
			for (let x = -1; x <= SBW; x++) {
				const c = bf.get(x, y);
				let col = c;
				if (!col && (bf.get(x - 1, y) || bf.get(x + 1, y) || bf.get(x, y - 1) || bf.get(x, y + 1))) col = SAM.ink;
				const X = px + x;
				const Y = py + y;
				if (!col || X < 0 || Y < 0 || X >= W || Y >= H) continue;
				buf.set(X, Y, col);
				samMark[Y * W + X] = 1;
				samPix.push(Y * W + X);
			}
		}
	}

	// ---------- lanterne japonaise (chōchin) suspendue à un poteau, à côté du samouraï ----------
	const CHO = {
		x: 116, // axe de la lanterne
		top: 212, // capuchon du haut
		post: 125, // poteau en bois
		cap: rgb("#2a2228"),
		capHi: rgb("#4a4048"),
		day: { paper: rgb("#d63e2c"), rib: rgb("#9c271f"), hi: rgb("#f0603c") },
		night: { paper: rgb("#ff7646"), rib: rgb("#d9502f"), hi: rgb("#ffb26e"), core: rgb("#ffd79a") },
	};
	function drawLantern(buf, t) {
		const wood = C.wood;
		// Poteau planté dans le sol, avec un bras qui porte la lanterne.
		buf.rect(CHO.post, CHO.top - 6, 2, 249 - (CHO.top - 6), wood[1]);
		buf.rect(CHO.post, CHO.top - 6, 1, 249 - (CHO.top - 6), wood[0]);
		buf.rect(CHO.x - 1, CHO.top - 6, CHO.post - CHO.x + 3, 2, wood[1]);
		buf.rect(CHO.x - 1, CHO.top - 5, CHO.post - CHO.x + 3, 1, wood[0]);
		// Elle se balance d'un pixel quand le vent souffle fort.
		const sway = windAt(t) > 12 ? 1 : 0;
		const cx = CHO.x + sway;
		buf.rect(CHO.x, CHO.top - 4, 1, 3, CHO.cap); // cordon
		const pal = mood.night ? CHO.night : CHO.day;
		const flick = Math.sin(t * 5.3) + Math.sin(t * 8.1 + 1) * 0.6;
		// Capuchon du haut.
		buf.rect(cx - 2, CHO.top - 1, 5, 1, CHO.cap);
		buf.rect(cx - 3, CHO.top, 7, 2, CHO.cap);
		buf.rect(cx - 3, CHO.top, 7, 1, CHO.capHi);
		// Corps en papier, ovale, avec ses côtes horizontales.
		const BH = 13;
		for (let j = 0; j < BH; j++) {
			const y = CHO.top + 2 + j;
			const half = Math.max(3, Math.round(5.4 * Math.sqrt(1 - Math.pow((j - (BH - 1) / 2) / (BH / 2 + 0.6), 2))));
			for (let dx = -half; dx <= half; dx++) {
				let c = j % 3 === 1 ? pal.rib : pal.paper;
				if (dx === -half || dx === half) c = pal.rib;
				else if (dx === -half + 2 && j % 3 !== 1) c = pal.hi;
				if (mood.night && Math.abs(dx) <= 1 && j > 3 && j < BH - 3 && j % 3 !== 1) c = flick > 1.1 ? pal.hi : pal.core;
				buf.set(cx + dx, y, c);
			}
		}
		// Capuchon du bas et pompon.
		const by = CHO.top + 2 + BH;
		buf.rect(cx - 3, by, 7, 2, CHO.cap);
		buf.rect(cx - 2, by + 2, 5, 1, CHO.cap);
		buf.rect(cx, by + 3, 1, 3, pal.rib);
		buf.rect(cx - 1, by + 5, 3, 1, pal.rib);
	}

	function drawShishi(buf, t) {
		const p = (t % 8) / 8;
		const mouth = drawTube(buf, tubeAngle(p));
		// Filet d'eau du tuyau jusqu'au bambou (ou jusqu'à l'eau si le bambou est baissé).
		for (let y = 218; y < 262; y++) {
			if (buf.get(306, y)) break;
			if ((y + Math.floor(t * 18)) % 3) buf.set(306, y, rgb("#e8f6fc"));
		}
		// Déversement dans le fleuve, puis ronds dans l'eau.
		if (p > 0.71 && p < 0.84) {
			const x = Math.round(mouth[0]) + 1;
			for (let y = Math.round(mouth[1]) + 2; y < 267; y++) if ((y + Math.floor(t * 24)) % 4) buf.set(x, y, C.white);
		}
		if (p > 0.72 && p < 0.95) {
			const k = (p - 0.72) / 0.23;
			const rx = 1 + k * 7;
			for (let i = 0; i < 40; i++) {
				const a = (i / 40) * TAU;
				if (hash(i, Math.floor(k * 6)) > k * 0.8) buf.set(306 + Math.cos(a) * rx, 268 + Math.sin(a) * rx * 0.3, C.white);
			}
		}
		// Flamme de la lanterne.
		if (Math.sin(t * 7) + Math.sin(t * 2.3) > 0.8) buf.rect(458, 226, 3, 2, C.lantern.win2);
	}

	// ---------- feuilles d'érable en pixel art ----------
	const LEAF_BIG = ["...L...", ".L.LM.M", ".LLMMM.", "LLLMMMD", ".LMMMD.", "..MDD..", "...S..."];
	const LEAF_SMALL = ["..L..", "LLMMD", ".LMD.", "..S.."];
	const LEAF_TINTS = [
		["#ff7a4a", "#d63a26", "#8f1f1a", "#5a2a20"],
		["#ffb04a", "#f07a28", "#b8461c", "#6a3a22"],
		["#ffe07a", "#f5b83a", "#c27e1e", "#6a4a22"],
		["#e09a5a", "#b0622e", "#7a3a1e", "#4a2a1a"],
		["#ff9a5a", "#ea5a2a", "#a8281e", "#5a2a20"],
	].map((t) => ({ L: rgb(t[0]), M: rgb(t[1]), D: rgb(t[2]), S: rgb(t[3]) }));

	// Plans : lointain (petites, lentes), milieu, premier plan (grosses, devant le contenu).
	const LAYERS = [
		{ front: false, count: 14, sprite: LEAF_SMALL, scale: 1, speed: [5, 9], sway: [2, 5], wind: 0.35 },
		{ front: false, count: 16, sprite: LEAF_BIG, scale: 1, speed: [10, 18], sway: [4, 9], wind: 0.7 },
		{ front: true, count: 4, sprite: LEAF_BIG, scale: 2, speed: [24, 36], sway: [8, 15], wind: 1 },
	];

	// Partie de la scène réellement visible (le canvas est recadré par object-fit: cover).
	const view = { x: 0, y: 0, w: W, h: H };
	function updateView() {
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const scale = Math.max(vw / W, vh / H);
		view.w = vw / scale;
		view.h = vh / scale;
		const posX = vw <= 640 ? 0.42 : 0.5;
		view.x = (W - view.w) * posX;
		view.y = H - view.h;
		view.scale = scale;
		view.posX = posX;
		resizeClouds();
	}

	// ---------- nuages qui défilent ----------
	// Ils sont dessinés sur leur propre canvas, à la résolution de l'écran : les pixels restent
	// nets mais le déplacement se fait au pixel d'écran près, donc sans à-coups.
	const cloudCanvas = document.getElementById("clouds");
	const cctx = cloudCanvas ? cloudCanvas.getContext("2d") : null;
	const cloudSprites = Array.from({ length: 10 }, () => {
		const w = rand(34, 100);
		const buf = cloudSprite(w, w * rand(0.38, 0.5));
		return { buf, canvas: buf.toCanvas(), w, scaled: null };
	});
	let cloudScale = 1;
	let clouds = [];
	function resizeClouds() {
		if (!cctx) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		cloudCanvas.width = Math.round(window.innerWidth * dpr);
		cloudCanvas.height = Math.round(window.innerHeight * dpr);
		cloudScale = view.scale * dpr;
		// Agrandissement « au plus proche » fait une seule fois par taille d'écran.
		for (const s of cloudSprites) {
			const c = document.createElement("canvas");
			c.width = Math.round(s.canvas.width * cloudScale);
			c.height = Math.round(s.canvas.height * cloudScale);
			const g = c.getContext("2d");
			g.imageSmoothingEnabled = false;
			g.drawImage(s.canvas, 0, 0, c.width, c.height);
			s.scaled = c;
		}
	}
	function spawnCloud(initial) {
		const s = pick(cloudSprites);
		const yMin = view.y + 2;
		return {
			s,
			x: initial ? rand(view.x - s.canvas.width, view.x + view.w) : view.x + view.w + rand(4, 60),
			y: Math.round(rand(yMin, Math.max(yMin + 10, 150))),
			speed: 1.2 + s.w / 28, // les gros nuages, plus proches, vont plus vite
		};
	}
	function populateClouds() {
		// Plus de nuages quand il pleut ou qu'il neige.
		const count = Math.max(3, Math.round((mood.kind ? 11 : 7) * clamp(view.w / W, 0.4, 1)));
		clouds = Array.from({ length: count }, () => spawnCloud(true)).sort((a, b) => a.speed - b.speed);
	}
	function drawClouds(dt, t) {
		if (!cctx) return;
		const ox = (cloudCanvas.width - W * cloudScale) * view.posX;
		const oy = cloudCanvas.height - H * cloudScale;
		cctx.clearRect(0, 0, cloudCanvas.width, cloudCanvas.height);
		if (mood.kind === "storm") drawBolt(cctx, ox, oy, cloudScale, t);
		for (let i = 0; i < clouds.length; i++) {
			const c = clouds[i];
			c.x -= c.speed * dt;
			if (c.x + c.s.canvas.width < view.x - 2) {
				clouds[i] = spawnCloud(false);
				clouds.sort((a, b) => a.speed - b.speed);
				continue;
			}
			cctx.drawImage(c.s.scaled, Math.round(ox + c.x * cloudScale), Math.round(oy + c.y * cloudScale));
		}
	}

	class Leaf {
		constructor(layer) {
			this.layer = layer;
			this.reset();
			this.y = rand(view.y - 10, H);
		}
		reset() {
			const L = this.layer;
			this.x = rand(view.x - 10, view.x + view.w + 10);
			this.y = view.y - 12 - rand(0, view.h * 0.3);
			this.vy = rand(...L.speed);
			this.sway = rand(...L.sway);
			this.swayFreq = rand(0.4, 1.1);
			this.phase = rand(0, TAU);
			this.angle = rand(0, TAU);
			this.spin = rand(-1.2, 1.2);
			this.flip = rand(0, TAU);
			this.flipSpeed = rand(1, 3) * (rnd() < 0.5 ? -1 : 1);
			this.tint = pick(LEAF_TINTS);
		}
		update(dt, t, wind) {
			this.y += this.vy * (0.8 + 0.4 * Math.abs(Math.sin(this.flip))) * dt;
			this.x += (Math.cos(t * this.swayFreq + this.phase) * this.sway + wind * this.layer.wind) * dt;
			this.angle += this.spin * dt;
			this.flip += this.flipSpeed * dt;
			if (this.y > H + 12 || this.x < view.x - 40 || this.x > view.x + view.w + 40) this.reset();
		}
		draw(buf) {
			const spr = this.layer.sprite;
			const n = spr.length;
			const s = this.layer.scale;
			// Rotation par pas de 22,5° et retournement « 3D » en 3 étapes : rendu net, pixel art.
			const a = Math.round(this.angle / (Math.PI / 8)) * (Math.PI / 8);
			const c = Math.cos(a);
			const sn = Math.sin(a);
			const f = Math.cos(this.flip);
			const fx = Math.sign(f || 1) * (Math.abs(f) > 0.66 ? 1 : Math.abs(f) > 0.33 ? 0.6 : 0.3);
			const cx = Math.round(this.x);
			const cy = Math.round(this.y);
			const R = Math.ceil(n * s * 0.75) + 1;
			for (let dy = -R; dy <= R; dy++) {
				for (let dx = -R; dx <= R; dx++) {
					const u = Math.floor((dx * c + dy * sn) / (fx * s) + n / 2);
					const v = Math.floor((-dx * sn + dy * c) / s + n / 2);
					if (u < 0 || v < 0 || u >= n || v >= n) continue;
					const ch = spr[v][u];
					if (ch !== ".") buf.set(cx + dx, cy + dy, this.tint[ch]);
				}
			}
		}
	}

	function windAt(t) {
		const breeze = 4 * Math.sin(t * 0.11) + 2.5 * Math.sin(t * 0.29 + 2);
		const gust = 20 * Math.pow(Math.max(0, Math.sin(t * 0.09 + 1)), 12);
		return breeze + gust;
	}

	// ---------- assemblage ----------
	const torii = paintTorii();
	const skyCanvas = document.getElementById("sky");
	if (skyCanvas) skyCanvas.getContext("2d").drawImage(paintSky().toCanvas(), 0, 0);
	const farBuf = paintFar(torii);
	const frontBuf = paintFront(torii);
	let far = farBuf.toCanvas();
	let front = frontBuf.toCanvas();

	const ctx = sceneCanvas.getContext("2d");
	const fctx = frontCanvas ? frontCanvas.getContext("2d") : null;
	const layerCanvas = () => {
		const c = document.createElement("canvas");
		c.width = W;
		c.height = H;
		return c;
	};
	const under = new Buf();
	const over = new Buf();
	const fbuf = new Buf();
	const underC = layerCanvas();
	const overC = layerCanvas();
	const imgOf = (c) => c.getContext("2d").createImageData(W, H);
	const underImg = imgOf(underC);
	const overImg = imgOf(overC);
	const frontImg = fctx ? fctx.createImageData(W, H) : null;
	const put = (buf, img, target) => {
		new Uint32Array(img.data.buffer).set(buf.d);
		target.putImageData(img, 0, 0);
	};

	let leaves = [];
	function populate() {
		const density = clamp((view.w * view.h) / (W * H), 0.35, 1);
		const factor = reduceMotion.matches ? density * 0.5 : density;
		leaves = [];
		for (const layer of LAYERS) {
			if (layer.front && !fctx) continue;
			const count = Math.max(1, Math.round(layer.count * factor));
			for (let i = 0; i < count; i++) leaves.push(new Leaf(layer));
		}
	}

	function render(t, dt) {
		under.d.fill(0);
		over.d.fill(0);
		fbuf.d.fill(0);
		drawWater(under, t, dt);
		drawShishi(over, t);
		drawSamurai(over, t);
		drawLantern(over, t);
		const wind = windAt(t);
		for (const leaf of leaves) {
			if (dt) leaf.update(reduceMotion.matches ? dt * 0.5 : dt, t, wind);
			leaf.draw(leaf.layer.front ? fbuf : over);
		}
		if (graded()) {
			for (const b of [under, over, fbuf]) for (let i = 0; i < b.d.length; i++) if (b.d[i]) b.d[i] = shade(b.d[i], i);
		}
		for (const i of samPix) samMark[i] = 0;
		samPix.length = 0;
		if (mood.night) drawLanternGlow(over);
		if (mood.kind) drawWeather(over, t, dt, wind);
		put(under, underImg, underC.getContext("2d"));
		put(over, overImg, overC.getContext("2d"));

		drawClouds(dt, t);
		ctx.clearRect(0, 0, W, H);
		ctx.drawImage(far, 0, 0);
		ctx.drawImage(underC, 0, 0);
		ctx.drawImage(front, 0, 0);
		ctx.drawImage(overC, 0, 0);
		if (fctx) put(fbuf, frontImg, fctx);
	}

	// ---------- météo : pluie, neige, orage ----------
	let drops = [];
	let ripples = [];
	function populateWeather() {
		drops = [];
		ripples = [];
		if (!mood.kind) return;
		const density = clamp((view.w * view.h) / (W * H), 0.35, 1) * (reduceMotion.matches ? 0.5 : 1);
		const n = Math.round((mood.kind === "snow" ? 150 : mood.kind === "storm" ? 260 : 170) * density);
		for (let i = 0; i < n; i++) drops.push(newDrop(true));
	}
	function newDrop(initial) {
		const snow = mood.kind === "snow";
		return {
			x: rand(view.x - 30, view.x + view.w + 10),
			y: initial ? rand(view.y - 10, H) : view.y - rand(2, 30),
			vy: snow ? rand(10, 22) : rand(170, 230) * (mood.kind === "storm" ? 1.2 : 1),
			ground: rand(200, H + 4), // où elle touche le sol (perspective)
			big: rnd() < (snow ? 0.45 : 0.3),
			phase: rand(0, TAU),
		};
	}
	const RAIN_COL = { day: [rgb("#d4deec"), rgb("#aebdd2")], night: [rgb("#7a88b0"), rgb("#56638c")] };
	function drawWeather(buf, t, dt, wind) {
		const snow = mood.kind === "snow";
		const cols = RAIN_COL[mood.night ? "night" : "day"];
		const snowCol = mood.night ? rgb("#c4cce4") : C.white;
		const slant = snow ? 0 : 0.18 + wind * 0.01;
		for (let i = 0; i < drops.length; i++) {
			const d = drops[i];
			if (snow) {
				d.y += d.vy * dt;
				d.x += (Math.sin(t * 1.3 + d.phase) * 6 + wind * 0.5) * dt;
			} else {
				d.y += d.vy * dt;
				d.x += d.vy * slant * dt;
			}
			if (d.y >= d.ground) {
				const gx = Math.round(d.x);
				const gy = Math.round(d.ground);
				if (!snow && inRiver(gx, gy)) ripples.push({ x: gx, y: gy, age: 0 });
				else if (!snow && gy < H) buf.set(gx, gy - 1, cols[1]);
				drops[i] = newDrop(false);
				continue;
			}
			const x = Math.round(d.x);
			const y = Math.round(d.y);
			if (snow) {
				buf.set(x, y, snowCol);
				if (d.big) {
					buf.set(x + 1, y, snowCol);
					buf.set(x, y + 1, snowCol);
					buf.set(x + 1, y + 1, snowCol);
				}
			} else {
				const len = d.big ? 4 : 3;
				for (let k = 0; k < len; k++) buf.set(x - Math.round(k * slant), y - k, k === 0 ? cols[0] : cols[1]);
			}
		}
		// Ronds dans l'eau du fleuve.
		for (let i = ripples.length - 1; i >= 0; i--) {
			const r = ripples[i];
			r.age += dt;
			if (r.age > 0.45) {
				ripples.splice(i, 1);
				continue;
			}
			const rad = 1 + Math.floor(r.age * 6);
			const c = mood.night ? rgb("#8796c0") : rgb("#e4f2fb");
			for (const dx of [-rad, rad]) if (inRiver(r.x + dx, r.y)) buf.set(r.x + dx, r.y, c);
			if (rad > 1) for (let dx = -rad + 1; dx < rad; dx++) if (inRiver(r.x + dx, r.y - 1)) buf.set(r.x + dx, r.y - 1, c);
		}
	}

	// Orage : de petits éclairs ramifiés apparaissent dans le ciel, derrière les nuages.
	// Aucun flash ni clignotement rapide de l'écran (épilepsie) : l'éclair reste affiché
	// d'un bloc, puis s'estompe doucement.
	let nextBolt = 3;
	let bolt = null;
	function makeBolt(t) {
		const segs = [];
		const grow = (x, y, len, depth) => {
			for (let i = 0; i < len; i++) {
				const nx = x + rand(-1.6, 1.6);
				const ny = y + rand(0.8, 1.6);
				segs.push([Math.round(nx), Math.round(ny)]);
				if (depth < 2 && rnd() < 0.05) grow(nx, ny, len * rand(0.3, 0.5), depth + 1);
				x = nx;
				y = ny;
			}
		};
		grow(rand(view.x + 30, view.x + view.w - 30), rand(view.y + 4, 40), rand(22, 40), 0);
		return { start: t, segs };
	}
	function drawBolt(g, ox, oy, scale, t) {
		if (!bolt && t > nextBolt) bolt = makeBolt(t);
		if (!bolt) return;
		const k = t - bolt.start;
		if (k > 0.9) {
			bolt = null;
			nextBolt = t + rand(3, 8);
			return;
		}
		const fade = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.45;
		const s = Math.ceil(scale);
		g.fillStyle = "rgba(150, 165, 255, " + (0.5 * fade).toFixed(2) + ")";
		for (const [x, y] of bolt.segs) g.fillRect(Math.round(ox + (x - 1) * scale), Math.round(oy + y * scale), s * 3, s);
		g.fillStyle = "rgba(246, 244, 255, " + fade.toFixed(2) + ")";
		for (const [x, y] of bolt.segs) g.fillRect(Math.round(ox + x * scale), Math.round(oy + y * scale), s, s);
	}

	// Nuit : la lanterne du jardin diffuse un petit halo tramé.
	function drawLanternGlow(buf) {
		const [cx, cy] = [459, 226];
		for (let y = cy - 12; y <= cy + 12; y++) {
			for (let x = cx - 14; x <= cx + 14; x++) {
				const d = Math.hypot(x - cx, (y - cy) * 1.2) / 14;
				if (d < 1 && d > 0.25 && bayer(x, y) < (1 - d) * 0.3 && !buf.get(x, y)) buf.set(x, y, C.lantern.win2);
			}
		}
	}

	// Applique une ambiance : on repeint le ciel et on recolore le décor fixe et les nuages.
	function setMood(next) {
		if (next.kind === mood.kind && next.night === mood.night) return;
		mood = next;
		gradeCache.clear();
		if (skyCanvas) {
			const g = skyCanvas.getContext("2d");
			g.clearRect(0, 0, W, H);
			g.drawImage(paintSky().toCanvas(), 0, 0);
		}
		far = (graded() ? gradeBuf(farBuf) : farBuf).toCanvas();
		front = (graded() ? gradeBuf(frontBuf) : frontBuf).toCanvas();
		for (const c of cloudSprites) c.canvas = (graded() ? gradeBuf(c.buf) : c.buf).toCanvas();
		document.body.style.backgroundColor = mood.night ? "#141e48" : mood.kind ? "#909fb0" : "";
		resizeClouds();
		populateClouds();
		populateWeather();
	}

	// Météo du visiteur : sa région est déduite du fuseau horaire du navigateur (aucune géolocalisation),
	// puis Open-Meteo donne le temps qu'il fait et les heures de lever et de coucher du soleil.
	// Pour tester : ?meteo=pluie|neige|orage et/ou ?nuit=1.
	const KINDS = { pluie: "rain", neige: "snow", orage: "storm", rain: "rain", snow: "snow", storm: "storm" };
	function kindOf(code) {
		if (code >= 95) return "storm";
		if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
		if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
		return null;
	}
	async function fetchWeather() {
		const CACHE = "meteo-v1";
		try {
			const saved = JSON.parse(localStorage.getItem(CACHE) || "null");
			if (saved && Date.now() - saved.at < 30 * 60 * 1000) return saved;
		} catch (e) {}
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const zones = await fetch("timezones.json").then((r) => r.json());
		const pos = zones[tz];
		if (!pos) throw new Error("fuseau inconnu : " + tz);
		const url =
			"https://api.open-meteo.com/v1/forecast?latitude=" + pos[0] + "&longitude=" + pos[1] +
			"&current=weather_code&daily=sunrise,sunset&timeformat=unixtime&timezone=auto&forecast_days=1";
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 8000);
		const data = await fetch(url, { signal: ctrl.signal }).then((r) => {
			if (!r.ok) throw new Error("Open-Meteo " + r.status);
			return r.json();
		});
		clearTimeout(timer);
		const result = { at: Date.now(), code: data.current.weather_code, sunrise: data.daily.sunrise[0] * 1000, sunset: data.daily.sunset[0] * 1000 };
		try {
			localStorage.setItem(CACHE, JSON.stringify(result));
		} catch (e) {}
		return result;
	}
	async function updateMood() {
		const q = new URLSearchParams(location.search);
		if (q.has("meteo") || q.has("nuit")) {
			setMood({ kind: KINDS[q.get("meteo")] || null, night: q.get("nuit") === "1" });
			return;
		}
		try {
			const w = await fetchWeather();
			const now = Date.now();
			setMood({ kind: kindOf(w.code), night: now < w.sunrise || now > w.sunset });
		} catch (e) {
			// Pas de réseau, service indisponible, fuseau inconnu… : on garde le beau temps de jour.
		}
	}

	let rafId = 0;
	let last = 0;
	function frame(now) {
		const t = now / 1000;
		const dt = Math.min(t - last, 0.05); // vitesse indépendante de la fréquence d'écran
		last = t;
		render(t, dt);
		rafId = requestAnimationFrame(frame);
	}

	function start() {
		cancelAnimationFrame(rafId);
		updateView();
		populate();
		populateClouds();
		populateWeather();
		// Comme dans focus : avec « réduire les animations », on ne fige pas la page
		// (moins de feuilles, qui tombent plus lentement), sinon rien ne bouge sur le téléphone.
		last = performance.now() / 1000;
		rafId = requestAnimationFrame(frame);
	}

	window.addEventListener("resize", updateView);
	start();
	updateMood();
	setInterval(updateMood, 10 * 60 * 1000); // la nuit tombe, la pluie s'arrête…
	// Anciens Safari (avant iOS 14) : pas d'addEventListener sur matchMedia, seulement addListener.
	if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", start);
	else if (reduceMotion.addListener) reduceMotion.addListener(start);
})();
