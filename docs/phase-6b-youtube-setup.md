# Phase 6b: connect a YouTube channel (automatic video uploads)

Do this after the Google backend works and Facebook (phase-6-facebook-setup.md) is understood.
Repeat Part C and D for each brand: every brand has its own channel and its own token.
Google changes screens often. If one looks different, send Claude a screenshot.

**Safety:** the client secret and refresh tokens are passwords. They go only into Apps Script Script properties.

## How uploads work

The video is a file in the brand's own Google Drive folder. In Approvals you choose it for the YouTube post
(only that brand's videos are offered). After approval, the cloud job uploads it to that brand's channel at the
chosen time. Limits: videos up to 100 MB, one video upload per 5-minute run, 100 uploads per day (YouTube's limit).

## Part A. Update the backend

Replace Code.gs with the new `backend/Code.gs` (keep your two values at the top), run `setup`, then
Deploy > Manage deployments > New version.

## Part B. One OAuth client for uploads (once)

1. console.cloud.google.com, use the SAME project as your sign-in client (no billing needed).
2. APIs and Services > Library > enable **YouTube Data API v3**.
3. APIs and Services > Credentials > Create credentials > OAuth client ID > type **Web application**.
   Under Authorized redirect URIs add `https://developers.google.com/oauthplayground`. Create. Copy the
   Client ID and Client secret.
4. In Apps Script > Project Settings > Script properties add `YT_CLIENT_ID` and `YT_CLIENT_SECRET`.
5. OAuth consent screen (Audience): set the publishing status to **In production**. If it stays in
   "Testing", Google expires refresh tokens after about 7 days and uploads would stop. An unverified app shows a
   warning screen when YOU sign in; that is fine for your own channels (click Advanced, continue).

## Part C. A token for each channel

1. Open https://developers.google.com/oauthplayground . Click the gear, tick **Use your own OAuth credentials**,
   paste the Client ID and secret.
2. In the scope box enter both:
   `https://www.googleapis.com/auth/youtube.upload` and `https://www.googleapis.com/auth/youtube.readonly`.
   Press Authorize APIs and sign in with the Google account that OWNS the brand's channel (choose the brand
   channel if asked).
3. Press **Exchange authorization code for tokens**. Copy the **Refresh token**.
4. Find the channel ID: YouTube Studio > Settings > Channel > Advanced settings (starts with `UC`).

## Part D. Connect in BrandPilot

1. More > Social Accounts > the brand > YouTube channel > paste the channel ID > Add.
2. Copy the `TOKEN_ACCT_...` name it shows. Add it as a script property with the refresh token as the value.
3. Press **Check connection**. You should see the channel name and "Connected".
4. Approvals > pick the video on the YouTube post > Approve. Automatic publishing must be ON.

## Good to know

- First test: set `YOUTUBE_PRIVACY: 'private'` at the top of Code.gs, deploy a new version, upload one video, look at
  it in YouTube Studio, then switch back to `'public'`.
- Google's docs say videos from unverified API projects are not forced to private. Confirm with your first real upload.
- If the connection drops during the very last part of an upload, BrandPilot cannot know if YouTube
  kept the video. It shows "Check needed" and never uploads twice. Look in YouTube Studio and tell it what happened.
- Upload failures before the final part are safe and are retried (up to 3 times).
