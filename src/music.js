// Page Musique : un bouton par playlist, lu depuis playlists.json ({ "Nom": "Lien" }).
(() => {
	const list = document.getElementById("playlists");
	if (!list) return;

	const message = (text) => {
		const p = document.createElement("p");
		p.className = "playlists-empty";
		p.textContent = text;
		list.replaceChildren(p);
	};

	fetch("playlists.json", { cache: "no-cache" })
		.then((r) => {
			if (!r.ok) throw new Error(r.status);
			return r.json();
		})
		.then((data) => {
			// On n'accepte que des liens http(s) : une faute de frappe dans le JSON ne casse rien.
			const entries = Object.entries(data).filter(([, url]) => typeof url === "string" && /^https?:\/\//i.test(url));
			if (!entries.length) return message("Aucune playlist pour l'instant.");
			list.replaceChildren(
				...entries.map(([name, url]) => {
					const a = document.createElement("a");
					a.className = "playlist";
					a.href = url;
					a.target = "_blank";
					a.rel = "noopener noreferrer";
					a.textContent = name;
					return a;
				}),
			);
		})
		.catch(() => message("Impossible de charger les playlists."));
})();
