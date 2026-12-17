const feedRoot = "https://raw.githubusercontent.com/hasan-99/LABBAYK/labbayk-android-ota/android";
const responseHeaders = {
  "expo-protocol-version": "1",
  "expo-sfv-version": "0",
  "cache-control": "private, max-age=60",
};

const noUpdate = () => new Response(null, { status: 204, headers: responseHeaders });

Deno.serve(async (request) => {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const headers = request.headers;
  const runtime = headers.get("expo-runtime-version") ?? "";
  if (headers.get("expo-platform") !== "android" ||
      headers.get("expo-protocol-version") !== "1" ||
      !/^\d+\.\d+\.\d+-apk\.\d+$/.test(runtime)) return noUpdate();

  try {
    const upstream = await fetch(`${feedRoot}/${runtime}.json`, {
      signal: AbortSignal.timeout(4500),
      redirect: "error",
    });
    if (upstream.status === 404) return noUpdate();
    if (!upstream.ok) throw new Error("Update feed unavailable");
    const envelope = await upstream.json();
    if (typeof envelope.manifest !== "string" ||
        typeof envelope.signature !== "string" ||
        !/^[A-Za-z0-9+/]{342}==?$/.test(envelope.signature)) {
      throw new Error("Invalid update envelope");
    }
    const manifest = JSON.parse(envelope.manifest);
    if (manifest.runtimeVersion !== runtime || manifest.id === headers.get("expo-current-update-id")) {
      return noUpdate();
    }
    return new Response(envelope.manifest, {
      headers: {
        ...responseHeaders,
        "content-type": "application/expo+json",
        "expo-signature": `sig=:${envelope.signature}:, keyid="main", alg="rsa-v1_5-sha256"`,
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
});
