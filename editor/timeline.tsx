import { createEffect, createMemo, createSignal, flush, For, onSettled, Show, untrack } from "solid-js";
import type { SceneInfo } from "../src/editable.ts";
import { Icon } from "./icon.tsx";
import { limits, type Session, type SoundRun } from "./session.ts";

const stripHeight = 76;
/** Closest zoom, in pixels per frame. */
const closest = 32;
/** The drawn part grows and moves in steps, so that most scrolling draws nothing new. */
const step = 512;
const waveHeight = 44;

/** Seconds between labels, so that they never crowd. */
function interval(pixelsPerSecond: number) {
  return [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * pixelsPerSecond >= 64) ?? 1200;
}
function clock(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}.${pad(frame % fps)}`;
}

/** Sounds share a row unless they play at the same time. */
function rows(sounds: readonly SoundRun[]) {
  const result: SoundRun[][] = [];
  for (const sound of [...sounds].sort((a, b) => a.from - b.from)) {
    const row = result.find((row) => {
      const last = row.at(-1)!;
      return last.from + last.volumes.length <= sound.from;
    });
    if (row) row.push(sound);
    else result.push([sound]);
  }
  return result;
}

/** Minutes and seconds, with tenths only where they are needed. */
function moment(second: number) {
  const rest = +(second % 60).toFixed(1);
  return `${Math.floor(second / 60)}:${rest < 10 ? "0" : ""}${rest}`;
}

/** Transport, ruler, film strip, captions and sound, all on one time scale. */
export function Timeline(props: { session: Session }) {
  const { session } = props;
  const [room, setRoom] = createSignal(0);
  // While a scene is trimmed, the scale holds still so the edge stays under the pointer.
  const [held, setHeld] = createSignal<number>();
  const fps = () => session.config()?.fps ?? 30;
  const total = () => session.config()?.durationInFrames ?? 1;
  // Pixels per frame, or nothing to fit the whole video.
  const [zoom, setZoom] = createSignal<number>();
  const [scrolled, setScrolled] = createSignal(0);
  const fit = () => room() / total();
  const scale = () => held() ?? Math.max(fit(), zoom() ?? 0);
  /** The part worth drawing, in pixels. */
  const from = createMemo(() => (Math.floor(scrolled() / step) - 1) * step);
  const to = createMemo(() => (Math.ceil((scrolled() + room()) / step) + 1) * step);
  const width = () => total() * scale();
  let area!: HTMLDivElement;
  let lanes!: HTMLDivElement;

  onSettled(() => {
    const observer = new ResizeObserver(() => setRoom(area.clientWidth - 40));
    observer.observe(area);
    const stop = session.onStrip(() => session.resizeStrip(untrack(drawn)));
    // Not passive, because it replaces the browser's own page zoom.
    area.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keys);
    return () => {
      area.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keys);
      observer.disconnect();
      stop();
    };
  });
  const drawn = () => ({ height: stripHeight, pixelsPerFrame: scale(), from: from(), to: to() });
  createEffect(drawn, (size) => session.resizeStrip(size));
  // Follow the playhead when it leaves the visible part.
  createEffect(session.frame, (frame) => {
    const x = (frame + 0.5) * untrack(scale);
    const view = untrack(room);
    if (x < area.scrollLeft) area.scrollLeft = Math.max(0, x - view * 0.1);
    else if (x > area.scrollLeft + view) area.scrollLeft = x - view * 0.1;
  });

  /** Zoom and keep one frame in place: the one under `x`, or the playhead. */
  function zoomBy(factor: number, x?: number) {
    const before = untrack(scale);
    const next = Math.min(Math.max(closest, untrack(fit)), before * factor);
    const playhead = (untrack(session.frame) + 0.5) * before - area.scrollLeft;
    const visible = playhead >= 0 && playhead <= untrack(room);
    const anchor = x ?? (visible ? playhead : untrack(room) / 2);
    const at = (area.scrollLeft + anchor) / before;
    setZoom(next <= untrack(fit) ? undefined : next);
    flush();
    area.scrollLeft = at * untrack(scale) - anchor;
  }
  function wheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const { left } = area.getBoundingClientRect();
    zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX - left - 20);
  }
  function keys(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target.closest("input, textarea, select, dialog")) return;
    if (event.key === "+" || event.key === "=") zoomBy(1.5);
    else if (event.key === "-") zoomBy(1 / 1.5);
    else if (event.key === "0") setZoom(undefined);
  }

  const [moving, setMoving] = createSignal<{ id: number; by: number; to: number }>();
  let moved = false;
  /** Drag a scene by its name. A line shows where it will go. */
  function move(event: PointerEvent, scene: SceneInfo, index: number) {
    moved = false;
    if (event.button !== 0 || scene.key === undefined || session.scenes().length < 2) return;
    const start = event.clientX;
    const target = event.currentTarget as HTMLElement;
    drag(
      event,
      (event) => {
        const by = event.clientX - start;
        if (!moved && Math.abs(by) < 5) return;
        moved = true;
        const at = (event.clientX - lanes.getBoundingClientRect().left) / scale();
        const others = session.scenes().filter(({ id }) => id !== scene.id);
        const to = others.filter((other) => {
          const place = session.scenes().indexOf(other);
          return at > (other.start + until(place)) / 2;
        }).length;
        setMoving({ id: scene.id, by, to });
      },
      () => {
        const drop = moving();
        setMoving(undefined);
        if (!drop) return;
        session.select(index);
        session.pause();
        session.move(scene, drop.to);
        target.blur();
      },
      () => setMoving(undefined),
    );
  }
  /** Where the line goes, or nothing when dropping changes nothing. */
  const drop = () => {
    const now = moving();
    if (!now) return;
    const index = session.scenes().findIndex(({ id }) => id === now.id);
    if (now.to === index) return;
    return now.to < index ? session.scenes()[now.to]!.start : until(now.to);
  };

  const frameUnder = (event: PointerEvent) =>
    Math.max(
      0,
      Math.min(total() - 1, Math.floor((event.clientX - lanes.getBoundingClientRect().left) / scale())),
    );
  function drag(
    event: PointerEvent,
    move: (event: PointerEvent) => void,
    end?: () => void,
    cancel = end,
  ) {
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const stop = new AbortController();
    target.addEventListener("pointermove", move, stop);
    target.addEventListener("pointerup", () => (stop.abort(), end?.()), stop);
    target.addEventListener("pointercancel", () => (stop.abort(), cancel?.()), stop);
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
    const last = Math.floor((total() - 1) / fps() / every);
    const spacing = every * fps() * scale();
    const first = Math.max(0, Math.floor(from() / spacing));
    const count = Math.min(last, Math.ceil(to() / spacing)) - first + 1;
    return Array.from({ length: Math.max(0, count) }, (_, i) => +((first + i) * every).toFixed(1)).filter(
      // The last label needs room.
      (second) => second === 0 || second * fps() * scale() < width() - 24,
    );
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
        <div class="zoom">
          <button
            type="button"
            class="icon"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={scale() <= fit()}
            onClick={() => zoomBy(1 / 1.5)}
          >
            <Icon name="minus" />
          </button>
          <button
            type="button"
            class="icon"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={scale() >= Math.max(closest, fit())}
            onClick={() => zoomBy(1.5)}
          >
            <Icon name="plus" />
          </button>
        </div>
      </div>
      <div class="scroll" ref={area} onScroll={() => setScrolled(area.scrollLeft)}>
        <div class="lanes" ref={lanes} style={{ width: `${width()}px` }}>
          <div class="ruler" onPointerDown={scrub}>
            <For each={labels()}>
              {(second) => (
                <span style={{ left: `${second * fps() * scale()}px` }}>
                  {second < 60 ? `${second}s` : moment(second)}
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
                  aria-keyshortcuts={scene().key && "Alt+ArrowLeft Alt+ArrowRight"}
                  title={scene().key && "Drag to move, or press Alt and an arrow key"}
                  class={{ movable: !!scene().key, moving: moving()?.id === scene().id }}
                  onPointerDown={(event) => move(event, scene(), index)}
                  onKeyDown={(event) => {
                    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                    const to = index + (by ?? 0);
                    if (!event.altKey || !by || !scene().key) return;
                    event.preventDefault();
                    if (to < 0 || to >= session.scenes().length) return;
                    const names = event.currentTarget.parentElement!;
                    session.select(index);
                    session.move(scene(), to);
                    names.querySelectorAll("button")[to]?.focus();
                  }}
                  style={{
                    transform:
                      moving()?.id === scene().id ? `translateX(${moving()!.by}px)` : undefined,
                    left: `${scene().start * scale()}px`,
                    width: `${(until(index) - scene().start) * scale()}px`,
                  }}
                  onClick={() => {
                    if (moved) return void (moved = false);
                    session.select(index);
                    session.pause();
                    session.seek(scene().start + scene().overlap);
                  }}
                >
                  <span>{scene().name}</span>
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
          <For each={rows(session.sounds())}>
            {(row) => (
              <div class="wave" style={{ height: `${waveHeight}px` }}>
                <For each={row}>
                  {(sound) => (
                    <Wave sound={sound} fps={fps()} scale={scale()} from={from()} to={to()} />
                  )}
                </For>
              </div>
            )}
          </For>
          <Show when={drop() !== undefined}>
            <div class="drop" style={{ left: `${drop()! * scale()}px` }} />
          </Show>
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
function Wave(props: { sound: SoundRun; fps: number; scale: number; from: number; to: number }) {
  let canvas!: HTMLCanvasElement;
  /** The drawn part, in pixels from the start of this sound. */
  const left = () => Math.max(0, props.from - props.sound.from * props.scale);
  const width = () =>
    Math.max(
      0,
      Math.min(props.sound.volumes.length * props.scale, props.to - props.sound.from * props.scale) -
        left(),
    );
  createEffect(
    () => ({ sound: props.sound, fps: props.fps, scale: props.scale, left: left(), width: width() }),
    ({ sound, fps, scale, left, width }) => {
      let current = true;
      void load(sound.src).then((buffer) => {
        if (!current || !buffer || width === 0) return;
        const ratio = devicePixelRatio;
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = waveHeight * ratio;
        const context = canvas.getContext("2d")!;
        context.fillStyle = getComputedStyle(canvas).color;
        const samples = buffer.getChannelData(0);
        const bar = 2 * ratio;
        const gap = ratio;
        const framesPerPixel = width / canvas.width / scale;
        const sampleAt = (x: number) => {
          const local = sound.from - sound.anchor + left / scale + x * framesPerPixel;
          return Math.floor(
            (sound.trimStart + (local / fps) * sound.playbackRate) * buffer.sampleRate,
          );
        };
        let loudest = 0.05;
        for (let i = 0; i < samples.length; i += 16) loudest = Math.max(loudest, Math.abs(samples[i]!));
        const levels: number[] = [];
        for (let x = 0; x < canvas.width; x += bar + gap) {
          let peak = 0;
          const end = Math.min(samples.length, sampleAt(x + bar + gap));
          for (let i = Math.max(0, sampleAt(x)); i < end; i++)
            peak = Math.max(peak, Math.abs(samples[i]!));
          const volume = sound.volumes[Math.floor(left / scale + x * framesPerPixel)] ?? 0;
          levels.push(peak * Math.min(1, volume));
        }
        levels.forEach((level, i) => {
          const height = Math.max(ratio, Math.min(1, level / loudest) * canvas.height);
          context.fillRect(i * (bar + gap), (canvas.height - height) / 2, bar, height);
        });
      });
      return () => {
        current = false;
      };
    },
  );
  return (
    <canvas
      ref={canvas}
      style={{ left: `${props.sound.from * props.scale + left()}px`, width: `${width()}px` }}
    />
  );
}
