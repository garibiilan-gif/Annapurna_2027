/* Presentation mode: full-screen slides for the participants, built from the same data as the pop-up cards.
   Order: title, outgoing flight, Kathmandu days, one slide per trek day, spare days, flight home.
   Left out on purpose: prices, safety ratings, hotel confirmation numbers and phones. */
(function () {
  const W = 1280, H = 720;
  let deck = null, slides = [], at = 0, pageStyle = null, opener = null;

  const chosen = () => FL.options.find(o => flKey(o) === FL.chosen);
  const when = dt => `${fmtDate(dt)}, ${fmtTime(dt)}`;

  const photo = (f, caption) => !f ? "" : `<figure><img src="${f.src.replace("/500px-", "/960px-")}" onerror="this.onerror=null;this.src='${f.src}'" alt="${esc(caption)}">
    <figcaption><b>${esc(caption)}</b> · Photo: ${esc(f.by)}, ${esc(f.lic)}</figcaption></figure>`;

  /* A still map of one section: OpenTopoMap tiles with the path drawn over them, in one SVG so it scales and prints.
     lines: [{ pts: [[lat, lng]…], dashed }]; marks: [{ at: [lat, lng], name }]. Tiles load when the slide is near (data-href). */
  function mapFig(caption, w, lines, marks) {
    const h = 290, pad = 36;
    const merc = ([lat, lng]) => [(lng + 180) / 360 * 256,
      (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * 256];   // pixels at zoom 0
    const all = [...lines.flatMap(l => l.pts), ...marks.map(m => m.at)].map(merc);
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const zoom = Math.min(13, Math.log2((w - 2 * pad) / (x1 - x0 || 1e-9)), Math.log2((h - 2 * pad) / (y1 - y0 || 1e-9)));
    const k = 2 ** zoom, left = (x0 + x1) / 2 * k - w / 2, top = (y0 + y1) / 2 * k - h / 2;
    const xy = p => { const [x, y] = merc(p); return [+(x * k - left).toFixed(1), +(y * k - top).toFixed(1)]; };
    const tz = Math.round(zoom), size = 256 * 2 ** (zoom - tz);
    let tiles = "";
    for (let tx = Math.floor(left / size); tx * size < left + w; tx++)
      for (let ty = Math.floor(top / size); ty * size < top + h; ty++)
        tiles += `<image data-href="https://${"abc"[(tx + ty) % 3]}.tile.opentopomap.org/${tz}/${tx}/${ty}.png" x="${tx * size - left}" y="${ty * size - top}" width="${size + .5}" height="${size + .5}"/>`;
    const path = (l, color, width, extra = "") => `<polyline points="${l.pts.map(p => xy(p).join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
    const route = Object.values(window.TREK_ROUTES?.[TREK.id] || {}).slice(1).map(pts => path({ pts }, "#c2410c", 3, 'opacity=".4"')).join("");
    const main = lines.map(l => path(l, "#fff", 8) + path(l, l.dashed ? "#7c3aed" : "#c2410c", 4.5, l.dashed ? 'stroke-dasharray="10 8"' : "")).join("");
    const dots = marks.map(m => {
      const [x, y] = xy(m.at), end = x > w * .6;
      return `<circle cx="${x}" cy="${y}" r="6" fill="#1d3b53" stroke="#fff" stroke-width="2"/>
        <text x="${x + (end ? -10 : 10)}" y="${y + 5}" text-anchor="${end ? "end" : "start"}">${esc(m.name)}</text>`;
    }).join("");
    return `<figure class="pr-map"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Map: ${esc(caption)}">${tiles}${route}${main}${dots}</svg>
      <figcaption><b>${esc(caption)}</b> · © OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA)</figcaption></figure>`;
  }

  /* The map for a trek day; w is its width in slide pixels */
  function dayMap(x, w) {
    const prev = x.d === 1 ? HUB : DAYS[x.d - 2];
    const from = { at: [prev.lat, prev.lng], name: x.from.split(" (")[0] }, to = { at: [x.lat, x.lng], name: x.to };
    if (x.type === "rest") return mapFig(x.to, w, [], [to]);
    const saved = window.TREK_ROUTES?.[TREK.id]?.[x.d];
    const pts = saved || [from.at, ...(x.pass ? [[x.pass.lat, x.pass.lng]] : []), to.at];
    const marks = [from, ...(x.pass ? [{ at: [x.pass.lat, x.pass.lng], name: x.pass.name }] : []), to];
    return mapFig(`Day ${x.d} on the map`, w, [{ pts, dashed: x.type === "flight" }], marks);
  }

  /* Starts the tile downloads for a slide's map; resolves when they have arrived (or failed) */
  const loadMap = s => Promise.all([...(s?.querySelectorAll("image[data-href]") || [])].map(el => new Promise(done => {
    el.addEventListener("load", done); el.addEventListener("error", done);
    el.setAttribute("href", el.dataset.href); el.removeAttribute("data-href");
    setTimeout(done, 8000);
  })));

  const hotelLine = n => {
    if (!START) return "";
    const h = htNight(toISO(dayDate(n)));
    return h ? `<p>🏨 Night at <b>${esc(h.name)}</b>${h.addr ? `, ${esc(h.addr)}` : ""}</p>` : "";
  };

  const slide = (kicker, title, body, photos = "", cls = "") => `<section class="pr-slide ${cls}">
    <div class="pr-fit"><header><span>${kicker}</span><h2>${title}</h2></header>
    <div class="pr-cols${photos ? "" : " one"}"><div class="pr-text">${body}</div>${photos ? `<div class="pr-photos">${photos}</div>` : ""}</div></div></section>`;

  function titleSlide() {
    const dates = START ? `${fmtDate(START)} → ${fmtDate(dayDate(LAST))}` : "Dates not set yet";
    const stats = TREK.stats.map(([b, t]) => `<div><b>${b}</b>${t}</div>`).join("");
    return slide(TRIP.id === "local" ? "The plan" : esc(TRIP.name || "The plan"), esc(TREK.name),
      `<p class="pr-big">${dates}</p><p>${esc(TREK.route)}</p><div class="pr-stats">${stats}</div>`, "", "pr-title");
  }

  function flightSlide(out) {
    const kicker = out ? "Outgoing flight" : "Flight home";
    const o = chosen();
    if (!o) return slide(kicker, out ? "To Kathmandu" : "From Kathmandu", `<p class="pr-big">The flights haven't been chosen yet.</p>`);
    const legs = out ? o.outLegs : o.retLegs;
    const home = o.from || "home";
    const from = legs ? legs[0].from : out ? home : "KTM";
    const to = legs ? legs.at(-1).to : out ? "KTM" : home;
    const title = `${esc(airportName(from === "home" ? "Home" : from))} → ${esc(airportName(to === "home" ? "Home" : to))}`;
    let body;
    if (legs) body = (out && o.stops != null ? `<p><b>${o.stops ? plural(o.stops, "stop") : "Non-stop"}</b></p>` : "") + legsHtml(legs);
    else {
      const off = parseLocal(out ? o.takeoff : o.dep), land = parseLocal(out ? o.arr : o.home);
      body = (off ? `<p>✈ <b>Takes off</b> ${when(off)} <small>(${out ? "home" : "Nepal"} time)</small></p>` : "")
        + (land ? `<p>${out ? "🛬" : "🏠"} <b>Lands</b> ${when(land)} <small>(${out ? "Nepal" : "home"} time)</small></p>` : "")
        + (out ? `<p>${o.stops ? plural(o.stops, "stop") : "Non-stop"}</p>` : "");
    }
    return slide(kicker, title, body, "", "pr-flight");
  }

  /* Days in Kathmandu between landing and the jeep (n < 1), and after the trek until the flight home (n > LAST) */
  function cityDaySlides(first, last) {
    const list = [];
    for (let n = first; n <= last; n++) {
      const before = n < 1;
      const text = before
        ? n === 0 ? "Last night in Kathmandu: the private jeep to Besisahar leaves early on day 1 (6–8 h drive). Pack and sleep early."
          : "Free day in Kathmandu: rest from the flight, buy or rent gear, collect permits."
        : "Spare day in Kathmandu. It covers a weather-delayed Jomsom or Pokhara flight; if all went to plan, it's free for sightseeing.";
      list.push(slide(`${fmtDate(dayDate(n))} · ${before ? "Before the trek" : "After the trek"}`, esc(HUB.name),
        `<p>⛰ ${fmt(HUB.alt)} m</p><p>${text}</p>${hotelLine(n)}`,
        mapFig(HUB.name, 574, [], [{ at: [HUB.lat, HUB.lng], name: HUB.name }]) + photo(PHOTOS[HUB.name], HUB.name)));
    }
    return list;
  }

  function daySlide(x) {
    const pt = POINTS.find(p => !p.pass && p.day === x.d && p.x === x.d);
    const pass = x.pass && POINTS.find(p => p.pass && p.day === x.d);
    const leg = TREK.transfers.find(t => t.d === x.d);
    const kind = { rest: "Rest day · Acclimatization", pass: "Pass day", flight: "Flight", drive: "Jeep" }[x.type];
    /* Jeep and flight days: the calendar card's line plus the map's travel time. Walking days: the map card's line. */
    const how = leg ? `${trekInfo(x)[1]} · ⏱ ${leg.time}` : pt.how;
    const body = `<p>${how}</p>
      <p>⛰ Sleep at <b>${fmt(x.alt)} m</b> · ${pt.delta}</p>
      ${x.up == null ? "" : `<p>${climbOf(x)}</p>`}
      ${pass ? `<p>🚩 Crosses <b>${pass.name}</b> at ${fmt(pass.alt)} m (${pass.delta}) · ${pass.how}</p>` : ""}
      <p class="pr-desc">${x.desc}</p><p class="pr-rem">${x.rem}</p>${hotelLine(x.d)}`;
    const photos = dayMap(x, leg || pass ? 376 : 574)
      + (leg ? photo(LEG_PHOTOS[leg.photo], leg.label) : "")
      + (pass ? photo(PHOTOS[pass.name], pass.name) : "")
      + photo(PHOTOS[x.to], x.to);
    return slide(`Day ${x.d}${START ? ` · ${dateOf(x.d)}` : ""}${kind ? ` · ${kind}` : ""}`,
      `${esc(x.from.split(" (")[0])} → ${esc(x.to)}`, body, photos);
  }

  function build() {
    const o = chosen(), a = o && parseLocal(o.arr), d = o && parseLocal(o.dep);
    return [titleSlide(), flightSlide(true),
      ...(START && a ? cityDaySlides(dayNum(a), 0) : []),
      ...DAYS.map(daySlide),
      ...(START && d ? cityDaySlides(LAST + 1, dayNum(d)) : []),
      flightSlide(false)];
  }

  /* Scale the 1280×720 stage to the window, and shrink any slide whose content is too tall */
  function scale() {
    if (!deck) return;
    deck.style.setProperty("--pr-scale", Math.min(innerWidth / W, (innerHeight - 60) / H));
  }
  function fit(s) {
    const box = s.firstElementChild;
    box.style.zoom = 1;
    for (let z = 1; z > .55 && box.offsetHeight * z > H - 80; z -= .05) box.style.zoom = z - .05;
  }

  function go(i) {
    at = Math.max(0, Math.min(slides.length - 1, i));
    slides.forEach((s, k) => s.classList.toggle("on", k === at));
    fit(slides[at]);
    [at - 1, at, at + 1].forEach(k => loadMap(slides[k]));
    deck.querySelector(".pr-count").textContent = `${at + 1} / ${slides.length}`;
    deck.querySelector('[data-pr="prev"]').disabled = at === 0;
    deck.querySelector('[data-pr="next"]').disabled = at === slides.length - 1;
  }

  function open() {
    if (deck) return;
    opener = document.activeElement;
    if (window.map) map.closePopup();
    deck = document.createElement("div");
    deck.id = "pr-deck";
    deck.setAttribute("role", "dialog");
    deck.setAttribute("aria-label", "Presentation");
    deck.tabIndex = -1;
    deck.innerHTML = `<div class="pr-stage">${build().join("")}</div>
      <div class="pr-bar">
        <button type="button" data-pr="prev" title="Goes back one slide. The left arrow key does the same.">◀ Back</button>
        <span class="pr-count" title="The slide you are on, out of all the slides."></span>
        <button type="button" data-pr="next" title="Goes on to the next slide. The right arrow key or the space bar does the same.">Next ▶</button>
        <button type="button" data-pr="full" title="Fills the whole screen, hiding the browser's bars. Click again to return.">⛶ Full screen</button>
        <button type="button" data-pr="print" title="Opens the print window with one slide per page. Choose 'Save as PDF' there to get a file you can send to participants.">🖨 Print / save PDF</button>
        <button type="button" data-pr="close" title="Closes the presentation and returns to the app. The Esc key does the same.">✕ Close</button>
      </div>`;
    document.body.append(deck);
    document.body.classList.add("presenting");
    pageStyle = document.createElement("style");
    pageStyle.textContent = `@page { size: ${W}px ${H}px; margin: 0; }`;
    document.head.append(pageStyle);
    slides = [...deck.querySelectorAll(".pr-slide")];
    deck.addEventListener("click", e => {
      const act = e.target.closest("button[data-pr]")?.dataset.pr;
      if (act === "prev") go(at - 1);
      else if (act === "next") go(at + 1);
      else if (act === "close") close();
      else if (act === "full") document.fullscreenElement ? document.exitFullscreen() : deck.requestFullscreen?.();
      else if (act === "print") print();
    });
    let x0 = null;
    deck.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
    deck.addEventListener("touchend", e => {
      const dx = x0 === null ? 0 : e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 50) go(at + (dx < 0 ? 1 : -1));
      x0 = null;
    });
    scale(); go(0); deck.focus();
  }

  function close() {
    if (!deck) return;
    if (document.fullscreenElement) document.exitFullscreen();
    deck.remove(); pageStyle.remove(); deck = null;
    document.body.classList.remove("presenting");
    opener?.focus?.();
  }

  /* Printing shows every slide, so each one needs the same shrink-to-fit first */
  async function print() {
    await Promise.all([...slides.map(loadMap), ...[...deck.querySelectorAll("img")].map(i => i.decode().catch(() => {}))]);
    window.print();
  }
  window.addEventListener("beforeprint", () => { if (deck) { deck.classList.add("pr-all"); slides.forEach(s => { loadMap(s); fit(s); }); } });
  window.addEventListener("afterprint", () => deck?.classList.remove("pr-all"));
  window.addEventListener("resize", scale);
  document.addEventListener("keydown", e => {
    if (!deck) return;
    const onButton = e.target.closest?.("button");
    if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !onButton)) go(at + 1);
    else if (e.key === "ArrowLeft" || e.key === "PageUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(slides.length - 1);
    else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
  });
  document.getElementById("present").addEventListener("click", open);
})();
