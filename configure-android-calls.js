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

/*
 * The Capawesome MessagingService extends FirebaseMessagingService.
 * Its Android library does not expose Firebase Messaging classes to
 * this generated app's Java compile classpath in this build. Add the
 * official Firebase Messaging SDK directly to :app.
 */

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
        ? `\\n    implementation("${messagingDependency}")\\n`
        : `\\n    implementation "${messagingDependency}"\\n`;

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

import com.google.firebase.messaging.RemoteMessage;

import io.capawesome.capacitorjs.plugins.firebase.messaging.MessagingService;

public class IqranixCallMessagingService extends MessagingService {

    private static final String CHANNEL_ID = "iqranix_calls";
    private static final String CHANNEL_NAME = "IQRANIX Calls";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {

        // Preserve the official Capacitor Firebase Messaging handling.
        super.onMessageReceived(remoteMessage);

        if (remoteMessage == null) {
            return;
        }

        java.util.Map<String, String> data = remoteMessage.getData();
        String type = data.get("type");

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

        String callType = data.get("callType");

        if (callType == null || callType.trim().isEmpty()) {
            callType = "audio";
        }

        showIncomingCallNotification(callId, callerName, callType);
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

        createNotificationChannel(manager);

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
                .setContentIntent(contentIntent)
                .addAction(
                    android.R.drawable.sym_action_call,
                    "Answer",
                    answerIntent
                )
                .addAction(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Decline",
                    declineIntent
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

    private void createNotificationChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel =
                new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                );

            channel.setDescription(
                "Incoming IQRANIX voice and video calls"
            );

            channel.setLockscreenVisibility(
                Notification.VISIBILITY_PUBLIC
            );

            channel.setSound(
                android.provider.Settings.System.DEFAULT_NOTIFICATION_URI,
                new android.media.AudioAttributes.Builder()
                    .setUsage(
                        android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE
                    )
                    .build()
            );

            manager.createNotificationChannel(channel);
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
   UPDATE ANDROID MANIFEST
========================================================= */

let manifest = read(MANIFEST);

if (!manifest.includes('xmlns:tools="http://schemas.android.com/tools"')) {
    manifest = manifest.replace(
        /<manifest\b/,
        '<manifest xmlns:tools="http://schemas.android.com/tools"'
    );
}

if (!manifest.includes("</application>")) {
    fail("Could not find the application closing tag in AndroidManifest.xml.");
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
`;

if (!manifest.includes(`${packageName}.IqranixCallMessagingService`)) {
    manifest = manifest.replace(
        "</application>",
        serviceRegistration + "\n    </application>"
    );
}

write(MANIFEST, manifest);

/* =========================================================
   VERIFY GENERATED FILES
========================================================= */

const checks = [
    path.join(packageDirectory, "IqranixCallMessagingService.java"),
    path.join(packageDirectory, "IqranixCallActionReceiver.java")
];

for (const file of checks) {
    if (!fs.existsSync(file)) {
        fail(`Generated file missing: ${file}`);
    }
}

const finalManifest = read(MANIFEST);

if (!finalManifest.includes(`${packageName}.IqranixCallMessagingService`)) {
    fail("Custom Firebase Messaging service registration failed.");
}

if (!finalManifest.includes(`${packageName}.IqranixCallActionReceiver`)) {
    fail("Call action receiver registration failed.");
}

console.log("");
console.log("==========================================");
console.log(" IQRANIX NATIVE CALL CONFIGURATION READY");
console.log("==========================================");
console.log("Package:", packageName);
console.log("Firebase service: CREATED");
console.log("Firebase Messaging SDK: VERIFIED");
console.log("Answer/Decline receiver: CREATED");
console.log("Android manifest: UPDATED");
console.log("");
console.log("Next: connect the stored notification actions");
console.log("to the existing IQRANIX LiveKit call functions.");
console.log("");
