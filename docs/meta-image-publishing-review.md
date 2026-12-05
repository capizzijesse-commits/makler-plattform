# Meta image publishing review

Tracks [issue #4](https://github.com/capizzijesse-commits/makler-plattform/issues/4). The legal release remains in [draft PR #3](https://github.com/capizzijesse-commits/makler-plattform/pull/3).

## Reviewer walkthrough

1. Open the private Vercel share URL in a fresh browser and sign in with the dedicated Inserat AI Pro review account. Supply the time-limited URL and the account access through the approved private reviewer workflow.
2. Open Social Media Studio → Kanäle. Select **Facebook verbinden** or **Instagram verbinden**. Both buttons use Facebook Login. Approve the dedicated Facebook Page and its linked Instagram professional account. Verify the return to Social Media Studio and check both account labels.
3. Open a synthetic listing from the cockpit in Social Media Studio. Choose Facebook, then choose one stored JPEG image of up to 8 MB and review the caption. Choose the authorised Page, then use **Auf Facebook veröffentlichen** and confirm. Follow the job status and open the returned post link if available.
4. Repeat on Instagram with the second synthetic listing and the authorised professional account. The selected image goes to the feed. The Reel flow uses a separate video container.
5. Use **Trennen** only on a connection set aside for revocation testing. The app cancels pending jobs for that channel and keeps a shared Page token while another connection uses it. Revocation in Meta's own settings remains a separate action.

Steps 3 and 4 above describe the authorised provider test. For a no-post review, keep queue, worker and publishing gates off and use the authenticated same-origin `POST /api/social-publish-jobs/dry-run`. Send the owned connection ID, synthetic listing ID, stored JPEG image ID, caption and `mediaPayload: [{ "type": "image" }]`. Expect a valid image and `writesPerformed: false`, `externalNetworkCalls: false`. The dry run checks the local credential's presence. Meta grants, token validity, media download and actual publication require separate provider verification.

## Before testing with external accounts

- Register the exact HTTPS callback used by the isolated build in app `4539723592971723`. The established review callback is `https://makler-plattform-env-meta-review-capizzijesse-commits-projects.vercel.app/api/social-connections/meta/oauth/callback`. Confirm the build uses this URL and the test environment before starting.
- Verify Advanced Access in the app dashboard for `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic` and `instagram_content_publish`, with the Page and Instagram professional account authorised for the test. Confirm Business Verification and any Tech Provider Access Verification required for this app's third-party business assets.
- Confirm the public privacy and deletion instructions URLs after approval of the legal release. Test the private reviewer link in a fresh browser with no Vercel login and the dedicated review account. Associate the OAuth/asset selection and the two existing publication videos with their respective permissions.
- For an explicitly authorised provider test, scope `META_IMAGE_PUBLISHING_ENABLED` to the intended protected review environment with its existing queue, worker and Meta gates. Leave the new image gate off elsewhere. Review footage, approved provider access and production availability are separate evidence.

## Evidence and known limits

- Historical commit `d0ea6e5` contained Facebook text publishing and rejected media. The previously inspected review deployment was CLI-sourced and returned no Git SHA. The existing successful photo videos have no verified mapping to a commit from this repository.
- Image jobs use the existing queue and owned connections. After confirmation, the guarded worker attempts only the new immediate job for the requesting customer. The ordinary worker can recover queued work. The server resolves the R2 URL just before sending it to Meta. Repeating an identical request for the same account, listing, image and caption reuses the existing job. Check an ambiguous provider result before attempting another publication.
- Meta must be able to fetch the signed JPEG and return the media ID. A permalink lookup is best effort. Story access and external customer Reel approval remain outside this image release.
- No live provider calls are required by the mock tests in `tests/meta-image-publishing.test.cjs`. Tenant isolation in those tests is simulated. An isolated two-account browser and database test is still required.

Official references [Facebook Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/), [Meta permission reference](https://developers.facebook.com/documentation/development/permissions), [Meta App Review](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide).
