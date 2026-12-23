import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { SceneInfo } from "../src/editable.ts";
import { Icon } from "./icon.tsx";
import { clock, Pictures, seconds, Segments } from "./parts.tsx";
import type { Session } from "./session.ts";

const rowHeight = 80;
const picture = { width: 112, height: 63 };

/** What the video is made of: its scenes, its captions and its sounds. */
export function Browser(props: { session: Session }) {
  const { session } = props;
  const [tab, setTab] = createSignal<"scenes" | "captions" | "sounds">("scenes");
  const fps = () => session.config()?.fps ?? 30;
  return (
    <nav class="browser panel" aria-label="Contents">
      <Segments
        label="Contents"
        value={tab()}
        options={[
          { value: "scenes", label: "Scenes" },
          { value: "captions", label: "Captions" },
          { value: "sounds", label: "Sounds" },
        ]}
        onChange={setTab}
      />
      <div class="contents">
        <Switch>
          <Match when={tab() === "scenes"}>
            <Scenes session={session} fps={fps()} />
          </Match>
          <Match when={tab() === "captions"}>
            <Show
              when={session.captions().length > 0}
              fallback={
                <Empty
                  icon="captions"
                  title="No captions"
                  text="Add <Captions> to the video, and its lines appear here."
                />
              }
            >
              <For each={session.captions()}>
                {(caption) => (
                  <button
                    type="button"
                    class="line"
                    aria-current={
                      session.frame() >= Math.ceil(caption.from) && session.frame() < caption.to
                        ? "true"
                        : undefined
                    }
                    onClick={() => (session.pause(), session.seek(Math.ceil(caption.from)))}
                  >
                    <span>{clock(Math.ceil(caption.from), fps())}</span>
                    {caption.text}
                  </button>
                )}
              </For>
            </Show>
          </Match>
          <Match when={tab() === "sounds"}>
            <Show
              when={session.sounds().length > 0}
              fallback={
                <Empty
                  icon="wave"
                  title="No sounds"
                  text="Add <Sound> to the video, and it appears here."
                />
              }
            >
              <For each={session.sounds()}>
                {(sound) => (
                  <button
                    type="button"
                    class="line"
                    onClick={() => (session.pause(), session.seek(sound.from))}
                  >
                    <span>{clock(sound.from, fps())}</span>
                    <b>{fileName(sound.src)}</b>
                    <small>{seconds(sound.volumes.length, fps())}</small>
                  </button>
                )}
              </For>
            </Show>
          </Match>
        </Switch>
      </div>
    </nav>
  );
}
export const fileName = (src: string) =>
  decodeURIComponent(new URL(src).pathname.split("/").at(-1) || "Sound");

function Empty(props: { icon: "captions" | "wave"; title: string; text: string }) {
  return (
    <div class="empty">
      <Icon name={props.icon} size={20} />
      <b>{props.title}</b>
      <p>{props.text}</p>
    </div>
  );
}

/** Scenes in order. Drag a row to move it; the others make room. */
function Scenes(props: { session: Session; fps: number }) {
  const { session } = props;
  const [moving, setMoving] = createSignal<{ from: number; to: number; y: number }>();
  // Draw only the rows in view, and one more on each side.
  const [view, setView] = createSignal({ top: 0, height: 0 });
  let list!: HTMLDivElement;
  onSettled(() => {
    const area = list.parentElement!;
    const measure = () => void setView({ top: area.scrollTop, height: area.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    area.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      area.removeEventListener("scroll", measure);
    };
  });
  // Bring the selected row into view, wherever it was selected.
  createEffect(session.selected, (index) => {
    const area = list.parentElement!;
    const top = index * rowHeight;
    if (top < area.scrollTop) area.scrollTop = top;
    else if (top + rowHeight > area.scrollTop + area.clientHeight)
      area.scrollTop = top + rowHeight - area.clientHeight + 8;
  });
  const first = createMemo(() => Math.floor(view().top / rowHeight) - 1);
  const last = createMemo(() => Math.ceil((view().top + view().height) / rowHeight) + 1);
  let moved = false;

  /** Where a row sits now, while another one is being dragged. */
  const top = (index: number) => {
    const drag = moving();
    if (!drag) return index * rowHeight;
    if (index === drag.from) return index * rowHeight + drag.y;
    const shift =
      index > drag.from && index <= drag.to ? -1 : index < drag.from && index >= drag.to ? 1 : 0;
    return (index + shift) * rowHeight;
  };
  const pictures = () =>
    session.scenes().map((scene, index) => ({
      id: String(scene.id),
      x: 8,
      y: top(index) + (rowHeight - picture.height) / 2,
      ...picture,
      // The middle of a scene shows it best: after its entrance, before its exit.
      frame: scene.start + scene.durationInFrames / 2,
      glide: moving() && moving()!.from !== index,
    })).filter((_, index) => (index >= first() && index < last()) || index === moving()?.from);

  function drag(
    event: PointerEvent & { currentTarget: HTMLButtonElement },
    scene: SceneInfo,
    from: number,
  ) {
    moved = false;
    if (event.button !== 0 || scene.key === undefined) return;
    const row = event.currentTarget;
    const start = event.clientY;
    const last = session.scenes().length - 1;
    const stop = new AbortController();
    row.setPointerCapture(event.pointerId);
    row.addEventListener(
      "pointermove",
      (event: PointerEvent) => {
        const y = event.clientY - start;
        if (!moved && Math.abs(y) < 5) return;
        moved = true;
        const to = Math.max(0, Math.min(last, from + Math.round(y / rowHeight)));
        setMoving({ from, to, y });
      },
      stop,
    );
    row.addEventListener(
      "pointerup",
      () => {
        stop.abort();
        const drop = moving();
        setMoving(undefined);
        if (!drop) return;
        session.select(from);
        session.pause();
        session.move(scene, drop.to);
      },
      stop,
    );
    row.addEventListener("pointercancel", () => (stop.abort(), setMoving(undefined)), stop);
  }

  return (
    <div class="scenes" ref={list} style={{ height: `${session.scenes().length * rowHeight}px` }}>
      <For each={session.scenes()} keyed={(scene) => scene.id}>
        {(scene, index) => (
          <button
            type="button"
            class={["row", { moving: moving()?.from === index() }]}
            aria-current={session.selected() === index() ? "true" : undefined}
            style={{
              height: `${rowHeight}px`,
              transform: `translateY(${top(index())}px)`,
              "z-index": moving()?.from === index() ? 1 : undefined,
            }}
            onPointerDown={(event) => drag(event, scene(), index())}
            onClick={() => (moved ? (moved = false) : session.open(index()))}
            onKeyDown={(event) => {
              const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
              if (!event.altKey || !by || scene().key === undefined) return;
              event.preventDefault();
              const to = index() + by;
              if (to < 0 || to >= session.scenes().length) return;
              session.select(index());
              session.move(scene(), to);
              event.currentTarget.focus();
            }}
          >
            <b>{scene().name}</b>
            <small>{seconds(scene().durationInFrames, props.fps)}</small>
          </button>
        )}
      </For>
      <Pictures session={session} name="scenes" list={pictures} />
    </div>
  );
}
