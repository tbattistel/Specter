# Design

A new script, `npm run promo`, plays a short scripted story in a real browser against the real Specter server and saves it as a 720p MP4. It reuses the scripted agent from the end-to-end tests, so the pages are real but the timing is the same on every run. Nobody appears on camera: a drawn cursor and typing show someone using it. Captions are added over the page, and ffmpeg mixes in a voiceover and music and encodes the result. The video can be recorded again whenever the UI changes.

## Risks

- Thirty seconds is tight for five steps and a voiceover, so the script is limited to about 60 words and small text may be hard to read at 720p.
- Screen capture can drop frames on a busy computer, which would make the cursor look jerky.
- The video goes out of date when the UI changes, until someone records it again.

## Assumptions

- The Kokoro voice sounds natural enough for a promo. If it doesn't, single lines can be replaced with recordings.
- Simple music composed by a script is good enough, so there is no track to license.
- ffmpeg and the voice library are installed with `npm run promo:setup`, because adding them to `package.json` would slow down every install and CI run.

```mermaid
flowchart LR
  S[record.ts: scenes] --> F[FakeAgent]
  F -->|specter CLI| V[Specter server]
  S -->|Playwright| B[Chromium 1280x720]
  V -->|live updates| B
  O[overlay.ts: cursor and captions] --> B
  B -->|timestamped frames| E[encode.ts: ffmpeg]
  A[Voiceover lines and music] --> E
  E --> M[specter-promo.mp4]
  M --> C[check.ts: size, length, format]
```

## Tell the story in six scenes

The video follows one feature, dark mode for a settings page, from idea to running tasks. It uses the `examples/feature-dark-mode` plan, so the content on screen is realistic and already in the repo. The times below add up to 28.5 seconds, which leaves 1.5 seconds spare.

| Scene | On screen                                                      | Caption                            | Seconds |
| ----- | -------------------------------------------------------------- | ---------------------------------- | ------- |
| 1     | A terminal-style chat where `/make-plan add dark mode` is typed | Start with an idea                 | 4       |
| 2     | The start page is filled in and **Start Plan** is clicked       | Choose how much you decide         | 4.5     |
| 3     | A question card appears and an answer is clicked                | Your agent asks. You choose.       | 5       |
| 4     | The Requirements, Design and Tasks tabs are opened in turn      | Get a full plan, live              | 5.5     |
| 5     | **Run** is clicked and tasks turn to done                       | Run the tasks with your agent      | 5       |
| 6     | End card                                                        | Name, description and repo address | 4.5     |

## Record the real pages with the scripted agent

The recording uses the same pieces as the end-to-end tests, so it shows the product as it is. `FakeAgent` in `test/e2e/agent.ts` creates a temporary repo, calls the built `specter` CLI and writes plan files the way a coding agent would. `test/mock-acp-agent.mjs` stands in for the coding agent when tasks run, with a short delay so each task is visible.

The new code goes in `test/promo/`, which the existing type check already covers:

- `record.ts` runs the scenes in order and stops with the scene's name if one fails.
- `overlay.ts` adds the cursor, click ripple, captions, terminal scene and end card to the page. It uses the colours and fonts in `web/src/theme.css`. It is never part of the product.
- `capture.ts` saves what the page shows, and `encode.ts` turns it into an MP4.
- `check.ts` checks the finished file.

Scene 1 is the only part that isn't a Specter page. It is a simple drawn terminal, so the video doesn't copy the look of any particular agent's app.

## Capture frames and encode them with ffmpeg

Playwright's built-in recorder saves low-bitrate WebM, which makes small text blurry. Instead, the script takes frames from Chromium's screencast at 1280×720 with their timestamps. ffmpeg then writes them at a steady 30 frames per second as H.264, yuv420p, with the index at the start of the file so it plays while it downloads.

ffmpeg comes from the `ffmpeg-static` package, which `npm run promo:setup` installs without saving it to `package.json`. The browser itself is scaled by 1.25, so small text is readable at 720p. The output goes to `promo/specter-promo.mp4`, in a new folder that git ignores. It stays out of `dist/` because everything there is published to npm.

## Mix the voiceover and music under the scenes

Each scene has one short voiceover line, kept in a script file next to its caption so the two stay in step. The whole script is about 60 words, which is a comfortable speaking pace for 28 seconds. Every line is a separate audio file, so one line can be replaced without redoing the rest.

ffmpeg places each line at the start of its scene, lowers the music while the voice speaks, and fades the music out under the end card. The sound is saved as AAC. The captions stay, because many people watch with the sound off.

The voice files go in `test/promo/audio/`, with a `LICENSES.md` that names their source and licence. The music is composed by `music.ts` each time the video is made, so it needs no file and no licence. The script stops if a line is longer than its scene.

## Generate the voice on this computer

The voice comes from Kokoro, a free text-to-speech model with an Apache 2.0 licence, so there is no account, no cost and no text sent to a service. A separate command, `npm run promo:voice`, reads the script file and writes one audio file per line. It downloads the model the first time it runs.

The audio files are committed, so `npm run promo` doesn't need the model and gives the same voice every time. The voice command only has to run again when the script changes.

## Keep private details out of the frames

The video is public, so nothing personal may appear in it. Only the page is captured, without an address bar, so the access token in the URL never shows. The temporary repo has a neutral name, and the recording uses its own `SPECTER_HOME`, so no real settings or plans appear.

## Deliver only the MP4

This work ends with the finished file. Where to post it isn't decided, so adding it to the README, a release or a social post is left out. A 16:9 MP4 with captions works in all of those places without changes.

## Check the result and report failures

The script checks its own output, so a bad recording can't be mistaken for a good one. `check.ts` reads the finished file and fails with a clear message if it is longer than 30 seconds, isn't 1280×720, isn't H.264 in yuv420p, or has no AAC sound. If a scene can't find an element within its time limit, the script stops, names the scene and removes its temporary files.

A person still has to watch the video before it is posted, because a script can't judge pace or readability.

## Follow the repo's task rules

`AGENTS.md` keeps the task list in GitHub issues, so this work needs an issue before it starts. One issue under the v0.1.0 epic covers it, and the pull request closes that issue. The tasks in this plan are the steps inside it.
