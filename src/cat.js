// Petit chat mi-ke (tricolore) qui vit en bas de la carte. Il mène sa vie tout seul :
// il se promène, s'assoit, baille, s'allonge et s'endort, puis s'étire au réveil.
// Sprites originaux (16×12), dans le style simple de la première version, contour sombre ajouté automatiquement. Un seul chat pour toutes les sections :
// les cartes ont toutes la même taille et la même place, il reste où il est quand on change de section.
(() => {
	const canvas = document.getElementById("cat");
	if (!canvas) return;
	const g = canvas.getContext("2d");

	const COL = {
		w: "#fff8ea", // blanc
		s: "#d8cdbd", // blanc à l'ombre (patte levée)
		o: "#e88a3c", // roux
		b: "#3a2c40", // noir
		e: "#1d1626", // yeux
		p: "#ec8f7a", // nez, bouche
	};
	const INK = "#1d1626";
	const W = 16;
	const H = 12;

	const SPRITES = {
		walk0: [
			"................",
			"................",
			"...........o..w.",
			"o.........ooowww",
			"o.........oowwww",
			".o........oewwew",
			"..obbbwwwwwwwpww",
			"...bbbwwwwwwwww.",
			"...bwwwwwwwww...",
			"...wwwwwwwwww...",
			"...ww.....ww....",
			"...ww.....ww....",
		],
		walk1: [
			"................",
			"................",
			"...........o..w.",
			"o.........ooowww",
			"o.........oowwww",
			".o........oewwew",
			"..obbbwwwwwwwpww",
			"...bbbwwwwwwwww.",
			"...bwwwwwwwww...",
			"...wwwwwwwwww...",
			"..w..w...w..w...",
			".w....w.w....w..",
		],
		walk2: [
			"................",
			"................",
			"...........o..w.",
			"o.........ooowww",
			"o.........oowwww",
			".o........oewwew",
			"..obbbwwwwwwwpww",
			"...bbbwwwwwwwww.",
			"...bwwwwwwwww...",
			"...wwwwwwwwww...",
			"...ww.....ww....",
			"...ww.....ww....",
		],
		walk3: [
			"................",
			"................",
			"...........o..w.",
			"o.........ooowww",
			"o.........oowwww",
			".o........oewwew",
			"..obbbwwwwwwwpww",
			"...bbbwwwwwwwww.",
			"...bwwwwwwwww...",
			"...wwwwwwwwww...",
			"...w.w....w.w...",
			"..w...w..w...w..",
		],
		sit: [
			"..........o..w..",
			".........ooowww.",
			".........oowwww.",
			".........oewwew.",
			".........wwwpww.",
			"..........wwww..",
			".....bbwwwww....",
			"....bbbwwwwww...",
			"....bbwwwwwww...",
			".oo.wwwwwwwww...",
			"o...wwwwwwwww...",
			".oooowww.www....",
		],
		sitTail: [
			"..........o..w..",
			".........ooowww.",
			".........oowwww.",
			".........oewwew.",
			".........wwwpww.",
			"..........wwww..",
			".....bbwwwww....",
			"....bbbwwwwww...",
			"....bbwwwwwww...",
			"....wwwwwwwww...",
			"oo..wwwwwwwww...",
			".oooowww.www....",
		],
		sitTail2: [
			"..........o..w..",
			".........ooowww.",
			".........oowwww.",
			".........oewwew.",
			".........wwwpww.",
			"..........wwww..",
			".....bbwwwww....",
			"....bbbwwwwww...",
			"....bbwwwwwww...",
			"....wwwwwwwww...",
			"....wwwwwwwww...",
			"ooooowww.www....",
		],
		blink: [
			"..........o..w..",
			".........ooowww.",
			".........oowwww.",
			".........oowwww.",
			".........eewwee.",
			"..........wwpw..",
			".....bbwwwww....",
			"....bbbwwwwww...",
			"....bbwwwwwww...",
			".oo.wwwwwwwww...",
			"o...wwwwwwwww...",
			".oooowww.www....",
		],
		yawn: [
			"..........o..w..",
			".........ooowww.",
			".........oowwww.",
			".........oeewee.",
			".........wwwppw.",
			"..........wwpp..",
			".....bbwwwww....",
			"....bbbwwwwww...",
			"....bbwwwwwww...",
			".oo.wwwwwwwww...",
			"o...wwwwwwwww...",
			".oooowww.www....",
		],
		stretch: [
			"................",
			"................",
			"o...............",
			".o..............",
			".obbww..........",
			"..bbwwwww.......",
			"..wwwwwwwwwo..w.",
			"..ws..sswwooowww",
			"..ws.....soowwww",
			"..ws......oowwww",
			"..ws......eewwee",
			".sss..wwwwwwwpw.",
		],
		loaf: [
			"................",
			"................",
			"................",
			"................",
			"...........o..w.",
			"..........ooowww",
			"..........oowwww",
			"..........oewwew",
			".....bbbwwwwwpww",
			"....bbbwwwwwwww.",
			"...bwwwwwwwww...",
			"...ooooooowwwww.",
		],
		loafBlink: [
			"................",
			"................",
			"................",
			"................",
			"...........o..w.",
			"..........ooowww",
			"..........oowwww",
			"..........oowwww",
			".....bbbwweewwee",
			"....bbbwwwwwwpw.",
			"...bwwwwwwwww...",
			"...ooooooowwwww.",
		],
		sleepA: [
			"................",
			"................",
			"................",
			"................",
			"................",
			"................",
			"................",
			".....bbbwww.o.w.",
			"....bbbwwwwooww.",
			"...bwwwwwwwoeew.",
			"...wwwwwwwwwwww.",
			"...oooooooowww..",
		],
		sleepB: [
			"................",
			"................",
			"................",
			"................",
			"................",
			"................",
			"......bbww......",
			".....bbbwww.o.w.",
			"....bbbwwwwooww.",
			"...bwwwwwwwoeew.",
			"...wwwwwwwwwwww.",
			"...oooooooowww..",
		],
	};
	const Z = ["eee", ".e.", "eee"];

	// Sprite → petit canvas avec contour sombre (marge d'un pixel), tourné vers la droite et vers la gauche.
	function bake(rows, flip) {
		const c = document.createElement("canvas");
		c.width = W + 2;
		c.height = H + 2;
		const x = c.getContext("2d");
		const at = (i, j) => (j < 0 || j >= H || i < 0 || i >= W ? "." : rows[j][flip ? W - 1 - i : i]);
		for (let j = -1; j <= H; j++) {
			for (let i = -1; i <= W; i++) {
				const k = at(i, j);
				let col = k !== "." ? COL[k] : null;
				if (!col && (at(i - 1, j) !== "." || at(i + 1, j) !== "." || at(i, j - 1) !== "." || at(i, j + 1) !== ".")) col = INK;
				if (col) {
					x.fillStyle = col;
					x.fillRect(i + 1, j + 1, 1, 1);
				}
			}
		}
		return c;
	}
	const baked = {};
	for (const [name, rows] of Object.entries(SPRITES)) baked[name] = [bake(rows, false), bake(rows, true)];

	// ---------- placement : bande en bas de la carte visible ----------
	const STRIP_H = H + 2;
	let px = 2; // taille d'un pixel du chat, en pixels d'écran
	let cols = 0; // largeur de la bande, en pixels du chat
	let card = null;

	function place() {
		card = document.querySelector("main [data-page]:not([hidden]) .card");
		if (!card) {
			canvas.style.display = "none";
			return;
		}
		const r = card.getBoundingClientRect();
		const fs = parseFloat(getComputedStyle(card).fontSize) || 16;
		px = Math.max(2, Math.floor(fs / 6.5));
		// La carte réserve en bas la place exacte du chat (padding-bottom: var(--cat-space)).
		const space = Math.ceil(STRIP_H * px + fs * 0.6) + "px";
		if (document.documentElement.style.getPropertyValue("--cat-space") !== space) document.documentElement.style.setProperty("--cat-space", space);
		const inset = fs * 1.25;
		const newCols = Math.max(W + 4, Math.floor((r.width - inset * 2) / px));
		if (newCols !== cols) {
			cols = newCols;
			canvas.width = cols;
			canvas.height = STRIP_H;
			cat.x = Math.max(MARGIN, Math.min(cat.x, cols - MARGIN));
		}
		canvas.style.display = "block";
		canvas.style.left = Math.round(r.left + (r.width - cols * px) / 2) + "px";
		canvas.style.top = Math.round(r.bottom - fs * 0.3 - STRIP_H * px) + "px";
		canvas.style.width = cols * px + "px";
		canvas.style.height = STRIP_H * px + "px";
	}

	// ---------- comportement ----------
	const MARGIN = W / 2 + 1;
	const rand = (a, b) => a + Math.random() * (b - a);
	const cat = { x: 60, dir: 1, state: "sit", t: 0, dur: 3, target: 0, awake: 0 };

	function go(state, dur = 0) {
		cat.state = state;
		cat.t = 0;
		cat.dur = dur;
		if (state === "walk") {
			// Une petite balade, d'au moins un tiers de la bande.
			const span = cols - MARGIN * 2;
			let tx;
			do tx = rand(MARGIN, cols - MARGIN);
			while (Math.abs(tx - cat.x) < span / 3 && span > W);
			cat.target = tx;
			cat.dir = tx > cat.x ? 1 : -1;
		}
	}

	// Ce qu'il fait une fois l'action en cours terminée.
	function next() {
		switch (cat.state) {
			case "walk":
				return go("sit", rand(2.5, 5));
			case "sit": {
				const r = Math.random();
				if (cat.awake > 35 && r < 0.45) return go("yawn", 1.4);
				return go("walk");
			}
			case "yawn":
				return go("lie", rand(2.5, 4));
			case "lie":
				return go("sleep", rand(18, 35));
			case "sleep":
				return go("wake", 1.6);
			case "wake":
				return go("stretch", 1.8);
			case "stretch":
				cat.awake = 0;
				return go("walk");
		}
	}

	function update(dt) {
		cat.t += dt;
		if (cat.state !== "sleep" && cat.state !== "lie") cat.awake += dt;
		if (cat.state === "walk") {
			const step = 15 * dt;
			const left = cat.target - cat.x;
			if (Math.abs(left) <= step) {
				cat.x = cat.target;
				next();
			} else cat.x += Math.sign(left) * step;
			return;
		}
		if (cat.t >= cat.dur) next();
	}

	function sprite() {
		const t = cat.t;
		switch (cat.state) {
			case "walk":
				return "walk" + (Math.floor(t / 0.16) % 4);
			case "yawn":
				return t > 0.25 && t < 1.15 ? "yawn" : "blink";
			case "lie":
				return t % 3 > 2.8 ? "loafBlink" : "loaf";
			case "sleep":
				return t % 2.6 < 1.3 ? "sleepA" : "sleepB";
			case "wake":
				return t < 0.9 ? "loafBlink" : "loaf";
			case "stretch":
				return "stretch";
			default: {
				// Assis : clignement de temps en temps, et le bout de la queue qui bouge.
				if (t % 3.7 > 3.55) return "blink";
				const k = Math.floor(t / 0.45) % 6;
				return k === 1 ? "sitTail" : k === 2 ? "sitTail2" : "sit";
			}
		}
	}

	function draw() {
		g.clearRect(0, 0, canvas.width, canvas.height);
		const x = Math.round(cat.x) - W / 2 - 1;
		g.drawImage(baked[sprite()][cat.dir < 0 ? 1 : 0], x, 0);
		if (cat.state === "sleep") {
			// Petits « z » qui montent au-dessus de sa tête.
			const k = (cat.t % 2.6) / 2.6;
			const zx = x + (cat.dir > 0 ? 13 : 1) + Math.round(k * 3) * cat.dir;
			const zy = Math.round(4 - k * 4);
			g.fillStyle = "rgba(29, 22, 38, " + (1 - k * 0.7).toFixed(2) + ")";
			Z.forEach((r, j) => [...r].forEach((ch, i) => ch === "e" && g.fillRect(zx + i, zy + j, 1, 1)));
		}
	}

	let last = performance.now();
	function frame(now) {
		const dt = Math.min((now - last) / 1000, 0.05);
		last = now;
		place();
		if (card && cols) {
			update(dt);
			draw();
		}
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);
})();
