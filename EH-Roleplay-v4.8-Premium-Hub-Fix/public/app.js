document.addEventListener("click", async (event) => {
  const vote = event.target.closest("[data-vote]");
  if (vote) {
    vote.disabled = true;
    try {
      const response = await fetch(`/api/servers/${vote.dataset.vote}/vote`, { method: "POST", headers: { "Accept": "application/json" } });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401 && data.loginUrl) { window.location.href = data.loginUrl; return; }
        throw new Error(data.error || "Vote fehlgeschlagen.");
      }
      const box = vote.closest(".vote-box");
      if (box) { const count = box.querySelector("b"); if (count) count.textContent = data.votes; }
      else vote.textContent = `▲ ${data.votes} Upvotes`;
      toast("Danke für deinen Upvote!");
    } catch (error) {
      toast(error.message || "Vote fehlgeschlagen.");
    } finally { vote.disabled = false; }
  }
  const copy = event.target.closest("[data-copy]");
  if (copy) {
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      const old = copy.textContent; copy.textContent = "Kopiert ✓";
      setTimeout(() => copy.textContent = old, 1400);
      toast("Server-Code kopiert.");
    } catch { toast("Kopieren nicht möglich. Bitte Code markieren."); }
  }
});
function toast(message) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = message; el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}


// Auto-apply directory filters: select changes immediately; search text is debounced.
document.addEventListener("DOMContentLoaded", () => {
  const filters = document.querySelector("form.filters");
  if (filters) {
    let searchTimer;
    const search = filters.querySelector('input[name="q"]');
    filters.querySelectorAll("select").forEach(select => select.addEventListener("change", () => filters.requestSubmit()));
    if (search) search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => filters.requestSubmit(), 350);
    });
    filters.addEventListener("submit", () => {
      const button = filters.querySelector("button[type=submit], button:not([type])");
      if (button) button.disabled = true;
    });
  }
  document.querySelectorAll('.upload-dropzone input[type="file"]').forEach(input => {
    input.addEventListener("change", () => {
      const filename = input.closest(".upload-dropzone")?.querySelector(".upload-filename");
      const dropzone = input.closest(".upload-dropzone");
      if (!filename || !dropzone) return;
      if (input.files && input.files[0]) {
        filename.textContent = input.files[0].name;
        dropzone.classList.add("has-file");
      } else {
        filename.textContent = "PNG, JPG, WEBP oder GIF · max. 4 MB";
        dropzone.classList.remove("has-file");
      }
    });
  });
});

// Fully custom dropdown UI so opened option lists match the site's design on Windows too.
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("select").forEach((select) => {
    if (select.dataset.customized === "true") return;
    select.dataset.customized = "true";

    const wrapper = document.createElement("div");
    wrapper.className = "custom-select";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "custom-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const value = document.createElement("span");
    value.className = "custom-select-value";
    const arrow = document.createElement("span");
    arrow.className = "custom-select-arrow";
    arrow.setAttribute("aria-hidden", "true");
    trigger.append(value, arrow);

    const menu = document.createElement("div");
    menu.className = "custom-select-menu";
    menu.setAttribute("role", "listbox");

    const sync = () => {
      const selected = select.options[select.selectedIndex];
      value.textContent = selected ? selected.textContent : "Auswählen";
      menu.querySelectorAll(".custom-select-option").forEach((item) => {
        const active = item.dataset.value === select.value;
        item.classList.toggle("selected", active);
        item.setAttribute("aria-selected", active ? "true" : "false");
      });
    };

    Array.from(select.options).forEach((option) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "custom-select-option";
      item.dataset.value = option.value;
      item.setAttribute("role", "option");
      item.innerHTML = `<span>${option.textContent}</span><span class="custom-select-check">✓</span>`;
      item.addEventListener("click", () => {
        select.value = option.value;
        sync();
        wrapper.classList.remove("open");
        wrapper.closest(".premium-hub-server")?.classList.remove("premium-dropdown-active");
        trigger.setAttribute("aria-expanded", "false");
        select.dispatchEvent(new Event("change", { bubbles: true }));
        trigger.focus();
      });
      menu.appendChild(item);
    });

    trigger.addEventListener("click", () => {
      document.querySelectorAll(".custom-select.open").forEach((other) => {
        if (other !== wrapper) {
          other.classList.remove("open");
          other.closest(".premium-hub-server")?.classList.remove("premium-dropdown-active");
          other.querySelector(".custom-select-trigger")?.setAttribute("aria-expanded", "false");
        }
      });
      const open = wrapper.classList.toggle("open");
      wrapper.closest(".premium-hub-server")?.classList.toggle("premium-dropdown-active", open);
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
    });

    trigger.addEventListener("keydown", (event) => {
      const options = Array.from(select.options);
      let index = select.selectedIndex;
      if (event.key === "ArrowDown") { event.preventDefault(); index = Math.min(options.length - 1, index + 1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); index = Math.max(0, index - 1); }
      else if (event.key === "Escape") { wrapper.classList.remove("open"); wrapper.closest(".premium-hub-server")?.classList.remove("premium-dropdown-active"); trigger.setAttribute("aria-expanded", "false"); return; }
      else return;
      select.selectedIndex = index;
      sync();
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    select.classList.add("native-select-hidden");
    select.parentNode.insertBefore(wrapper, select.nextSibling);
    wrapper.append(select, trigger, menu);
    sync();
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest(".custom-select")) return;
    document.querySelectorAll(".custom-select.open").forEach((wrapper) => {
      wrapper.classList.remove("open");
      wrapper.closest(".premium-hub-server")?.classList.remove("premium-dropdown-active");
      wrapper.querySelector(".custom-select-trigger")?.setAttribute("aria-expanded", "false");
    });
  });
});


// Profile account actions are revealed only when requested.
document.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-toggle-panel]");
  if (!toggle) return;
  const target = document.getElementById(toggle.dataset.togglePanel);
  if (!target) return;
  const willOpen = target.hidden;
  document.querySelectorAll(".account-action-panel").forEach(panel => { panel.hidden = true; });
  target.hidden = !willOpen;
  if (willOpen) target.scrollIntoView({ behavior: "smooth", block: "nearest" });
});


// Searchable Emergency Hamburg live-server picker for server submit/edit forms.
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-eh-game-picker]").forEach(async (picker) => {
    const search = picker.querySelector("[data-eh-picker-search]");
    const hidden = picker.querySelector("[data-eh-picker-id]");
    const selectedBox = picker.querySelector("[data-eh-picker-selected]");
    const results = picker.querySelector("[data-eh-picker-results]");
    const meta = picker.querySelector("[data-eh-picker-meta]");
    const clear = picker.querySelector("[data-eh-picker-clear]");
    const locked = picker.dataset.locked === "true";
    if (!search || !hidden || !selectedBox || !results) return;

    let servers = [];
    let selectedId = hidden.value || picker.dataset.selectedId || "";

    const liveLine = (server) => {
      const players = server.currentPlayers == null || server.maxPlayers == null
        ? "Spielerzahl unbekannt"
        : `${server.currentPlayers}/${server.maxPlayers} Spieler`;
      const queue = Number(server.queueLength || 0) > 0 ? ` · ${server.queueLength} Wartende` : "";
      const state = server.full ? "Voll" : "Online";
      return `${state} · ${players}${queue}`;
    };

    function updateSelected(server) {
      selectedBox.replaceChildren();
      if (server) {
        const name = document.createElement("strong");
        name.className = "eh-picker-selected-name";
        name.textContent = server.serverName || "Unbenannter Ingame-Server";
        const detail = document.createElement("span");
        detail.className = "eh-picker-selected-id";
        detail.textContent = `${liveLine(server)} · Besitzer: ${server.ownerName || "Unbekannt"}`;
        selectedBox.append(name, detail);
        picker.classList.add("has-selection");
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "eh-picker-placeholder";
        placeholder.textContent = "Noch kein Ingame-Server ausgewählt";
        selectedBox.append(placeholder);
        picker.classList.remove("has-selection");
      }
      if (clear) clear.hidden = !server;
    }

    function renderResults() {
      const term = String(search.value || "").trim().toLocaleLowerCase("de-DE");
      const filtered = servers.filter(server => {
        const haystack = [server.serverName, server.ownerName, ...(server.tags || [])].join(" ").toLocaleLowerCase("de-DE");
        return !term || haystack.includes(term);
      }).slice(0, 30);
      results.replaceChildren();
      if (!filtered.length) {
        const empty = document.createElement("div");
        empty.className = "eh-picker-empty";
        empty.textContent = term ? "Kein passender Ingame-Server gefunden." : "Aktuell sind keine Ingame-Server verfügbar.";
        results.append(empty);
        return;
      }
      filtered.forEach(server => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "eh-picker-option";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", server.privateServerId === selectedId ? "true" : "false");
        button.disabled = locked;
        const copy = document.createElement("span");
        copy.className = "eh-picker-option-copy";
        const name = document.createElement("strong");
        name.textContent = server.serverName || "Unbenannter Ingame-Server";
        const owner = document.createElement("small");
        owner.textContent = `@${server.ownerName || "unbekannt"}`;
        copy.append(name, owner);
        const status = document.createElement("span");
        status.className = `eh-picker-option-status ${server.full ? "is-full" : "is-online"}`;
        status.textContent = liveLine(server);
        button.append(copy, status);
        button.addEventListener("click", () => {
          selectedId = server.privateServerId;
          hidden.value = selectedId;
          updateSelected(server);
          renderResults();
          if (meta) meta.textContent = "Ingame-Server ausgewählt. Live-Daten aktualisieren sich automatisch.";
        });
        results.append(button);
      });
    }

    if (!locked) search.addEventListener("input", renderResults);
    if (clear && !locked) clear.addEventListener("click", () => {
      selectedId = "";
      hidden.value = "";
      updateSelected(null);
      renderResults();
      if (meta) meta.textContent = "Keine Ingame-Verknüpfung ausgewählt.";
    });

    try {
      const response = await fetch("/api/eh-game-servers", { headers: { Accept: "application/json" }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Live-Liste nicht erreichbar");
      servers = Array.isArray(data.servers) ? data.servers : [];
      const current = servers.find(server => server.privateServerId === selectedId);
      updateSelected(current || (selectedId ? { privateServerId: selectedId, serverName: "Bisher verknüpfter Server", ownerName: "", currentPlayers: null, maxPlayers: null, queueLength: 0, full: false } : null));
      if (meta) meta.textContent = `${servers.length} aktive Ingame-Server · Live-Liste${data.stale ? " (letzter bekannter Stand)" : ""}`;
      renderResults();
    } catch (error) {
      updateSelected(selectedId ? { privateServerId: selectedId, serverName: "Bisher verknüpfter Server", ownerName: "", currentPlayers: null, maxPlayers: null, queueLength: 0, full: false } : null);
      if (meta) meta.textContent = "EH-Live-Liste gerade nicht erreichbar. Bitte später erneut versuchen.";
      results.replaceChildren();
      const errorNode = document.createElement("div");
      errorNode.className = "eh-picker-empty";
      errorNode.textContent = error.message || "Serverliste konnte nicht geladen werden.";
      results.append(errorNode);
    }
  });
});
