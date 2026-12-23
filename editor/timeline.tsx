import { createEffect, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { SceneInfo } from "../src/editable.ts";
import { Icon } from "./icon.tsx";
import { limits, type Session, type SoundRun } from "./session.ts";

const stripHeight = 76;
const waveHeight = 44;

/** Seconds between labels, so that they never crowd. */
function interval(pixelsPerSecond: number) {
  return [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * pixelsPerSecond >= 64) ?? 1200;
}
function clock(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}.${pad(frame % fps)}`;
}

/** Transport, ruler, film strip, captions and sound, all on one time scale. */
export function Timeline(props: { session: Session }) {
  const { session } = props;
  const [room, setRoom] = createSignal(0);
  // While a scene is trimmed, the scale holds still so the edge stays under the pointer.
  const [held, setHeld] = createSignal<number>();
  const fps = () => session.config()?.fps ?? 30;
  const total = () => session.config()?.durationInFrames ?? 1;
  const scale = () => held() ?? room() / total();
  const width = () => total() * scale();
  let area!: HTMLDivElement;
  let lanes!: HTMLDivElement;

  onSettled(() => {
    const observer = new ResizeObserver(() => setRoom(area.clientWidth - 40));
    observer.observe(area);
    const stop = session.onStrip(() =>
      session.resizeStrip({ height: stripHeight, pixelsPerFrame: untrack(scale) }),
    );
    return () => {
      observer.disconnect();
      stop();
    };
  });
  createEffect(scale, (pixelsPerFrame) =>
    session.resizeStrip({ height: stripHeight, pixelsPerFrame }),
  );

  const frameUnder = (event: PointerEvent) =>
    Math.max(
      0,
      Math.min(total() - 1, Math.floor((event.clientX - lanes.getBoundingClientRect().left) / scale())),
    );
  function drag(event: PointerEvent, move: (event: PointerEvent) => void, end?: () => void) {
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const stop = new AbortController();
    target.addEventListener("pointermove", move, stop);
    for (const name of ["pointerup", "pointercancel"] as const)
      target.addEventListener(name, () => (stop.abort(), end?.()), stop);
  }
  function scrub(event: PointerEvent) {
    if (event.button !== 0) return;
    session.pause();
    const go = (event: PointerEvent) => session.seek(frameUnder(event));
    go(event);
    const at = frameUnder(event);
    const index = session.scenes().findLastIndex((scene) => scene.start <= at);
    if (index >= 0) session.select(index);
    drag(event, go);
  }
  function trim(event: PointerEvent, scene: SceneInfo, index: number) {
    if (event.button !== 0) return;
    event.stopPropagation();
    session.select(index);
    session.pause();
    setHeld(scale());
    const start = event.clientX;
    const { durationInFrames } = scene;
    const { shortest } = limits(session.scenes(), index);
    drag(
      event,
      (event) => {
        const frames = Math.round((event.clientX - start) / scale());
        session.setTiming(scene, "durationInFrames", Math.max(shortest, durationInFrames + frames));
      },
      () => {
        setHeld(undefined);
        session.commit();
      },
    );
  }

  const labels = () => {
    const every = interval(fps() * scale());
    return Array.from({ length: Math.floor((total() - 1) / fps() / every) + 1 }, (_, i) => i * every);
  };
  /** A scene's place on the strip: until the next one starts. */
  const until = (index: number) => session.scenes()[index + 1]?.start ?? total();

  return (
    <section class="timeline" aria-label="Timeline">
      <div class="transport">
        <button
          type="button"
          class="play"
          aria-label={session.playing() ? "Pause" : "Play"}
          onClick={() => session.toggle()}
        >
          <Icon name={session.playing() ? "pause" : "play"} />
        </button>
        <p class="time">{clock(session.frame(), fps())}</p>
        <p class="time quiet">{clock(total(), fps())}</p>
        <span class="space" />
        <p class="quiet">{`Frame ${session.frame()}`}</p>
      </div>
      <div class="scroll" ref={area}>
        <div class="lanes" ref={lanes} style={{ width: `${width()}px` }}>
          <div class="ruler" onPointerDown={scrub}>
            <For each={labels()}>
              {(second) => (
                <span style={{ left: `${second * fps() * scale()}px` }}>
                  {second < 60 ? `${second}s` : clock(second * fps(), fps()).slice(0, 5)}
                </span>
              )}
            </For>
          </div>
          <div class="names">
            <For each={session.scenes()} keyed={false}>
              {(scene, index) => (
                <button
                  type="button"
                  aria-pressed={session.selected() === index ? "true" : "false"}
                  style={{
                    left: `${scene().start * scale()}px`,
                    width: `${(until(index) - scene().start) * scale()}px`,
                  }}
                  onClick={() => {
                    session.select(index);
                    session.pause();
                    session.seek(scene().start + scene().overlap);
                  }}
                >
                  {scene().name}
                </button>
              )}
            </For>
          </div>
          <div class="strip" style={{ height: `${stripHeight}px` }} onPointerDown={scrub}>
            <iframe name="strip" title="Film strip" src="/" tabindex="-1" />
            <For each={session.scenes()} keyed={false}>
              {(scene, index) => (
                <>
                  <Show when={index > 0}>
                    <i class="cut" style={{ left: `${scene().start * scale()}px` }} />
                  </Show>
                  <Show when={scene().overlap > 0}>
                    <svg
                      class="transition"
                      viewBox="0 0 1 1"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      style={{
                        left: `${scene().start * scale()}px`,
                        width: `${scene().overlap * scale()}px`,
                      }}
                    >
                      <path d="M0 0H1L0 1Z" />
                    </svg>
                  </Show>
                  <Show when={session.selected() === index}>
                    <i
                      class="selection"
                      style={{
                        left: `${scene().start * scale()}px`,
                        width: `${(until(index) - scene().start) * scale()}px`,
                      }}
                    />
                  </Show>
                  <Show when={scene().key !== undefined}>
                    <i
                      class="trim"
                      title="Drag to change the length"
                      style={{ left: `${until(index) * scale()}px` }}
                      onPointerDown={(event) => trim(event, scene(), index)}
                    />
                  </Show>
                </>
              )}
            </For>
          </div>
          <Show when={session.captions().length > 0}>
            <div class="captions">
              <For each={session.captions()}>
                {(caption) => (
                  <button
                    type="button"
                    title={caption.text}
                    style={{
                      left: `${caption.from * scale()}px`,
                      width: `${(caption.to - caption.from) * scale()}px`,
                    }}
                    onClick={() => {
                      session.pause();
                      session.seek(Math.ceil(caption.from));
                    }}
                  >
                    {caption.text}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <For each={session.sounds()}>
            {(sound) => <Wave sound={sound} fps={fps()} scale={scale()} />}
          </For>
          <div class="playhead" style={{ left: `${(session.frame() + 0.5) * scale()}px` }} />
        </div>
      </div>
    </section>
  );
}

const decoded = new Map<string, Promise<AudioBuffer | undefined>>();
function load(src: string) {
  let sound = decoded.get(src);
  if (!sound) {
    sound = fetch(src)
      .then((response) => response.arrayBuffer())
      .then((data) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(data))
      .catch(() => undefined); // A clip without sound has nothing to draw.
    decoded.set(src, sound);
  }
  return sound;
}

/** The sound's own shape, at the volume it plays, so fades are visible. */
function Wave(props: { sound: SoundRun; fps: number; scale: number }) {
  let canvas!: HTMLCanvasElement;
  const width = () => props.sound.volumes.length * props.scale;
  createEffect(
    () => ({ sound: props.sound, fps: props.fps, scale: props.scale, width: width() }),
    ({ sound, fps, scale, width }) => {
      let current = true;
      void load(sound.src).then((buffer) => {
        if (!current || !buffer) return;
        const ratio = devicePixelRatio;
        canvas.width = Math.min(16000, Math.max(1, Math.round(width * ratio)));
        canvas.height = waveHeight * ratio;
        const context = canvas.getContext("2d")!;
        context.fillStyle = getComputedStyle(canvas).color;
        const samples = buffer.getChannelData(0);
        const bar = 2 * ratio;
        const gap = ratio;
        const framesPerPixel = width / canvas.width / scale;
        const sampleAt = (x: number) => {
          const local = sound.from - sound.anchor + x * framesPerPixel;
          return Math.floor(
            (sound.trimStart + (local / fps) * sound.playbackRate) * buffer.sampleRate,
          );
        };
        const levels: number[] = [];
        for (let x = 0; x < canvas.width; x += bar + gap) {
          let peak = 0;
          const end = Math.min(samples.length, sampleAt(x + bar + gap));
          for (let i = Math.max(0, sampleAt(x)); i < end; i++)
            peak = Math.max(peak, Math.abs(samples[i]!));
          const volume = sound.volumes[Math.floor(x * framesPerPixel)] ?? 0;
          levels.push(peak * Math.min(1, volume));
        }
        const loudest = Math.max(...levels, 0.05);
        levels.forEach((level, i) => {
          const height = Math.max(ratio, (level / loudest) * canvas.height);
          context.fillRect(i * (bar + gap), (canvas.height - height) / 2, bar, height);
        });
      });
      return () => {
        current = false;
      };
    },
  );
  return (
    <div class="wave" style={{ height: `${waveHeight}px` }}>
      <canvas
        ref={canvas}
        style={{ left: `${props.sound.from * props.scale}px`, width: `${width()}px` }}
      />
    </div>
  );
}
