/* ============================================================
   IQRANIX — ANDROID CALL AUDIO + NOTIFICATION BRIDGE PATCH
   Run after configure-android.js AND configure-android-calls.js.

   Important:
   - configure-android.js already generates IqrAudioPlugin.java.
   - configure-android-calls.js rewrites MainActivity and can drop
     the IqrAudio registration.
   - This script preserves the existing plugin and restores its
     registration, then hardens focus/routing and notification cleanup.
============================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const APP = path.join(ROOT, "android", "app");
const JAVA_ROOT = path.join(APP, "src/main/java");
const MANIFEST = path.join(APP, "src/main/AndroidManifest.xml");

function fail(message) {
  console.error(`\nIQRANIX ANDROID CALL AUDIO ERROR: ${message}\n`);
  process.exit(1);
}
function read(file) {
  if (!fs.existsSync(file)) fail(`Required file missing: ${path.relative(ROOT, file)}`);
  return fs.readFileSync(file, "utf8");
}
function write(file, content) {
  fs.writeFileSync(file, content, "utf8");
  console.log("Updated:", path.relative(ROOT, file));
}

const gradlePath = [
  path.join(APP, "build.gradle"),
  path.join(APP, "build.gradle.kts")
].find(fs.existsSync);
if (!gradlePath) fail("Android app Gradle file not found.");

const gradle = read(gradlePath);
const packageName =
  gradle.match(/namespace\s*(?:=\s*)?["']([^"']+)["']/)?.[1] ||
  gradle.match(/applicationId\s*(?:=\s*)?["']([^"']+)["']/)?.[1];

if (packageName !== "com.iqranix.app") {
  fail(`Unexpected Android package: ${packageName || "unknown"}`);
}

const packageDir = path.join(JAVA_ROOT, ...packageName.split("."));
const mainActivityPath = path.join(packageDir, "MainActivity.java");
const audioPluginPath = path.join(packageDir, "IqrAudioPlugin.java");
const callBridgePath = path.join(packageDir, "IqranixCallBridgePlugin.java");

let mainActivity = read(mainActivityPath);
let audioPlugin = read(audioPluginPath);
let callBridge = read(callBridgePath);

/* ============================================================
   1. VERIFY THE ORIGINAL NATIVE AUDIO PLUGIN
============================================================ */

for (const method of ["startCallAudio", "setSpeakerphone", "stopCallAudio"]) {
  if (!audioPlugin.includes(`void ${method}(`)) {
    fail(`The existing IqrAudioPlugin is missing ${method}().`);
  }
}

/* ============================================================
   2. DO NOT CLAIM AUDIO FOCUS WHEN ANDROID DENIES IT
============================================================ */

const focusPattern =
  /([ \t]*)callAudioActive = true;\s*JSObject result = new JSObject\(\);\s*result\.put\("active", true\);\s*result\.put\("mode", "MODE_IN_COMMUNICATION"\);\s*result\.put\(\s*"audioFocusGranted",\s*focusResult == AudioManager\.AUDIOFOCUS_REQUEST_GRANTED\s*\);\s*call\.resolve\(result\);/;

if (focusPattern.test(audioPlugin)) {
  audioPlugin = audioPlugin.replace(focusPattern, (_match, indent) => `${indent}if (focusResult != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
${indent}    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
${indent}        manager.abandonAudioFocusRequest(audioFocusRequest);
${indent}        audioFocusRequest = null;
${indent}    } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
${indent}        manager.abandonAudioFocus(focusListener);
${indent}    }
${indent}    manager.setMode(previousAudioMode);
${indent}    call.reject("Android did not grant communication audio focus.");
${indent}    return;
${indent}}

${indent}callAudioActive = true;

${indent}JSObject result = new JSObject();
${indent}result.put("active", true);
${indent}result.put("mode", "MODE_IN_COMMUNICATION");
${indent}result.put("audioFocusGranted", true);
${indent}call.resolve(result);`);
  write(audioPluginPath, audioPlugin);
} else if (!audioPlugin.includes('call.reject("Android did not grant communication audio focus.")')) {
  fail("Could not safely locate the native audio-focus handling block.");
}

/* ============================================================
   3. RESTORE SYSTEM BLUETOOTH / HEADSET ROUTING WHEN SPEAKER OFF
   Android 12+ should clear the app-forced route instead of forcing
   the built-in earpiece over a connected Bluetooth headset.
============================================================ */

const oldRoutePattern =
  /([ \t]*)AudioDeviceInfo target = null;\s*int wantedType = enabled\s*\?\s*AudioDeviceInfo\.TYPE_BUILTIN_SPEAKER\s*:\s*AudioDeviceInfo\.TYPE_BUILTIN_EARPIECE;\s*List<AudioDeviceInfo> devices =\s*manager\.getAvailableCommunicationDevices\(\);\s*for \(AudioDeviceInfo device : devices\) \{\s*if \(device\.isSink\(\) && device\.getType\(\) == wantedType\) \{\s*target = device;\s*break;\s*\}\s*\}\s*if \(target != null\) \{\s*success = manager\.setCommunicationDevice\(target\);\s*\} else if \(!enabled\) \{\s*\/\/ Some tablets and devices have no earpiece\. Clearing the\s*\/\/ explicit route lets Android select its normal route\.\s*manager\.clearCommunicationDevice\(\);\s*success = true;\s*\} else \{\s*success = false;\s*\}/;

if (oldRoutePattern.test(audioPlugin)) {
  audioPlugin = audioPlugin.replace(oldRoutePattern, (_match, indent) => `${indent}if (enabled) {
${indent}    AudioDeviceInfo speaker = null;
${indent}    List<AudioDeviceInfo> devices =
${indent}        manager.getAvailableCommunicationDevices();

${indent}    for (AudioDeviceInfo device : devices) {
${indent}        if (device.isSink() &&
${indent}            device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
${indent}            speaker = device;
${indent}            break;
${indent}        }
${indent}    }

${indent}    success = speaker != null &&
${indent}        manager.setCommunicationDevice(speaker);
${indent}} else {
${indent}    // Clear the app-forced speaker route. Android may then select
${indent}    // Bluetooth, wired headset or earpiece automatically.
${indent}    manager.clearCommunicationDevice();
${indent}    success = true;
${indent}}`);
  write(audioPluginPath, audioPlugin);
} else if (!audioPlugin.includes("Clear the app-forced speaker route")) {
  fail("Could not safely locate the Android 12+ speaker-routing block.");
}

/* ============================================================
   3. RESTORE SYSTEM BLUETOOTH / HEADSET ROUTING WHEN SPEAKER OFF
   Android 12+ should clear the app-forced route instead of forcing
   the built-in earpiece over a connected Bluetooth headset.
============================================================ */

const oldRouteBlock = `                AudioDeviceInfo target = null;
                int wantedType = enabled
                    ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;

                List<AudioDeviceInfo> devices =
                    manager.getAvailableCommunicationDevices();

                for (AudioDeviceInfo device : devices) {
                    if (device.isSink() && device.getType() == wantedType) {
                        target = device;
                        break;
                    }
                }

                if (target != null) {
                    success = manager.setCommunicationDevice(target);
                } else if (!enabled) {
                    // Some tablets and devices have no earpiece. Clearing the
                    // explicit route lets Android select its normal route.
                    manager.clearCommunicationDevice();
                    success = true;
                } else {
                    success = false;
                }`;

const newRouteBlock = `                if (enabled) {
                    AudioDeviceInfo speaker = null;
                    List<AudioDeviceInfo> devices =
                        manager.getAvailableCommunicationDevices();

                    for (AudioDeviceInfo device : devices) {
                        if (device.isSink() &&
                            device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                            speaker = device;
                            break;
                        }
                    }

                    success = speaker != null &&
                        manager.setCommunicationDevice(speaker);
                } else {
                    // Remove the explicit speaker route. Android can then
                    // select Bluetooth, wired headset or earpiece itself.
                    manager.clearCommunicationDevice();
                    success = true;
                }`;

if (audioPlugin.includes(oldRouteBlock)) {
  audioPlugin = audioPlugin.replace(oldRouteBlock, newRouteBlock);
  write(audioPluginPath, audioPlugin);
} else if (!audioPlugin.includes("Android can then") &&
           !audioPlugin.includes("manager.clearCommunicationDevice();")) {
  fail("Could not safely locate the Android 12+ speaker-routing block.");
}

/* Report the non-speaker route as system-managed, because Bluetooth or
   a wired headset may be selected instead of the earpiece. */
audioPlugin = audioPlugin.replace(
  'result.put("route", enabled ? "speaker" : "earpiece");',
  'result.put("route", enabled ? "speaker" : "system");'
);
write(audioPluginPath, audioPlugin);

/* ============================================================
   4. RESTORE NATIVE AUDIO PLUGIN REGISTRATION
   configure-android-calls.js rewrites MainActivity after the
   general Android configuration, so register IqrAudio again.
============================================================ */

if (!mainActivity.includes("registerPlugin(IqrAudioPlugin.class)")) {
  const bridgeRegistration = "registerPlugin(IqranixCallBridgePlugin.class);";
  const permissionsRegistration = "registerPlugin(IqrPermissionsPlugin.class);";

  if (mainActivity.includes(bridgeRegistration)) {
    mainActivity = mainActivity.replace(
      bridgeRegistration,
      bridgeRegistration + "\n        registerPlugin(IqrAudioPlugin.class);"
    );
  } else if (mainActivity.includes(permissionsRegistration)) {
    mainActivity = mainActivity.replace(
      permissionsRegistration,
      permissionsRegistration + "\n        registerPlugin(IqrAudioPlugin.class);"
    );
  } else {
    const onCreate = /((?:public|protected)\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/;
    if (!onCreate.test(mainActivity)) fail("Could not safely register IqrAudioPlugin in MainActivity.");
    mainActivity = mainActivity.replace(
      onCreate,
      match => match + "\n        registerPlugin(IqrAudioPlugin.class);"
    );
  }
  write(mainActivityPath, mainActivity);
}

/* ============================================================
   5. ADD NATIVE CANCELLATION FOR EXPIRED CALL NOTIFICATIONS
============================================================ */

if (!callBridge.includes("cancelIncomingCallNotification")) {
  if (!callBridge.includes("import android.app.NotificationManager;")) {
    callBridge = callBridge.replace(
      "import android.content.Context;",
      "import android.app.NotificationManager;\nimport android.content.Context;"
    );
  }

  const method = `
    @PluginMethod
    public void cancelIncomingCallNotification(PluginCall call) {
        String callId = call.getString("callId");
        if (callId == null || callId.trim().isEmpty()) {
            call.reject("A call ID is required.");
            return;
        }

        NotificationManager manager = (NotificationManager)
            getContext().getSystemService(Context.NOTIFICATION_SERVICE);

        if (manager != null) {
            manager.cancel(callId.hashCode());
        }

        JSObject result = new JSObject();
        result.put("success", manager != null);
        call.resolve(result);
    }
`;

  const finalBrace = callBridge.lastIndexOf("}");
  if (finalBrace < 0) fail("Could not extend the native call bridge.");
  callBridge = callBridge.slice(0, finalBrace) + method + callBridge.slice(finalBrace);
  write(callBridgePath, callBridge);
}

/* ============================================================
   6. VERIFY MANIFEST PERMISSION AND REGISTRATIONS
============================================================ */

let manifest = read(MANIFEST);
if (!manifest.includes("android.permission.MODIFY_AUDIO_SETTINGS")) {
  manifest = manifest.replace(
    /<application\b/,
    '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n\n    <application'
  );
  write(MANIFEST, manifest);
}

mainActivity = read(mainActivityPath);
audioPlugin = read(audioPluginPath);
callBridge = read(callBridgePath);

if (!mainActivity.includes("registerPlugin(IqrAudioPlugin.class)")) {
  fail("IqrAudioPlugin registration is missing.");
}
if (!mainActivity.includes("registerPlugin(IqranixCallBridgePlugin.class)")) {
  fail("IqranixCallBridgePlugin registration is missing.");
}
if (!audioPlugin.includes("Android did not grant communication audio focus.")) {
  fail("Native audio-focus verification was not applied.");
}
if (!callBridge.includes("cancelIncomingCallNotification")) {
  fail("Native call-notification cancellation is missing.");
}
if (!manifest.includes("android.permission.MODIFY_AUDIO_SETTINGS")) {
  fail("MODIFY_AUDIO_SETTINGS permission is missing.");
}

console.log("");
console.log("==============================================");
console.log(" IQRANIX ANDROID CALL AUDIO PATCH VERIFIED");
console.log("==============================================");
console.log("Original IqrAudioPlugin: PRESERVED + HARDENED");
console.log("Audio focus denial: HANDLED");
console.log("Speaker off route: SYSTEM BLUETOOTH / HEADSET");
console.log("IqrAudioPlugin MainActivity registration: VERIFIED");
console.log("Call notification cancellation bridge: VERIFIED");
console.log("Audio settings permission: VERIFIED");
