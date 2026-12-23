import { onSettled } from "solid-js";
import { render } from "@solidjs/web";
import { Browser } from "./browser.tsx";
import { ExportDialog } from "./export.tsx";
import { Inspector } from "./inspector.tsx";
import { IconButton, Popup, Tips } from "./parts.tsx";
import { createSession, type Session } from "./session.ts";
import { Timeline } from "./timeline.tsx";
import { Viewer } from "./viewer.tsx";
import "./style.css";

const session = createSession();
(window as Window & { __ashlarMotionEditor?: Session["host"] }).__ashlarMotionEditor = session.host;
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const undoKeys = mac ? "⌘ Z" : "Ctrl Z";
const redoKeys = mac ? "⇧ ⌘ Z" : "Ctrl Shift Z";

const shortcuts = [
  ["Play or pause", "Space"],
  ["One frame back or forward", "← →"],
  ["Ten frames", "⇧ ← →"],
  ["Previous or next scene", "↑ ↓"],
  ["Start or end", "Home End"],
  ["Loop", "L"],
  ["Mute", "M"],
  ["Safe areas", "G"],
  ["Full screen", "F"],
  ["Zoom the timeline", "+ −"],
  ["Fit the timeline", "0"],
  ["Move the focused scene", mac ? "⌥ ← →" : "Alt ← →"],
  ["Undo", undoKeys],
  ["Redo", redoKeys],
] as const;

function keys(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  const typing = target.closest("input:not([type=range]):not([type=checkbox]), textarea, select");
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !typing) {
    event.preventDefault();
    return event.shiftKey ? session.redo() : session.undo();
  }
  if (event.metaKey || event.ctrlKey || event.altKey || typing || event.defaultPrevented) return;
  if (target.closest("dialog, [popover]")) return;
  const slider = target.matches("input[type=range]");
  const distance = event.shiftKey ? 10 : 1;
  const press = (name: string) =>
    document.querySelector<HTMLButtonElement>(`[data-command=${name}] button`)?.click();
  if (event.key === " " && !target.closest("button, input[type=checkbox]")) session.toggle();
  else if (event.key.toLowerCase() === "l") session.toggleLoop();
  else if (event.key.toLowerCase() === "m") session.toggleMuted();
  else if (event.key.toLowerCase() === "g") press("guides");
  else if (event.key.toLowerCase() === "f") press("fullscreen");
  else if (slider) return;
  else if (event.key === "ArrowLeft") session.step(-distance);
  else if (event.key === "ArrowRight") session.step(distance);
  else if (event.key === "ArrowUp") session.jump(-1);
  else if (event.key === "ArrowDown") session.jump(1);
  else if (event.key === "Home") session.step(-Infinity);
  else if (event.key === "End") session.step(Number.MAX_SAFE_INTEGER);
  else return;
  event.preventDefault();
}

function Editor(props: { name: string; editable: boolean }) {
  let openExport!: () => void;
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
        <p class="quiet" role="status">
          {props.editable ? status() : ""}
        </p>
        <span class="space" />
        <IconButton
          icon="undo"
          label="Undo"
          keys={undoKeys}
          disabled={session.steps().undo === 0}
          onClick={session.undo}
        />
        <IconButton
          icon="redo"
          label="Redo"
          keys={redoKeys}
          disabled={session.steps().redo === 0}
          onClick={session.redo}
        />
        <Popup
          label="Keyboard shortcuts"
          class="shortcuts"
          trigger={(open) => (
            <IconButton icon="keyboard" label="Keyboard shortcuts" onClick={open} />
          )}
        >
          {() => (
            <dl>
              {shortcuts.map(([name, keys]) => (
                <div>
                  <dt>{name}</dt>
                  <dd>
                    {keys.split(" ").map((key) => (
                      <kbd>{key}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Popup>
        <button type="button" class="primary" onClick={() => openExport()}>
          Export
        </button>
      </header>
      <main>
        <Browser session={session} />
        <Viewer session={session} />
        <Inspector session={session} editable={props.editable} />
      </main>
      <Timeline session={session} />
      <ExportDialog session={session} ref={(open) => (openExport = open)} />
      <Tips />
    </>
  );
}

const video = await fetch("video").then((response) => response.json());
document.title = `${video.name}, Ashlar Motion`;
render(() => <Editor name={video.name} editable={video.editable} />, document.body);
