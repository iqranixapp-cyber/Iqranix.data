
const ALLOWED_ORIGIN = "https://iqranixapp-cyber.github.io";

export default {
  async fetch(request, env) {
    const headers = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Cache-Control": "no-store",
      "Content-Type": "application/json"
    };

    const respond = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });

    if (request.method === "GET") {
      return respond({ status: "IQRANIX TURN service online" });
    }

    if (request.headers.get("Origin") !== ALLOWED_ORIGIN) {
      return respond({ error: "Origin not allowed" }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== "POST") {
      return respond({ error: "Method not allowed" }, 405);
    }

    const required = [
      "FIREBASE_API_KEY",
      "FIREBASE_PROJECT_ID",
      "TURN_KEY_ID",
      "TURN_KEY_API_TOKEN"
    ];

    for (const key of required) {
      if (!env[key]) {
        return respond({ error: "Missing configuration: " + key }, 500);
      }
    }

    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.startsWith("Bearer ")
      ? authorization.substring(7)
      : "";

    if (!token) {
      return respond({ error: "Authentication required" }, 401);
    }

    try {
      const firebaseResponse = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
          encodeURIComponent(env.FIREBASE_API_KEY),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: token })
        }
      );

      const firebaseData = await firebaseResponse.json();
      const account = firebaseData.users?.[0];

      if (!firebaseResponse.ok || !account || account.disabled) {
        return respond({ error: "Firebase authentication failed" }, 401);
      }

      const turnResponse = await fetch(
        "https://rtc.live.cloudflare.com/v1/turn/keys/" +
          encodeURIComponent(env.TURN_KEY_ID) +
          "/credentials/generate-ice-servers",
        {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + env.TURN_KEY_API_TOKEN,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ ttl: 3600 })
        }
      );

      const turnData = await turnResponse.json();

      if (!turnResponse.ok || !turnData.iceServers) {
        return respond({
          error: "TURN generation failed",
          status: turnResponse.status
        }, 502);
      }

      return respond({
        iceServers: turnData.iceServers,
        expiresIn: 3600
      });

    } catch (error) {
      return respond({ error: "Service unavailable" }, 500);
    }
  }
};
