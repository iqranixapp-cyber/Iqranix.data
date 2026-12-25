/* IQRANIX — route native call notification actions into the LiveKit page.
   The notification receiver persists the action before launching the app.
   Pages that already load messages-livekit.js handle the action themselves. */
(() => {
    "use strict";

    let checking = false;
    let routed = false;
    let attempts = 0;
    const maxAttempts = 80;

    async function checkPendingCall() {
        if (checking || routed || attempts >= maxAttempts) return;
        attempts += 1;

        const bridge = window.Capacitor?.Plugins?.IqranixCallBridge;
        if (!bridge || typeof bridge.getPendingCallAction !== "function") return;

        checking = true;
        try {
            const result = await bridge.getPendingCallAction();
            if (
                result?.pending === true &&
                typeof result.callId === "string" &&
                ["answer", "decline"].includes(result.action)
            ) {
                routed = true;
                const target = new URL("./messages.html", window.location.href);
                target.searchParams.set("iqranixCallId", result.callId);
                target.searchParams.set("iqranixCallAction", result.action);
                window.location.replace(target.toString());
                return;
            }

            // Inline replies are kept in native preferences until the target
            // Messages/Groups page consumes them after Firebase authentication.
            if (typeof bridge.peekPendingMessageReply === "function") {
                const reply = await bridge.peekPendingMessageReply();
                if (reply?.pending === true) {
                    routed = true;
                    const isGroup = typeof reply.groupId === "string" && reply.groupId.length > 0;
                    const target = new URL(isGroup ? "./group.html" : "./messages.html", window.location.href);
                    target.searchParams.set("iqranixNotificationReply", "1");
                    if (isGroup) target.searchParams.set("iqranixGroupId", reply.groupId);
                    else target.searchParams.set("iqranixConversationId", reply.conversationId || "");
                    window.location.replace(target.toString());
                }
            }
        } catch (error) {
            console.warn("[IQRANIX] Could not inspect pending call action:", error);
        } finally {
            checking = false;
        }
    }

    checkPendingCall();
    const timer = window.setInterval(() => {
        checkPendingCall();
        if (routed || attempts >= maxAttempts) window.clearInterval(timer);
    }, 500);

    window.addEventListener("focus", checkPendingCall);
    window.addEventListener("pageshow", checkPendingCall);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") checkPendingCall();
    });
})();
