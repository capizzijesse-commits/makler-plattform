const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../lib/social-integrations/meta-publish-executor.server.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture({ channel = "instagram_business", format = "image", expiresAt, graphError, imageEnabled = true } = {}) {
  const calls = [];
  const state = {};
  const pageId = "123";
  const accountId = channel === "facebook_page" ? pageId : "456";
  const job = {
    id: "test-job", userId: "customer-a", listingId: "listing-a", connectionId: "connection-a",
    lockedBy: "mock-worker", provider: "meta", channel, environment: "test", externalAccountId: accountId,
    caption: "Synthetic listing", mediaPayload: [format === "image" ? { type: "image", imageId: "image-a" } :
      { type: "video", url: "https://media.example.test/reel.mp4", shareToFeed: false }],
  };
  const accounts = [
    { id: "connection-a", userId: "customer-a", externalAccountId: accountId },
    { id: "connection-b", userId: "customer-b", externalAccountId: "789" },
  ];
  const modules = {
    "server-only": {},
    "./social-publish-provider-gates.server": { isMetaImagePublishingEnabled: () => imageEnabled },
    "./meta-listing-image.server": {
      resolveMetaListingImage: async (user, listing, image) => {
        assert.deepEqual([user, listing, image], ["customer-a", "listing-a", "image-a"]);
        return "https://media.example.test/image.jpg?synthetic=1";
      },
    },
    "@/lib/social-integrations/social-connection-store.server": {
      getSocialConnectionById: async ({ userId, id }) => {
        const account = accounts.find(candidate => candidate.userId === userId && candidate.id === id);
        return account && { ...account, channel, provider: "meta", status: "verified", environment: "test", externalParentId: pageId };
      },
    },
    "@/lib/social-integrations/social-credential-store.server": {
      getSocialOAuthCredential: async input => {
        assert.equal(input.userId, "customer-a");
        assert.equal(input.externalSubjectId, pageId);
        assert.equal(input.environment, "test");
        return { accessToken: "synthetic-page-token", expiresAt };
      },
    },
    "@/lib/social-integrations/social-publish-job-store.server": {
      setSocialPublishProviderOperation: async input => {
        assert.equal(input.workerId, job.lockedBy);
        state.providerOperationId = input.operationId;
        state.providerOperationType = input.operationType;
        state.providerOperationState = input.operationState;
        if (input.externalPostId !== undefined) state.externalPostId = input.externalPostId;
        return { count: 1 };
      },
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, URL, AbortSignal, setTimeout,
    require: name => { assert.ok(name in modules, name); return modules[name]; },
    process: { env: { META_PUBLISHING_ENABLED: "1", META_GRAPH_API_VERSION: "v26.0" } },
    fetch: async (url, options) => {
      assert.equal(url.hostname, "graph.facebook.com");
      assert.equal(options.headers.Authorization, "Bearer synthetic-page-token");
      calls.push({ url, method: options.method });
      if (options.method === "POST" && graphError) {
        if (graphError === "timeout") throw new Error("Mock timeout");
        return Response.json({ error: { code: graphError } }, { status: 400 });
      }
      if (url.pathname.endsWith("/photos")) {
        assert.equal(state.providerOperationState, "publish_requested");
        return Response.json({ id: "198", post_id: "123_198" });
      }
      if (url.pathname.endsWith("/media")) return Response.json({ id: "321" });
      if (url.pathname.endsWith("/media_publish")) {
        assert.equal(state.providerOperationState, "publish_requested");
        return Response.json({ id: "654" });
      }
      if (url.searchParams.get("fields") === "status_code,status") return Response.json({ status_code: "FINISHED" });
      return Response.json({ permalink: "https://www.instagram.com/p/fixture/", permalink_url: "https://www.facebook.com/fixture/" });
    },
  });
  return { calls, job, state, run: (overrides = {}) => exports.executeMetaPublishJob({ ...job, ...overrides }) };
}

test("Facebook publishes one owned photo and resumes without another POST", async () => {
  const f = fixture({ channel: "facebook_page" });
  const result = await f.run();
  assert.equal(result.externalPostId, "123_198");
  assert.equal(result.externalPostUrl, "https://www.facebook.com/fixture/");
  assert.equal(f.calls[0].url.searchParams.get("caption"), f.job.caption);
  assert.equal(f.calls[0].url.searchParams.get("url"), "https://media.example.test/image.jpg?synthetic=1");
  assert.equal((await f.run(f.state)).externalPostId, "123_198");
  assert.equal(f.calls.filter(call => call.method === "POST").length, 1);
});

test("Instagram image and Reel keep distinct container formats and resume states", async () => {
  for (const format of ["image", "video"]) {
    const f = fixture({ format, imageEnabled: format === "image" });
    const result = await f.run();
    assert.equal(result.externalPostId, "654");
    assert.equal(result.externalPostUrl, "https://www.instagram.com/p/fixture/");
    const params = f.calls[0].url.searchParams;
    assert.equal(params.has("image_url"), format === "image");
    assert.equal(params.get("media_type"), format === "video" ? "REELS" : null);
    if (format === "video") assert.equal(params.get("share_to_feed"), "false");
    await f.run(f.state);
    assert.equal(f.calls.filter(call => call.method === "POST").length, 2);
  }
});

test("disabled images, expired credentials and foreign connections make no Graph calls", async () => {
  const disabled = fixture({ imageEnabled: false });
  await assert.rejects(disabled.run(), { code: "META_IMAGE_PUBLISHING_DISABLED" });
  const expired = fixture({ expiresAt: "2000-01-01" });
  await assert.rejects(expired.run(), { code: "META_CREDENTIAL_EXPIRED" });
  const foreign = fixture();
  await assert.rejects(foreign.run({ userId: "customer-b" }), { code: "META_CONNECTION_NOT_FOUND" });
  await assert.rejects(foreign.run({ connectionId: "connection-b" }), { code: "META_CONNECTION_NOT_FOUND" });
  assert.equal(disabled.calls.length + expired.calls.length + foreign.calls.length, 0);
});

test("Meta permission and token errors cannot mark a photo as published", async () => {
  for (const channel of ["facebook_page", "instagram_business"]) {
    for (const [graphError, code] of [[200, "META_PERMISSION_REQUIRED"], [190, "META_CREDENTIAL_EXPIRED"]]) {
      const f = fixture({ channel, graphError });
      await assert.rejects(f.run(), { code });
      assert.notEqual(f.state.providerOperationState, "media_published");
    }
  }
});

test("Facebook timeout is quarantined and never repeats the photo POST", async () => {
  const f = fixture({ channel: "facebook_page", graphError: "timeout" });
  await assert.rejects(f.run(), { code: "META_FB_RECONCILIATION_REQUIRED" });
  assert.equal(f.state.providerOperationState, "reconciliation_required");
  await assert.rejects(f.run(f.state), { code: "META_FB_RECONCILIATION_REQUIRED" });
  assert.equal(f.calls.filter(call => call.method === "POST").length, 1);
});

test("review OAuth requests the approved callback and only adds the Facebook write scope with image publishing enabled", () => {
  const source = fs.readFileSync(path.join(__dirname, "../lib/social-integrations/meta-oauth.server.ts"), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const redirectUri = "https://makler-plattform-env-meta-review-capizzijesse-commits-projects.vercel.app/api/social-connections/meta/oauth/callback";
  for (const imageEnabled of [true, false]) {
    const exports = {};
    vm.runInNewContext(compiled, {
      exports, URL,
      require: name => name === "server-only" ? {} : { isMetaImagePublishingEnabled: () => imageEnabled },
    });
    const url = new URL(exports.buildMetaAuthorizeUrl({
      config: { graphVersion: "v26.0", appId: "4539723592971723", redirectUri },
      state: "synthetic-review-state",
    }));
    assert.equal(url.origin, "https://www.facebook.com");
    assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
    assert.equal(url.searchParams.get("state"), "synthetic-review-state");
    const expected = ["pages_show_list", "pages_read_engagement", "instagram_basic", "instagram_content_publish"];
    if (imageEnabled) expected.push("pages_manage_posts");
    assert.deepEqual(url.searchParams.get("scope").split(","), expected);
  }
});
