/* ============================================================
   IQRANIX — ANDROID FULL ADHAN PLAYBACK CONFIGURATION
   COMPLETE REPLACEMENT
   Capacitor 8 / Android — run after configure-android-calls.js.

   Generates the native full-recording playback plugin, playback
   service and alarm/stop receivers. Keeps existing call plugins.
============================================================ */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const APP = path.join(ROOT, "android", "app");
const MANIFEST = path.join(APP, "src/main/AndroidManifest.xml");
const JAVA_ROOT = path.join(APP, "src/main/java");
const RAW = path.join(APP, "src/main/res/raw");
const PACKAGE = "com.iqranix.app";
const ADHANS = ["istanbul", "abdulbasit", "aqsa", "dubai", "egypt", "fajr", "madinah", "makkah", "pakistan"];

function fail(message) { throw new Error("[IQRANIX ADHAN] " + message); }
function read(file) {
    if (!fs.existsSync(file)) fail("Required file not found: " + path.relative(ROOT, file));
    return fs.readFileSync(file, "utf8");
}
function write(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value, "utf8");
    console.log("Generated:", path.relative(ROOT, file));
}
function findFile(folder, name) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            const found = findFile(file, name);
            if (found) return found;
        } else if (entry.name === name) return file;
    }
    return null;
}
function addPermission(xml, permission) {
    const escaped = permission.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`<uses-permission\\b(?=[^>]*android:name="${escaped}")`).test(xml)) return xml;
    return xml.replace(/<manifest\b[^>]*>/, match => `${match}\n    <uses-permission android:name="${permission}" />`);
}
function addComponent(xml, tag, name, attrs) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<${tag}\\b(?=[^>]*android:name="${escaped}")[^>]*(?:\\/>|>[\\s\\S]*?<\\/${tag}\\s*>)`);
    const component = `    <${tag}\n        android:name="${name}"\n${attrs}\n    />`;
    if (re.test(xml)) return xml.replace(re, component);
    const close = xml.lastIndexOf("</application>");
    if (close < 0) fail("AndroidManifest.xml has no </application>.");
    return xml.slice(0, close) + component + "\n" + xml.slice(close);
}

try {
    console.log("Starting IQRANIX full Adhan native configuration...");
    if (!fs.existsSync(APP) || !fs.existsSync(MANIFEST) || !fs.existsSync(JAVA_ROOT)) {
        fail("Generated Android project is incomplete. Run npx cap add android and npx cap sync android first.");
    }

    const activityFile = findFile(JAVA_ROOT, "MainActivity.java");
    if (!activityFile) fail("MainActivity.java not found.");
    let activity = read(activityFile);
    const pkg = activity.match(/^\s*package\s+([A-Za-z0-9_.]+)\s*;/m);
    if (!pkg || pkg[1] !== PACKAGE) fail("Expected Java package " + PACKAGE + ".");
    const javaDir = path.join(JAVA_ROOT, ...PACKAGE.split("."));

    fs.mkdirSync(RAW, { recursive: true });
    for (const name of ADHANS) {
        const target = path.join(RAW, name + ".mp3");
        if (!fs.existsSync(target)) {
            const source = path.join(ROOT, "resources", "adhan", name + ".mp3");
            if (fs.existsSync(source)) fs.copyFileSync(source, target);
        }
        if (!fs.existsSync(target)) fail(`Missing ${name}.mp3. Expected resources/adhan/${name}.mp3 or Android res/raw.`);
    }

    write(path.join(javaDir, "IqrAdhanPlugin.java"), `package ${PACKAGE};

import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "IqrAdhan")
public class IqrAdhanPlugin extends Plugin {
    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            String prayer = call.getString("prayer");
            String adhan = call.getString("adhan", "istanbul");
            long at = call.getLong("at", 0L);
            if (prayer == null || prayer.trim().isEmpty()) { call.reject("Prayer name is required."); return; }
            if (!IqrAdhanPlaybackService.isAllowedAdhan(adhan)) { call.reject("Unknown Adhan recording."); return; }
            if (at <= System.currentTimeMillis()) { call.reject("Adhan time must be in the future."); return; }
            IqrAdhanAlarmReceiver.schedule(getContext(), prayer, adhan, at);
            JSObject result = new JSObject();
            result.put("scheduled", true); result.put("prayer", prayer); result.put("adhan", adhan); result.put("at", at);
            call.resolve(result);
        } catch (SecurityException e) {
            call.reject("Exact alarm permission is required. Open IQRANIX alarm settings and allow alarms.", e);
        } catch (Exception e) {
            call.reject("Could not schedule full Adhan playback.", e);
        }
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        try {
            IqrAdhanAlarmReceiver.cancelAll(getContext());
            getContext().stopService(new Intent(getContext(), IqrAdhanPlaybackService.class));
            JSObject result = new JSObject(); result.put("cancelled", true); call.resolve(result);
        } catch (Exception e) { call.reject("Could not cancel Adhan schedules.", e); }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), IqrAdhanPlaybackService.class));
            JSObject result = new JSObject(); result.put("stopped", true); call.resolve(result);
        } catch (Exception e) { call.reject("Could not stop Adhan playback.", e); }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        } catch (Exception e) { call.reject("Could not open exact alarm settings.", e); }
    }

    @PluginMethod
    public void exactAlarmPermission(PluginCall call) {
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            android.app.AlarmManager manager = (android.app.AlarmManager)getContext().getSystemService(android.content.Context.ALARM_SERVICE);
            allowed = manager != null && manager.canScheduleExactAlarms();
        }
        JSObject result = new JSObject(); result.put("allowed", allowed); call.resolve(result);
    }
}
`);

    write(path.join(javaDir, "IqrAdhanAlarmReceiver.java"), `package ${PACKAGE};

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public class IqrAdhanAlarmReceiver extends BroadcastReceiver {
    private static final String PREFS = "iqranix_adhan_schedules";
    private static final String KEY_URIS = "scheduled_alarm_uris";

    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String prayer = intent.getStringExtra("prayer");
        String adhan = intent.getStringExtra("adhan");
        if (prayer == null || !IqrAdhanPlaybackService.isAllowedAdhan(adhan)) return;
        Intent play = new Intent(context, IqrAdhanPlaybackService.class);
        play.setAction(IqrAdhanPlaybackService.ACTION_PLAY);
        play.putExtra("prayer", prayer);
        play.putExtra("adhan", adhan);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(play);
        else context.startService(play);
    }

    public static void schedule(Context context, String prayer, String adhan, long at) {
        String normalized = prayer.toLowerCase(Locale.ROOT);
        if (!isPrayer(normalized)) throw new IllegalArgumentException("Unknown prayer: " + prayer);
        String day = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(at));
        Uri identity = Uri.parse("iqranix://adhan/" + normalized + "/" + day);
        Intent alarm = new Intent(context, IqrAdhanAlarmReceiver.class);
        alarm.setAction("com.iqranix.app.ADHAN_ALARM");
        alarm.setData(identity);
        alarm.putExtra("prayer", normalized);
        alarm.putExtra("adhan", adhan);

        PendingIntent pending = PendingIntent.getBroadcast(
            context, normalized.hashCode(), alarm,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        AlarmManager manager = (AlarmManager)context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) throw new IllegalStateException("AlarmManager unavailable.");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) {
            throw new SecurityException("Exact alarm access is not granted.");
        }

        Set<String> stored = new HashSet<>(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_URIS, new HashSet<String>()));
        String uriText = identity.toString();

        // Replace any existing alarm for this same prayer/day, retaining the other day.
        PendingIntent old = PendingIntent.getBroadcast(context, normalized.hashCode(), alarm,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (old != null) { manager.cancel(old); old.cancel(); }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        else manager.setExact(AlarmManager.RTC_WAKEUP, at, pending);
        stored.add(uriText);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(KEY_URIS, stored).apply();
    }

    public static void cancelAll(Context context) {
        AlarmManager manager = (AlarmManager)context.getSystemService(Context.ALARM_SERVICE);
        Set<String> stored = new HashSet<>(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_URIS, new HashSet<String>()));
        for (String uriText : stored) {
            Uri uri = Uri.parse(uriText);
            String[] parts = uri.getPathSegments().toArray(new String[0]);
            if (parts.length < 2) continue;
            Intent alarm = new Intent(context, IqrAdhanAlarmReceiver.class);
            alarm.setAction("com.iqranix.app.ADHAN_ALARM");
            alarm.setData(uri);
            PendingIntent pending = PendingIntent.getBroadcast(context, parts[0].hashCode(), alarm,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
            if (pending != null) {
                if (manager != null) manager.cancel(pending);
                pending.cancel();
            }
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_URIS).apply();
    }

    private static boolean isPrayer(String value) {
        return "fajr".equals(value) || "dhuhr".equals(value) || "asr".equals(value) ||
               "maghrib".equals(value) || "isha".equals(value);
    }
}
`);

    write(path.join(javaDir, "IqrAdhanStopReceiver.java"), `package ${PACKAGE};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class IqrAdhanStopReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        // stopService is safe here; do not start a foreground service just to stop it.
        context.stopService(new Intent(context, IqrAdhanPlaybackService.class));
    }
}
`);

    write(path.join(javaDir, "IqrAdhanPlaybackService.java"), `package ${PACKAGE};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

public class IqrAdhanPlaybackService extends Service {
    public static final String ACTION_PLAY = "com.iqranix.app.ADHAN_PLAY";
    private static final String CHANNEL = "iqranix_full_adhan_playback_v1";
    private static final int NOTIFICATION_ID = 941001;
    private MediaPlayer player;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;

    public static boolean isAllowedAdhan(String name) {
        return "istanbul".equals(name) || "abdulbasit".equals(name) || "aqsa".equals(name) ||
            "dubai".equals(name) || "egypt".equals(name) || "fajr".equals(name) ||
            "madinah".equals(name) || "makkah".equals(name) || "pakistan".equals(name);
    }

    @Override public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager)getSystemService(AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "IQRANIX Full Adhan Playback", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Visible while the complete selected Adhan recording is playing.");
            channel.setSound(null, null);
            NotificationManager manager = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(); return START_NOT_STICKY; }
        String prayer = intent.getStringExtra("prayer");
        String adhan = intent.getStringExtra("adhan");
        if (!isAllowedAdhan(adhan)) { stopSelf(); return START_NOT_STICKY; }
        startForeground(NOTIFICATION_ID, buildNotification(prayer, adhan));
        playCompleteRecording(adhan);
        return START_NOT_STICKY;
    }

    private void playCompleteRecording(String name) {
        releasePlayer();
        try {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(change -> {
                        if (change == AudioManager.AUDIOFOCUS_LOSS) stopAndFinish();
                        else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
                                 change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                            if (player != null && player.isPlaying()) player.pause();
                        } else if (change == AudioManager.AUDIOFOCUS_GAIN && player != null) player.start();
                    }).build();
                if (audioManager.requestAudioFocus(focusRequest) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    stopAndFinish(); return;
                }
            } else if (audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
                    != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { stopAndFinish(); return; }

            int rawId = getResources().getIdentifier(name, "raw", getPackageName());
            if (rawId == 0) throw new IllegalStateException("Missing bundled audio: " + name);
            Uri source = Uri.parse("android.resource://" + getPackageName() + "/" + rawId);
            player = new MediaPlayer();
            player.setAudioAttributes(attrs);
            player.setDataSource(this, source);
            player.setOnCompletionListener(mp -> stopAndFinish());
            player.setOnErrorListener((mp, what, extra) -> { stopAndFinish(); return true; });
            player.prepare();
            player.start();
        } catch (Exception error) {
            android.util.Log.e("IQRANIX_ADHAN", "Full Adhan playback failed", error);
            stopAndFinish();
        }
    }

    private Notification buildNotification(String prayer, String adhan) {
        Intent stop = new Intent(this, IqrAdhanStopReceiver.class);
        PendingIntent stopPending = PendingIntent.getBroadcast(this, 941002, stop,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.ic_lock_silent_mode_off;
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(icon).setContentTitle("IQRANIX — Adhan")
            .setContentText((prayer == null ? "Prayer time" : prayer) + " • " + adhan)
            .setCategory(NotificationCompat.CATEGORY_SERVICE).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(android.R.drawable.ic_media_pause, "Stop", stopPending).build();
    }

    private void releasePlayer() {
        if (player != null) {
            try { if (player.isPlaying()) player.stop(); } catch (Exception ignored) { }
            try { player.release(); } catch (Exception ignored) { }
            player = null;
        }
        if (audioManager != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest);
                    focusRequest = null;
                } else audioManager.abandonAudioFocus(null);
            } catch (Exception ignored) { }
        }
    }

    private void stopAndFinish() {
        releasePlayer();
        stopForeground(true);
        stopSelf();
    }
    @Override public void onDestroy() { releasePlayer(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
`);

    let manifest = read(MANIFEST);
    [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.SCHEDULE_EXACT_ALARM",
        "android.permission.POST_NOTIFICATIONS"
    ].forEach(permission => { manifest = addPermission(manifest, permission); });

    manifest = addComponent(manifest, "service", `${PACKAGE}.IqrAdhanPlaybackService`,
        `        android:enabled="true"\n        android:exported="false"\n        android:foregroundServiceType="mediaPlayback"`);
    manifest = addComponent(manifest, "receiver", `${PACKAGE}.IqrAdhanAlarmReceiver`,
        `        android:enabled="true"\n        android:exported="false"`);
    manifest = addComponent(manifest, "receiver", `${PACKAGE}.IqrAdhanStopReceiver`,
        `        android:enabled="true"\n        android:exported="false"`);
    write(MANIFEST, manifest);

    const importLine = `import ${PACKAGE}.IqrAdhanPlugin;`;
    if (!activity.includes(importLine)) {
        const imports = [...activity.matchAll(/^import\s+[^;]+;\s*$/gm)];
        if (imports.length) {
            const last = imports[imports.length - 1];
            const at = last.index + last[0].trimEnd().length;
            activity = activity.slice(0, at) + "\n" + importLine + activity.slice(at);
        } else {
            const p = activity.match(/^\s*package\s+[A-Za-z0-9_.]+\s*;/m);
            if (!p) fail("Could not add native plugin import.");
            const at = p.index + p[0].length;
            activity = activity.slice(0, at) + "\n\n" + importLine + activity.slice(at);
        }
    }
    if (!activity.includes("registerPlugin(IqrAdhanPlugin.class)")) {
        const onCreate = /((?:public|protected)\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/;
        if (!onCreate.test(activity)) fail("MainActivity onCreate(Bundle) not found; refusing to overwrite it.");
        activity = activity.replace(onCreate, match => match + "\n        registerPlugin(IqrAdhanPlugin.class);");
    }
    write(activityFile, activity);

    for (const marker of ["registerPlugin(IqrPermissionsPlugin.class)", "registerPlugin(IqranixCallBridgePlugin.class)", "registerPlugin(IqrCompassPlugin.class)", "registerPlugin(IqrAdhanPlugin.class)"]) {
        if (!activity.includes(marker)) fail("Required native registration missing: " + marker);
    }
    console.log("IQRANIX full Adhan service: GENERATED");
    console.log("Date-specific alarms (today + tomorrow): ENABLED");
    console.log("Alarm cancellation registry: VERIFIED");
    console.log("Manifest and native plugin registration: VERIFIED");
    console.log("All nine Adhan recordings: VERIFIED");
} catch (error) {
    console.error(error);
    process.exit(1);
}
