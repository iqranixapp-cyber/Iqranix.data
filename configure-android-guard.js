const fs = require("fs");
const path = require("path");
const root = __dirname;
const app = path.join(root, "android", "app");
const pkgDir = path.join(app, "src", "main", "java", "com", "iqranix", "app");
const manifestPath = path.join(app, "src", "main", "AndroidManifest.xml");
const mainPath = path.join(pkgDir, "MainActivity.java");
if (!fs.existsSync(mainPath)) throw new Error("IQRANIX MainActivity.java is missing.");
let manifest = fs.readFileSync(manifestPath, "utf8");
const permissions = ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.PACKAGE_USAGE_STATS", "android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_SPECIAL_USE", "android.permission.POST_NOTIFICATIONS"];
for (const p of permissions) {
  if (!manifest.includes('android:name="' + p + '"')) manifest = manifest.replace(/<manifest\\b[^>]*>/, m => m + '\\n    <uses-permission android:name="' + p + '" />');
}
if (!manifest.includes("com.iqranix.app.IqranixPrayerGuardService")) {
  manifest = manifest.replace("</application>", `
        <service android:name="com.iqranix.app.IqranixPrayerGuardService" android:enabled="true" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="User-enabled, dismissible prayer-time focus reminders." />
        </service>
    </application>`);
}
fs.writeFileSync(manifestPath, manifest);

const plugin = `package com.iqranix.app;
import android.app.AppOpsManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

@CapacitorPlugin(name = "IqranixAppGuard")
public class IqranixAppGuardPlugin extends Plugin {
    private boolean usageAllowed() {
        try {
            AppOpsManager ops = (AppOpsManager)getContext().getSystemService(Context.APP_OPS_SERVICE);
            return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), getContext().getPackageName()) == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) { return false; }
    }
    @PluginMethod public void getStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("overlayGranted", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        r.put("usageGranted", usageAllowed());
        r.put("enabled", getContext().getSharedPreferences("iqranix_guard", 0).getBoolean("enabled", false));
        r.put("native", true);
        call.resolve(r);
    }
    @PluginMethod public void openOverlaySettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(getContext())) {
                Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i);
            }
            JSObject r = new JSObject(); r.put("opened", true); call.resolve(r);
        } catch (Exception e) { call.reject("Unable to open overlay permission settings.", e); }
    }
    @PluginMethod public void openUsageAccessSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i);
            JSObject r = new JSObject(); r.put("opened", true); call.resolve(r);
        } catch (Exception e) { call.reject("Unable to open Usage Access settings.", e); }
    }
    @PluginMethod public void startGuard(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(getContext())) { call.reject("Display-over-other-apps permission is required."); return; }
            if (!usageAllowed()) { call.reject("Usage Access permission is required."); return; }
            JSObject times = call.getObject("times");
            JSArray prayers = call.getArray("enabledPrayers");
            if (times == null || prayers == null || prayers.length() == 0) { call.reject("Load today's prayer timetable and select at least one prayer."); return; }
            JSONArray chosen = new JSONArray();
            for (int i = 0; i < prayers.length(); i++) chosen.put(prayers.getString(i));
            getContext().getSharedPreferences("iqranix_guard", 0).edit()
                .putString("times", times.toString()).putString("prayers", chosen.toString())
                .putInt("duration", Math.max(3, Math.min(30, call.getInt("durationMinutes", 10))))
                .putBoolean("enabled", true).apply();
            Intent i = new Intent(getContext(), IqranixPrayerGuardService.class);
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            JSObject r = new JSObject(); r.put("enabled", true); call.resolve(r);
        } catch (Exception e) { call.reject("Unable to start Guard My Swalah.", e); }
    }
    @PluginMethod public void stopGuard(PluginCall call) {
        getContext().getSharedPreferences("iqranix_guard", 0).edit().putBoolean("enabled", false).apply();
        getContext().stopService(new Intent(getContext(), IqranixPrayerGuardService.class));
        JSObject r = new JSObject(); r.put("enabled", false); call.resolve(r);
    }
}`;

const service = `package com.iqranix.app;
import android.app.*;
import android.app.usage.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.*;

public class IqranixPrayerGuardService extends Service {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WindowManager wm;
    private View overlay;
    private Runnable poll;
    private static final String CHANNEL = "iqranix_guard";
    @Override public void onCreate() {
        super.onCreate();
        wm = (WindowManager)getSystemService(WINDOW_SERVICE);
        NotificationManager nm = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Guard My Swalah", NotificationManager.IMPORTANCE_LOW));
        Notification n = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("Guard My Swalah is on").setContentText("Optional prayer reminders are enabled").build()
            : new Notification.Builder(this).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("Guard My Swalah is on").build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(8721, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(8721, n);
        poll = new Runnable() { public void run() { try { check(); } catch (Exception e) { android.util.Log.e("IQRANIXGuard", "Check failed", e); } handler.postDelayed(this, 1800); } };
        handler.post(poll);
    }
    private boolean usageAllowed() {
        try { AppOpsManager a = (AppOpsManager)getSystemService(APP_OPS_SERVICE); return a.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), getPackageName()) == AppOpsManager.MODE_ALLOWED; }
        catch (Exception e) { return false; }
    }
    private String foregroundPackage() {
        try {
            UsageStatsManager u = (UsageStatsManager)getSystemService(USAGE_STATS_SERVICE);
            long now = System.currentTimeMillis();
            UsageEvents events = u.queryEvents(now - 12000, now);
            UsageEvents.Event event = new UsageEvents.Event();
            String latest = null; long latestTime = 0;
            while (events != null && events.hasNextEvent()) {
                events.getNextEvent(event); int type = event.getEventType();
                boolean resumed = Build.VERSION.SDK_INT >= 29 ? type == UsageEvents.Event.ACTIVITY_RESUMED : type == UsageEvents.Event.MOVE_TO_FOREGROUND;
                if (resumed && event.getTimeStamp() >= latestTime) { latestTime = event.getTimeStamp(); latest = event.getPackageName(); }
            }
            return latest;
        } catch (Exception e) { return null; }
    }
    private String activePrayerWindow() throws Exception {
        SharedPreferences p = getSharedPreferences("iqranix_guard", 0);
        JSONObject times = new JSONObject(p.getString("times", "{}"));
        JSONArray prayers = new JSONArray(p.getString("prayers", "[]"));
        int duration = p.getInt("duration", 10);
        Calendar c = Calendar.getInstance();
        int now = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        for (int i = 0; i < prayers.length(); i++) {
            String name = prayers.getString(i), value = times.optString(name, "");
            if (value.length() < 5) continue;
            String[] parts = value.substring(0, 5).split(":");
            if (parts.length != 2) continue;
            int start = Integer.parseInt(parts[0]) * 60 + Integer.parseInt(parts[1]), end = start + duration;
            boolean active = end <= 1440 ? now >= start && now < end : now >= start || now < end - 1440;
            if (active) return date + ":" + name;
        }
        return null;
    }
    private void check() throws Exception {
        if (!getSharedPreferences("iqranix_guard", 0).getBoolean("enabled", false)) { stopSelf(); return; }
        if ((Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) || !usageAllowed()) return;
        String window = activePrayerWindow();
        if (window == null) { removeOverlay(); return; }
        String app = foregroundPackage();
        if (app == null || app.equals(getPackageName()) || app.startsWith("com.android.") || app.startsWith("android.") ||
            app.equals("com.google.android.dialer") || app.equals("com.android.dialer") || app.equals("com.android.phone") ||
            app.equals("com.android.emergency") || app.equals("com.google.android.permissioncontroller") || app.equals("com.android.systemui")) return;
        SharedPreferences p = getSharedPreferences("iqranix_guard", 0);
        if (window.equals(p.getString("lastShown", "")) || overlay != null) return;
        showReminder(window);
    }
    private int dp(int n) { return (int)(n * getResources().getDisplayMetrics().density + 0.5f); }
    private TextView text(String value, int size, int color, boolean bold) {
        TextView t = new TextView(this); t.setText(value); t.setTextSize(size); t.setTextColor(color); t.setGravity(Gravity.CENTER);
        t.setTypeface(Typeface.DEFAULT, bold ? Typeface.BOLD : Typeface.NORMAL); return t;
    }
    private void showReminder(String key) {
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
        LinearLayout box = new LinearLayout(this); box.setOrientation(1); box.setGravity(Gravity.CENTER); box.setPadding(dp(20), dp(18), dp(20), dp(18));
        GradientDrawable bg = new GradientDrawable(); bg.setColor(Color.rgb(7,23,47)); bg.setCornerRadius(dp(24)); bg.setStroke(dp(1), Color.rgb(232,204,145)); box.setBackground(bg);
        box.addView(text("IQRANIX  •  A GENTLE REMINDER", 11, Color.rgb(232,204,145), true));
        box.addView(text("Assalamu Alaikum", 23, Color.WHITE, true));
        box.addView(text("It's Swalah time.", 21, Color.rgb(232,204,145), true));
        box.addView(text("Pause for a moment and make room for your prayer.", 14, Color.WHITE, false));
        box.addView(text("الصَّلَاةُ عَلَى وَقْتِهَا", 22, Color.rgb(232,204,145), true));
        box.addView(text("Prayer at its appointed time.  •  Sahih al-Bukhari 527", 12, Color.LTGRAY, false));
        Button done = new Button(this); done.setText("I'll pray now"); done.setAllCaps(false); done.setOnClickListener(v -> removeOverlay());
        box.addView(done, new LinearLayout.LayoutParams(-1, dp(48)));
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(-1, -2,
            Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL; lp.y = dp(32);
        try {
            wm.addView(box, lp); overlay = box;
            getSharedPreferences("iqranix_guard", 0).edit().putString("lastShown", key).apply();
            handler.postDelayed(this::removeOverlay, 17000);
        } catch (Exception e) { android.util.Log.e("IQRANIXGuard", "Overlay unavailable", e); }
    }
    private void removeOverlay() { if (overlay != null) { try { wm.removeView(overlay); } catch (Exception ignored) {} overlay = null; } }
    @Override public int onStartCommand(Intent i, int flags, int id) { return START_STICKY; }
    @Override public void onDestroy() { handler.removeCallbacksAndMessages(null); removeOverlay(); super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}`;

fs.writeFileSync(path.join(pkgDir, "IqranixAppGuardPlugin.java"), plugin);
fs.writeFileSync(path.join(pkgDir, "IqranixPrayerGuardService.java"), service);
let main = fs.readFileSync(mainPath, "utf8");
if (!main.includes("registerPlugin(IqranixAppGuardPlugin.class)")) {
  main = main.replace("super.onCreate(savedInstanceState);", "registerPlugin(IqranixAppGuardPlugin.class);\\n        super.onCreate(savedInstanceState);");
}
if (!main.includes("registerPlugin(IqranixAppGuardPlugin.class)")) throw new Error("Could not register Guard plugin.");
fs.writeFileSync(mainPath, main);
console.log("Guard My Swalah native plugin and foreground reminder service configured.");
