// Older browsers without native Vorbis support use a lazy decoder and a
// small queue of Web Audio buffers. A full menu track would need 86 MB of PCM.
export function createMusic() {
  const native = new Audio();
  native.preload = "none";
  if (native.canPlayType('audio/ogg; codecs="vorbis"')) return native;

  let url = "";
  let session: { context: AudioContext; request: AbortController } | undefined;
  const fallback = {
    volume: 1,
    loop: false,
    paused: true,
    set src(next: string) {
      if (session) {
        session.request.abort();
        void session.context.close();
        session = undefined;
      }
      url = next;
      this.paused = true;
    },
    pause() {
      this.paused = true;
      if (session) void session.context.suspend();
    },
    async play() {
      this.paused = false;
      if (!session) {
        const context = new AudioContext();
        const request = new AbortController();
        session = { context, request };
        // A touch may start on pointerdown, before iOS allows playback.
        const unlock = () => {
          if (!this.paused && context.state === "suspended")
            void context.resume();
        };
        for (const event of ["click", "keydown", "touchend"])
          document.addEventListener(event, unlock, { signal: request.signal });
        void stream(context, url, this.volume, this.loop, request.signal).catch(
          (error) => {
            if (request.signal.aborted) return;
            console.warn("Music unavailable", error);
            fallback.src = url;
          },
        );
      }
      await session.context.resume();
    },
  };
  return fallback;
}

async function stream(
  context: AudioContext,
  url: string,
  volume: number,
  loop: boolean,
  signal: AbortSignal,
) {
  const [module, data] = await Promise.all([
    import("@wasm-audio-decoders/ogg-vorbis"),
    fetch(url, { signal }).then(async (response) => {
      if (!response.ok) throw Error("Music HTTP " + response.status);
      return new Uint8Array(await response.arrayBuffer());
    }),
  ]);
  if (signal.aborted) return;
  const gain = context.createGain();
  gain.gain.value = volume;
  gain.connect(context.destination);
  const decoder = new module.OggVorbisDecoder();
  await decoder.ready;
  let next = 0;
  try {
    do {
      // flush() also resets the parser for the next loop.
      const step = 16384;
      for (let offset = 0; ; offset += step) {
        while (!signal.aborted && next - context.currentTime > 1.5)
          await new Promise((resolve) => setTimeout(resolve, 250));
        if (signal.aborted) return;
        const last = offset >= data.length;
        const { samplesDecoded, channelData, sampleRate } = last
          ? await decoder.flush()
          : await decoder.decode(data.subarray(offset, offset + step));
        if (signal.aborted) return;
        if (samplesDecoded) {
          const source = context.createBufferSource();
          const buffer = context.createBuffer(
            channelData.length,
            samplesDecoded,
            sampleRate,
          );
          channelData.forEach((pcm, index) =>
            buffer.getChannelData(index).set(pcm),
          );
          source.buffer = buffer;
          source.connect(gain);
          next = Math.max(next, context.currentTime + 0.03);
          source.start(next);
          next += buffer.duration;
        }
        if (last) break;
      }
    } while (loop && !signal.aborted);
  } finally {
    decoder.free();
  }
}
