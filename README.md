# myGPT (Vite + React + Electron + OpenAI)

A desktop AI assistant application built with Electron, React, Vite, and the OpenAI API.

## Prerequisites

1. **Node.js**: Make sure you have Node.js installed (v18+ recommended).
2. **Yarn** or **NPM**: Yarn is primarily used in this project.
3. **OpenAI API Key**: You will need an API key from OpenAI.

## Environment Variables

Before starting the app, ensure you have a `.env` file in the root of the project setup with the following variables. (An example of the `.env` provided):

```env
PORT=3000
VITE_API_KEY=sk-proj-...
```

## OpenAI models

| Feature | API | Model |
| --- | --- | --- |
| Typed questions | Responses | `gpt-6-luna` (reasoning `none`, lowest latency) |
| Screenshots | Responses | `gpt-6.1-terra` |
| Memory mode | Conversations + Responses | Same models; context is kept in a Conversation |
| Live voice (Space / mic) | Realtime | `gpt-realtime-2.1` (answers from audio) with `gpt-4o-mini-transcribe` for the on-screen transcript |
| Record & transcribe (K / P) | Audio transcriptions | `gpt-transcribe` |

The Assistants API (assistants and threads) was shut down by OpenAI on August 26, 2026; this app no longer uses it.

### Phone captions

Open **Settings → Client config** to create a new room and QR code. Scan it with the hosted [mygptClient](https://mygpt-captions.web.app) app and tap **Listen**. The phone transcribes with OpenAI and sends the text through Firebase; this window only displays the captions.

### Auto-start voice

Enable **Settings → Auto-start on voice** to skip pressing Space. The app listens locally on the selected audio input and opens a Realtime session as soon as it hears speech. The last 3 seconds of audio are replayed, so the first words aren't lost. The session returns to standby after 60 seconds of silence. No audio is sent to OpenAI while in standby.

## How to Start the App

Follow these steps to run the application in a development environment:

### 1. Install Dependencies

Open a terminal in the project directory and run:

```bash
yarn install
```

_(or `npm install`)_

### 2. Start the Vite React Server

In the same terminal, start the React frontend:

```bash
yarn dev
```

_(or `npm run dev`)_

### 3. Start the Electron App

**Open a second terminal window** in the project directory and run:

```bash
yarn dev:electron
```

_(or `npm run dev:electron`)_

The Electron desktop application will launch and load the React interface!

## Building for Production

To create an executable for your operating system:

```bash
# Build for Mac
yarn dist:mac

# Build for Windows
yarn dist:win

# Build for Linux
yarn dist:linux
```
