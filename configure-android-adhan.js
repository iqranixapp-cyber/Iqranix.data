/* ============================================================
   IQRANIX — ANDROID FULL ADHAN PLAYBACK CONFIGURATION
   Build-time generator for Capacitor 8 / Android.
   Run after configure-android-calls.js.

   Generates:
   - IqrAdhanPlugin.java
   - IqrAdhanPlaybackService.java
   - IqrAdhanAlarmReceiver.java
   - IqrAdhanStopReceiver.java

   Adds manifest declarations and keeps existing MainActivity
   registrations intact. Does not edit call configuration.
============================================================ */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const APP = path.join(ROOT, "android", "app");
const MANIFEST = path.join(APP, "src/main/AndroidManifest.xml");
const JAVA_ROOT = path.join(APP, "src/main/java");
const RAW = path.join(APP, "src/main/res/raw");

function fail(message) {
    throw new Error("[IQRANIX ADHAN] " + message);
}
function read(file) {
    if (!fs.existsSync(file)) fail("Required file not found: " + path.relative(ROOT, file));
    return fs.readFileSync(file, "utf8");
}
function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf8");
    console.log("Generated:", path.relative(ROOT, file));
}
function addPermission(xml, name) {
    const exists = new RegExp(`<uses-permission\\b(?=[^>]*android:name="${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}")`).test(xml);
    if (exists) return xml;
    return xml.replace(/<manifest\b[^>]*>/, match => `${match}\n    <uses-permission android:name="${name}" />`);
}
function addComponent(xml, tag, name, body) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`<${tag}\\b(?=[^>]*android:name="${escaped}")[\\s\\S]*?(?:/>|>\\s*<\\/${tag}>)`);
    if (pattern.test(xml)) return xml;
    const applicationClose = xml.lastIndexOf("</application>");
    if (applicationClose < 0) fail("AndroidManifest.xml has no </application>.");
    return xml.slice(0, applicationClose) + `    <${tag}\n${body}\n    />\n` + xml.slice(applicationClose);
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

try {
    console.log("Starting IQRANIX full Adhan native configuration...");

    if (!fs.existsSync(APP) || !fs.existsSync(MANIFEST) || !fs.existsSync(JAVA_ROOT)) {
        fail("Generated Android project is incomplete. Run npx cap add android and npx cap sync android first.");
    }

    const mainActivityFile = findFile(JAVA_ROOT, "MainActivity.java");
    if (!mainActivityFile) fail("MainActivity.java not found in generated Android project.");

    const mainActivity = read(mainActivityFile);
    const packageMatch = mainActivity.match(/^\s*package\s+([A-Za-z0-9_.]+)\s*;/m);
    if (!packageMatch) fail("Could not detect the Java package.");
    const packageName = packageMatch[1];
    if (packageName !== "com.iqranix.app") fail("Unexpected package name: " + packageName);

    const packageDir = path.join(JAVA_ROOT, ...packageName.split("."));
    fs.mkdirSync(packageDir, { recursive: true });

    const adhanNames = [
        "istanbul", "abdulbasit", "aqsa", "dubai", "egypt",
        "fajr", "madinah", "makkah", "pakistan"
    ];
    fs.mkdirSync(RAW, { recursive: true });
    for (const name of adhanNames) {
        const target = path.join(RAW, name + ".mp3");
        if (!fs.existsSync(target)) {
            const source = path.join(ROOT, "resources", "adhan", name + ".mp3");
            if (fs.existsSync(source)) fs.copyFileSync(source, target);
        }
        if (!fs.existsSync(target)) fail(`Missing Android audio resource ${name}.mp3 (expected res/raw or resources/adhan).`);
    }

    const pluginJava = `package ${packageName};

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
            if (prayer == null || prayer.trim().isEmpty()) {
                call.reject("Prayer name is required."); return;
            }
            if (!IqrAdhanPlaybackService.isAllowedAdhan(adhan)) {
                call.reject("Unknown Adhan recording."); return;
            }
            if (at <= System.currentTimeMillis()) {
                call.reject("Adhan alarm time must be in the future."); return;
            }
            IqrAdhanAlarmReceiver.schedule(getContext(), prayer, adhan, at);
            JSObject result = new JSObject();
            result.put("scheduled", true);
            result.put("prayer", prayer);
            result.put("adhan", adhan);
            result.put("at", at);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not schedule full Adhan playback.", e);
        }
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        try {
            IqrAdhanAlarmReceiver.cancelAll(getContext());
            Intent stop = new Intent(getContext(), IqrAdhanPlaybackService.class);
            stop.setAction(IqrAdhanPlaybackService.ACTION_STOP);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(stop);
            } else {
                getContext().startService(stop);
            }
            JSObject result = new JSObject();
            result.put("cancelled", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not cancel Adhan playback schedules.", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            Intent stop = new Intent(getContext(), IqrAdhanPlaybackService.class);
            stop.setAction(IqrAdhanPlaybackService.ACTION_STOP);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(stop);
            else getContext().startService(stop);
            JSObject result = new JSObject();
            result.put("stopped", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not stop Adhan playback.", e);
        }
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
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not open exact alarm settings.", e);
        }
    }
}
`;
    write(path.join(packageDir, "IqrAdhanPlugin.java"), pluginJava);

    const serviceJava = `package ${packageName};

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
    public static final String ACTION_STOP = "com.iqranix.app.ADHAN_STOP";
    private static final String CHANNEL = "iqranix_full_adhan_playback_v1";
    private static final int NOTIFICATION_ID = 941001;
    private MediaPlayer player;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;

    public static boolean isAllowedAdhan(String name) {
        return name != null && (
            "istanbul".equals(name) || "abdulbasit".equals(name) ||
            "aqsa".equals(name) || "dubai".equals(name) ||
            "egypt".equals(name) || "fajr".equals(name) ||
            "madinah".equals(name) || "makkah".equals(name) ||
            "pakistan".equals(name)
        );
    }

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopPlayback();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        String prayer = intent.getStringExtra("prayer");
        String adhan = intent.getStringExtra("adhan");
        if (!isAllowedAdhan(adhan)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        startForeground(NOTIFICATION_ID, buildNotification(prayer, adhan));
        startPlayback(adhan);
        return START_NOT_STICKY;
    }

    private void startPlayback(String name) {
        stopPlayback();
        try {
            AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes)
                    .setOnAudioFocusChangeListener(change -> {
                        if (change == AudioManager.AUDIOFOCUS_LOSS) stopPlayback();
                        else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
                                 change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                            if (player != null && player.isPlaying()) player.pause();
                        } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
                            if (player != null) player.start();
                        }
                    }).build();
                if (audioManager.requestAudioFocus(focusRequest) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    stopSelf(); return;
                }
            } else {
                int result = audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
                if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { stopSelf(); return; }
            }

            int id = getResources().getIdentifier(name, "raw", getPackageName());
            if (id == 0) throw new IllegalStateException("Adhan resource not found: " + name);
            Uri uri = Uri.parse("android.resource://" + getPackageName() + "/" + id);
            player = new MediaPlayer();
            player.setAudioAttributes(attributes);
            player.setDataSource(this, uri);
            player.setOnCompletionListener(mp -> {
                stopPlayback();
                stopForeground(true);
                stopSelf();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                stopPlayback();
                stopForeground(true);
                stopSelf();
                return true;
            });
            player.prepare();
            player.start();
        } catch (Exception error) {
            android.util.Log.e("IQRANIX_ADHAN", "Playback failed", error);
            stopPlayback();
            stopForeground(true);
            stopSelf();
        }
    }

    private Notification buildNotification(String prayer, String adhan) {
        Intent stopIntent = new Intent(this, IqrAdhanStopReceiver.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getBroadcast(
            this, 941002, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle("IQRANIX — Adhan")
            .setContentText((prayer == null ? "Prayer time" : prayer) + " • " + adhan)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(android.R.drawable.ic_media_pause, "Stop", stopPending)
            .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL, "IQRANIX Full Adhan Playback", NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows while the complete selected Adhan is playing.");
            channel.setSound(null, null);
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    private void stopPlayback() {
        if (player != null) {
            try { if (player.isPlaying()) player.stop(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
        if (audioManager != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest);
                    focusRequest = null;
                } else {
                    audioManager.abandonAudioFocus(null);
                }
            } catch (Exception ignored) {}
        }
    }

    @Override public void onDestroy() {
        stopPlayback();
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
`;
    write(path.join(packageDir, "IqrAdhanPlaybackService.java"), serviceJava);

    const alarmReceiverJava = `package ${packageName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.os.Build;

public class IqrAdhanAlarmReceiver extends BroadcastReceiver {
    private static final int BASE_ID = 942000;
    private static final String PREFS = "iqranix_adhan_schedules";
    private static final String[] PRAYERS = {"fajr", "dhuhr", "asr", "maghrib", "isha"};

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
        int id = BASE_ID + prayerId(prayer);
        Intent intent = new Intent(context, IqrAdhanAlarmReceiver.class);
        intent.setAction("com.iqranix.app.ADHAN_ALARM." + prayer.toLowerCase());
        intent.putExtra("prayer", prayer);
        intent.putExtra("adhan", adhan);
        PendingIntent pending = PendingIntent.getBroadcast(
            context, id, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) throw new IllegalStateException("AlarmManager unavailable.");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) {
            throw new SecurityException("Exact alarm access is not granted.");
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        } else {
            manager.setExact(AlarmManager.RTC_WAKEUP, at, pending);
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(prayer.toLowerCase(), true)
            .apply();
    }

    public static void cancelAll(Context context) {
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        for (String prayer : PRAYERS) {
            Intent intent = new Intent(context, IqrAdhanAlarmReceiver.class);
            intent.setAction("com.iqranix.app.ADHAN_ALARM." + prayer);
            PendingIntent pending = PendingIntent.getBroadcast(
                context, BASE_ID + prayerId(prayer), intent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            );
            if (pending != null) {
                if (manager != null) manager.cancel(pending);
                pending.cancel();
            }
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }

    private static int prayerId(String prayer) {
        if ("fajr".equalsIgnoreCase(prayer)) return 1;
        if ("dhuhr".equalsIgnoreCase(prayer)) return 2;
        if ("asr".equalsIgnoreCase(prayer)) return 3;
        if ("maghrib".equalsIgnoreCase(prayer)) return 4;
        if ("isha".equalsIgnoreCase(prayer)) return 5;
        throw new IllegalArgumentException("Unknown prayer: " + prayer);
    }
}
`;
    write(path.join(packageDir, "IqrAdhanAlarmReceiver.java"), alarmReceiverJava);

    const stopReceiverJava = `package ${packageName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class IqrAdhanStopReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        Intent stop = new Intent(context, IqrAdhanPlaybackService.class);
        stop.setAction(IqrAdhanPlaybackService.ACTION_STOP);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(stop);
        else context.startService(stop);
    }
}
`;
    write(path.join(packageDir, "IqrAdhanStopReceiver.java"), stopReceiverJava);

    let manifest = read(MANIFEST);
    [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.WAKE_LOCK",
        "android.permission.RECEIVE_BOOT_COMPLETED",
        "android.permission.SCHEDULE_EXACT_ALARM",
        "android.permission.POST_NOTIFICATIONS"
    ].forEach(permission => { manifest = addPermission(manifest, permission); });

    manifest = addComponent(manifest, "service", `${packageName}.IqrAdhanPlaybackService`,
        `        android:name="${packageName}.IqrAdhanPlaybackService"\n        android:enabled="true"\n        android:exported="false"\n        android:foregroundServiceType="mediaPlayback"`);

    manifest = addComponent(manifest, "receiver", `${packageName}.IqrAdhanAlarmReceiver`,
        `        android:name="${packageName}.IqrAdhanAlarmReceiver"\n        android:enabled="true"\n        android:exported="false"`);

    manifest = addComponent(manifest, "receiver", `${packageName}.IqrAdhanStopReceiver`,
        `        android:name="${packageName}.IqrAdhanStopReceiver"\n        android:enabled="true"\n        android:exported="false"`);

    write(MANIFEST, manifest);

    let activity = read(mainActivityFile);
    const importLine = `import ${packageName}.IqrAdhanPlugin;`;
    if (!activity.includes(importLine)) {
        const imports = [...activity.matchAll(/^import\s+[^;]+;\s*$/gm)];
        if (imports.length) {
            const last = imports[imports.length - 1];
            const at = last.index + last[0].trimEnd().length;
            activity = activity.slice(0, at) + "\n" + importLine + activity.slice(at);
        } else {
            const pkg = activity.match(/^\s*package\s+[A-Za-z0-9_.]+\s*;/m);
            if (!pkg) fail("Could not insert Adhan plugin import.");
            const at = pkg.index + pkg[0].length;
            activity = activity.slice(0, at) + "\n\n" + importLine + activity.slice(at);
        }
    }
    if (!activity.includes("registerPlugin(IqrAdhanPlugin.class)")) {
        const onCreate = /((?:public|protected)\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/;
        if (!onCreate.test(activity)) fail("MainActivity has no expected onCreate method; refusing to overwrite it.");
        activity = activity.replace(onCreate, match => match + "\n        registerPlugin(IqrAdhanPlugin.class);");
    }
    write(mainActivityFile, activity);

    for (const marker of [
        "registerPlugin(IqrPermissionsPlugin.class)",
        "registerPlugin(IqranixCallBridgePlugin.class)",
        "registerPlugin(IqrAdhanPlugin.class)"
    ]) {
        if (!activity.includes(marker)) fail("Native plugin registration missing: " + marker);
    }

    console.log("IQRANIX full Adhan service: GENERATED");
    console.log("IQRANIX alarm and stop receivers: GENERATED");
    console.log("IQRANIX manifest: CONFIGURED");
    console.log("IQRANIX native plugin registration: VERIFIED");
    console.log("All nine Adhan recordings: VERIFIED");
} catch (error) {
    console.error(error);
    process.exit(1);
}
