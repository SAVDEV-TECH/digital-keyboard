(function () {
  "use strict";

  // Mobile navigation drawer
  const menuBtn = document.getElementById("mobile-menu-toggle");
  const drawer = document.getElementById("mobile-drawer");
  if (menuBtn && drawer) {
    menuBtn.addEventListener("click", () => {
      const open = drawer.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      menuBtn.textContent = open ? "✕" : "☰";
    });
    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        drawer.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.textContent = "☰";
      });
    });
  }

  // Reusable accessible tab switcher
  function wireTabGroup(tabSelector, panelSelector) {
    const tabs = Array.from(document.querySelectorAll(tabSelector));
    const panels = Array.from(document.querySelectorAll(panelSelector));
    if (!tabs.length) return;

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const targetId = tab.getAttribute("aria-controls");
        tabs.forEach((t) => {
          const isCurrent = t === tab;
          t.classList.toggle("active", isCurrent);
          t.setAttribute("aria-selected", isCurrent ? "true" : "false");
        });
        panels.forEach((panel) => {
          panel.hidden = panel.id !== targetId;
        });
      });
    });
  }

  wireTabGroup(".platform-tab", ".pwa-panel");
  wireTabGroup(".feature-tab", ".feature-panel");

  // Copy buttons for troubleshooting commands
  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const el = targetId ? document.getElementById(targetId) : null;
      if (!el) return;
      const text = el.textContent ? el.textContent.trim() : "";
      if (!text) return;

      const original = btn.textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied!";
      } catch {
        // Fallback selection copy
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
        btn.textContent = "Copied!";
      }
      window.setTimeout(() => {
        btn.textContent = original;
      }, 1600);
    });
  });

  // Live GitHub Releases metadata refresh (keeps download buttons always showing latest tag & size)
  const LATEST_API =
    "https://api.github.com/repos/SAVDEV-TECH/digital-keyboard/releases/latest";

  fetch(LATEST_API, { headers: { Accept: "application/vnd.github+json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || typeof data.tag_name !== "string") return;
      const tag = data.tag_name.trim();
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const exe = assets.find(
        (a) =>
          a &&
          typeof a.name === "string" &&
          a.name.toLowerCase().endsWith(".exe") &&
          typeof a.browser_download_url === "string"
      );

      const navVersion = document.getElementById("nav-version");
      const heroMeta = document.getElementById("hero-download-meta");
      const footerMeta = document.getElementById("footer-download-meta");
      const sizeNote = document.getElementById("hero-size-note");

      if (navVersion) navVersion.textContent = tag;
      if (heroMeta) heroMeta.textContent = `(Free · ${tag})`;
      if (footerMeta) footerMeta.textContent = `(${tag})`;

      if (exe && typeof exe.size === "number" && exe.size > 0 && sizeNote) {
        const mb = (exe.size / (1024 * 1024)).toFixed(1);
        sizeNote.textContent = `✓ Single ${mb} MB file (no setup wizard)`;
      }
    })
    .catch(() => {
      // Silently keep built-in default v6.2.0 metadata when offline or rate-limited
    });
})();
