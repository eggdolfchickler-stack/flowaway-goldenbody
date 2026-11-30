"use strict";
(async () => {
    const api = window.__goldenbodyAPI;
    const baseUrl = await api.getRuntimeOrigin() + "server/fetchApps";
    api.setInstanceTitle("App Store");
    (async () => {
        let appStoreIconUrl = "";
        try {
            const iconData = await api.readFile("/icon.png", { buffer: true, direct: true });
            appStoreIconUrl = URL.createObjectURL(new Blob([iconData], { type: "image/png" }));
        } catch (_) {
            appStoreIconUrl = "";
        }
        const appStoreIcon = document.getElementById("app-store-icon");
        if (appStoreIcon) {
            appStoreIcon.src = appStoreIconUrl;
        }
    })();

    const style = document.createElement("style");
    style.textContent = `
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
        margin: 0;
        min-width: 320px;
        background:
            radial-gradient(circle at 85% -10%, rgba(124, 92, 255, .22), transparent 32%),
            radial-gradient(circle at 10% 110%, rgba(56, 189, 248, .10), transparent 28%),
            #080b14;
        color: #f4f6ff;
        font: 14px/1.45 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    button, input { font: inherit; }
    .store { min-height: 100vh; }
    .header {
        position: sticky;
        top: 0;
        z-index: 10;
        display: flex;
        align-items: center;
        gap: 18px;
        height: 72px;
        padding: 0 clamp(18px, 4vw, 48px);
        border-bottom: 1px solid rgba(255,255,255,.07);
        background: rgba(8,11,20,.78);
        backdrop-filter: blur(20px) saturate(150%);
    }
    .brand { display: flex; align-items: center; gap: 11px; }
    .brand-mark {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        border: 1px solid rgba(255,255,255,.10);
        border-radius: 12px;
        background: linear-gradient(135deg, #7c5cff, #5d7cff);
        box-shadow: 0 8px 24px rgba(99, 88, 255, .28);
        object-fit: cover;
        overflow: hidden;
    }
    .title { margin: 0; font-size: 18px; letter-spacing: -.02em; }
    .search-wrap { position: relative; width: min(420px, 42vw); margin-left: auto; }
    .search-wrap svg { position: absolute; left: 13px; top: 50%; width: 17px; height: 17px; transform: translateY(-50%); color: #8893aa; pointer-events: none; }
    .search {
        width: 100%;
        height: 42px;
        border: 1px solid rgba(255,255,255,.09);
        border-radius: 12px;
        padding: 0 14px 0 40px;
        background: rgba(255,255,255,.055);
        color: inherit;
        outline: none;
        transition: border-color .18s ease, background .18s ease, box-shadow .18s ease;
    }
    .search::placeholder { color: #7f899f; }
    .search:focus { border-color: rgba(139,123,255,.75); background: rgba(255,255,255,.075); box-shadow: 0 0 0 4px rgba(124,92,255,.11); }
    .content { max-width: 1440px; margin: 0 auto; padding: 30px clamp(18px, 4vw, 48px) 48px; }
    .content-heading { display: flex; align-items: end; justify-content: space-between; margin-bottom: 18px; }
    .eyebrow { margin: 0 0 3px; color: #929db5; font-size: 12px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    .section-title { margin: 0; font-size: 24px; letter-spacing: -.03em; }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
        gap: 16px;
    }
    .card {
        position: relative;
        min-height: 250px;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        padding: 18px;
        overflow: hidden;
        border: 1px solid rgba(255,255,255,.075);
        border-radius: 18px;
        background: linear-gradient(145deg, rgba(255,255,255,.065), rgba(255,255,255,.025));
        box-shadow: 0 12px 36px rgba(0,0,0,.12);
        transition: transform .2s ease, border-color .2s ease, background .2s ease, box-shadow .2s ease;
    }
    .card::before { content: ""; position: absolute; inset: 0 0 auto; height: 90px; background: linear-gradient(180deg, rgba(124,92,255,.055), transparent); opacity: 0; transition: opacity .2s ease; }
    .card:hover { transform: translateY(-4px); border-color: rgba(157,145,255,.24); background: linear-gradient(145deg, rgba(255,255,255,.085), rgba(255,255,255,.035)); box-shadow: 0 18px 44px rgba(0,0,0,.22); }
    .card:hover::before { opacity: 1; }
    .icon {
        position: relative;
        width: 68px;
        height: 68px;
        object-fit: contain;
        border: 1px solid rgba(255,255,255,.08);
        border-radius: 17px;
        margin-bottom: 16px;
        background: rgba(8,11,20,.72);
        box-shadow: 0 10px 24px rgba(0,0,0,.18);
    }
    .name { position: relative; margin: 0 0 4px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; letter-spacing: -.01em; }
    .id { position: relative; margin: 0 0 18px; color: #929db5; font-size: 12px; }
    .button {
        position: relative;
        margin-top: auto;
        width: 100%;
        height: 40px;
        border: 1px solid rgba(255,255,255,.08);
        border-radius: 11px;
        background: linear-gradient(135deg, #7b61ff, #5d78ef);
        color: white;
        font-weight: 750;
        cursor: pointer;
        box-shadow: 0 8px 20px rgba(98,93,239,.18);
        transition: transform .16s ease, filter .16s ease, box-shadow .16s ease, opacity .16s ease;
    }
    .button:hover:not(:disabled) { filter: brightness(1.08); box-shadow: 0 10px 24px rgba(98,93,239,.28); }
    .button:active:not(:disabled) { transform: scale(.98); }
    .button:disabled { cursor: wait; opacity: .72; }
    .status { grid-column: 1/-1; min-height: 240px; display: grid; place-items: center; border: 1px dashed rgba(255,255,255,.09); border-radius: 18px; color: #9aa5bb; text-align: center; }
    @media (max-width: 640px) {
        .header { height: auto; min-height: 72px; flex-wrap: wrap; gap: 10px 14px; padding-top: 12px; padding-bottom: 12px; }
        .search-wrap { order: 2; width: 100%; }
        .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .card { min-height: 236px; padding: 14px; }
        .icon { width: 60px; height: 60px; }
        .name { font-size: 14px; }
    }
    @media (max-width: 430px) {
        .grid { grid-template-columns: 1fr; }
        .card { min-height: 220px; }
    }
    `;
    document.head.appendChild(style);

    document.body.innerHTML = `
    <main class="store">
        <header class="header">
            <div class="brand">
                <img class="brand-mark" src="" alt="" id="app-store-icon" aria-hidden="true">
                <h1 class="title">App Store</h1>
            </div>
            <label class="search-wrap">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="2"/>
                    <path d="m16 16 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
                <input class="search" type="search" placeholder="Search apps" aria-label="Search apps">
            </label>
        </header>
        <div class="content">
            <div class="content-heading">
                <div>
                    <p class="eyebrow">Discover</p>
                    <h2 class="section-title">Available apps</h2>
                </div>
            </div>
            <section class="grid"><div class="status">Loading apps...</div></section>
        </div>
    </main>
    `;

    const grid = document.querySelector(".grid");
    const search = document.querySelector(".search");
    let apps = [];

    async function fetchJson(url, headers) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return response;
    }

    async function loadApps() {
    const response = await fetchJson(baseUrl, { "x-get-apps": "true" });
    const names = await response.json();

    apps = await Promise.all(names.map(async (name) => {
        const entryResponse = await fetchJson(`${baseUrl}/entry`, { "x-get-entry": "true", "x-app-name": name });
        const entry = await entryResponse.json();

        const iconResponse = await fetchJson(`${baseUrl}/icon`, { "x-get-icon": "true", "x-app-name": name });
        const icon = URL.createObjectURL(await iconResponse.blob());

        return { name, entry, icon };
    }));

    render();
    }

    function render() {
    const query = search.value.toLowerCase();
    const visible = apps.filter(({ name, entry }) =>
        name.toLowerCase().includes(query) || (entry.label || "").toLowerCase().includes(query)
    );

    grid.innerHTML = "";
    for (const { name, entry, icon } of visible) {
        const card = document.createElement("article");
        card.className = "card";

        const image = document.createElement("img");
        image.className = "icon";
        image.src = icon;

        const title = document.createElement("h2");
        title.className = "name";
        title.textContent = entry.label || name;

        const id = document.createElement("p");
        id.className = "id";
        id.textContent = `${entry.id || name} · v${entry.version || "1.0.0"}`;

        const install = document.createElement("button");
        install.className = "button";
        install.textContent = "Install";
        install.addEventListener("click", () => installApp(name, entry, install));

        card.append(image, title, id, install);
        grid.appendChild(card);
    }

    if (!visible.length) {
        grid.innerHTML = '<div class="status">No apps found.</div>';
    }
    }

    async function installApp(name, entry, button) {
    button.disabled = true;
    button.textContent = "Downloading...";

    try {
        const response = await fetchJson(`${baseUrl}/package`, { "x-get-package": "true", "x-app-name": name });
        const packageData = await response.arrayBuffer();
        const packagePath = `/downloads/${name}.zip`;
        await api.writeFile(packagePath, packageData);
        await api.launchApp("App Installer", [packagePath]);

        button.disabled = false;
        button.textContent = "Install";
    } catch (error) {
        button.disabled = false;
        button.textContent = "Install";
        api.setInstanceTitle(error.message);
    }
    }

    search.addEventListener("input", render);

    loadApps().catch((error) => {
    grid.innerHTML = `<div class="status">${error.message}</div>`;
    });
})();