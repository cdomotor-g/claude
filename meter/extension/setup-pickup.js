// Runs only on https://claude-meter.<you>.workers.dev/setup. If the page has just
// made new keys, hand the dashboard address and write key to the extension, so
// nothing needs copying by hand.
(() => {
  if (!location.hostname.startsWith("claude-meter.")) return;
  const el = document.getElementById("cm-setup");
  if (!el) return;
  const dashboardUrl = el.dataset.dashboardUrl;
  const writeKey = el.dataset.writeKey;
  if (!dashboardUrl || !writeKey || dashboardUrl !== location.origin) return;

  chrome.runtime.sendMessage({ type: "setup-pickup", dashboardUrl, writeKey }, (status) => {
    const box = document.getElementById("cm-ext-status");
    if (!box) return;
    if (status?.ok) {
      box.className = "card ok";
      box.textContent = "✓ Chrome extension connected and first sync done. You can close this tab once you've saved your dashboard link below.";
    } else {
      box.className = "card ok";
      box.textContent = "✓ Chrome extension connected. First sync: " + (status?.message || "pending") +
        " (Make sure you're signed in to claude.ai in this Chrome.)";
    }
  });
})();
