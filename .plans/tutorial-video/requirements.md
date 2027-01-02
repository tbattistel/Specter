# Requirements

## R1: Show Specter in use

**User story:** As a developer who has never seen Specter, I want to watch someone use it from idea to running tasks, so that I understand what it does before installing it.

### Acceptance criteria

- **R1.1** THE SYSTEM SHALL show, in this order, typing `/make-plan`, submitting the start page, answering an interview question, the finished plan, and running tasks.
- **R1.2** WHILE a step is on screen THE SYSTEM SHALL show a caption of at most 8 words that says what is happening.
- **R1.3** WHEN the user clicks or types in the video THE SYSTEM SHALL show a visible cursor moving to that place first.
- **R1.4** WHEN the last step ends THE SYSTEM SHALL show an end card with the Specter name, its one-line description and the repository address.
- **R1.5** THE SYSTEM SHALL show the real Specter pages, not mock-ups of them.

## R2: Deliver a file that is ready to post

**User story:** As the maintainer, I want one small standard video file, so that I can post it anywhere without converting it.

### Acceptance criteria

- **R2.1** THE SYSTEM SHALL produce an MP4 file with H.264 video in the yuv420p pixel format.
- **R2.2** THE SYSTEM SHALL produce video that is exactly 1280×720 pixels.
- **R2.3** THE SYSTEM SHALL produce a video that is at most 30 seconds long.
- **R2.4** THE SYSTEM SHALL keep personal details, access tokens and local file paths out of every frame.
- **R2.5** THE SYSTEM SHALL make the story understandable with the sound off.

## R3: Make the video again when the UI changes

**User story:** As the maintainer, I want to re-record the video with one command, so that it doesn't go out of date as the pages change.

### Acceptance criteria

- **R3.1** WHEN the maintainer runs `npm run promo` after a build THE SYSTEM SHALL record the whole video and write the MP4 without manual steps.
- **R3.2** IF the recording is longer than 30 seconds, has the wrong size or has the wrong format THEN THE SYSTEM SHALL exit with an error that names the failed check.
- **R3.3** IF a page element the script needs is missing THEN THE SYSTEM SHALL stop and name the scene that failed.

## R4: Add a voiceover and music

**User story:** As a viewer with the sound on, I want a voice to explain each step over quiet music, so that the video is easy to follow and feels finished.

### Acceptance criteria

- **R4.1** WHILE a scene is on screen THE SYSTEM SHALL play the voiceover line for that scene, and the line SHALL end before the scene does.
- **R4.2** WHILE the voiceover is speaking THE SYSTEM SHALL play the music more quietly than the voice.
- **R4.3** WHEN the video ends THE SYSTEM SHALL fade the music out.
- **R4.4** THE SYSTEM SHALL use only music and voices whose licence allows a public promotional video, and the repo SHALL record the source and licence of each.
- **R4.5** THE SYSTEM SHALL store the sound as AAC audio in the MP4.
- **R4.6** WHEN the maintainer runs `npm run promo:voice` THE SYSTEM SHALL generate every voiceover line on the local computer, without an account or a paid service.
