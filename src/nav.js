// Navigation sans rechargement : toutes les sections sont dans index.html et la barre
// affiche celle du « #… » de l'adresse. Le décor n'est jamais relancé.
(() => {
	const sections = [...document.querySelectorAll("main [data-page]")];
	const links = [...document.querySelectorAll(".pill a[data-page]")];
	if (!sections.length) return;

	function show() {
		const wanted = location.hash.slice(1);
		const current = sections.find((s) => s.dataset.page === wanted) || sections[0];
		for (const s of sections) s.hidden = s !== current;
		for (const a of links) {
			if (a.dataset.page === current.dataset.page) a.setAttribute("aria-current", "page");
			else a.removeAttribute("aria-current");
		}
		document.title = current.dataset.title || document.title;
		window.scrollTo(0, 0);
	}

	window.addEventListener("hashchange", show);
	show();
})();
