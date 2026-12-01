
const APP_ORIGIN = "https://iqranixapp-cyber.github.io";

const GOOGLE_KEYS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

function json(data, status = 200, cors = true) {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  };

  if (cors) {
    headers["Access-Control-Allow-Origin"] = APP_ORIGIN;
    headers["Vary"] = "Origin";
  }

  return new Response(JSON.stringify(data), { status, headers });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);

  return Uint8Array.from(
    atob(padded),
    character => character.charCodeAt(0)
  );
}

async function verifyFirebaseToken(token, projectId) {
  const parts = token.split(".");

  if (parts.length !== 3) {
    throw new Error("Invalid token");
  }

  const header = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(parts[0]))
  );

  const claims = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(parts[1]))
  );

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Invalid token algorithm");
  }

  const keysResponse = await fetch(GOOGLE_KEYS_URL, {
    cf: { cacheTtl: 3600 }
  });

  if (!keysResponse.ok) {
    throw new Error("Signing keys unavailable");
  }

  const keyData = await keysResponse.json();
  const jwk = keyData.keys?.find(key => key.kid === header.kid);

  if (!jwk) {
    throw new Error("Unknown signing key");
  }

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    },
    false,
    ["verify"]
  );

  const validSignature = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );

  if (!validSignature) {
    throw new Error("Invalid signature");
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    claims.aud !== projectId ||
    claims.iss !== "https://securetoken.google.com/" + projectId ||
    typeof claims.sub !== "string" ||
    claims.sub.length === 0 ||
    claims.sub.length > 128 ||
    !Number.isFinite(claims.exp) ||
    !Number.isFinite(claims.iat) ||
    !Number.isFinite(claims.auth_time) ||
    claims.exp <= now ||
    claims.iat > now + 60 ||
    claims.auth_time > now + 60
  ) {
    throw new Error("Invalid token claims");
  }

  return claims;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");

    if (request.method === "GET") {
      return json(
        { status: "IQRANIX TURN service ready" },
        200,
        false
      );
    }

    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) {
        return new Response(null, { status: 403 });
      }

      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": APP_ORIGIN,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    if (origin !== APP_ORIGIN) {
      return json({ error: "Origin not allowed" }, 403);
    }

    const required = [
      "FIREBASE_PROJECT_ID",
      "FIREBASE_API_KEY",
      "TURN_KEY_ID",
      "TURN_KEY_API_TOKEN"
    ];

    for (const name of required) {
      if (!env[name]) {
        return json(
          { error: "Server configuration incomplete" },
          500
        );
      }
    }

    const authorization =
      request.headers.get("Authorization") || "";

    const token = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!token || token.length > 10000) {
      return json({ error: "Authentication required" }, 401);
    }

    try {
      const claims = await verifyFirebaseToken(
        token,
        env.FIREBASE_PROJECT_ID
      );

      const accountResponse = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
          encodeURIComponent(env.FIREBASE_API_KEY),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ idToken: token })
        }
      );

      if (!accountResponse.ok) {
        return json(
          { error: "Firebase account verification failed" },
          401
        );
      }

      const accountData = await accountResponse.json();
      const account = accountData.users?.[0];

      if (
        !account ||
        account.disabled ||
        account.localId !== claims.sub
      ) {
        return json(
          { error: "Account is not authorised" },
          401
        );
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

      const turnText = await turnResponse.text();

      let turnData = {};

      try {
        turnData = JSON.parse(turnText);
      } catch {
        turnData = {};
      }

      if (!turnResponse.ok || !turnData.iceServers) {
        const errors = Array.isArray(turnData.errors)
          ? turnData.errors.map(item => ({
              code: item.code,
              message: item.message
            }))
          : [];

        console.error(
          "Cloudflare TURN error:",
          JSON.stringify({
            status: turnResponse.status,
            errors
          })
        );

        return json({
          error: "TURN credential generation failed",
          cloudflareStatus: turnResponse.status,
          details: errors
        }, 502);
      }

      return json({
        iceServers: turnData.iceServers,
        expiresIn: 3600
      });

    } catch (error) {
      console.error("Worker verification error:", error.message);

      return json(
        { error: "Authentication or service verification failed" },
        401
      );
    }
  }
};
