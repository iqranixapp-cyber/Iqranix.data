const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const ANDROID = path.join(ROOT, "android");
const APP = path.join(ANDROID, "app");
const MANIFEST = path.join(APP, "src/main/AndroidManifest.xml");
const JAVA_ROOT = path.join(APP, "src/main/java");

function fail(message) {
    console.error(`\nIQRANIX CALL CONFIGURATION ERROR: ${message}\n`);
    process.exit(1);
}

function read(file) {
    if (!fs.existsSync(file)) {
        fail(`Required file not found: ${path.relative(ROOT, file)}`);
    }
    return fs.readFileSync(file, "utf8");
}

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf8");
    console.log("Created/updated:", path.relative(ROOT, file));
}

if (!fs.existsSync(ANDROID)) {
    fail("Android project does not exist. Run Capacitor Android generation first.");
}

if (!fs.existsSync(MANIFEST)) {
    fail("AndroidManifest.xml was not found.");
}

/* =========================================================
   DETECT ANDROID PACKAGE
========================================================= */

const gradleFile = path.join(APP, "build.gradle");
const gradleKtsFile = path.join(APP, "build.gradle.kts");

let gradle = "";

if (fs.existsSync(gradleFile)) {
    gradle = read(gradleFile);
} else if (fs.existsSync(gradleKtsFile)) {
    gradle = read(gradleKtsFile);
} else {
    fail("Could not find the Android app Gradle file.");
}

const namespaceMatch = gradle.match(
    /namespace\s*(?:=\s*)?["']([^"']+)["']/
);

const applicationIdMatch = gradle.match(
    /applicationId\s*(?:=\s*)?["']([^"']+)["']/
);

const packageName =
    namespaceMatch?.[1] ||
    applicationIdMatch?.[1];

if (!packageName) {
    fail("Could not detect the Android application namespace.");
}

if (packageName !== "com.iqranix.app") {
    fail(`Unexpected Android package: ${packageName}`);
}

console.log("Android package:", packageName);

/* =========================================================
   ENSURE FIREBASE MESSAGING IS ON THE APP COMPILE CLASSPATH
========================================================= */

const messagingDependency = "com.google.firebase:firebase-messaging:26.0.3";
const isKotlinGradle = !fs.existsSync(gradleFile) && fs.existsSync(gradleKtsFile);

function findDependenciesBlock(source) {
    const match = /\bdependencies\s*\{/g.exec(source);
    if (!match) return null;

    const openBrace = source.indexOf("{", match.index);
    let depth = 0;

    for (let i = openBrace; i < source.length; i++) {
        if (source[i] === "{") depth++;
        else if (source[i] === "}") {
            depth--;
            if (depth === 0) {
                return {
                    insertAt: openBrace + 1,
                    body: source.slice(openBrace + 1, i)
                };
            }
        }
    }

    return null;
}

const dependencyBlock = findDependenciesBlock(gradle);

if (!dependencyBlock) {
    fail("Could not locate the app dependencies block in the Gradle file.");
}

if (!dependencyBlock.body.includes("com.google.firebase:firebase-messaging")) {
    const dependencyLine = isKotlinGradle
        ? `\n    implementation("${messagingDependency}")\n`
        : `\n    implementation "${messagingDependency}"\n`;

    gradle =
        gradle.slice(0, dependencyBlock.insertAt) +
        dependencyLine +
        gradle.slice(dependencyBlock.insertAt);

    fs.writeFileSync(
        fs.existsSync(gradleFile) ? gradleFile : gradleKtsFile,
        gradle,
        "utf8"
    );

    console.log("Added Firebase Messaging dependency:", messagingDependency);
} else {
    console.log("Firebase Messaging dependency already exists.");
}

/* =========================================================
   VERIFY FIREBASE MESSAGING PLUGIN
========================================================= */

const pluginPackage = path.join(
    ROOT,
    "node_modules/@capacitor-firebase/messaging"
);

if (!fs.existsSync(pluginPackage)) {
    fail("@capacitor-firebase/messaging is not installed.");
}

const pluginManifest = path.join(
    pluginPackage,
    "android/src/main/AndroidManifest.xml"
);

if (!fs.existsSync(pluginManifest)) {
    fail("Could not verify the Firebase Messaging Android plugin manifest.");
}

const pluginManifestText = read(pluginManifest);

if (
    !pluginManifestText.includes(
        "io.capawesome.capacitorjs.plugins.firebase.messaging.MessagingService"
    )
) {
    fail("The expected Capawesome MessagingService was not found.");
}

console.log("Firebase Messaging plugin verified.");

/* =========================================================
   CREATE JAVA PACKAGE
========================================================= */

const packageDirectory = path.join(
    JAVA_ROOT,
    ...packageName.split(".")
);

fs.mkdirSync(packageDirectory, { recursive: true });

/* =========================================================
   IQRANIX ORIGINAL SOUND ASSETS + VECTOR ACTION ICONS
========================================================= */

const rawDirectory = path.join(APP, "src/main/res/raw");
const drawableDirectory = path.join(APP, "src/main/res/drawable");
fs.mkdirSync(rawDirectory, { recursive: true });
fs.mkdirSync(drawableDirectory, { recursive: true });

const soundAssets = [
    ["iqranix-islamic-blend-incoming.wav", "iqranix_islamic_blend_incoming.wav"],
    ["iqranix-islamic-blend-outgoing.wav", "iqranix_islamic_blend_outgoing.wav"],
    ["iqranix-islamic-blend-message.wav", "iqranix_islamic_blend_message.wav"]
];

for (const [sourceName, resourceName] of soundAssets) {
    const sourcePath = path.join(ROOT, sourceName);
    if (!fs.existsSync(sourcePath)) {
        fail(`Missing sound asset at repository root: ${sourceName}`);
    }
    fs.copyFileSync(sourcePath, path.join(rawDirectory, resourceName));
    console.log("Installed Android sound:", resourceName);
}

write(path.join(drawableDirectory, "ic_iqranix_call_answer.xml"), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M6.62,10.79a15.05,15.05 0,0 0,6.59 6.59l2.2,-2.2a1,1 0,0 1,1.01 -0.24c1.12,0.37 2.33,0.56 3.58,0.56a1,1 0,0 1,1 1V20a1,1 0,0 1,-1 1C10.61,21 3,13.39 3,4a1,1 0,0 1,1 -1h3.5a1,1 0,0 1,1 1c0,1.25 0.19,2.46 0.56,3.58a1,1 0,0 1,-0.25 1.01z" />
</vector>`);

write(path.join(drawableDirectory, "ic_iqranix_call_decline.xml"), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,9c-1.6,0 -3.15,0.25 -4.6,0.72v3.1c0,0.39 -0.23,0.74 -0.58,0.9l-2.7,1.23a1,1 0,0 1,-1.2 -0.23L1.1,13.7a1,1 0,0 1,-0.2 -1.08C2.8,8.15 7.02,5 12,5s9.2,3.15 11.1,7.62a1,1 0,0 1,-0.2 1.08l-1.82,2.02a1,1 0,0 1,-1.2 0.23l-2.7,-1.23a1,1 0,0 1,-0.58 -0.9v-3.1A14.8,14.8 0,0 0,12 9z" />
</vector>`);

write(path.join(drawableDirectory, "ic_iqranix_message_reply.xml"), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M10,8V4L2,12l8,8v-4c5.5,0 9.5,1.7 12,5 -1,-6 -4.5,-13 -12,-13z" />
</vector>`);

/* =========================================================
   NATIVE FIREBASE CALL MESSAGING SERVICE
========================================================= */

const serviceJava = `package ${packageName};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;

import com.google.firebase.messaging.RemoteMessage;

import io.capawesome.capacitorjs.plugins.firebase.messaging.MessagingService;

public class IqranixCallMessagingService extends MessagingService {

    private static final String CHANNEL_ID = "iqranix_calls_v2";
    private static final String CHANNEL_NAME = "IQRANIX Calls";

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            createNotificationChannels(manager);
        }
    }

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {

        // Preserve the official Capacitor Firebase Messaging handling.
        super.onMessageReceived(remoteMessage);

        if (remoteMessage == null) {
            return;
        }

        java.util.Map<String, String> data = remoteMessage.getData();
        String type = data.get("type");

        // Data-only private and group message pushes need an explicit Android
        // notification; Firebase will not display these payloads automatically.
        if (
            "message".equals(type) ||
            "private_message".equals(type) ||
            "new_message".equals(type) ||
            "group_message".equals(type) ||
            "group".equals(type) ||
            (data.containsKey("conversationId") && !"call".equals(type) && !"incoming_call".equals(type))
        ) {
            showMessageNotification(data, "group_message".equals(type) || "group".equals(type));
            return;
        }

        if (
            !"incoming_call".equals(type) &&
            !"call".equals(type)
        ) {
            return;
        }

        String callId = data.get("callId");

        if (callId == null || callId.trim().isEmpty()) {
            return;
        }

        String callerName = data.get("callerName");

        if (callerName == null || callerName.trim().isEmpty()) {
            callerName = "IQRANIX user";
        }

        // Drop stale call pushes instead of surfacing invitations that arrived
        // long after the caller stopped ringing.
        long sentAt = remoteMessage.getSentTime();
        if (sentAt > 0L && System.currentTimeMillis() - sentAt > 45000L) {
            return;
        }

        String callType = data.get("callType");

        if (callType == null || callType.trim().isEmpty()) {
            callType = "audio";
        }

        showIncomingCallNotification(callId, callerName, callType);
    }

    private void showMessageNotification(
        java.util.Map<String, String> data,
        boolean groupMessage
    ) {
        NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);

        if (manager == null) return;

        createNotificationChannels(manager);

        String conversationId = data.get("conversationId");
        String groupId = data.get("groupId");
        String senderName = data.get("senderName");
        if (senderName == null || senderName.trim().isEmpty()) {
            senderName = data.get("title");
        }
        if (senderName == null || senderName.trim().isEmpty()) {
            senderName = groupMessage ? "IQRANIX Group" : "IQRANIX message";
        }

        String body = data.get("messageText");
        if (body == null || body.trim().isEmpty()) body = data.get("preview");
        if (body == null || body.trim().isEmpty()) body = data.get("body");
        if (body == null || body.trim().isEmpty()) body = "You have a new message.";

        Intent openIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (openIntent == null) return;

        if (groupMessage && groupId != null) {
            openIntent.putExtra("iqranix_group_id", groupId);
            openIntent.putExtra("iqranix_notification_type", "group_message");
        } else if (conversationId != null) {
            openIntent.putExtra("iqranix_conversation_id", conversationId);
            openIntent.putExtra("iqranix_notification_type", "message");
        }

        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_NEW_TASK
        );

        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            ("message:" + (conversationId != null ? conversationId : groupId)).hashCode(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String channelId = "iqranix_messages_v2";
        int notificationId = ("message:" + (conversationId != null ? conversationId : groupId)).hashCode();

        NotificationCompat.Builder notificationBuilder =
            new NotificationCompat.Builder(this, channelId)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(senderName)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(contentIntent);

        if (
            (conversationId != null && !conversationId.trim().isEmpty()) ||
            (groupId != null && !groupId.trim().isEmpty())
        ) {
            Intent replyIntent = new Intent(this, IqranixMessageReplyReceiver.class);
            replyIntent.setAction("com.iqranix.app.MESSAGE_REPLY");
            replyIntent.putExtra("conversationId", conversationId);
            replyIntent.putExtra("groupId", groupId);

            PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
                this,
                notificationId ^ 0x51A7,
                replyIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
            );

            RemoteInput remoteInput = new RemoteInput.Builder("iqranix_reply_text")
                .setLabel("Write a reply")
                .build();

            NotificationCompat.Action replyAction =
                new NotificationCompat.Action.Builder(
                    R.drawable.ic_iqranix_message_reply,
                    "Reply",
                    replyPendingIntent
                )
                .addRemoteInput(remoteInput)
                .setAllowGeneratedReplies(true)
                .build();

            notificationBuilder.addAction(replyAction);
        }

        Notification notification = notificationBuilder.build();

        manager.notify(notificationId, notification);
    }

    private void showIncomingCallNotification(
        String callId,
        String callerName,
        String callType
    ) {
        NotificationManager manager =
            (NotificationManager) getSystemService(
                Context.NOTIFICATION_SERVICE
            );

        if (manager == null) {
            return;
        }

        createNotificationChannels(manager);

        Intent openIntent = getPackageManager()
            .getLaunchIntentForPackage(getPackageName());

        if (openIntent == null) {
            return;
        }

        openIntent.putExtra("iqranix_call_id", callId);
        openIntent.putExtra("iqranix_call_action", "open");

        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_NEW_TASK
        );

        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            callId.hashCode(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent answerIntent = createActionIntent(callId, "answer");
        PendingIntent declineIntent = createActionIntent(callId, "decline");

        Notification notification =
            new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("Incoming IQRANIX call")
                .setContentText(
                    callerName + " is calling you (" + callType + ")"
                )
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(false)
                .setOngoing(true)
                .setTimeoutAfter(45000L)
                .setContentIntent(contentIntent)
                .addAction(
                    new NotificationCompat.Action.Builder(
                        R.drawable.ic_iqranix_call_answer,
                        "Answer call",
                        answerIntent
                    ).build()
                )
                .addAction(
                    new NotificationCompat.Action.Builder(
                        R.drawable.ic_iqranix_call_decline,
                        "Decline call",
                        declineIntent
                    ).build()
                )
                .build();

        notification.flags |= Notification.FLAG_INSISTENT;

        manager.notify(callId.hashCode(), notification);
    }

    private PendingIntent createActionIntent(
        String callId,
        String action
    ) {
        Intent intent = new Intent(
            this,
            IqranixCallActionReceiver.class
        );

        intent.setAction("com.iqranix.app.CALL_ACTION");
        intent.putExtra("callId", callId);
        intent.putExtra("callAction", action);

        int requestCode = (callId + action).hashCode();

        return PendingIntent.getBroadcast(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannels(NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            android.media.AudioAttributes callAudio =
                new android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .build();

            NotificationChannel calls = new NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            );
            calls.setDescription("Incoming IQRANIX voice and video calls");
            calls.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            calls.setSound(
                android.net.Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.iqranix_islamic_blend_incoming),
                callAudio
            );
            manager.createNotificationChannel(calls);

            NotificationChannel messages = new NotificationChannel(
                "iqranix_messages_v2",
                "IQRANIX Messages",
                NotificationManager.IMPORTANCE_HIGH
            );
            messages.setDescription("New IQRANIX message notifications");
            messages.setSound(
                android.net.Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.iqranix_islamic_blend_message),
                new android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                    .build()
            );
            manager.createNotificationChannel(messages);
        }
    }
}
`;

write(
    path.join(packageDirectory, "IqranixCallMessagingService.java"),
    serviceJava
);

/* =========================================================
   NATIVE ANSWER / DECLINE ACTION RECEIVER
========================================================= */

const receiverJava = `package ${packageName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.app.NotificationManager;
import android.content.SharedPreferences;

public class IqranixCallActionReceiver extends BroadcastReceiver {

    public static final String PREFS = "iqranix_pending_call_action";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) {
            return;
        }

        String callId = intent.getStringExtra("callId");
        String action = intent.getStringExtra("callAction");

        if (callId == null || action == null) {
            return;
        }

        if (
            !"answer".equals(action) &&
            !"decline".equals(action)
        ) {
            return;
        }

        SharedPreferences preferences =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);

        preferences.edit()
            .putString("callId", callId)
            .putString("action", action)
            .putLong("timestamp", System.currentTimeMillis())
            .apply();

        NotificationManager manager =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );

        if (manager != null) {
            manager.cancel(callId.hashCode());
        }

        Intent launchIntent =
            context.getPackageManager().getLaunchIntentForPackage(
                context.getPackageName()
            );

        if (launchIntent != null) {
            launchIntent.putExtra("iqranix_call_id", callId);
            launchIntent.putExtra("iqranix_call_action", action);

            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_NEW_TASK
            );

            context.startActivity(launchIntent);
        }
    }
}
`;

write(
    path.join(packageDirectory, "IqranixCallActionReceiver.java"),
    receiverJava
);

/* =========================================================
   NATIVE INLINE MESSAGE REPLY RECEIVER
========================================================= */

const messageReplyReceiverJava = `package ${packageName};

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;

import androidx.core.app.RemoteInput;

public class IqranixMessageReplyReceiver extends BroadcastReceiver {

    public static final String PREFS = "iqranix_pending_message_reply";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        Bundle results = RemoteInput.getResultsFromIntent(intent);
        if (results == null) return;

        CharSequence replyValue = results.getCharSequence("iqranix_reply_text");
        String replyText = replyValue == null ? "" : replyValue.toString().trim();
        if (replyText.isEmpty()) return;

        String conversationId = intent.getStringExtra("conversationId");
        String groupId = intent.getStringExtra("groupId");
        if (
            (conversationId == null || conversationId.trim().isEmpty()) &&
            (groupId == null || groupId.trim().isEmpty())
        ) return;

        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("replyText", replyText)
            .putString("conversationId", conversationId)
            .putString("groupId", groupId)
            .putLong("timestamp", System.currentTimeMillis())
            .apply();

        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            String key = groupId != null && !groupId.trim().isEmpty()
                ? "message:" + groupId
                : "message:" + conversationId;
            manager.cancel(key.hashCode());
        }

        Intent launchIntent = context.getPackageManager()
            .getLaunchIntentForPackage(context.getPackageName());

        if (launchIntent != null) {
            launchIntent.putExtra("iqranix_message_reply", true);
            launchIntent.putExtra("iqranix_conversation_id", conversationId);
            launchIntent.putExtra("iqranix_group_id", groupId);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_NEW_TASK
            );
            context.startActivity(launchIntent);
        }
    }
}
`;

write(
    path.join(packageDirectory, "IqranixMessageReplyReceiver.java"),
    messageReplyReceiverJava
);

/* =========================================================
   CAPACITOR NATIVE CALL ACTION BRIDGE
========================================================= */

const bridgeJava = `package ${packageName};

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "IqranixCallBridge")
public class IqranixCallBridgePlugin extends Plugin {

    @PluginMethod
    public void getPendingCallAction(PluginCall call) {
        SharedPreferences preferences = getContext().getSharedPreferences(
            IqranixCallActionReceiver.PREFS,
            Context.MODE_PRIVATE
        );

        String callId = preferences.getString("callId", null);
        String action = preferences.getString("action", null);
        long timestamp = preferences.getLong("timestamp", 0L);

        JSObject result = new JSObject();
        boolean valid = callId != null &&
            !callId.trim().isEmpty() &&
            ("answer".equals(action) || "decline".equals(action)) &&
            timestamp > 0L &&
            System.currentTimeMillis() - timestamp <= 120000L;

        if (valid) {
            result.put("pending", true);
            result.put("callId", callId);
            result.put("action", action);

            // Consume once so a resume event cannot repeat the same action.
            preferences.edit().clear().apply();
        } else {
            result.put("pending", false);

            if (callId != null || action != null || timestamp != 0L) {
                preferences.edit().clear().apply();
            }
        }

        call.resolve(result);
    }

    private JSObject readPendingMessageReply(boolean consume) {
        SharedPreferences preferences = getContext().getSharedPreferences(
            IqranixMessageReplyReceiver.PREFS,
            Context.MODE_PRIVATE
        );

        String replyText = preferences.getString("replyText", null);
        String conversationId = preferences.getString("conversationId", null);
        String groupId = preferences.getString("groupId", null);
        long timestamp = preferences.getLong("timestamp", 0L);

        boolean valid = replyText != null &&
            !replyText.trim().isEmpty() &&
            (conversationId != null || groupId != null) &&
            timestamp > 0L &&
            System.currentTimeMillis() - timestamp <= 900000L;

        JSObject result = new JSObject();
        result.put("pending", valid);

        if (valid) {
            result.put("text", replyText);
            if (conversationId != null) result.put("conversationId", conversationId);
            if (groupId != null) result.put("groupId", groupId);
            result.put("timestamp", timestamp);
            if (consume) preferences.edit().clear().apply();
        } else if (consume || replyText != null || timestamp != 0L) {
            preferences.edit().clear().apply();
        }

        return result;
    }

    @PluginMethod
    public void peekPendingMessageReply(PluginCall call) {
        call.resolve(readPendingMessageReply(false));
    }

    @PluginMethod
    public void getPendingMessageReply(PluginCall call) {
        call.resolve(readPendingMessageReply(true));
    }
}
`;

write(
    path.join(packageDirectory, "IqranixCallBridgePlugin.java"),
    bridgeJava
);

/* =========================================================
   REGISTER BOTH CUSTOM CAPACITOR PLUGINS
   Do not overwrite the permissions plugin registration.
========================================================= */

const mainActivityPath = path.join(
    packageDirectory,
    "MainActivity.java"
);

if (!fs.existsSync(mainActivityPath)) {
    fail(
        "MainActivity.java was not found in the detected package folder."
    );
}

/*
 * configure-android.js must run first and create this permissions plugin.
 * Requiring it here prevents a successful build that silently drops
 * the App Permissions native bridge.
 */

const permissionsPluginFile = path.join(
    packageDirectory,
    "IqrPermissionsPlugin.java"
);

if (!fs.existsSync(permissionsPluginFile)) {
    fail(
        "IqrPermissionsPlugin.java is missing. " +
        "Run configure-android.js before configure-android-calls.js."
    );
}

const compassPluginFile = path.join(packageDirectory, "IqrCompassPlugin.java");
if (!fs.existsSync(compassPluginFile)) {
    fail(
        "IqrCompassPlugin.java is missing. " +
        "Run configure-android.js before configure-android-calls.js."
    );
}

const mainActivity = `package ${packageName};

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(IqrPermissionsPlugin.class);
        registerPlugin(IqranixCallBridgePlugin.class);
        registerPlugin(IqrCompassPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;

write(mainActivityPath, mainActivity);

/* =========================================================
   UPDATE ANDROID MANIFEST
========================================================= */

let manifest = read(MANIFEST);

if (!manifest.includes('xmlns:tools="http://schemas.android.com/tools"')) {
    manifest = manifest.replace(
        /<manifest\b/,
        '<manifest xmlns:tools="http://schemas.android.com/tools"'
    );
}

/*
 * Remove the original plugin service from the merged manifest.
 * The custom service extends it and forwards messages using super.
 * Match both self-closing and paired service declarations.
 */

const originalService = new RegExp(
    '<service\\b(?=[^>]*android:name=["\\\']io\\.capawesome\\.capacitorjs\\.plugins\\.firebase\\.messaging\\.MessagingService["\\\'])[^>]*(?:\\/>|>[\\s\\S]*?<\\/service\\s*>)',
    "g"
);

manifest = manifest.replace(originalService, "");

const serviceRegistration = `
        <service
            android:name="${packageName}.IqranixCallMessagingService"
            android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>

        <receiver
            android:name="${packageName}.IqranixCallActionReceiver"
            android:enabled="true"
            android:exported="false" />

        <receiver
            android:name="${packageName}.IqranixMessageReplyReceiver"
            android:enabled="true"
            android:exported="false" />
`;

if (!manifest.includes(`${packageName}.IqranixCallMessagingService`)) {
    manifest = manifest.replace(
        "</application>",
        serviceRegistration + "\n    </application>"
    );
}

const defaultMessageChannel = `        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="iqranix_messages_v2" />\n`;

if (!manifest.includes("com.google.firebase.messaging.default_notification_channel_id")) {
    manifest = manifest.replace(
        "</application>",
        defaultMessageChannel + "    </application>"
    );
}

write(MANIFEST, manifest);

/* =========================================================
   VERIFY GENERATED FILES AND BOTH PLUGIN REGISTRATIONS
========================================================= */

const checks = [
    path.join(packageDirectory, "IqranixCallMessagingService.java"),
    path.join(packageDirectory, "IqranixCallActionReceiver.java"),
    path.join(packageDirectory, "IqranixCallBridgePlugin.java"),
    path.join(packageDirectory, "IqranixMessageReplyReceiver.java"),
    path.join(packageDirectory, "IqrPermissionsPlugin.java"),
    mainActivityPath
];

for (const file of checks) {
    if (!fs.existsSync(file)) {
        fail(`Generated file missing: ${path.relative(ROOT, file)}`);
    }
}

const finalMainActivity = read(mainActivityPath);
const finalManifest = read(MANIFEST);

if (!finalMainActivity.includes("registerPlugin(IqrPermissionsPlugin.class)")) {
    fail("App Permissions plugin registration is missing from MainActivity.");
}

if (!finalMainActivity.includes("registerPlugin(IqranixCallBridgePlugin.class)")) {
    fail("Call bridge plugin registration is missing from MainActivity.");
}
if (!finalMainActivity.includes("registerPlugin(IqrCompassPlugin.class)")) {
    fail("Compass plugin registration is missing from MainActivity.");
}
if (!fs.existsSync(compassPluginFile)) {
    fail("Compass plugin source file is missing.");
}

if (!finalManifest.includes(`${packageName}.IqranixCallMessagingService`)) {
    fail("Custom Firebase Messaging service registration failed.");
}

if (!finalManifest.includes(`${packageName}.IqranixCallActionReceiver`)) {
    fail("Call action receiver registration failed.");
}

if (!finalManifest.includes(`${packageName}.IqranixMessageReplyReceiver`)) {
    fail("Message reply receiver registration failed.");
}

console.log("");
console.log("==========================================");
console.log(" IQRANIX NATIVE CONFIGURATION READY");
console.log("==========================================");
console.log("Package:", packageName);
console.log("Firebase service: CREATED");
console.log("Firebase Messaging SDK: VERIFIED");
console.log("Answer/Decline receiver: CREATED");
console.log("Inline message reply receiver: CREATED");
console.log("Call action bridge: REGISTERED");
console.log("App Permissions bridge: PRESERVED + REGISTERED");
console.log("MainActivity: BOTH CUSTOM PLUGINS REGISTERED");
console.log("Android manifest: UPDATED");
console.log("");
console.log("messages-livekit.js must consume IqranixCallBridge.getPendingCallAction().");
console.log("permissions.js must use the IqrPermissions native plugin.");
console.log("");
