import { Capacitor, registerPlugin } from "https://esm.sh/@capacitor/core@8.0.0";

const Guard = registerPlugin("IqranixAppGuard");
const $ = id => document.getElementById(id);
const native = Capacitor.isNativePlatform();

function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  setTimeout(() => node.classList.remove("show"), 3200);
}
function selectedPrayers() {
  return [...document.querySelectorAll('input[name="guardPrayer"]:checked')].map(input => input.value);
}
function readPrayerSchedule() {
  try {
    // Home and Guard are same-origin pages in the app. Prefer the live
    // in-memory payload when available, then use the persisted shared copy.
    const live = window.iqranixPrayerData;
    const raw = localStorage.getItem("iqranixPrayerSchedule");
    const data = live && (live.times || live.timings)
      ? live
      : (raw ? JSON.parse(raw) : null);
    if (!data) return null;
    if (!data || typeof data !== "object") return null;

    // IQRANIX Home publishes the timetable as "timings".
    // Older/native Guard builds expect the same object as "times".
    // Accept either key and expose a normalized "times" field.
    const times = data.times || data.timings;
    if (!times || !times.Fajr || !times.Dhuhr || !times.Asr ||
        !times.Maghrib || !times.Isha) return null;

    return { ...data, times };
  } catch (error) {
    console.warn("Could not read IQRANIX prayer timetable", error);
    return null;
  }
}
async function refreshStatus() {
  if (!native) {
    $("modeTitle").textContent = "Android app required";
    $("modeStatus").textContent = "ANDROID ONLY";
    $("modeDescription").textContent = "Guard My Swalah uses Android's optional overlay and Usage Access permissions. The web version cannot monitor other apps.";
    $("permissionState").textContent = "Available in the IQRANIX Android app";
    $("usagePermissionState").textContent = "Available in the IQRANIX Android app";
    $("setupMessage").textContent = "No monitoring or restrictions run in the browser.";
    $("activateGuardButton").disabled = true;
    $("prayerScheduleState").textContent = "Open this page inside the IQRANIX Android app.";
    return;
  }
  try {
    const status = await Guard.getStatus();
    $("permissionState").textContent = status.overlayGranted ? "Display-over-apps permission granted" : "Display-over-apps permission needed";
    $("usagePermissionState").textContent = status.usageGranted ? "Usage Access permission granted" : "Usage Access permission needed";
    $("modeTitle").textContent = status.enabled ? "Prayer reminders are active" : "Ready to configure";
    $("modeStatus").textContent = status.enabled ? "ACTIVE" : "READY";
    $("modeDescription").textContent = status.enabled
      ? "Your selected prayer windows are active. Reminders are gentle and dismissible."
      : "Allow the two Android permissions, choose your prayer windows, then activate reminders.";
    $("setupMessage").textContent = status.enabled
      ? "You can pause reminders at any time. Phone, emergency functions and IQRANIX are excluded."
      : "Nothing is monitored until you grant both permissions and activate this feature.";
    $("activateGuardButton").disabled = !(status.overlayGranted && status.usageGranted);
    $("pauseGuardButton").hidden = !status.enabled;
  } catch (error) {
    console.error(error);
    $("modeTitle").textContent = "Android bridge unavailable";
    $("modeStatus").textContent = "NOT READY";
    $("modeDescription").textContent = "This installed build does not yet expose the Guard My Swalah native bridge.";
    $("setupMessage").textContent = "Update IQRANIX to a build that includes the native Guard feature.";
  }
  const schedule = readPrayerSchedule();
  $("prayerScheduleState").textContent = schedule
    ? "Today's prayer timetable is connected and ready."
    : "Prayer timetable not found in this app session. Return to Home, wait until prayer times finish loading, then reopen Guard My Swalah.";
}
$("setupButton").addEventListener("click", async () => {
  if (!native) { toast("Install and open the IQRANIX Android app to set permissions."); return; }
  try {
    const status = await Guard.getStatus();
    if (!status.overlayGranted) {
      await Guard.openOverlaySettings();
      toast("Allow IQRANIX to display over other apps, then return here.");
      return;
    }
    if (!status.usageGranted) {
      await Guard.openUsageAccessSettings();
      toast("Find IQRANIX in Usage Access and allow access, then return here.");
      return;
    }
    toast("Both Android permissions are already granted.");
    await refreshStatus();
  } catch (error) { console.error(error); toast("Could not open Android permission settings."); }
});
$("activateGuardButton").addEventListener("click", async () => {
  if (!native) return;
  const schedule = readPrayerSchedule();
  const prayers = selectedPrayers();
  if (!schedule) { toast("Prayer timetable is not available to Guard My Swalah yet. Return to Home, wait for prayer times to finish loading, then reopen this page."); return; }
  if (!prayers.length) { toast("Select at least one prayer."); return; }
  try {
    const status = await Guard.getStatus();
    if (!status.overlayGranted || !status.usageGranted) {
      toast("Grant both Android permissions before activating.");
      return;
    }
    await Guard.startGuard({
      times: schedule.times,
      enabledPrayers: prayers,
      durationMinutes: Number($("durationMinutes").value)
    });
    toast("Guard My Swalah is now active.");
    await refreshStatus();
  } catch (error) { console.error(error); toast(error?.message || "Could not activate prayer reminders."); }
});
$("pauseGuardButton").addEventListener("click", async () => {
  try { await Guard.stopGuard(); toast("Prayer reminders paused."); await refreshStatus(); }
  catch (error) { console.error(error); toast("Could not pause reminders."); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshStatus(); });
refreshStatus();
