const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync } = require("node:fs");
const { createServer } = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const vm = require("node:vm");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { PrismaClient } = require("@prisma/client");

const root = path.resolve(__dirname, "..");
const hash = value => createHash("sha256").update(value).digest("hex");

async function run() {
  const runtime = process.env.META_REVIEW_TEST_POSTGRES_RUNTIME;
  if (!runtime) throw new Error("Set META_REVIEW_TEST_POSTGRES_RUNTIME to an installed embedded-postgres node_modules directory.");
  const { default: Postgres } = await import(pathToFileURL(path.join(runtime, "embedded-postgres/dist/index.js")).href);
  const directory = mkdtempSync(path.join(os.tmpdir(), "inseratai-meta-v2-"));
  const socket = createServer();
  await new Promise((resolve, reject) => { socket.once("error", reject); socket.listen(0, "127.0.0.1", resolve); });
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const password = randomBytes(20).toString("hex");
  const db = new Postgres({
    databaseDir: directory, port, user: "postgres", password, persistent: true,
    postgresFlags: ["-h", "127.0.0.1"], onLog: () => {}, onError: () => {},
  });
  const databaseUrl = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
  const env = {
    DATABASE_URL: databaseUrl, DATABASE_URL_UNPOOLED: databaseUrl,
    SOCIAL_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    META_GRAPH_API_VERSION: "v26.0", META_SOCIAL_ENVIRONMENT: "test",
    META_PUBLISHING_ENABLED: "1", META_IMAGE_PUBLISHING_ENABLED: "1",
    SOCIAL_PUBLISH_WORKER_ENABLED: "1", SOCIAL_PUBLISH_QUEUE_ENABLED: "1",
    SOCIAL_PUBLISH_ACTIVATION_AT: new Date(Date.now() - 60_000).toISOString(),
  };
  await db.initialise();
  await db.start();
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate"], {
      cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], timeout: 50_000,
    });
    const cache = new Map();
    const calls = [];
    const afterTasks = [];
    const origin = "https://review-fixture.test";
    let graphTimeout = false;
    async function fakeGraph(target, init) {
      const url = new URL(target);
      assert.equal(url.origin, "https://graph.facebook.com");
      assert.equal(init.headers.Authorization, "Bearer synthetic-token-a");
      calls.push([init.method, url.pathname]);
      if (url.pathname.endsWith("/photos")) {
        if (graphTimeout) throw Error("Synthetic timeout");
        assert.equal(url.searchParams.get("caption"), "Synthetic listing caption");
        return Response.json({ post_id: "100_101" });
      }
      if (url.pathname.endsWith("/media")) {
        assert.equal(url.searchParams.get("image_url"), "https://fixture.invalid/photo.jpg");
        return Response.json({ id: "201" });
      }
      if (url.pathname.endsWith("/media_publish")) return Response.json({ id: "202" });
      if (url.searchParams.has("status_code") || url.searchParams.get("fields") === "status_code,status") {
        return Response.json({ status_code: "FINISHED" });
      }
      return Response.json({
        permalink: "https://www.instagram.com/p/synthetic/",
        permalink_url: "https://www.facebook.com/synthetic/",
      });
    }
    function load(filename) {
      if (cache.has(filename)) return cache.get(filename);
      const exports = {};
      cache.set(filename, exports);
      const code = ts.transpileModule(readFileSync(filename, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      vm.runInNewContext(code, {
        exports, console, URL, Response, AbortSignal, Buffer, Error, TypeError, setTimeout, fetch: fakeGraph,
        process: { env },
        require(name) {
          if (name === "server-only") return {};
          if (name === "next/server") return { ...require(name), after: task => afterTasks.push(task) };
          if (name === "@/lib/prisma") return { prisma };
          if (name === "@/lib/storage/storage.server") return { createStorageReadUrl: async key => {
            assert.equal(key, "synthetic-a.jpeg");
            return "https://fixture.invalid/photo.jpg";
          } };
          if (name === "@/lib/login-alert.server" || name === "@/lib/user-activity.server") return {};
          if (name.startsWith("@/") || name.startsWith(".")) {
            const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
            return load(base + ".ts");
          }
          return require(name);
        },
      });
      return exports;
    }
    const module = relative => load(path.join(root, relative));
    const credentials = module("lib/social-integrations/social-credential-store.server.ts");
    const connections = module("app/api/social-connections/route.ts");
    const publish = module("app/api/social-publish-jobs/route.ts");
    const dryRun = module("app/api/social-publish-jobs/dry-run/route.ts");
    const disconnect = module("app/api/social-connections/meta/disconnect/route.ts");
    const guard = module("lib/social-integrations/social-publish-activation-guard.server.ts");
    const worker = module("lib/social-integrations/social-publish-worker.server.ts");
    const executor = module("lib/social-integrations/meta-publish-executor.server.ts");
    const users = {};
    for (const [tag, page, ig] of [["a", "100", "200"], ["b", "300", "400"]]) {
      const user = await prisma.user.create({ data: { name: "Synthetic " + tag, email: tag + "@example.test", plan: "pro", emailVerified: true } });
      const token = randomBytes(32).toString("hex");
      await prisma.session.create({ data: { userId: user.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 300_000) } });
      const listing = await prisma.listing.create({ data: { userId: user.id, location: "Synthetic", propertyType: "Wohnung" } });
      const image = await prisma.listingImage.create({ data: {
        listingId: listing.id, url: "https://fixture.invalid/photo.jpg", storageKey: `synthetic-${tag}.jpeg`,
        mimeType: "image/jpeg", sizeBytes: 4000,
      } });
      const own = { userId: user.id, provider: "meta", environment: "test" };
      const facebook = await prisma.socialConnection.create({ data: {
        ...own, channel: "facebook_page", externalAccountId: page, status: "verified",
      } });
      const instagram = await prisma.socialConnection.create({ data: {
        ...own, channel: "instagram_business", externalAccountId: ig, externalParentId: page, status: "verified",
      } });
      const credentialKey = { ...own, externalSubjectId: page };
      await credentials.saveSocialOAuthCredential({ ...credentialKey, accessToken: "synthetic-token-" + tag });
      users[tag] = { user, token, listing, image, facebook, instagram, credentialKey };
    }
    const { a, b } = users;
    const request = (user, route, body) => new NextRequest(origin + route, {
      method: body ? "POST" : "GET",
      headers: { origin, cookie: "inserat_ai_session=" + user.token, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const enqueue = (user, connection, changes = {}) => publish.POST(request(user, "/api/social-publish-jobs", {
      connectionId: connection.id, listingId: user.listing.id, imageId: user.image.id,
      mediaPayload: [{ type: "image" }], confirmed: true, caption: "Synthetic listing caption", ...changes,
    }));
    for (const user of [a, b]) {
      const response = await connections.GET(request(user, "/api/social-connections?environment=test"));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.deepEqual(data.connections.map(c => c.id).sort(), [user.facebook.id, user.instagram.id].sort());
    }
    assert.equal((await enqueue(b, a.facebook)).status, 404);
    assert.equal((await enqueue(a, a.facebook, { listingId: b.listing.id, imageId: b.image.id })).status, 400);
    assert.equal((await enqueue(a, a.facebook, { imageId: b.image.id })).status, 400);
    assert.equal((await enqueue(a, a.facebook, { confirmed: false })).status, 400);
    assert.equal(await prisma.socialPublishJob.count(), 0);
    const stored = await prisma.socialCredential.findMany();
    assert.equal(stored.length, 2);
    assert.ok(stored.every(row => !row.encryptedPayload.includes("synthetic-token")));
    assert.equal(await credentials.getSocialOAuthCredential({ ...a.credentialKey, userId: b.user.id }), null);
    const publishingFlags = ["META_PUBLISHING_ENABLED", "SOCIAL_PUBLISH_WORKER_ENABLED", "SOCIAL_PUBLISH_QUEUE_ENABLED"];
    for (const flag of publishingFlags) env[flag] = "0";
    for (const connection of [a.facebook, a.instagram]) {
      const response = await dryRun.POST(request(a, "/api/social-publish-jobs/dry-run", {
        connectionId: connection.id, listingId: a.listing.id, imageId: a.image.id,
        mediaPayload: [{ type: "image" }], caption: "Synthetic dry run",
      }));
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.readiness.readyForFutureActivation, true);
      assert.equal(result.safety.externalPublishingBlocked, true);
      assert.equal(result.externalNetworkCalls, false);
      assert.equal(result.writesPerformed, false);
    }
    assert.equal(await prisma.socialPublishJob.count(), 0);
    assert.equal(calls.length, 0);
    for (const flag of publishingFlags) env[flag] = "1";
    const pair = await Promise.all([enqueue(a, a.facebook), enqueue(a, a.facebook)]);
    assert.deepEqual(pair.map(response => response.status).sort(), [200, 202]);
    assert.equal((await enqueue(a, a.instagram)).status, 202);
    assert.equal(await prisma.socialPublishJob.count(), 2);
    const bJobs = await publish.GET(request(b, "/api/social-publish-jobs"));
    assert.equal((await bJobs.json()).jobs.length, 0);
    for (const task of afterTasks.splice(0)) await task();
    assert.equal(calls.length, 0);
    const activation = await guard.inspectSocialPublishActivationGuard();
    assert.ok(activation.blockers.some(blocker => blocker.code === "NON_PRODUCTION_JOB"));
    // The following invocation is confined to this synthetic process. Every Graph call is intercepted.
    await worker.runSocialPublishWorker({ workerId: "fixture-worker", execute: executor.executeMetaPublishJob });
    const posts = await prisma.socialPublishJob.findMany({ where: { userId: a.user.id } });
    assert.equal(posts.length, 2);
    assert.ok(posts.every(job => job.status === "published" && job.attemptCount === 1 && job.externalPostUrl));
    assert.deepEqual(posts.map(job => job.externalPostId).sort(), ["100_101", "202"]);
    graphTimeout = true;
    assert.equal((await enqueue(a, a.facebook, { caption: "Synthetic timeout" })).status, 202);
    await worker.runSocialPublishWorker({ workerId: "fixture-worker", execute: executor.executeMetaPublishJob });
    const uncertain = await prisma.socialPublishJob.findFirst({ where: { caption: "Synthetic timeout" } });
    assert.equal(uncertain.providerOperationState, "reconciliation_required");
    const postCalls = calls.filter(([method]) => method === "POST").length;
    await worker.runSocialPublishWorker({ workerId: "fixture-worker", execute: executor.executeMetaPublishJob });
    assert.equal(calls.filter(([method]) => method === "POST").length, postCalls);
    const detach = (user, connection) => disconnect.POST(request(user, "/api/social-connections/meta/disconnect", { connectionId: connection.id }));
    assert.equal((await detach(b, a.facebook)).status, 404);
    assert.equal((await detach(a, a.facebook)).status, 200);
    assert.ok(await credentials.getSocialOAuthCredential(a.credentialKey));
    assert.equal((await detach(a, a.instagram)).status, 200);
    assert.equal(await credentials.getSocialOAuthCredential(a.credentialKey), null);
    assert.ok(await credentials.getSocialOAuthCredential(b.credentialKey));
    console.log("PASS local PostgreSQL: two accounts, real route handlers, owned JPEGs, protected credentials, job deduplication, Facebook and Instagram mock posts, timeout quarantine and shared-token revocation.");
    console.log("BLOCKED deployed test worker: the existing activation guard refuses test-environment jobs.");
  } finally {
    await prisma.$disconnect();
    const pid = Number(readFileSync(path.join(directory, "postmaster.pid"), "utf8").split(/\r?\n/)[0]);
    let deadline;
    try {
      await Promise.race([
        db.stop(),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(Error("PostgreSQL shutdown timed out")), 10_000); }),
      ]);
    } catch (error) {
      // Some Windows runs terminate PostgreSQL without delivering the child exit event.
      let gone = false;
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); } catch (probe) { gone = probe.code === "ESRCH"; }
      }
      if (!gone) throw error;
    } finally {
      clearTimeout(deadline);
    }
  }
}

run().then(() => {
  // Windows can leave inherited taskkill pipes open after the fixture shuts down.
  process.exit(0);
}).catch(error => {
  console.error("Meta Review V2 local fixture failed:", error.message);
  process.exit(1);
});
