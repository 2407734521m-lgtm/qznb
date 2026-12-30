// Re-checks the batch-2 login verdicts (see music/BATCH2_LOGIN_VERDICT.md).
//
// Live probes: YouTube Music search must still answer, and the player endpoint
// must still return UNPLAYABLE with zero playable formats (no poToken can be
// minted from a Worker, so playback stays impossible on the web build).
// Static checks: the pinned Folia source must still mark ytm / spotify /
// fnmusic desktop-only, Apple Music native-host-only, and must still hide
// runtime-unavailable providers from the login list while keeping the
// Navidrome settings rows available on the web.
//
// Exit 0: every verdict still holds. Exit 1: a verdict no longer holds —
// that is the signal to reopen the affected platform. Exit 2: the live
// probes could not run (network error) — inconclusive, not a pass.
// Not wired into CI: the live probes depend on YouTube's live answers.
// Run manually with Node 24: node music/scripts/verify-batch2-conditions.mjs
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FOLIA = join(ROOT, "music", "folia");

const results = [];
const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

// The public WEB_REMIX client key embedded in YouTube's own web client.
// It identifies the client, not an account; it is not a secret.
const INNERTUBE_KEY = "AIzaSyC9XL3ZjWddXya6zsXcP8T8FvJ8vXf5p2";
const BASE = "https://music.youtube.com/youtubei/v1";
const HEADERS = {
    "Content-Type": "application/json",
    "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
};
const clientContext = {
    context: {
        client: {
            clientName: "WEB_REMIX",
            clientVersion: "1.20240101.00.00",
            hl: "en",
            gl: "US",
        },
    },
};

const post = async (path, body, timeoutMs = 30000) => {
    const res = await fetch(`${BASE}${path}?key=${INNERTUBE_KEY}&prettyPrint=false`, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, json: await res.json() };
};

const read = (rel) => readFileSync(join(FOLIA, rel), "utf8");

// --- Live probes: YouTube Music ------------------------------------------
let liveOk = true;
try {
    const search = await post("/search", { ...clientContext, query: "周杰伦 晴天" });
    const ids = JSON.stringify(search.json).match(/"videoId":"([A-Za-z0-9_-]{11})"/g) || [];
    check("ytm search answers", search.status === 200 && ids.length > 0, `HTTP ${search.status}, ${ids.length} videoId hits`);
    if (search.status !== 200 || ids.length === 0) liveOk = false;

    const videoId = (ids[0] || "").match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1] || "DYptgVvkVLQ";
    const player = await post("/player", {
        ...clientContext,
        videoId,
        playbackContext: {
            contentPlaybackContext: {
                vis: 0, splay: false, autoplay: true,
                autonavState: "STATE_OFF", html5Preference: "HTML5_PREF_WANTS", lact: 0,
            },
        },
    });
    const playability = player.json?.playabilityStatus?.status;
    const formats = [
        ...(player.json?.streamingData?.formats || []),
        ...(player.json?.streamingData?.adaptiveFormats || []),
    ];
    const stillBlocked = player.status === 200 && playability === "UNPLAYABLE" && formats.length === 0;
    check(
        "ytm player still unplayable without poToken",
        stillBlocked,
        `HTTP ${player.status}, playability=${playability}, formats=${formats.length} (videoId ${videoId})`,
    );
    if (!stillBlocked) liveOk = false;
} catch (error) {
    console.log(`INCONCLUSIVE  live YouTube Music probes could not run — ${error.message}`);
    process.exit(2);
}

// --- Static checks: pinned Folia source ----------------------------------
if (!existsSync(join(FOLIA, "src/services/onlineMusic/UPSTREAMS.md"))) {
    console.log("INCONCLUSIVE  music/folia submodule is not checked out — run: git submodule update --init music/folia");
    process.exit(2);
}
const upstreams = read("src/services/onlineMusic/UPSTREAMS.md");
check("upstream: ytm desktop-only", upstreams.includes("YouTube Music（`ytm`，仅桌面端）"));
check("upstream: spotify desktop-only", upstreams.includes("Spotify（`spotify`，仅桌面端）"));
check("upstream: fnmusic desktop-only", upstreams.includes("飞牛音乐（`fnmusic`，仅桌面端）"));
check("upstream: apple music native-host-only", upstreams.includes("Apple Music（`appleMusic`）原生宿主"));

const platformRows = read("src/components/login/platformRows.ts");
check(
    "web login list hides runtime-unavailable providers",
    platformRows.includes("provider.availability.reason !== 'runtime-unavailable'"),
);

const options = read("src/components/modal/settings/pages/integration/options.ts");
const navidromeLines = options.split("\n").filter((line) => line.includes("navidrome"));
const navidromeElectronOnly = navidromeLines.some((line) => line.includes("electronOnly"));
check(
    "navidrome settings rows exist and are not electronOnly",
    navidromeLines.length >= 3 && !navidromeElectronOnly,
    `${navidromeLines.length} navidrome option lines`,
);
const navidromeRows = read("src/components/modal/settings/pages/integration/NavidromeRows.tsx");
check(
    "navidrome rows ask for server url + username + password",
    navidromeRows.includes("navidrome.serverUrl") &&
        navidromeRows.includes("navidromeUsername") &&
        navidromeRows.includes("navidromePassword"),
);

// --- Verdict ---------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
if (failed.length > 0) {
    console.log(`\n${failed.length} check(s) no longer hold — a batch-2 blocker may have lifted; reopen the affected platform (see BATCH2_LOGIN_VERDICT.md).`);
    process.exit(1);
}
console.log(`\nAll ${results.length} checks hold (live probes ${liveOk ? "ran" : "skipped"}) — batch-2 verdicts unchanged.`);
