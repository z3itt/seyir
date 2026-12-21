# Seyir

**Work in progress.** Seyir is a Linux desktop assistant I started building so I could ask questions while playing Palworld without constantly switching out of the game.

The idea is simple. I open a crafting recipe, share my screen, and ask, “Where can I find the material I’m missing?” Seyir can see the recipe, look things up on the web, and answer out loud while I keep playing.

A little floating character reacts to both voices. Hover over it to mute the mic, start or stop screen sharing, or end the call. You can also type messages and revisit past chats in the main window.

## Try it

You'll need Linux, Node.js 22.12 or later, npm, and a [Google AI Studio API key](https://aistudio.google.com/apikey).

```sh
npm ci
npm start
```

Enter your key under **Settings → Gemini connection** or set `GEMINI_API_KEY` in your shell before starting the app. Choose **Share your screen** and select the screen or window you want Seyir to see.

Seyir uses Electron, React, and Gemini Live. Screen sharing and the overlay can behave differently across Linux desktops, especially in fullscreen games. On Wayland, screen sharing needs PipeWire and a working desktop portal. The native overlay uses Python 3, GTK 3, PyGObject, and Pycairo on X11 or XWayland.

## Privacy

Your microphone audio and frames from the screen you share go to Gemini during a call. Chat history stays on your computer, but relevant messages can be sent to Gemini when you resume a chat or search past conversations.

## License

Seyir is licensed under the GNU General Public License, version 3 or (at your option) any later version (`GPL-3.0-or-later`). See [LICENSE](./LICENSE) for the full text.
