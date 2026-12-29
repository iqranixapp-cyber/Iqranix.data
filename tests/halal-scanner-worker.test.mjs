import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../halal-scanner-worker.js", import.meta.url),
  "utf8"
);
const { default: worker } = await import(
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
);

const APP_ORIGIN = "https://iqranixapp-cyber.github.io";
const originalFetch = globalThis.fetch;
const originalConsoleError = console.error;

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.error = originalConsoleError;
});

function makeRequest(path, origin = APP_ORIGIN, method = "GET") {
  return new Request("https://scanner.example" + path, {
    method,
    headers: origin ? { Origin: origin } : {}
  });
}

test("scanner rejects unapproved origins before upstream requests", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("Unexpected upstream request");
  };

  const response = await worker.fetch(
    makeRequest("/product/12345678", "https://attacker.example"),
    {}
  );

  assert.equal(response.status, 403);
  assert.equal(calls, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("scanner rejects malformed barcode paths before upstream requests", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("Unexpected upstream request");
  };

  const response = await worker.fetch(makeRequest("/product/not-a-barcode"), {});
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test("scanner only requests allowlisted hosts and bounds upstream requests", async () => {
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls += 1;
    assert.match(String(url), /^https:\/\/world\.(openfoodfacts|openbeautyfacts|openpetfoodfacts|openproductsfacts)\.org\//);
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(options.signal.aborted === false);
    return new Response(JSON.stringify({
      status: 1,
      product: { product_name: "Test Product" }
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  const response = await worker.fetch(makeRequest("/product/12345678"), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.found, true);
  assert.equal(data.code, "12345678");
  assert.equal(data.product.product_name, "Test Product");
  assert.equal(calls, 1);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
});

test("scanner ignores oversized upstream responses", async () => {
  globalThis.fetch = async () => new Response(
    JSON.stringify({ status: 1, product: { product_name: "Oversized" } }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "1000001"
      }
    }
  );

  const response = await worker.fetch(makeRequest("/product/12345678"), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.found, false);
});

test("scanner does not parse non-JSON upstream responses", async () => {
  globalThis.fetch = async () => new Response("<html>not json</html>", {
    status: 200,
    headers: { "Content-Type": "text/html" }
  });

  const response = await worker.fetch(makeRequest("/product/12345678"), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.found, false);
});
