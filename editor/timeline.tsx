import { createEffect, createMemo, createSignal, flush, For, onSettled, Show, untrack } from "solid-js";
import type { SceneInfo } from "../src/editable.ts";
import type { Picture } from "../src/editor-stage.tsx";
import { fileName } from "./browser.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { clock, IconButton, Pictures } from "./parts.tsx";
import { limits, type Session, type SoundRun } from "./session.ts";

const nameHeight = 24;
const stripHeight = 56;
const waveHeight = 44;
/** Room before the first frame, so the playhead's flag fits. */
const inset = 14;
/** Closest zoom, in pixels per frame. */
const closest = 32;
/** The drawn part grows and moves in steps, so that most scrolling draws nothing new. */
const step = 512;
/** Pixels within which a dragged edge jumps to something. */
const reach = 6;

/** Seconds between labels, so that they never crowd. */
function interval(pixelsPerSecond: number) {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((seconds) => seconds * pixelsPerSecond >= 72) ?? 1200;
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

/** Scenes, captions and sounds as tracks on one time scale. */
export function Timeline(props: { session: Session }) {
  const { session } = props;
  const [room, setRoom] = createSignal(0);
  // While a scene is trimmed, the scale holds still so the edge stays under the pointer.
  const [held, setHeld] = createSignal<number>();
  const fps = () => session.config()?.fps ?? 30;
  const total = () => session.config()?.durationInFrames ?? 1;
  const ratio = () => (session.config()?.width ?? 16) / (session.config()?.height ?? 9);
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
  let heads!: HTMLDivElement;
  let lanes!: HTMLDivElement;

  onSettled(() => {
    const measure = () => setRoom(Math.max(1, area.clientWidth - heads.offsetWidth - inset * 2));
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(heads);
    // Not passive, because it replaces the browser's own page zoom.
    area.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keys);
    return () => {
      area.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keys);
      observer.disconnect();
    };
  });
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
    zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX - left - heads.offsetWidth - inset);
  }
  function keys(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target.closest("input, textarea, select, dialog, [popover]")) return;
    if (event.key === "+" || event.key === "=") zoomBy(1.5);
    else if (event.key === "-") zoomBy(1 / 1.5);
    else if (event.key === "0") setZoom(undefined);
  }

  /** A scene's place on the track: until the next one starts. */
  const until = (index: number) => session.scenes()[index + 1]?.start ?? total();
  const [moving, setMoving] = createSignal<{ id: number; by: number; to: number }>();
  /** Where each scene is drawn. While one is dragged, the others make room for it. */
  const places = createMemo(() => {
    const all = session.scenes().map((scene, index) => ({
      id: scene.id,
      x: scene.start * scale(),
      width: (until(index) - scene.start) * scale(),
      slot: scene.start * scale(),
    }));
    const drag = moving();
    const dragged = drag && all.find(({ id }) => id === drag.id);
    if (!dragged) return all;
    const order = all.filter((place) => place !== dragged);
    order.splice(drag.to, 0, dragged);
    let x = 0;
    for (const place of order) {
      place.slot = x;
      place.x = place === dragged ? place.x + drag.by : x;
      x += place.width;
    }
    return all;
  });
  const pictures = createMemo(() => {
    const drag = moving();
    const wide = Math.round(stripHeight * ratio());
    const list: Picture[] = [];
    if (!(room() > 1) || !(wide > 0)) return list;
    session.scenes().forEach((scene, index) => {
      const place = places()[index]!;
      const first = Math.max(0, Math.floor((from() - place.x) / wide));
      const end = Math.min(Math.ceil(place.width / wide), Math.ceil((to() - place.x) / wide));
      for (let i = first; i < end; i++)
        list.push({
          id: `${scene.id}.${i}`,
          frame: Math.min(until(index) - 1, scene.start + ((i + 0.5) * wide) / scale()),
          x: place.x + i * wide,
          y: 0,
          width: Math.min(wide, place.width - i * wide),
          height: stripHeight,
          glide: drag && drag.id !== scene.id,
        });
    });
    return list;
  });

  let moved = false;
  /** Drag a scene by its name. */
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
        const to = session.scenes().filter((other, place) => {
          return other.id !== scene.id && at > (other.start + until(place)) / 2;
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

  const frameUnder = (event: PointerEvent) => {
    const x = event.clientX - lanes.getBoundingClientRect().left;
    return Math.max(0, Math.min(total() - 1, Math.floor(x / scale())));
  };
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
  const [snapped, setSnapped] = createSignal<number>();
  function trim(event: PointerEvent, scene: SceneInfo, index: number) {
    if (event.button !== 0) return;
    event.stopPropagation();
    session.select(index);
    session.pause();
    setHeld(scale());
    const start = event.clientX;
    const { durationInFrames } = scene;
    const edge = until(index);
    const { shortest } = limits(session.scenes(), index);
    // Line up with the playhead, a caption or a sound.
    const targets = [
      session.frame(),
      ...session.captions().flatMap(({ from, to }) => [Math.round(from), Math.round(to)]),
      ...session.sounds().flatMap(({ from, volumes }) => [from, from + volumes.length]),
    ];
    drag(
      event,
      (event) => {
        const wanted = edge + (event.clientX - start) / scale();
        const near = targets.find((at) => Math.abs(at - wanted) * scale() <= reach);
        const length = durationInFrames + (near ?? Math.round(wanted)) - edge;
        setSnapped(near !== undefined && length >= shortest ? near : undefined);
        session.setTiming(scene, "durationInFrames", Math.max(shortest, length));
      },
      () => {
        setSnapped(undefined);
        setHeld(undefined);
        session.commit();
      },
    );
  }

  const every = () => interval(fps() * scale());
  const labels = () => {
    const spacing = every() * fps() * scale();
    const last = Math.floor((total() - 1) / fps() / every());
    const first = Math.max(0, Math.floor(from() / spacing));
    const count = Math.min(last, Math.ceil(to() / spacing)) - first + 1;
    return Array.from({ length: Math.max(0, count) }, (_, i) => {
      return +((first + i) * every()).toFixed(1);
    }).filter((second) => second === 0 || second * fps() * scale() < width() - 32);
  };
  const [hover, setHover] = createSignal<number>();
  const x = (frame: number) => `translateX(${(frame + 0.5) * scale()}px)`;
  const soundRows = createMemo(() => rows(session.sounds()));

  return (
    <section class="timeline panel" aria-label="Timeline">
      <div class="scroll" ref={area} onScroll={() => setScrolled(area.scrollLeft)}>
        <div class="heads" ref={heads}>
          <div class="zoom">
            <IconButton
              icon="minus"
              label="Zoom out"
              keys="−"
              disabled={scale() <= fit()}
              onClick={() => zoomBy(1 / 1.5)}
            />
            <IconButton
              icon="plus"
              label="Zoom in"
              keys="+"
              disabled={scale() >= Math.max(closest, fit())}
              onClick={() => zoomBy(1.5)}
            />
            <IconButton
              icon="fit"
              label="Fit the whole video"
              keys="0"
              disabled={scale() <= fit()}
              onClick={() => setZoom(undefined)}
            />
          </div>
          <Head icon="film" name="Scenes" height={nameHeight + stripHeight} />
          <Show when={session.captions().length > 0}>
            <Head icon="captions" name="Captions" height={28} />
          </Show>
          <For each={soundRows()} keyed={false}>
            {(_, index) => (
              <Head
                icon="wave"
                name={soundRows().length > 1 ? `Sound ${index + 1}` : "Sound"}
                height={waveHeight}
              />
            )}
          </For>
        </div>
        <div
          class={["lanes", { sorting: moving() !== undefined }]}
          ref={lanes}
          style={{ width: `${width()}px`, margin: `0 ${inset}px` }}
          onPointerMove={(event) =>
            setHover(event.pointerType === "mouse" && !event.buttons ? frameUnder(event) : undefined)
          }
          onPointerLeave={() => setHover(undefined)}
        >
          <div
            class="ruler"
            style={{ "--major": `${every() * fps() * scale()}px` }}
            onPointerDown={scrub}
          >
            <For each={labels()}>
              {(second) => (
                <span style={{ left: `${second * fps() * scale()}px` }}>{moment(second)}</span>
              )}
            </For>
          </div>
          <div class="track">
            <Show when={moving()}>
              {(drag) => {
                const slot = () => places().find(({ id }) => id === drag().id);
                return (
                  <i
                    class="drop"
                    style={{ left: `${slot()?.slot ?? 0}px`, width: `${slot()?.width ?? 0}px` }}
                  />
                );
              }}
            </Show>
            <div class="names" style={{ height: `${nameHeight}px` }}>
              <For each={session.scenes()} keyed={false}>
                {(scene, index) => (
                  <button
                    type="button"
                    aria-pressed={session.selected() === index ? "true" : "false"}
                    aria-keyshortcuts={scene().key && "Alt+ArrowLeft Alt+ArrowRight"}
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
                      left: `${places()[index]?.x ?? 0}px`,
                      width: `${places()[index]?.width ?? 0}px`,
                    }}
                    onClick={() => (moved ? (moved = false) : session.open(index))}
                  >
                    <span>{scene().name}</span>
                  </button>
                )}
              </For>
            </div>
            <div class="strip" style={{ height: `${stripHeight}px` }} onPointerDown={scrub}>
              <Pictures session={session} name="strip" list={pictures} />
              <For each={session.scenes()} keyed={false}>
                {(scene, index) => (
                  <>
                    <Show when={scene().overlap > 0 && !moving()}>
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
                        <path class="dim" d="M0 0H1L0 1Z" />
                        <path class="edge" d="M1 0L0 1" />
                      </svg>
                    </Show>
                    <Show when={scene().key !== undefined && !moving()}>
                      <i
                        class={["trim", { active: session.selected() === index }]}
                        style={{ left: `${until(index) * scale()}px` }}
                        onPointerDown={(event) => trim(event, scene(), index)}
                      />
                    </Show>
                  </>
                )}
              </For>
            </div>
            <For each={session.scenes()} keyed={false}>
              {(scene, index) => (
                <i
                  class={[
                    "frame",
                    {
                      selected: session.selected() === index,
                      moving: moving()?.id === scene().id,
                    },
                  ]}
                  style={{
                    left: `${places()[index]?.x ?? 0}px`,
                    width: `${places()[index]?.width ?? 0}px`,
                  }}
                />
              )}
            </For>
          </div>
          <Show when={session.captions().length > 0}>
            <div class="captions">
              <For each={session.captions()}>
                {(caption) => (
                  <button
                    type="button"
                    data-tip={caption.text}
                    style={{
                      left: `${caption.from * scale()}px`,
                      width: `${(caption.to - caption.from) * scale()}px`,
                    }}
                    onClick={() => {
                      session.pause();
                      session.seek(Math.ceil(caption.from));
                    }}
                  >
                    <span>{caption.text}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>
          <For each={soundRows()}>
            {(row) => (
              <div class="wave" style={{ height: `${waveHeight}px` }} onPointerDown={scrub}>
                <For each={row}>
                  {(sound) => (
                    <Wave sound={sound} fps={fps()} scale={scale()} from={from()} to={to()} />
                  )}
                </For>
              </div>
            )}
          </For>
          <Show when={snapped() !== undefined}>
            <i class="snap" style={{ left: `${snapped()! * scale()}px` }} />
          </Show>
          <Show when={hover() !== undefined && !moving()}>
            <i class="ghost" style={{ transform: x(hover()!) }}>
              <b>{clock(hover()!, fps())}</b>
            </i>
          </Show>
          <i class="playhead" style={{ transform: x(session.frame()) }}>
            <svg viewBox="0 0 13 16" width="13" height="16" aria-hidden="true">
              <path d="M2.500 0h8A2.500 2.500 0 0 1 13 2.500v6a2.500 2.500 0 0 1-.800 1.800L6.500 16 .800 10.300A2.500 2.500 0 0 1 0 8.500v-6A2.500 2.500 0 0 1 2.500 0Z" />
            </svg>
          </i>
        </div>
      </div>
    </section>
  );
}

function Head(props: { icon: IconName; name: string; height: number }) {
  return (
    <div class="head" style={{ height: `${props.height}px` }}>
      <Icon name={props.icon} />
      <span>{props.name}</span>
    </div>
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
    <div
      class="clip"
      style={{
        left: `${props.sound.from * props.scale}px`,
        width: `${props.sound.volumes.length * props.scale}px`,
      }}
    >
      <canvas ref={canvas} style={{ left: `${left()}px`, width: `${width()}px` }} />
      <Show when={props.sound.volumes.length * props.scale > 96}>
        <span>{fileName(props.sound.src)}</span>
      </Show>
    </div>
  );
}
