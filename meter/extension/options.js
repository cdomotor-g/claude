const FIELDS = ["dashboardUrl", "writeKey", "intervalMin", "orgId"];
const $ = (id) => document.getElementById(id);

chrome.storage.sync.get(FIELDS).then((s) => {
  for (const f of FIELDS) if (s[f] != null) $(f).value = s[f];
});

$("save").onclick = async () => {
  const msg = $("msg"); msg.className = ""; msg.textContent = "Saving…";
  const v = Object.fromEntries(FIELDS.map((f) => [f, $(f).value.trim()]));
  v.dashboardUrl = v.dashboardUrl.replace(/\/+$/, "");
  v.intervalMin = Math.max(3, Number(v.intervalMin) || 5);

  try {
    const origin = new URL(v.dashboardUrl).origin;
    // workers.dev is allowed already; a custom domain needs a one-time OK from you.
    if (!origin.endsWith(".workers.dev")) {
      const granted = await chrome.permissions.request({ origins: [origin + "/*"] });
      if (!granted) throw new Error("Chrome needs permission to send to " + origin);
    }
  } catch (e) {
    msg.className = "bad"; msg.textContent = e.message.includes("Invalid URL") ? "That dashboard URL doesn't look right." : e.message;
    return;
  }

  await chrome.storage.sync.set(v);
  const status = await chrome.runtime.sendMessage({ type: "sync-now" });
  msg.className = status?.ok ? "" : "bad";
  msg.textContent = status?.message || "Saved.";
};
