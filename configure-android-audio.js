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
   3B. REPORT AUDIO FOCUS AND AVAILABLE COMMUNICATION ROUTES
   Keep Android as the source of truth for Bluetooth and wired
   communication routing. The WebView only displays this state.
============================================================ */

if (!audioPlugin.includes("import android.media.AudioDeviceCallback;")) {
  nativePluginImportAnchor();
}

function nativePluginImportAnchor() {
  const anchor = "import android.media.AudioManager;";
  if (!audioPlugin.includes(anchor)) fail("Could not add Android audio route imports.");
  audioPlugin = audioPlugin.replace(
    anchor,
    anchor +
      "\nimport android.media.AudioDeviceCallback;" +
      "\nimport android.os.Handler;" +
      "\nimport android.os.Looper;" +
      "\nimport com.getcapacitor.JSArray;"
  );
}

if (!audioPlugin.includes("private AudioDeviceCallback audioDeviceCallback;")) {
  audioPlugin = audioPlugin.replace(
    "private AudioFocusRequest audioFocusRequest;",
    "private AudioFocusRequest audioFocusRequest;\n    private AudioDeviceCallback audioDeviceCallback;"
  );
}

const oldFocusListener = `    private final AudioManager.OnAudioFocusChangeListener focusListener =
        focusChange -> {
            // WebRTC/LiveKit manages stream recovery. We intentionally do not
            // stop or mute the microphone on transient focus changes.
        };`;

const newFocusListener = `    private final AudioManager.OnAudioFocusChangeListener focusListener =
        focusChange -> {
            if (!callAudioActive) return;

            String label = "unknown";
            if (focusChange == AudioManager.AUDIOFOCUS_GAIN) label = "gain";
            else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) label = "loss";
            else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) label = "loss_transient";
            else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) label = "loss_transient_can_duck";

            JSObject payload = new JSObject();
            payload.put("change", focusChange);
            payload.put("label", label);
            notifyListeners("audioFocusChanged", payload);
        };`;

if (audioPlugin.includes(oldFocusListener)) {
  audioPlugin = audioPlugin.replace(oldFocusListener, newFocusListener);
} else if (!audioPlugin.includes('notifyListeners("audioFocusChanged"')) {
  fail("Could not safely install native audio-focus event reporting.");
}

const audioRouteHelpers = `
    private String audioRouteType(int type) {
        if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
            type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
             type == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
            return "bluetooth";
        }
        if (type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
            type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
            type == AudioDeviceInfo.TYPE_USB_HEADSET) {
            return "wired";
        }
        if (type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return "speaker";
        if (type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) return "earpiece";
        return "system";
    }

    private void addAudioRoute(JSArray available, AudioDeviceInfo device) {
        if (device == null || !device.isSink()) return;

        JSObject item = new JSObject();
        item.put("id", device.getId());
        item.put("type", audioRouteType(device.getType()));
        item.put("label", String.valueOf(device.getProductName()));
        available.put(item);
    }

    private JSObject buildAudioRoutes() {
        JSObject result = new JSObject();
        JSArray available = new JSArray();
        AudioManager manager = getAudioManager();

        if (manager == null) {
            result.put("currentRoute", "system");
            result.put("available", available);
            result.put("speakerEnabled", false);
            result.put("aecHardwareAvailable", AcousticEchoCanceler.isAvailable());
            result.put("noiseSuppressorHardwareAvailable", NoiseSuppressor.isAvailable());
            return result;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            for (AudioDeviceInfo device : manager.getAvailableCommunicationDevices()) {
                addAudioRoute(available, device);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            for (AudioDeviceInfo device : manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                addAudioRoute(available, device);
            }
        }

        String currentRoute = "system";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo current = manager.getCommunicationDevice();
            if (current != null) currentRoute = audioRouteType(current.getType());
        } else if (manager.isSpeakerphoneOn()) {
            currentRoute = "speaker";
        }

        result.put("currentRoute", currentRoute);
        result.put("available", available);
        result.put("speakerEnabled", "speaker".equals(currentRoute));

        // Report device capability only. The WebView's WebRTC AudioRecord
        // session is managed by Chromium; this Capacitor plugin cannot claim
        // that these Android effects are attached to that session.
        result.put("aecHardwareAvailable", AcousticEchoCanceler.isAvailable());
        result.put("noiseSuppressorHardwareAvailable", NoiseSuppressor.isAvailable());
        return result;
    }

    private void publishAudioRoutes() {
        if (callAudioActive) {
            notifyListeners("audioDevicesChanged", buildAudioRoutes());
        }
    }

    private void startAudioDeviceMonitoring() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            audioDeviceCallback != null) return;

        AudioManager manager = getAudioManager();
        if (manager == null) return;

        audioDeviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                publishAudioRoutes();
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                publishAudioRoutes();
            }
        };

        manager.registerAudioDeviceCallback(
            audioDeviceCallback,
            new Handler(Looper.getMainLooper())
        );
    }

    private void stopAudioDeviceMonitoring() {
        if (audioDeviceCallback == null) return;

        AudioManager manager = getAudioManager();
        if (manager != null) {
            manager.unregisterAudioDeviceCallback(audioDeviceCallback);
        }
        audioDeviceCallback = null;
    }

    private boolean matchesAudioRoute(int type, String route) {
        if ("bluetooth".equals(route)) {
            return type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                 type == AudioDeviceInfo.TYPE_BLE_HEADSET);
        }
        if ("wired".equals(route)) {
            return type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                type == AudioDeviceInfo.TYPE_USB_HEADSET;
        }
        if ("earpiece".equals(route)) {
            return type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
        }
        if ("speaker".equals(route)) {
            return type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
        }
        return false;
    }

    @PluginMethod
    public void selectAudioRoute(PluginCall call) {
        String requestedRoute = call.getString("route", "system");
        if (!"bluetooth".equals(requestedRoute) &&
            !"wired".equals(requestedRoute) &&
            !"earpiece".equals(requestedRoute) &&
            !"speaker".equals(requestedRoute) &&
            !"system".equals(requestedRoute)) {
            call.reject("Unsupported audio route.");
            return;
        }

        try {
            AudioManager manager = getAudioManager();
            if (manager == null) {
                call.reject("Android audio service is unavailable.");
                return;
            }

            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            boolean success = false;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if ("system".equals(requestedRoute)) {
                    manager.clearCommunicationDevice();
                    success = true;
                } else {
                    AudioDeviceInfo target = null;
                    for (AudioDeviceInfo device : manager.getAvailableCommunicationDevices()) {
                        if (device.isSink() &&
                            matchesAudioRoute(device.getType(), requestedRoute)) {
                            target = device;
                            break;
                        }
                    }
                    success = target != null &&
                        manager.setCommunicationDevice(target);
                }
            } else {
                // Before Android 12, the platform owns Bluetooth/wired routing.
                // Only the speaker override is directly selectable here.
                if ("speaker".equals(requestedRoute)) {
                    manager.setSpeakerphoneOn(true);
                } else {
                    manager.setSpeakerphoneOn(false);
                }
                success = true;
            }

            JSObject result = new JSObject();
            result.put("success", success);
            result.put("requestedRoute", requestedRoute);
            call.resolve(result);
            publishAudioRoutes();
        } catch (Exception error) {
            call.reject("Could not select the Android call audio route.", error);
        }
    }

    @PluginMethod
    public void getAudioRoutes(PluginCall call) {
        call.resolve(buildAudioRoutes());
    }
`;

const audioManagerAnchor = `    private AudioManager getAudioManager() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext()
                .getSystemService(Context.AUDIO_SERVICE);
        }
        return audioManager;
    }`;

if (!audioPlugin.includes("private JSObject buildAudioRoutes()")) {
  if (!audioPlugin.includes(audioManagerAnchor)) {
    fail("Could not safely locate the native AudioManager helper.");
  }
  audioPlugin = audioPlugin.replace(
    audioManagerAnchor,
    audioManagerAnchor + "\n" + audioRouteHelpers
  );
}

if (audioPlugin.includes('result.put("audioFocusGranted", true);\n            call.resolve(result);')) {
  audioPlugin = audioPlugin.replace(
    'result.put("audioFocusGranted", true);\n            call.resolve(result);',
    'result.put("audioFocusGranted", true);\n            startAudioDeviceMonitoring();\n            publishAudioRoutes();\n            call.resolve(result);'
  );
} else if (!audioPlugin.includes("startAudioDeviceMonitoring();")) {
  fail("Could not start native audio route monitoring.");
}

if (audioPlugin.includes('result.put("route", enabled ? "speaker" : "system");\n            call.resolve(result);')) {
  audioPlugin = audioPlugin.replace(
    'result.put("route", enabled ? "speaker" : "system");\n            call.resolve(result);',
    'result.put("route", enabled ? "speaker" : "system");\n            publishAudioRoutes();\n            call.resolve(result);'
  );
}

const stopMethodAnchor = `    public void stopCallAudio(PluginCall call) {
        try {
            AudioManager manager = getAudioManager();`;

if (audioPlugin.includes(stopMethodAnchor) &&
    !audioPlugin.includes("public void stopCallAudio(PluginCall call) {\n        try {\n            stopAudioDeviceMonitoring();")) {
  audioPlugin = audioPlugin.replace(
    stopMethodAnchor,
    `    public void stopCallAudio(PluginCall call) {
        try {
            stopAudioDeviceMonitoring();
            AudioManager manager = getAudioManager();`
  );
}

write(audioPluginPath, audioPlugin);

if (!audioPlugin.includes('notifyListeners("audioFocusChanged"') ||
    !audioPlugin.includes('notifyListeners("audioDevicesChanged"') ||
    !audioPlugin.includes("public void getAudioRoutes(PluginCall call)")) {
  fail("Native audio focus and route reporting could not be verified.");
}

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
if (!audioPlugin.includes("public void getAudioRoutes(PluginCall call)")) {
  fail("Native audio-route query is missing.");
}
if (!audioPlugin.includes("AcousticEchoCanceler.isAvailable()") ||
    !audioPlugin.includes("NoiseSuppressor.isAvailable()")) {
  fail("Android AEC/NS hardware capability diagnostics are missing.");
}
if (!audioPlugin.includes("public void selectAudioRoute(PluginCall call)")) {
  fail("Native explicit audio-route selection is missing.");
}
if (!audioPlugin.includes('notifyListeners("audioDevicesChanged"')) {
  fail("Native audio-device change notifications are missing.");
}
if (!audioPlugin.includes('notifyListeners("audioFocusChanged"')) {
  fail("Native audio-focus change notifications are missing.");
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
