import { normaliseUsage, computePace, formatDuration } from "./pace.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WORDS = { under: "under pace", on: "on pace", over: "over pace", out: "limit reached", idle: "not started", unknown: "" };

function show(status) {
  if (!status) { $("status").textContent = "Not synced yet."; return; }
  const meters = status.raw ? normaliseUsage(status.raw) : [];
  $("meters").innerHTML = meters.map((m) => {
    const p = computePace(m);
    return `<div class="m"><div class="row"><b>${esc(m.label)}</b><span class="${p.status}">${WORDS[p.status]}</span></div>
      <div class="bar"><div class="fill" style="width:${p.used}%"></div>
      ${p.elapsedPct != null ? `<div class="mk" style="left:calc(${p.elapsedPct}% - 1px)"></div>` : ""}</div>
      <div class="muted">${Math.round(p.used)}% used · ${p.elapsedPct == null ? "timer not started" : Math.round(p.elapsedPct) + "% through · resets in " + formatDuration(p.remainingMs)}</div></div>`;
  }).join("");
  const ago = formatDuration(Date.now() - Date.parse(status.at));
  $("status").className = "status" + (status.ok ? "" : " bad");
  $("status").textContent = `${status.message} (${ago} ago)`;
}

chrome.storage.local.get("lastStatus").then(({ lastStatus }) => show(lastStatus));
$("sync").onclick = async () => {
  $("sync").disabled = true; $("sync").textContent = "Syncing…";
  show(await chrome.runtime.sendMessage({ type: "sync-now" }));
  $("sync").disabled = false; $("sync").textContent = "Sync now";
};
$("opts").onclick = () => chrome.runtime.openOptionsPage();
$("open").onclick = async () => {
  const { dashboardUrl } = await chrome.storage.sync.get("dashboardUrl");
  if (dashboardUrl) chrome.tabs.create({ url: dashboardUrl });
  else chrome.runtime.openOptionsPage();
};
