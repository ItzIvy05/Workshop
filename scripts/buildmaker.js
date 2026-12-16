(function () {
    "use strict";

    const STEPS = [
        { id: "race", title: "Race" },
        { id: "sign", title: "Birth Sign" },
        { id: "god", title: "Deity" },
        { id: "class", title: "Class" },
        { id: "traits", title: "Traits" },
        { id: "perks", title: "Perks" },
        { id: "summary", title: "Summary" }
    ];
    const MAX_SKILL = 100;
    const MAX_LEVEL = 300;
    const NS = "http://www.w3.org/2000/svg";
    const ART = "resources/buildmaker/";
    // game perk camera, fitted to an in-game shot: eye sits EYE behind y = 0 and HEIGHT above the tree plane
    const EYE = 0.85;
    const HEIGHT = 0.904;
    const PAD_X = 20;
    const PAD_TOP = 18;
    const PAD_BOTTOM = 14;
    const LABEL_GAP = 4;
    const STARS = 900;
    const CODE_VERSION = 1;
    const CODE_MAX = 256;
    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

    let data = null;
    let state = null;
    let rootEl = null;
    let stepsEl = null;
    let stageEl = null;
    let nextEl = null;
    let shareEl = null;
    let spin = 0;
    let cam = null;
    let sky = null;
    let stars = [];
    const measure = document.createElement("canvas");
    const where = {};
    const skillIndex = {};

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) {
            e.className = cls;
        }
        if (text !== undefined) {
            e.textContent = text;
        }
        return e;
    }

    function shape(tag, attrs) {
        const e = document.createElementNS(NS, tag);
        for (const k in attrs) {
            e.setAttribute(k, attrs[k]);
        }
        return e;
    }

    function button(cls, text, act) {
        const b = el("button", cls, text);
        b.type = "button";
        b.dataset.act = act;
        return b;
    }

    function paras(parent, text) {
        for (const part of text.split(/\n+/)) {
            if (part.trim()) {
                parent.append(el("p", "bm-text", part.trim()));
            }
        }
    }

    function section(parent, title) {
        const box = el("div", "bm-sec");
        box.append(el("h3", "bm-sec-title", title));
        parent.append(box);
        return box;
    }

    function byDefault(feature) {
        const k = feature.list.findIndex(x => x.name === feature.default);
        return Math.max(k, 0);
    }

    function blank() {
        return { step: "race", race: -1, sign: byDefault(data.signs), god: byDefault(data.gods), cls: byDefault(data.classes), traits: [], traitFocus: 0, level: 1, skills: {}, perks: {}, tree: 0, focus: null };
    }

    // rules

    function race() {
        if (state.race < 0) {
            return null;
        }
        return data.races[state.race];
    }

    function chosenClass() {
        return data.classes.list[state.cls];
    }

    function lockedGodIndex() {
        const c = chosenClass();
        if (!c || !c.god) {
            return -1;
        }
        return data.gods.list.findIndex(g => g.name === c.god);
    }

    function syncGod() {
        const locked = lockedGodIndex();
        if (locked >= 0) {
            state.god = locked;
        } else if (!godOpen(data.gods.list[state.god])) {
            state.god = byDefault(data.gods);
        }
    }

    function skillName(id) {
        return data.skills[skillIndex[id]].name;
    }

    function startLevel(k) {
        const s = data.skills[k];
        const c = chosenClass();
        if (c && s.av !== undefined) {
            return c.skills[s.id] || data.classes.others;
        }
        const r = race();
        if (r && r.skills[s.id]) {
            return s.start + r.skills[s.id];
        }
        return s.start;
    }

    function skillLevel(k) {
        return Math.max(startLevel(k), state.skills[k] || 0);
    }

    function rankOf(pid) {
        return state.perks[pid] || 0;
    }

    function have(pid, r) {
        if (rankOf(pid) >= r) {
            return true;
        }
        return r === 1 && data.signs.list[state.sign].perks.includes(pid);
    }

    function used() {
        let n = 0;
        for (const pid in state.perks) {
            n += state.perks[pid];
        }
        return n;
    }

    function climbs(i) {
        return i.t === "skill" || i.t === "level";
    }

    function limit(i) {
        if (i.t === "skill") {
            return MAX_SKILL;
        }
        return MAX_LEVEL;
    }

    function met(i) {
        if (i.t === "perk") {
            return have(i.p, i.r || 1);
        }
        if (i.t === "noperk") {
            return !have(i.p, 1);
        }
        if (i.t === "skill") {
            return skillLevel(skillIndex[i.s]) >= i.v;
        }
        return state.level >= i.v;
    }

    function metByPerk(i) {
        return !climbs(i) && met(i);
    }

    function check(pid) {
        const p = data.perks[pid];
        const r = rankOf(pid);
        const out = { ok: r < p.ranks.length, raise: [], missing: [] };
        if (!out.ok) {
            return out;
        }
        for (const group of p.ranks[r].req) {
            if (group.some(metByPerk)) {
                continue;
            }
            const climb = group.find(climbs);
            if (climb && climb.v <= limit(climb)) {
                out.raise.push(climb);
            } else {
                out.missing.push(group);
            }
        }
        out.ok = out.missing.length === 0;
        return out;
    }

    function take(pid) {
        const c = check(pid);
        if (!c.ok) {
            return false;
        }
        for (const i of c.raise) {
            if (i.t === "skill") {
                const k = skillIndex[i.s];
                state.skills[k] = Math.max(state.skills[k] || 0, i.v);
            } else {
                state.level = Math.max(state.level, i.v);
            }
        }
        state.perks[pid] = rankOf(pid) + 1;
        state.level = Math.max(state.level, used() + 1);
        return true;
    }

    function cut(pid, r) {
        if (r === 0) {
            delete state.perks[pid];
        } else {
            state.perks[pid] = r;
        }
    }

    function holds(pid, r) {
        for (const group of data.perks[pid].ranks[r].req) {
            if (!group.some(met)) {
                return false;
            }
        }
        return true;
    }

    function prune() {
        let changed = true;
        while (changed) {
            changed = false;
            for (const pid of Object.keys(state.perks)) {
                for (let r = 0; r < state.perks[pid]; r++) {
                    if (!holds(pid, r)) {
                        cut(pid, r);
                        changed = true;
                        break;
                    }
                }
            }
        }
    }

    function drop(pid, all) {
        if (all) {
            cut(pid, 0);
        } else {
            cut(pid, rankOf(pid) - 1);
        }
        prune();
    }

    function minSkill(k) {
        let low = startLevel(k);
        for (const pid in state.perks) {
            for (let r = 0; r < state.perks[pid]; r++) {
                for (const group of data.perks[pid].ranks[r].req) {
                    if (group.some(metByPerk)) {
                        continue;
                    }
                    for (const i of group) {
                        if (i.t === "skill" && skillIndex[i.s] === k) {
                            low = Math.max(low, i.v);
                        }
                    }
                }
            }
        }
        return low;
    }

    function minLevel() {
        return used() + 1;
    }

    function clamp(v, low, high) {
        return Math.min(Math.max(v, low), high);
    }

    function setLevel(v) {
        state.level = clamp(Math.round(v) || 1, minLevel(), MAX_LEVEL);
    }

    function setSkill(k, v) {
        state.skills[k] = clamp(Math.round(v) || 0, minSkill(k), MAX_SKILL);
    }

    function godOpen(g) {
        const locked = lockedGodIndex();
        if (locked >= 0) {
            return g === data.gods.list[locked];
        }
        const r = race();
        return g.any || !r || g.races.includes(r.id);
    }

    function treeRanks(k) {
        let n = 0;
        for (const node of data.skills[k].nodes) {
            n += rankOf(node.p);
        }
        return n;
    }

    // link

    function save() {
        const q = new URLSearchParams();
        q.set("t", state.step);
        if (state.race >= 0) {
            q.set("r", state.race);
        }
        q.set("s", state.sign);
        q.set("g", state.god);
        q.set("c", state.cls);
        if (state.traits.length) {
            q.set("x", state.traits.join("_"));
        }
        q.set("l", state.level);
        q.set("v", state.tree);
        const k = [];
        for (const i in state.skills) {
            if (state.skills[i] > startLevel(Number(i))) {
                k.push(i + "." + state.skills[i]);
            }
        }
        if (k.length) {
            q.set("k", k.join("_"));
        }
        const p = [];
        for (const pid in state.perks) {
            p.push(where[pid].join(".") + "." + state.perks[pid]);
        }
        if (p.length) {
            q.set("p", p.join("_"));
        }
        history.replaceState(null, "", "#" + q.toString());
    }

    function whole(q, key, size) {
        if (!q.has(key)) {
            return -1;
        }
        const n = Number(q.get(key));
        if (!Number.isInteger(n) || n < 0 || n >= size) {
            return -1;
        }
        return n;
    }

    function load() {
        const q = new URLSearchParams(location.hash.slice(1));
        if (STEPS.some(s => s.id === q.get("t"))) {
            state.step = q.get("t");
        }
        state.race = whole(q, "r", data.races.length);
        if (whole(q, "s", data.signs.list.length) >= 0) {
            state.sign = whole(q, "s", data.signs.list.length);
        }
        if (whole(q, "g", data.gods.list.length) >= 0) {
            state.god = whole(q, "g", data.gods.list.length);
        }
        if (whole(q, "c", data.classes.list.length) >= 0) {
            state.cls = whole(q, "c", data.classes.list.length);
        }
        const seen = new Set();
        for (const part of (q.get("x") || "").split("_")) {
            if (!part) {
                continue;
            }
            const n = Number(part);
            if (Number.isInteger(n) && n >= 0 && n < data.traits.list.length && !seen.has(n) && state.traits.length < data.traits.max) {
                seen.add(n);
                state.traits.push(n);
            }
        }
        if (state.traits.length) {
            state.traitFocus = state.traits[0];
        }
        if (whole(q, "v", data.skills.length) >= 0) {
            state.tree = whole(q, "v", data.skills.length);
        }
        for (const part of (q.get("k") || "").split("_")) {
            const [i, v] = part.split(".").map(Number);
            if (data.skills[i] && v > 0 && v <= MAX_SKILL) {
                state.skills[i] = v;
            }
        }
        for (const part of (q.get("p") || "").split("_")) {
            const [t, n, r] = part.split(".").map(Number);
            const s = data.skills[t];
            if (s && s.nodes[n] && r >= 1) {
                state.perks[s.nodes[n].p] = Math.min(r, data.perks[s.nodes[n].p].ranks.length);
            }
        }
        syncGod();
        prune();
        state.level = clamp(Number(q.get("l")) || 1, minLevel(), MAX_LEVEL);
    }

    // share code: fixed-width fields packed into base64url, stamped with the shape of the lists it was made from

    function bitsFor(n) {
        return Math.max(1, Math.ceil(Math.log2(n + 1)));
    }

    function stamp() {
        let text = data.races.length + "|" + data.signs.list.length + "|" + data.gods.list.length + "|" + data.classes.list.length + "|" + data.traits.list.length;
        for (const s of data.skills) {
            text += "|" + s.id + ":" + s.nodes.map(n => n.p + "/" + data.perks[n.p].ranks.length).join(",");
        }
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) {
            h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
        }
        return h & 0xfff;
    }

    // perks in code order: each one once, at its first node
    function codePerks() {
        const out = [];
        data.skills.forEach(function (s, k) {
            s.nodes.forEach(function (n, j) {
                if (where[n.p][0] === k && where[n.p][1] === j) {
                    out.push(n.p);
                }
            });
        });
        return out;
    }

    function encode() {
        const bits = [];
        function put(v, w) {
            for (let i = w - 1; i >= 0; i--) {
                bits.push((v >> i) & 1);
            }
        }
        put(CODE_VERSION, 4);
        put(stamp(), 12);
        put(state.race + 1, bitsFor(data.races.length));
        put(state.sign, bitsFor(data.signs.list.length));
        put(state.god, bitsFor(data.gods.list.length));
        put(state.cls, bitsFor(data.classes.list.length));
        put(state.traits.length, bitsFor(data.traits.max));
        for (let j = 0; j < data.traits.max; j++) {
            put(j < state.traits.length ? state.traits[j] : 0, bitsFor(data.traits.list.length));
        }
        put(state.level, bitsFor(MAX_LEVEL));
        data.skills.forEach(function (s, k) {
            if ((state.skills[k] || 0) > startLevel(k)) {
                put(state.skills[k], bitsFor(MAX_SKILL));
            } else {
                put(0, bitsFor(MAX_SKILL));
            }
        });
        for (const pid of codePerks()) {
            put(rankOf(pid), bitsFor(data.perks[pid].ranks.length));
        }
        let code = "";
        for (let i = 0; i < bits.length; i += 6) {
            let v = 0;
            for (let j = 0; j < 6; j++) {
                v = (v << 1) | (bits[i + j] || 0);
            }
            code += B64[v];
        }
        if (code.length > CODE_MAX) {
            throw new Error("build code is " + code.length + " characters");
        }
        return code;
    }

    function decode(code) {
        const bits = [];
        for (const ch of code) {
            const v = B64.indexOf(ch);
            if (v < 0) {
                return "That code has characters a build code never uses.";
            }
            for (let j = 5; j >= 0; j--) {
                bits.push((v >> j) & 1);
            }
        }
        let at = 0;
        function read(w) {
            let v = 0;
            for (let i = 0; i < w; i++) {
                v = (v << 1) | (bits[at + i] || 0);
            }
            at += w;
            return v;
        }
        if (read(4) !== CODE_VERSION) {
            return "That is not a build code.";
        }
        if (read(12) !== stamp()) {
            return "That code was made with a different version of the lists.";
        }
        const next = blank();
        next.race = read(bitsFor(data.races.length)) - 1;
        next.sign = read(bitsFor(data.signs.list.length));
        next.god = read(bitsFor(data.gods.list.length));
        next.cls = read(bitsFor(data.classes.list.length));
        const traitCount = read(bitsFor(data.traits.max));
        const traitSeen = new Set();
        for (let j = 0; j < data.traits.max; j++) {
            const tv = read(bitsFor(data.traits.list.length));
            if (j < traitCount) {
                if (tv >= data.traits.list.length || traitSeen.has(tv)) {
                    return "That code is damaged.";
                }
                traitSeen.add(tv);
                next.traits.push(tv);
            }
        }
        if (next.traits.length) {
            next.traitFocus = next.traits[0];
        }
        next.level = read(bitsFor(MAX_LEVEL));
        if (next.race >= data.races.length || next.sign >= data.signs.list.length || next.god >= data.gods.list.length || next.cls >= data.classes.list.length || traitCount > data.traits.max || next.level < 1 || next.level > MAX_LEVEL) {
            return "That code is damaged.";
        }
        for (let k = 0; k < data.skills.length; k++) {
            const v = read(bitsFor(MAX_SKILL));
            if (v > MAX_SKILL) {
                return "That code is damaged.";
            }
            if (v) {
                next.skills[k] = v;
            }
        }
        for (const pid of codePerks()) {
            const r = read(bitsFor(data.perks[pid].ranks.length));
            if (r > data.perks[pid].ranks.length) {
                return "That code is damaged.";
            }
            if (r) {
                next.perks[pid] = r;
            }
        }
        if (at > bits.length) {
            return "That code is cut short.";
        }
        next.step = "summary";
        state = next;
        syncGod();
        prune();
        state.level = clamp(state.level, minLevel(), MAX_LEVEL);
        return "";
    }

    // steps

    function stepValue(id) {
        if (id === "race") {
            if (race()) {
                return race().name;
            }
            return "Not chosen";
        }
        if (id === "sign") {
            return data.signs.list[state.sign].name;
        }
        if (id === "god") {
            const name = data.gods.list[state.god].name;
            return lockedGodIndex() >= 0 ? name + " (Locked)" : name;
        }
        if (id === "class") {
            return chosenClass().name;
        }
        if (id === "traits") {
            if (state.traits.length) {
                return state.traits.map(k => data.traits.list[k].name).join(", ");
            }
            return "None";
        }
        if (id === "perks") {
            return used() + " perks, level " + state.level;
        }
        return "Your build";
    }

    function renderSteps() {
        stepsEl.replaceChildren();
        STEPS.forEach(function (s, k) {
            const li = el("li");
            const b = button("bm-step", undefined, "step");
            b.dataset.step = s.id;
            if (s.id === state.step) {
                b.classList.add("is-on");
                b.setAttribute("aria-current", "step");
            }
            b.append(el("span", "bm-step-n", String(k + 1).padStart(2, "0")));
            const body = el("span", "bm-step-body");
            body.append(el("span", "bm-step-t", s.title), el("span", "bm-step-v", stepValue(s.id)));
            b.append(body);
            li.append(b);
            stepsEl.append(li);
        });
    }

    function renderNext() {
        const k = STEPS.findIndex(s => s.id === state.step);
        nextEl.replaceChildren();
        if (k < STEPS.length - 1) {
            const next = button("btn btn-primary bm-next-btn", "Next", "step");
            next.dataset.step = STEPS[k + 1].id;
            nextEl.append(next);
        }
    }

    function picker(kind, items, selected, detail) {
        const wrap = el("div", "bm-pick bm-pick-" + kind);
        const grid = el("div", "bm-grid");
        items.forEach(function (it) {
            const k = it.i;
            const b = button("bm-tile", undefined, kind);
            b.dataset.i = k;
            if (k === selected) {
                b.classList.add("is-on");
                b.setAttribute("aria-pressed", "true");
            }
            if (it.image) {
                const img = el("img", "bm-tile-img");
                img.src = ART + it.image;
                img.alt = "";
                img.loading = "lazy";
                b.append(img);
            } else if (kind !== "race" && kind !== "class" && kind !== "traits") {
                b.append(el("span", "bm-tile-img bm-tile-blank"));
            }
            const cap = el("span", "bm-tile-cap");
            cap.append(el("span", "bm-tile-name", it.name));
            if (it.sub) {
                cap.append(el("span", "bm-tile-sub", it.sub));
            }
            b.append(cap);
            grid.append(b);
        });
        const aside = el("aside", "bm-detail");
        detail(aside);
        wrap.append(grid, aside);
        return wrap;
    }

    function boosts(r) {
        return Object.entries(r.skills).sort((a, b) => b[1] - a[1]);
    }

    function raceStep() {
        const items = data.races.map((r, i) => ({ i: i, name: r.name, sub: boosts(r).filter(e => e[1] >= 10).map(e => skillName(e[0])).join(", ") }));
        return picker("race", items, state.race, raceDetail);
    }

    function raceDetail(box) {
        const r = race();
        if (!r) {
            box.append(el("p", "bm-hint", "Pick a race to see its skills and abilities."));
            return;
        }
        box.append(el("h3", "bm-detail-title", r.name));
        const chips = el("ul", "bm-chips");
        for (const [id, v] of boosts(r)) {
            const li = el("li", "bm-chip");
            li.append(el("span", "", skillName(id)), el("span", "bm-plus", "+" + v));
            chips.append(li);
        }
        box.append(chips);
        paras(box, r.desc);
        const abil = section(box, "Abilities");
        for (const a of r.abilities) {
            const row = el("details", "bm-ability");
            row.append(el("summary", "bm-ability-name", a.name), el("p", "bm-text", a.text));
            abil.append(row);
        }
    }

    function signStep() {
        const items = data.signs.list.map((s, i) => ({ i: i, name: s.name, image: s.image }));
        return picker("sign", items, state.sign, signDetail);
    }

    function signDetail(box) {
        const s = data.signs.list[state.sign];
        box.append(el("h3", "bm-detail-title", s.name));
        paras(box, s.desc);
        if (s.gives.length) {
            const sec = section(box, "Blessing");
            for (const g of s.gives) {
                sec.append(el("p", "bm-text", g.text));
            }
        }
    }

    function godStep() {
        const items = data.gods.list.map((g, i) => ({ i: i, name: g.name, sub: g.type, image: g.image, open: godOpen(g) }));
        return picker("god", items.filter(it => it.open), state.god, godDetail);
    }

    function godDetail(box) {
        const g = data.gods.list[state.god];
        if (g.type) {
            box.append(el("p", "eyebrow", g.type));
        }
        box.append(el("h3", "bm-detail-title", g.name));
        if (lockedGodIndex() >= 0) {
            const c = chosenClass();
            const oath = section(box, "Oath");
            oath.append(el("p", "bm-note", "Locked to " + c.god + " (" + c.favour + "% starting Favour) by the " + c.name + " class. Choose another class to unlock other deities."));
        }
        paras(box, g.desc);
        if (!g.any) {
            const names = data.races.filter(r => g.races.includes(r.id)).map(r => r.name);
            const sec = section(box, "Open to");
            sec.append(el("p", "bm-text", names.join(", ")));
        }
    }

    function classSkills(c) {
        return Object.entries(c.skills).sort((a, b) => b[1] - a[1]);
    }

    function classStep() {
        const items = data.classes.list.map(function (c, i) {
            const major = classSkills(c)[0];
            return { i: i, name: c.name, sub: "Major: " + skillName(major[0]) };
        });
        return picker("class", items, state.cls, classDetail);
    }

    function classDetail(box) {
        const c = chosenClass();
        box.append(el("h3", "bm-detail-title", c.name));
        const chips = el("ul", "bm-chips");
        for (const [id, v] of classSkills(c)) {
            const li = el("li", "bm-chip");
            li.append(el("span", "", skillName(id)), el("span", "bm-plus", String(v)));
            chips.append(li);
        }
        box.append(chips);
        box.append(el("p", "bm-hint", "All other starting skills begin at " + data.classes.others + " (replaces racial starting skill bonuses)."));
        if (c.flavor) {
            box.append(el("p", "bm-flavor", c.flavor));
        }
        const pas = section(box, "Passive");
        paras(pas, c.desc);
        if (c.god) {
            const oath = section(box, "Faith Oath");
            oath.append(el("p", "bm-note", "Permanently sworn to " + c.god + " (" + c.favour + "% starting Favour). Selecting Vigilant locks Deity to " + c.god + "."));
        }
        if (c.gear && c.gear.length) {
            const gear = section(box, "Starting Gear");
            const ul = el("ul", "bm-list");
            for (const item of c.gear) {
                ul.append(el("li", "", item));
            }
            gear.append(ul);
        }
        if (c.spells && c.spells.length) {
            const spells = section(box, "Starting Spells");
            const ul = el("ul", "bm-list");
            for (const sp of c.spells) {
                ul.append(el("li", "", sp));
            }
            spells.append(ul);
        }
    }

    function traitsStep() {
        const wrap = el("div", "bm-pick bm-pick-traits");
        const col = el("div", "bm-traits-col");
        const bar = el("div", "bm-traits-bar");
        bar.append(el("span", "bm-field-label", state.traits.length + " of " + data.traits.max + " picked"));
        if (state.traits.length) {
            bar.append(button("bm-link-btn", "Clear traits", "cleartraits"));
        }
        const grid = el("div", "bm-grid");
        const atMax = state.traits.length >= data.traits.max;
        data.traits.list.forEach(function (tr, k) {
            const picked = state.traits.includes(k);
            const b = button("bm-tile", undefined, "trait");
            b.dataset.i = k;
            b.setAttribute("aria-pressed", String(picked));
            if (picked) {
                b.classList.add("is-on");
            } else if (atMax) {
                b.classList.add("is-cap");
            }
            if (k === state.traitFocus) {
                b.classList.add("is-focus");
            }
            const cap = el("span", "bm-tile-cap");
            cap.append(el("span", "bm-tile-name", tr.name));
            cap.append(el("span", "bm-tile-sub", picked ? "Picked" : "Optional"));
            b.append(cap);
            grid.append(b);
        });
        col.append(bar, grid);
        const aside = el("aside", "bm-detail");
        traitsDetail(aside);
        wrap.append(col, aside);
        return wrap;
    }

    function traitsDetail(box) {
        const k = state.traitFocus;
        const tr = data.traits.list[k];
        const picked = state.traits.includes(k);
        const atMax = state.traits.length >= data.traits.max;
        box.append(el("p", "eyebrow", state.traits.length + " of " + data.traits.max + " traits picked"));
        box.append(el("h3", "bm-detail-title", tr.name));
        if (tr.flavor) {
            box.append(el("p", "bm-flavor", tr.flavor));
        }
        const pas = section(box, "Passive");
        paras(pas, tr.desc);
        if (tr.spells && tr.spells.length) {
            const spells = section(box, "Starting Spells");
            const ul = el("ul", "bm-list");
            for (const sp of tr.spells) {
                ul.append(el("li", "", sp));
            }
            spells.append(ul);
        }
        const acts = el("div", "bm-acts");
        if (picked) {
            const rm = button("btn btn-ghost", "Remove trait", "trait");
            rm.dataset.i = k;
            acts.append(rm);
        } else if (!atMax) {
            const add = button("btn btn-primary", "Pick trait", "trait");
            add.dataset.i = k;
            acts.append(add);
        } else {
            box.append(el("p", "bm-hint bm-sec", "You have picked " + data.traits.max + " traits. Remove one to pick another."));
        }
        if (acts.children.length) {
            box.append(acts);
        }
        if (state.traits.length) {
            const sec = section(box, "Picked traits");
            const list = el("ul", "bm-picked-list");
            for (const idx of state.traits) {
                const li = el("li", "bm-picked-row");
                const foc = button("bm-picked-name", data.traits.list[idx].name, "focustrait");
                foc.dataset.i = idx;
                const rm = button("bm-link-btn", "Remove", "trait");
                rm.dataset.i = idx;
                li.append(foc, rm);
                list.append(li);
            }
            sec.append(list);
        }
    }

    function stepper(act, value, low, high) {
        const box = el("div", "bm-num");
        const less = button("bm-num-btn", "−", act);
        less.dataset.d = "-1";
        less.disabled = value <= low;
        less.setAttribute("aria-label", "Lower");
        const input = el("input", "bm-num-in");
        input.type = "number";
        input.min = low;
        input.max = high;
        input.value = value;
        input.dataset.act = act;
        const more = button("bm-num-btn", "+", act);
        more.dataset.d = "1";
        more.disabled = value >= high;
        more.setAttribute("aria-label", "Raise");
        box.append(less, input, more);
        return box;
    }

    function field(label, control) {
        const box = el("label", "bm-field");
        box.append(el("span", "bm-field-label", label), control);
        return box;
    }

    function perksStep() {
        const wrap = el("div", "bm-perks");
        const bar = el("div", "bm-bar");
        const left = state.level - 1 - used();
        const stat = el("div", "bm-stat");
        stat.append(el("span", "bm-field-label", "Perks"), el("span", "bm-stat-v", used() + " of " + (state.level - 1)));
        const spare = el("div", "bm-stat");
        spare.append(el("span", "bm-field-label", "Unspent"), el("span", "bm-stat-v", String(left)));
        bar.append(field("Level", stepper("level", state.level, minLevel(), MAX_LEVEL)), stat, spare, button("bm-link-btn", "Clear perks", "clear"));
        const list = el("div", "bm-skill-grid");
        data.skills.forEach(function (s, k) {
            const b = button("bm-skill", undefined, "tree");
            b.dataset.i = k;
            if (k === state.tree) {
                b.classList.add("is-on");
            }
            const n = treeRanks(k);
            if (n) {
                b.classList.add("has-perks");
            }
            b.append(el("span", "bm-skill-name", s.name), el("span", "bm-skill-lv", String(skillLevel(k))));
            const count = el("span", "bm-skill-n", String(n));
            if (!n) {
                count.classList.add("is-zero");
            }
            b.append(count);
            list.append(b);
        });
        const aside = el("aside", "bm-detail bm-perk-detail");
        aside.id = "bm-perk-detail";
        perkDetail(aside);
        const body = el("div", "bm-perk-body");
        body.append(skyPanel(), aside);
        wrap.append(bar, body, list);
        return wrap;
    }

    function around(k) {
        return (k + data.skills.length) % data.skills.length;
    }

    function skyNav(k, mark) {
        const b = button("bm-sky-nav", mark, "tree");
        b.dataset.i = k;
        b.title = data.skills[k].name;
        b.setAttribute("aria-label", data.skills[k].name);
        return b;
    }

    function skyPanel() {
        const col = el("div", "bm-sky-col");
        const head = el("div", "bm-sky-head");
        const title = el("div", "bm-sky-title");
        title.append(skyNav(around(state.tree - 1), "‹"), el("h3", "bm-tree-name", data.skills[state.tree].name), skyNav(around(state.tree + 1), "›"));
        head.append(title, field("Skill", stepper("skill", skillLevel(state.tree), minSkill(state.tree), MAX_SKILL)));
        const panel = el("div", "bm-sky");
        panel.append(el("canvas", "bm-stars"), skySvg());
        col.append(head, panel);
        return col;
    }

    function nodeState(pid) {
        const r = rankOf(pid);
        if (r >= data.perks[pid].ranks.length) {
            return "is-full";
        }
        let cls = "";
        if (r > 0) {
            cls = "is-taken ";
        }
        if (check(pid).ok) {
            return cls + "is-open";
        }
        return cls + "is-locked";
    }

    // sky: the tree lies on a ground plane seen through the game's perk camera, one tree per spot on the starfield

    function perkLabel(pid) {
        const p = data.perks[pid];
        if (p.ranks.length > 1) {
            return p.name + " (" + rankOf(pid) + "/" + p.ranks.length + ")";
        }
        return p.name;
    }

    function skyNode(n) {
        const g = shape("g", { class: "bm-node " + nodeState(n.p), tabindex: "0", role: "button", "aria-label": data.perks[n.p].name });
        g.dataset.act = "perk";
        g.dataset.p = n.p;
        if (n.p === state.focus) {
            g.classList.add("is-focus");
        }
        const item = { g: g, u: n.u, v: n.v, hit: shape("circle", { class: "bm-hit" }), ring: shape("circle", { class: "bm-ring" }), core: shape("circle", { class: "bm-core" }), label: shape("text", { class: "bm-label", "text-anchor": "middle" }) };
        item.label.textContent = perkLabel(n.p);
        g.append(item.hit, item.ring, item.core, item.label);
        return item;
    }

    function skySvg() {
        const root = shape("svg", { class: "bm-sky-svg", role: "group", "aria-label": data.skills[state.tree].name + " perk tree" });
        const s = data.skills[state.tree];
        sky = { svg: root, nodes: [], lines: [] };
        for (const [a, b] of s.links) {
            const line = shape("line", { class: "bm-line" });
            if (rankOf(s.nodes[a].p) && rankOf(s.nodes[b].p)) {
                line.classList.add("is-on");
            }
            sky.lines.push({ el: line, a: a, b: b });
            root.append(line);
        }
        for (const n of s.nodes) {
            const item = skyNode(n);
            sky.nodes.push(item);
            root.append(item.g);
        }
        return root;
    }

    function wrapAngle(a) {
        return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
    }

    function textWidth(text, fs) {
        const ctx = measure.getContext("2d");
        ctx.font = "600 " + fs + "px " + getComputedStyle(rootEl).getPropertyValue("--font");
        return ctx.measureText(text).width;
    }

    // screen extent of the tree at focal length f, names and stars included
    function extent(items, f) {
        const out = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
        for (const it of items) {
            const half = Math.max(it.w / 2, it.r);
            out.x0 = Math.min(out.x0, f * it.xn - half);
            out.x1 = Math.max(out.x1, f * it.xn + half);
            out.y0 = Math.min(out.y0, f * it.yn - it.r - 5 - it.fs);
            out.y1 = Math.max(out.y1, f * it.yn + it.r + 2);
        }
        return out;
    }

    // camera close on tree k: the largest focal length that keeps every star and name inside the panel
    function frameOf(k, w, h) {
        const s = data.skills[k];
        const items = s.nodes.map(function (n) {
            const z = n.v + EYE;
            const fs = size(z, 17, 10.5, 19);
            return { xn: n.u / z, yn: HEIGHT / z, r: size(z, 8, 3, 10), fs: fs, w: textWidth(perkLabel(n.p), fs) };
        });
        const room = { w: w - 2 * PAD_X, h: h - PAD_TOP - PAD_BOTTOM };
        let low = 1;
        let high = 20000;
        for (let i = 0; i < 50; i++) {
            const mid = (low + high) / 2;
            const e = extent(items, mid);
            if (e.x1 - e.x0 <= room.w && e.y1 - e.y0 <= room.h) {
                low = mid;
            } else {
                high = mid;
            }
        }
        const e = extent(items, low);
        return { yaw: k * spin, f: low, cx: w / 2 - (e.x0 + e.x1) / 2, cy: PAD_TOP + (room.h - (e.y1 - e.y0)) / 2 - e.y0 };
    }

    function project(u, v, c) {
        const z = v + EYE;
        return { x: c.cx + c.f * u / z, y: c.cy + c.f * HEIGHT / z, z: z };
    }

    function size(z, base, low, high) {
        return clamp(base * Math.sqrt(0.6 / z), low, high);
    }

    function drawSky() {
        if (!sky || !cam) {
            return;
        }
        const pts = sky.nodes.map(n => project(n.u, n.v, cam));
        sky.nodes.forEach(function (n, j) {
            const p = pts[j];
            const r = size(p.z, 8, 3, 10);
            n.g.setAttribute("transform", "translate(" + p.x.toFixed(1) + " " + p.y.toFixed(1) + ")");
            n.ring.setAttribute("r", r.toFixed(2));
            n.core.setAttribute("r", (r * 0.38).toFixed(2));
            n.hit.setAttribute("r", Math.max(r + 8, 14).toFixed(1));
            n.label.setAttribute("y", (-r - 5).toFixed(1));
            n.label.style.fontSize = size(p.z, 17, 10.5, 19).toFixed(1) + "px";
            n.z = p.z;
            n.x = p.x;
            n.y = p.y - r - 5;
            n.sy = p.y;
            n.sr = r;
        });
        for (const line of sky.lines) {
            const a = pts[line.a];
            const b = pts[line.b];
            line.el.setAttribute("x1", a.x.toFixed(1));
            line.el.setAttribute("y1", a.y.toFixed(1));
            line.el.setAttribute("x2", b.x.toFixed(1));
            line.el.setAttribute("y2", b.y.toFixed(1));
        }
        drawStars();
    }

    function labelRank(n) {
        if (n.g.classList.contains("is-focus")) {
            return 0;
        }
        if (n.g.classList.contains("is-taken") || n.g.classList.contains("is-full")) {
            return 1;
        }
        return 2;
    }

    function byRank(a, b) {
        return labelRank(a) - labelRank(b) || a.z - b.z;
    }

    function clash(a, b) {
        return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    }

    // a name that would touch a shown name or another star waits for hover
    function placeSkyLabels() {
        const dots = sky.nodes.map(n => ({ n: n, x0: n.x - n.sr - LABEL_GAP, x1: n.x + n.sr + LABEL_GAP, y0: n.sy - n.sr - LABEL_GAP, y1: n.sy + n.sr + LABEL_GAP }));
        const placed = [];
        for (const n of sky.nodes.slice().sort(byRank)) {
            const fs = parseFloat(n.label.style.fontSize);
            const w = n.label.getComputedTextLength();
            const box = { x0: n.x - w / 2 - LABEL_GAP, x1: n.x + w / 2 + LABEL_GAP, y0: n.y - fs - LABEL_GAP / 2, y1: n.y + 3 + LABEL_GAP / 2 };
            const hide = labelRank(n) > 0 && (placed.some(b => clash(b, box)) || dots.some(d => d.n !== n && clash(d, box)));
            n.label.classList.toggle("is-hid", hide);
            if (!hide) {
                placed.push(box);
            }
        }
    }

    let seed = 7;

    function rand() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    }

    function makeStars() {
        for (let i = 0; i < STARS; i++) {
            stars.push({ az: rand() * 2 * Math.PI, el: rand() * 1.7 - 1.2, r: 0.4 + rand() * rand() * 1.4, a: 0.15 + rand() * 0.7 });
        }
    }

    function drawStars() {
        const canvas = stageEl.querySelector(".bm-stars");
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#fff";
        const f = Math.max(cam.f, 260);
        for (const s of stars) {
            const d = wrapAngle(s.az - cam.yaw);
            if (Math.abs(d) > 1.2) {
                continue;
            }
            const x = w / 2 + f * Math.tan(d);
            const y = h * 0.35 - f * Math.tan(s.el) / Math.cos(d);
            if (x < -2 || x > w + 2 || y < -2 || y > h + 2) {
                continue;
            }
            ctx.globalAlpha = s.a;
            ctx.beginPath();
            ctx.arc(x, y, s.r, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function fitTree() {
        if (rootEl.hidden || state.step !== "perks" || !sky) {
            return;
        }
        const panel = sky.svg.parentNode;
        const w = panel.clientWidth;
        const h = panel.clientHeight;
        sky.svg.setAttribute("viewBox", "0 0 " + w + " " + h);
        cam = frameOf(state.tree, w, h);
        drawSky();
        placeSkyLabels();
    }

    function reqLabel(i) {
        if (i.t === "skill") {
            return skillName(i.s) + " " + i.v;
        }
        if (i.t === "level") {
            return "Level " + i.v;
        }
        const name = data.perks[i.p].name;
        if (i.t === "noperk") {
            return "Not with " + name;
        }
        if (i.r > 1) {
            return name + " rank " + i.r;
        }
        return name;
    }

    function perkDetail(box) {
        box.replaceChildren();
        const pid = state.focus;
        if (!pid || !data.perks[pid]) {
            const s = data.skills[state.tree];
            box.append(el("h3", "bm-detail-title", s.name));
            paras(box, s.desc);
            box.append(el("p", "bm-hint bm-sec", "Hover a perk to read it. Click to take it, right click to drop a rank."));
            return;
        }
        const p = data.perks[pid];
        const r = rankOf(pid);
        if (p.ranks.length > 1) {
            box.append(el("p", "eyebrow", "Rank " + r + " of " + p.ranks.length));
        }
        box.append(el("h3", "bm-detail-title", p.name));
        p.ranks.forEach(function (rank, k) {
            const row = el("div", "bm-rank-row");
            if (k < r) {
                row.classList.add("is-on");
            }
            if (p.ranks.length > 1) {
                row.append(el("span", "bm-rank-n", "Rank " + (k + 1)));
            }
            row.append(el("p", "bm-text", rank.desc));
            box.append(row);
        });
        if (r < p.ranks.length) {
            const groups = p.ranks[r].req.filter(g => !g.every(i => i.p === pid));
            if (groups.length) {
                const list = el("ul", "bm-reqs");
                for (const g of groups) {
                    const li = el("li", "", g.map(reqLabel).join(" or "));
                    if (g.some(met)) {
                        li.classList.add("is-met");
                    } else if (g.some(climbs)) {
                        li.classList.add("is-raise");
                    }
                    list.append(li);
                }
                section(box, "Needs").append(list);
            }
        }
        const acts = el("div", "bm-acts");
        if (check(pid).ok) {
            acts.append(button("btn btn-primary", "Take", "take"));
        }
        if (r > 0) {
            acts.append(button("btn btn-ghost", "Remove", "drop"));
        }
        if (acts.children.length) {
            box.append(acts);
        }
    }

    function summaryStep() {
        const wrap = el("div", "bm-summary");
        const picks = el("div", "bm-cards");
        const c = chosenClass();
        const godLabel = lockedGodIndex() >= 0 ? data.gods.list[state.god].name + " (" + c.favour + "% Favour, Locked)" : data.gods.list[state.god].name;
        const cards = [["Race", stepValue("race")], ["Birth Sign", data.signs.list[state.sign].name], ["Deity", godLabel], ["Class", c.name], ["Traits", stepValue("traits")], ["Level", String(state.level)], ["Perks", used() + " of " + (state.level - 1)]];
        for (const [label, value] of cards) {
            const card = el("div", "bm-card");
            card.append(el("span", "bm-field-label", label), el("span", "bm-card-v", value));
            picks.append(card);
        }
        wrap.append(picks);
        const meta = el("div", "bm-sum-meta");
        const cbox = el("div", "bm-sum-tree");
        cbox.append(el("div", "bm-sum-head", undefined));
        cbox.firstChild.append(el("span", "bm-sum-name", "Class: " + c.name));
        cbox.append(el("p", "bm-text", c.desc));
        meta.append(cbox);
        for (const idx of state.traits) {
            const tr = data.traits.list[idx];
            const tbox = el("div", "bm-sum-tree");
            const head = el("div", "bm-sum-head");
            head.append(el("span", "bm-sum-name", "Trait: " + tr.name));
            tbox.append(head, el("p", "bm-text", tr.desc));
            meta.append(tbox);
        }
        wrap.append(meta);
        const trees = el("div", "bm-sum-trees");
        data.skills.forEach(function (s, k) {
            const taken = s.nodes.filter(n => rankOf(n.p) > 0);
            if (!taken.length && skillLevel(k) === startLevel(k)) {
                return;
            }
            const box = el("div", "bm-sum-tree");
            const top = el("div", "bm-sum-head");
            top.append(el("span", "bm-sum-name", s.name), el("span", "bm-skill-lv", String(skillLevel(k))));
            box.append(top);
            const ul = el("ul", "bm-sum-perks");
            for (const n of taken) {
                const p = data.perks[n.p];
                let text = p.name;
                if (p.ranks.length > 1) {
                    text += " " + rankOf(n.p) + "/" + p.ranks.length;
                }
                ul.append(el("li", "", text));
            }
            box.append(ul);
            trees.append(box);
        });
        if (trees.children.length) {
            wrap.append(trees);
        } else {
            wrap.append(el("p", "bm-hint", "No perks taken yet."));
        }
        wrap.append(button("bm-link-btn", "Start over", "reset"));
        return wrap;
    }

    function renderStage() {
        stageEl.replaceChildren();
        if (state.step === "race") {
            stageEl.append(raceStep());
        } else if (state.step === "sign") {
            stageEl.append(signStep());
        } else if (state.step === "god") {
            stageEl.append(godStep());
        } else if (state.step === "class") {
            stageEl.append(classStep());
        } else if (state.step === "traits") {
            stageEl.append(traitsStep());
        } else if (state.step === "perks") {
            stageEl.append(perksStep());
        } else {
            stageEl.append(summaryStep());
        }
    }

    function render() {
        sky = null;
        renderSteps();
        renderNext();
        renderStage();
        fitTree();
        save();
        if (!shareEl.hidden) {
            document.getElementById("bm-code-out").value = encode();
        }
    }

    // input

    function go(step) {
        state.step = step;
        state.focus = null;
        render();
    }

    function nudge(t) {
        const d = Number(t.dataset.d);
        if (t.dataset.act === "level") {
            setLevel(state.level + d);
        } else {
            setSkill(state.tree, skillLevel(state.tree) + d);
        }
    }

    function onClick(e) {
        const t = e.target.closest("[data-act]");
        if (!t || t.tagName === "INPUT") {
            return;
        }
        const act = t.dataset.act;
        const i = Number(t.dataset.i);
        if (act === "step") {
            go(t.dataset.step);
            return;
        }
        if (act === "race") {
            state.race = i;
            syncGod();
        } else if (act === "sign") {
            state.sign = i;
            prune();
        } else if (act === "god") {
            if (!godOpen(data.gods.list[i])) {
                return;
            }
            state.god = i;
        } else if (act === "class") {
            state.cls = i;
            syncGod();
            prune();
            state.level = clamp(state.level, minLevel(), MAX_LEVEL);
        } else if (act === "trait") {
            state.traitFocus = i;
            const at = state.traits.indexOf(i);
            if (at >= 0) {
                state.traits.splice(at, 1);
            } else if (state.traits.length < data.traits.max) {
                state.traits.push(i);
            }
        } else if (act === "focustrait") {
            state.traitFocus = i;
        } else if (act === "cleartraits") {
            state.traits = [];
        } else if (act === "tree") {
            state.tree = i;
            state.focus = null;
        } else if (act === "level" || act === "skill") {
            nudge(t);
        } else if (act === "perk") {
            state.focus = t.dataset.p;
            if (!take(t.dataset.p) && rankOf(t.dataset.p) >= data.perks[t.dataset.p].ranks.length) {
                drop(t.dataset.p, true);
            }
        } else if (act === "take") {
            take(state.focus);
        } else if (act === "drop") {
            drop(state.focus, false);
        } else if (act === "clear") {
            state.perks = {};
            state.skills = {};
            state.level = 1;
        } else if (act === "reset") {
            state = blank();
            history.replaceState(null, "", location.pathname);
        }
        render();
    }

    // open, close, share

    function open() {
        rootEl.hidden = false;
        document.body.classList.add("bm-open");
        if (rootEl.requestFullscreen) {
            rootEl.requestFullscreen().catch(function () {
                return null;
            });
        }
        render();
    }

    function close() {
        if (document.fullscreenElement) {
            document.exitFullscreen();
        }
        rootEl.hidden = true;
        document.body.classList.remove("bm-open");
        showShare(false);
    }

    function onFullscreen() {
        if (!document.fullscreenElement && !rootEl.hidden) {
            close();
        }
    }

    function showShare(on) {
        shareEl.hidden = !on;
        document.getElementById("bm-share-btn").setAttribute("aria-expanded", String(on));
        document.getElementById("bm-code-err").textContent = "";
        if (on) {
            document.getElementById("bm-code-out").value = encode();
            document.getElementById("bm-copy").textContent = "Copy";
        }
    }

    function toggleShare() {
        showShare(shareEl.hidden);
    }

    function copyCode() {
        const out = document.getElementById("bm-code-out");
        out.select();
        navigator.clipboard.writeText(out.value).then(function () {
            document.getElementById("bm-copy").textContent = "Copied";
        });
    }

    function openCode() {
        const input = document.getElementById("bm-code-in");
        const err = decode(input.value.trim());
        if (err) {
            document.getElementById("bm-code-err").textContent = err;
            return;
        }
        input.value = "";
        showShare(false);
        render();
    }

    function onCodeKey(e) {
        if (e.key === "Enter") {
            openCode();
        }
    }

    function typing(t) {
        return t.tagName === "INPUT" || t.tagName === "TEXTAREA";
    }

    function onDocKey(e) {
        if (rootEl.hidden) {
            return;
        }
        if (e.key === "Escape") {
            if (!shareEl.hidden) {
                showShare(false);
                return;
            }
            close();
            return;
        }
        if (state.step !== "perks" || typing(e.target)) {
            return;
        }
        if (e.key === "ArrowLeft") {
            state.tree = around(state.tree - 1);
        } else if (e.key === "ArrowRight") {
            state.tree = around(state.tree + 1);
        } else {
            return;
        }
        e.preventDefault();
        state.focus = null;
        render();
    }

    function onMenu(e) {
        const t = e.target.closest("[data-act=\"perk\"]");
        if (!t) {
            return;
        }
        e.preventDefault();
        state.focus = t.dataset.p;
        if (rankOf(t.dataset.p) > 0) {
            drop(t.dataset.p, false);
        }
        render();
    }

    function onHover(e) {
        const t = e.target.closest("[data-act=\"perk\"]");
        if (!t || t.dataset.p === state.focus) {
            return;
        }
        state.focus = t.dataset.p;
        for (const n of stageEl.querySelectorAll(".bm-node.is-focus")) {
            n.classList.remove("is-focus");
        }
        t.classList.add("is-focus");
        if (sky) {
            placeSkyLabels();
        }
        perkDetail(document.getElementById("bm-perk-detail"));
    }

    function onKey(e) {
        const t = e.target.closest("[data-act=\"perk\"]");
        if (t && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onClick(e);
        }
    }

    function onChange(e) {
        const t = e.target;
        if (t.dataset.act === "level") {
            setLevel(Number(t.value));
        } else if (t.dataset.act === "skill") {
            setSkill(state.tree, Number(t.value));
        } else {
            return;
        }
        render();
    }

    function start(json) {
        data = json;
        spin = 2 * Math.PI / data.skills.length;
        data.skills.forEach(function (s, k) {
            skillIndex[s.id] = k;
            const fed = new Set(s.links.map(l => l[1]));
            const roots = s.nodes.filter((n, j) => !fed.has(j));
            const xc = roots.reduce((sum, n) => sum + n.x, 0) / roots.length;
            s.nodes.forEach(function (n, j) {
                n.u = xc - n.x;
                n.v = n.y;
                if (!where[n.p]) {
                    where[n.p] = [k, j];
                }
            });
        });
        makeStars();
        state = blank();
        load();
        stepsEl.addEventListener("click", onClick);
        nextEl.addEventListener("click", onClick);
        stageEl.addEventListener("click", onClick);
        stageEl.addEventListener("contextmenu", onMenu);
        stageEl.addEventListener("mouseover", onHover);
        stageEl.addEventListener("keydown", onKey);
        stageEl.addEventListener("change", onChange);
        window.addEventListener("resize", fitTree);
        document.addEventListener("keydown", onDocKey);
        document.addEventListener("fullscreenchange", onFullscreen);
        document.getElementById("bm-close").addEventListener("click", close);
        document.getElementById("bm-share-btn").addEventListener("click", toggleShare);
        document.getElementById("bm-copy").addEventListener("click", copyCode);
        document.getElementById("bm-open").addEventListener("click", openCode);
        document.getElementById("bm-code-in").addEventListener("keydown", onCodeKey);
        const startBtn = document.getElementById("bm-start");
        startBtn.addEventListener("click", open);
        startBtn.disabled = false;
    }

    function init() {
        rootEl = document.getElementById("bm");
        stepsEl = document.getElementById("bm-steps");
        stageEl = document.getElementById("bm-stage");
        nextEl = document.getElementById("bm-next");
        shareEl = document.getElementById("bm-share");
        fetch(ART + "data.json").then(r => r.json()).then(start);
    }

    document.addEventListener("DOMContentLoaded", init);
})();
