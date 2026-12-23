import { createSignal, onSettled, Show } from "solid-js";
import { render } from "@solidjs/web";
import { ExportDialog } from "./export.tsx";
import { Icon } from "./icon.tsx";
import { Inspector } from "./inspector.tsx";
import { createSession, type Session } from "./session.ts";
import { Timeline } from "./timeline.tsx";
import "./style.css";

const session = createSession();
(window as Window & { __ashlarMotionEditor?: Session["host"] }).__ashlarMotionEditor = session.host;

function keys(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  const typing = target.closest("input:not([type=range]):not([type=checkbox]), textarea, select");
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !typing) {
    event.preventDefault();
    return event.shiftKey ? session.redo() : session.undo();
  }
  if (event.metaKey || event.ctrlKey || event.altKey || typing) return;
  if (target.closest("dialog") || target.matches("input[type=range]")) return;
  const distance = event.shiftKey ? 10 : 1;
  if (event.key === " " && !target.closest("button, input")) session.toggle();
  else if (event.key === "ArrowLeft") session.step(-distance);
  else if (event.key === "ArrowRight") session.step(distance);
  else if (event.key === "Home") session.step(-Infinity);
  else if (event.key === "End") session.step(Number.MAX_SAFE_INTEGER);
  else return;
  event.preventDefault();
}

function Editor(props: { name: string; editable: boolean }) {
  let dialog!: HTMLDialogElement;
  const status = () =>
    ({ saved: "Saved", saving: "Saving", failed: "Not saved. Is the editor still running?" })[
      session.saving()
    ];
  onSettled(() => {
    window.addEventListener("keydown", keys);
    const leave = (event: BeforeUnloadEvent) => {
      if (session.saving() !== "saved") event.preventDefault();
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("beforeunload", leave);
    };
  });
  return (
    <>
      <header>
        <h1>{props.name}</h1>
        <Show when={session.config()}>
          {(config) => (
            <p class="quiet">{`${config().width} × ${config().height}, ${config().fps} fps`}</p>
          )}
        </Show>
        <span class="space" />
        <p class="quiet" role="status">
          {props.editable ? status() : ""}
        </p>
        <button
          type="button"
          class="icon"
          aria-label="Undo"
          title="Undo"
          disabled={session.steps().undo === 0}
          onClick={session.undo}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          class="icon"
          aria-label="Redo"
          title="Redo"
          disabled={session.steps().redo === 0}
          onClick={session.redo}
        >
          <Icon name="redo" />
        </button>
        <button type="button" class="primary" onClick={() => dialog.showModal()}>
          Export
        </button>
      </header>
      <main>
        <Stage />
        <Inspector session={session} editable={props.editable} />
      </main>
      <Timeline session={session} />
      <ExportDialog session={session} ref={(element) => (dialog = element)} />
    </>
  );
}

/** The video at its real size, scaled down to fit. */
function Stage() {
  const [room, setRoom] = createSignal({ width: 0, height: 0 });
  let area!: HTMLElement;
  onSettled(() => {
    const observer = new ResizeObserver(() =>
      setRoom({ width: area.clientWidth - 48, height: area.clientHeight - 48 }),
    );
    observer.observe(area);
    return () => observer.disconnect();
  });
  const size = () => session.config() ?? { width: 1280, height: 720 };
  const scale = () => Math.min(room().width / size().width, room().height / size().height);
  return (
    <section class="stage" ref={area} aria-label="Video">
      <div
        style={{ width: `${size().width * scale()}px`, height: `${size().height * scale()}px` }}
        onClick={() => session.toggle()}
      >
        <iframe
          name="stage"
          title="Video"
          src="/"
          tabindex="-1"
          style={{
            width: `${size().width}px`,
            height: `${size().height}px`,
            transform: `scale(${Math.max(0, scale())})`,
          }}
        />
      </div>
    </section>
  );
}

const video = await fetch("video").then((response) => response.json());
document.title = `${video.name}, Ashlar Motion`;
render(() => <Editor name={video.name} editable={video.editable} />, document.body);
