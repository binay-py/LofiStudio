# Lofi Loop Studio

Make a lofi beat, or loop your own track without a click, then stretch it into a 1, 3 or 10 hour mix.

**[Open the studio](https://lofi-loop-studio.pages.dev)**. Free, no account needed.

<img src="lofi-loop-site-src/studio-preview.jpg" width="100%" alt="The studio: beat maker on the left, the loop on the screen">

- Exports MP3, or MP4 ready for YouTube
- Rain and other background sounds to mix in
- Runs in your browser, so your audio stays on your computer

## Code

| Folder | What it is |
|---|---|
| `lofi-loop-studio` | The app, also a Chrome extension |
| `lofi-loop-site-src` | The front page, and the script that builds the website |
| `lofi-loop-studio-web` | The built website. Don't edit it by hand |
| `lofi-loop-license-server` | License keys and sign-in, in plain Node.js |

```sh
node lofi-loop-site-src/build-web.js       # build the website
node lofi-loop-license-server/test.js      # test the license server
```

Pro isn't on sale yet.

## Credits

[lamejs](https://github.com/zhuker/lamejs), [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer). Their licenses are in the app folder.
