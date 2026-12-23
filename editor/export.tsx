import { createSignal, For, Match, Switch } from "solid-js";
import type { Session } from "./session.ts";

const formats = [
  { id: "mp4", name: "MP4", use: "Plays everywhere. The right choice for sharing." },
  { id: "webm", name: "WebM", use: "Smaller files for web pages." },
  { id: "mov", name: "ProRes", use: "Large files for further editing." },
  { id: "gif", name: "GIF", use: "Short loops without sound." },
];
type State =
  | { at: "ready"; error?: string }
  | { at: "working"; done: number; total: number }
  | { at: "done"; file: string; ms: number };

export function ExportDialog(props: {
  session: Session;
  ref: (element: HTMLDialogElement) => void;
}) {
  const [format, setFormat] = createSignal("mp4");
  const [scale, setScale] = createSignal(1);
  const [state, setState] = createSignal<State>({ at: "ready" });
  let dialog!: HTMLDialogElement;
  let stop: AbortController | undefined;
  const size = (scale: number) => {
    const { width = 0, height = 0 } = props.session.config() ?? {};
    return `${width * scale} × ${height * scale}`;
  };
  const working = () => {
    const now = state();
    return now.at === "working" ? now : undefined;
  };
  const finished = () => {
    const now = state();
    return now.at === "done" ? now : undefined;
  };
  const problem = () => {
    const now = state();
    return now.at === "ready" ? now.error : undefined;
  };

  async function start() {
    props.session.pause();
    stop = new AbortController();
    const body = JSON.stringify({ format: format(), scale: scale() });
    setState({ at: "working", done: 0, total: 0 });
    try {
      await props.session.save();
      const response = await fetch("export", { method: "POST", body, signal: stop.signal });
      if (!response.ok) throw new Error((await response.json()).error);
      let text = "";
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (text + value).split("\n");
        text = lines.pop()!;
        const line = lines.at(-1) && JSON.parse(lines.at(-1)!);
        if (line?.error) throw new Error(line.error);
        if (line) setState(line.file ? { at: "done", ...line } : { at: "working", ...line });
      }
    } catch (error) {
      setState({
        at: "ready",
        error: stop.signal.aborted ? undefined : (error as Error).message,
      });
    }
  }

  return (
    <dialog
      ref={(element) => {
        dialog = element;
        props.ref(element);
      }}
      aria-label="Export"
      onClose={() => {
        stop?.abort();
        setState({ at: "ready" });
      }}
    >
      <Switch>
        <Match when={state().at === "ready"}>
          <h2>Export</h2>
          <fieldset class="formats">
            <legend>Format</legend>
            <For each={formats}>
              {(option) => (
                <label>
                  <input
                    type="radio"
                    name="format"
                    checked={format() === option.id}
                    onChange={() => setFormat(option.id)}
                  />
                  <b>{option.name}</b>
                  <span>{option.use}</span>
                </label>
              )}
            </For>
          </fieldset>
          <fieldset class="sizes">
            <legend>Size</legend>
            <For each={[0.5, 1, 2]}>
              {(option) => (
                <label>
                  <input
                    type="radio"
                    name="size"
                    checked={scale() === option}
                    onChange={() => setScale(option)}
                  />
                  <span>{size(option)}</span>
                </label>
              )}
            </For>
          </fieldset>
          <p class="problem" role="alert">
            {problem()}
          </p>
          <div class="actions">
            <button type="button" class="plain" onClick={() => dialog.close()}>
              Cancel
            </button>
            <button type="button" class="primary" onClick={start}>
              Export video
            </button>
          </div>
        </Match>
        <Match when={working()}>
          {(now) => (
            <>
              <h2>Exporting</h2>
              <progress
                aria-label="Export"
                max={now().total || 1}
                value={now().total ? now().done : undefined}
              />
              <p class="quiet">
                {now().total ? `Frame ${now().done} of ${now().total}` : "Building the video"}
              </p>
              <div class="actions">
                <button type="button" class="plain" onClick={() => stop?.abort()}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </Match>
        <Match when={finished()}>
          {(result) => (
            <>
              <h2>Your video is ready</h2>
              <p class="quiet">{`Saved as renders/${result().file} in the video's folder.`}</p>
              <div class="actions">
                <button type="button" class="plain" onClick={() => dialog.close()}>
                  Close
                </button>
                <a class="primary" href={`renders/${result().file}`} target="_blank">
                  Open video
                </a>
              </div>
            </>
          )}
        </Match>
      </Switch>
    </dialog>
  );
}
